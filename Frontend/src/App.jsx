import { lazy, Suspense, useCallback, useEffect, useRef } from "react";
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation, useParams } from "react-router-dom";


import { useSelector } from "react-redux";
import AdminRoute from "./utils/AdminRoute";
import { selectIsLogin, selectRole } from "./redux/slices/authSlice";
import { onForegroundMessage, resolveNotificationUrl } from "./services/notificationService";
import PopupProvider from "./contexts/PopupProvider";
import Popup from "./Components/atoms/Popup/Popup";
import usePopup from "./contexts/usePopup";
import { createAuthenticatedSocket } from "./utils/socket";
import { INBOX_EVENT } from "./services/notificationCenterService";
import { notifyProjectsChanged } from "./services/projectListService";
import { motion } from "./shared-theme/themePrimitives";

const Login = lazy(() => import("./Screen/Login"));

const OrganizationProfile = lazy(() => import("./Screen/Founder/OrganizationProfile"));
const Project = lazy(() => import("./Screen/Founder/Project"));
const ProjectDetails = lazy(() => import("./Screen/Founder/ProjectDetails"));
const AddProject = lazy(() => import("./Screen/Founder/AddProject"));
const ViewReport = lazy(() => import("./Screen/Founder/ViewReport"));
const AddWorker = lazy(() => import("./Screen/Founder/AddWorkers"));
const FounderWorkers = lazy(() => import("./Screen/Founder/FounderWorkers"));
const AssignWorker = lazy(() => import("./Screen/Founder/AssignWorker"));
const ProjectInventory = lazy(() => import("./Screen/Founder/ProjectInventory"));
const InventoryHistory = lazy(() => import("./Screen/Founder/InventoryHistory"));
const Gallery = lazy(() => import("./Screen/Founder/Gallery"));
import ActivateAccount from './Screen/ActivateAccount'
const MyProjects = lazy(() => import("./Screen/SiteEngineer/MyProjects"));
const HomeDashboard = lazy(() => import("./Screen/HomeDashboard/HomeDashboard"));
const SubmitReport = lazy(() => import("./Screen/SiteEngineer/SubmitReport"));
const InventoryUsage = lazy(() => import("./Screen/SiteEngineer/InventoryUsage"));
const SiteEngineerProfile = lazy(() => import("./Screen/SiteEngineer/SiteEngineerProfile"));

const Services = lazy(() => import("./Screen/Services"));

const AdminDashboard = lazy(() =>
  import("./Screen/Admin/admin dashboard/Dashboard")
);

const SignInSide = lazy(() =>
  import("./Screen/Admin/admin-signin-mui/signin-mui/SignInSide")
);

const NotFound = lazy(() => import("./Components/NotFound"));

// suspense loader and errorboundary
import FullScreenLoader from "./Components/FullScreenLoader";
import ErrorBoundary from "./Components/ErrorBoundary";
import AppLayout from "./Components/AppLayout";

// The same overdue alert arrives by Socket.IO and by FCM; show it once.
const OVERDUE_DEDUPE_MS = 10 * 60 * 1000;

// Must match taskUrlForRole in Backend/jobs/overdueTaskJob.js (used for FCM).
const overdueTaskUrl = (role, projectId, taskId) =>
  role === "Founder"
    ? `/founder/project/${projectId}?taskId=${taskId}`
    : `/site-engineer/projects/${projectId}?taskId=${taskId}`;

// Attendance is a tab of the project page; old links and notifications still use its own URL.
function AttendanceTabRedirect({ projectPath }) {
  const { id } = useParams();
  return <Navigate to={`${projectPath}/${id}?tab=Attendance`} replace />;
}

// Sent to a Site Engineer when their project list changes.
const PROJECT_LIST_EVENTS = ["project:assigned", "project:unassigned", "project:deleted", "project:titleUpdated"];

function NotificationHandler() {
  const navigate = useNavigate();
  const { showPopup } = usePopup();
  const isLogin = useSelector(selectIsLogin);
  const role = useSelector(selectRole);
  const shownOverdueRef = useRef(new Map());

  // Returns false if this alert (task overdue by taskId, others by notificationId)
  // was already shown recently.
  const claimAlert = useCallback((taskId) => {
    if (!taskId) return true;
    const now = Date.now();
    const shownAt = shownOverdueRef.current.get(String(taskId));
    if (shownAt && now - shownAt < OVERDUE_DEDUPE_MS) return false;
    shownOverdueRef.current.set(String(taskId), now);
    return true;
  }, []);

  useEffect(() => {
    if (!isLogin) return undefined;
    const socket = createAuthenticatedSocket();
    if (!socket) return undefined;

    const handleTaskOverdue = (payload = {}) => {
      if (!payload.taskId || !payload.projectId) return;
      if (!claimAlert(payload.taskId)) return;
      const targetUrl = overdueTaskUrl(role, payload.projectId, payload.taskId);

      showPopup({
        variant: "error",
        title: "Task overdue",
        message: `${[payload.taskNumber || "Task", payload.title].filter(Boolean).join(" · ")} has passed its end date.`,
        duration: motion.notificationPopupDurationMs,
        closeIcon: "close",
        // Ignore clicks on the dismiss button, which bubble up to the popup.
        onClick: (event) => {
          if (event.target.closest?.(".popup__close")) return;
          navigate(targetUrl);
        },
      });
    };

    // Project / task / issue / GRN / PO notifications. The push for the same
    // action carries the same notificationId, so only one toast is shown.
    const handleNotification = (payload = {}) => {
      if (!payload.title) return;
      if (!claimAlert(payload.notificationId)) return;
      showPopup({
        variant: "success",
        title: payload.title,
        message: payload.body || "",
        duration: motion.notificationPopupDurationMs,
        closeIcon: "close",
        onClick: (event) => {
          if (event.target.closest?.(".popup__close")) return;
          if (payload.url) navigate(payload.url);
        },
      });
    };

    // New notification center entry: hand it to the navbar bell.
    const handleInbox = (payload = {}) => {
      if (!payload._id) return;
      window.dispatchEvent(new CustomEvent(INBOX_EVENT, { detail: payload }));
    };

    socket.on("task:overdue", handleTaskOverdue);
    socket.on("notification:new", handleNotification);
    socket.on("inbox:new", handleInbox);
    // Keeps the sidebar project list current.
    PROJECT_LIST_EVENTS.forEach((event) => socket.on(event, notifyProjectsChanged));
    return () => {
      socket.off("task:overdue", handleTaskOverdue);
      socket.off("notification:new", handleNotification);
      socket.off("inbox:new", handleInbox);
      PROJECT_LIST_EVENTS.forEach((event) => socket.off(event, notifyProjectsChanged));
      socket.disconnect();
    };
  }, [isLogin, role, navigate, showPopup, claimAlert]);

  useEffect(() => {
    // 1. Listen for background notification clicks sent via postMessage from Service Worker
    const handleServiceWorkerMessage = (event) => {
      if (event.data && event.data.type === "NOTIFICATION_CLICK") {
        const url = event.data.url;
        if (url) {
          try {
            const parsed = new URL(url, window.location.origin);
            if (parsed.origin === window.location.origin) {
              navigate(parsed.pathname + parsed.search + parsed.hash);
            } else {
              window.location.href = url;
            }
          } catch {
            navigate(url);
          }
        }
      }
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleServiceWorkerMessage);
    }

    // 2. Listen for push notifications while the app is in the foreground
    const unsubscribe = onForegroundMessage((payload) => {
      // Skip if the socket already showed this overdue alert.
      if (payload.data?.type === "task_overdue" && !claimAlert(payload.data.taskId)) return;
      // Skip if the socket already showed this notification as a toast.
      if (payload.data?.notificationId && !claimAlert(payload.data.notificationId)) return;

      const title = payload.notification?.title || payload.data?.title || "ODRAOPS Notification";
      const body = payload.notification?.body || payload.data?.body || "";
      const targetUrl = resolveNotificationUrl(payload.data);

      showPopup({
        variant: "success",
        title,
        message: body,
        duration: motion.notificationPopupDurationMs,
        closeIcon: "close",
        // Ignore clicks on the close button, which bubble up to the popup.
        onClick: (event) => {
          if (event.target.closest?.(".popup__close")) return;
          if (targetUrl) navigate(targetUrl);
        },
      });
    });

    return () => {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleServiceWorkerMessage);
      }
      if (unsubscribe) unsubscribe();
    };
  }, [navigate, showPopup, claimAlert]);

  return null;
}

function RouteBackground() {
  const { pathname } = useLocation();

  useEffect(() => {
    const isDashboardRoute =
      pathname.startsWith("/founder/") ||
      pathname === "/founder" ||
      pathname === "/site-engineer/home" ||
      pathname.startsWith("/site-engineer/");

    document.body.classList.toggle("has-dashboard-background", isDashboardRoute);
    return () => document.body.classList.remove("has-dashboard-background");
  }, [pathname]);

  return null;
}

function GlobalPopup() {
  const { popup, dismissPopup } = usePopup();

  if (!popup) return null;

  return (
    <div className="popup-host">
      <Popup {...popup} onClose={dismissPopup} style={{ maxWidth: "100%" }} />
    </div>
  );
}

function ProtectedRoleLayout() {
  const { pathname, search, hash } = useLocation();
  // SessionGate has already confirmed this session with the backend.
  const isLogin = useSelector(selectIsLogin);
  const role = useSelector(selectRole);
  const expectedRole = pathname.startsWith("/site-engineer") ? "Site Engineer" : "Founder";

  if (!isLogin || role !== expectedRole) {
    const requestedPath = `${pathname}${search}${hash}`;
    return <Navigate to={`/?redirect=${encodeURIComponent(requestedPath)}`} replace />;
  }

  return <AppLayout />;
}

// Old /Login and /home links land on the login page at "/".
function LoginRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/${search}`} replace />;
}

function App() {
  return (
    <BrowserRouter>
      <PopupProvider>
      <GlobalPopup />
      <RouteBackground />
      {/* Handles notification click events and foreground messages */}
      <NotificationHandler />

      {/* ✅ Your routes below */}
      <ErrorBoundary>
        <Suspense fallback={<FullScreenLoader />}>
          <Routes>
            {/* The login page is the home page. */}
            <Route path="/" element={<Login />} />
            <Route path="/home" element={<LoginRedirect />} />
            {/* <Route path="/Signup" element={<Signup />} /> */}
            <Route path="/Login" element={<LoginRedirect />} />
            <Route path="/reset-password" element={<Login />} />
            <Route element={<ProtectedRoleLayout />}>
              <Route path="/founder/home" element={<HomeDashboard />} />
              {/* Material lives in each project's Material tab; old links land on the project list. */}
              <Route path="/founder/material" element={<Navigate to="/founder/project" replace />} />
              <Route path="/founder/organization-profile" element={<OrganizationProfile />} />
              <Route path="/founder/edit-organization-profile" element={<OrganizationProfile />} />
              <Route path="/organization-profile" element={<OrganizationProfile />} />
              <Route path="/founder/project" element={<Project />} />
              <Route path="/founder/assets" element={<Gallery />} />
              <Route path="/founder/project/:id" element={<ProjectDetails />} />
              <Route path="/founder/add-project" element={<AddProject />} />
              <Route path="/founder/view-report/:id" element={<ViewReport />} />
              <Route path="/founder/projects/:id/inventory" element={<ProjectInventory />} />
              <Route path="/founder/projects/:id/inventory-history" element={<InventoryHistory />} />
              <Route path="/founder/projects/:id/attendance" element={<AttendanceTabRedirect projectPath="/founder/project" />} />
              <Route path="/founder/workers" element={<FounderWorkers />} />
              <Route path="/founder/add-worker" element={<AddWorker />} />
              <Route path="/founder/projects/:id/assign-workers" element={<AssignWorker />} />
              <Route path="/site-engineer/home" element={<HomeDashboard />} />
              <Route path="/site-engineer/profile" element={<SiteEngineerProfile />} />
              <Route path="/site-engineer/projects" element={<MyProjects></MyProjects>} />
              <Route path="/site-engineer/assets" element={<Gallery />} />
              <Route path="/site-engineer/projects/:id" element={<ProjectDetails isSiteEngineer />} />
              <Route path='/site-engineer/projects/:id/report' element={<SubmitReport />}></Route>
              <Route path="/site-engineer/projects/:id/attendance" element={<AttendanceTabRedirect projectPath="/site-engineer/projects" />} />
              <Route path="/site-engineer/projects/:id/inventory" element={<InventoryUsage />} />
            </Route>
            <Route
              path="/activate-account"
              element={<ActivateAccount />}
            />
            {/* site engineer routes */}
            {/* common pages routes */}
            <Route path="/services" element={<Services />} />

            {/* Attendance Route */}

            {/* Admin Routes */}
            <Route path="/admin/login" element={<SignInSide />} />
            <Route
              path="/admin/dashboard"
              element={
                <AdminRoute>
                  <AdminDashboard />
                </AdminRoute>
              }
            />

            {/* 404 page */}
            <Route path="*" element={<NotFound />} />

          </Routes>
        </Suspense>
      </ErrorBoundary>
      </PopupProvider>
    </BrowserRouter>
  )
}

export default App
