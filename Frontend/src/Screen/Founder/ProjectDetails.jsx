import React, { useCallback, useContext, useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSelector } from "react-redux";
import { selectUserId } from "../../redux/slices/authSlice";
import Footer from '../../Components/Footer';
import WageModal from "../../Components/WageModal";
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Button as MuiButton, CircularProgress, Typography, useMediaQuery } from '@mui/material';
import NavbarActionsSlotContext from '../../Components/molecules/NavbarActionsSlot/NavbarActionsSlotContext';
import ProjectOverviewMobile from './ProjectOverviewMobile';
import ManageSiteMembersMobile from './ManageSiteMembersMobile';
import EditProjectDialog from './EditProjectDialog';
import Button from '../../Components/atoms/Button/Button';
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import { popupToast as toast } from "../../utils/popupToast.js";
import ChatModal from '../../Components/ChatModal';
import axiosInstance from '../../utils/axiosInstance';
import { addProjectStockByName } from "../../utils/inventoryApi";
import { useTranslation } from "react-i18next";
import MiscExpenseModal from "../../Components/MiscExpenseModal";
import AddMiscExpenseModal from "../../Components/AddMiscExpenseModal";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import MonetizationOnOutlinedIcon from "@mui/icons-material/MonetizationOnOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import SwapVertOutlinedIcon from "@mui/icons-material/SwapVertOutlined";
import ExpandMoreOutlinedIcon from "@mui/icons-material/ExpandMoreOutlined";
import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import { createAuthenticatedSocket, joinProjectRoom } from "../../utils/socket";
import { ListItemCardList } from "../../Components/atoms/ListItemCard/ListItemCard";
import { formatShortDate } from "../../utils/formatShortDate";
// Report tab shows "coming soon" for now.
// import Reports from "./Reports";
import CreateTaskForm from "./CreateTaskForm";
import TaskProgressDetails from "./TaskProgressDetails";
import MaterialPage from "./Material";
import ComingSoon from "../../Components/molecules/ComingSoon/ComingSoon";
import PageLoader from "../../Components/PageLoader";
import {
  getLastVisitedProjectTab,
  saveLastVisitedProjectTab
} from "../../utils/projectDetailsTabStorage";
import TaskCategoriesManager from "./TaskCategoriesManager";
import TaskFilterPanel from "./TaskFilterPanel";
import { countTaskFilters } from "./taskFilters";
import SiteEngineerMembershipActions from "./SiteEngineerMembershipActions";
import {
  createTask,
  deleteTask,
  getTask,
  getTaskCategories,
  getTaskIssueTags,
  getTasks,
  getTaskUnits,
  updateTask,
  uploadTaskAttachments,
  uploadTaskGalleryAttachments,
} from "../../services/taskService";

function getAssignedSiteEngineers(project) {
  const engineers = [
    ...(Array.isArray(project?.siteEngineers) ? project.siteEngineers : []),
    project?.siteEngineer,
  ].filter(Boolean);
  const seenIds = new Set();

  return engineers.filter((engineer) => {
    const id = typeof engineer === "object" ? engineer?._id : engineer;
    if (!id) return true;

    const normalizedId = id.toString();
    if (seenIds.has(normalizedId)) return false;
    seenIds.add(normalizedId);
    return true;
  });
}

function getAssignedSiteEngineerIds(project) {
  return new Set(
    getAssignedSiteEngineers(project)
      .map((engineer) => (typeof engineer === "object" ? engineer?._id : engineer))
      .filter(Boolean)
      .map((id) => id.toString())
  );
}

// import { popupToast as toast } from "../../utils/popupToast.js";
import {
  Checkbox,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  MenuItem,
  Popover,
} from "@mui/material";

export default function ProjectDetails({ isSiteEngineer = false }) {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedTaskId = searchParams.get("taskId");
  const linkedTab = searchParams.get("tab");
  const linkedChat = searchParams.get("chat") === "1";
  const linkedMaterialParam = searchParams.get("materialId");
  const linkedLocationParam = searchParams.get("locationId");
  const linkedReviewParam = searchParams.get("review") === "1";
  // A material notification (e.g. a delete request) opens that material in the Material tab.
  const [linkedMaterial, setLinkedMaterial] = useState(null);
  const currentUserId = useSelector(selectUserId);
  const tabRole = isSiteEngineer ? "site-engineer" : "founder";
  const [openMiscModal, setOpenMiscModal] = useState(false);
  const [showCreateTask, setShowCreateTask] = useState(false);
  const [tasks, setTasks] = useState([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [taskDetailsLoading, setTaskDetailsLoading] = useState(false);
  const [openTaskInUpdate, setOpenTaskInUpdate] = useState(false);
  const [taskSearch, setTaskSearch] = useState("");
  const [taskCategories, setTaskCategories] = useState([]);
  const [taskCategoriesManagerOpen, setTaskCategoriesManagerOpen] = useState(false);
  const [taskUnits, setTaskUnits] = useState([]);
  const [taskMetaLoading, setTaskMetaLoading] = useState(false);
  const [selectedTask, setSelectedTask] = useState(null);
  const [openInventoryModal, setOpenInventoryModal] = useState(false);
  const [inventorySaving, setInventorySaving] = useState(false);
  const [inventoryForm, setInventoryForm] = useState({
    name: "",
    unit: "",
    supplierName: "",
    companyName: "",
    quantity: "",
    pricePerUnit: "",
    purchaseDate: new Date().toISOString().split("T")[0],
  });
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(() => getLastVisitedProjectTab(id, tabRole));
  const [openWageModal, setOpenWageModal] = useState(false);
  const [openEditModal, setOpenEditModal] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [siteMembers, setSiteMembers] = useState([]);
  const [memberSearchLoading, setMemberSearchLoading] = useState(false);
  const [assigningMemberId, setAssigningMemberId] = useState("");
  const [openInviteDialog, setOpenInviteDialog] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("Site Engineer");
  const [sendingInvite, setSendingInvite] = useState(false);
  const [scheduleAnchor, setScheduleAnchor] = useState(null);
  const [scheduleDraft, setScheduleDraft] = useState([]);
  const [scheduleFilter, setScheduleFilter] = useState([]);
  const [quickFilters, setQuickFilters] = useState([]);
  const [statusAnchor, setStatusAnchor] = useState(null);
  const [statusDraft, setStatusDraft] = useState([]);
  const [statusFilter, setStatusFilter] = useState([]);
  const [categoryAnchor, setCategoryAnchor] = useState(null);
  const [categoryDraft, setCategoryDraft] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState([]);
  const [issueTags, setIssueTags] = useState([]);
  const [tagFilter, setTagFilter] = useState([]);
  // Which group the Filters page opens on; null while it's closed.
  const [filterPanelGroup, setFilterPanelGroup] = useState(null);
  const socketRef = useRef(null);
  const railRef = useRef(null);
  const [socket, setSocket] = useState(null);
  const navigate = useNavigate();
  const { t } = useTranslation();
  // Phones and tablets get the compact overview and the chat icon in the app navbar.
  const isPhone = useMediaQuery((theme) => theme.breakpoints.down("md"));
  const navbarActionsSlot = useContext(NavbarActionsSlotContext);
  // Chat sits next to the bell on every screen size, like on phones.
  const chatInNavbar = Boolean(navbarActionsSlot);
  const projectListPath = isSiteEngineer ? "/site-engineer/projects" : "/founder/project";
  const assignedSiteEngineers = getAssignedSiteEngineers(project);
  const assignedSiteEngineerIds = getAssignedSiteEngineerIds(project);
  const actionTabs = [
    { label: "Overview" },
    { label: "Task", icon: TaskAltOutlinedIcon },
    { label: "Material", icon: Inventory2OutlinedIcon },
    { label: "Report", icon: DescriptionOutlinedIcon },
    { label: "Attendance", icon: CalendarMonthOutlinedIcon },
    { label: "Misc Expenses", icon: MonetizationOnOutlinedIcon },
  ];

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    saveLastVisitedProjectTab(id, tabRole, tab);
  };

  useEffect(() => {
    setActiveTab(getLastVisitedProjectTab(id, tabRole));
  }, [id, tabRole]);

  // Keep the active tab visible when the tab bar scrolls on small screens.
  useEffect(() => {
    const rail = railRef.current;
    const tab = rail?.querySelector(".project-overview-rail-item.active");
    if (tab) rail.scrollLeft = tab.offsetLeft - (rail.clientWidth - tab.offsetWidth) / 2;
  }, [activeTab, loading]);

  // Deep link from a notification (e.g. an indent push): open that tab.
  useEffect(() => {
    if (!linkedTab) return;
    if (actionTabs.some((tab) => tab.label === linkedTab)) {
      setActiveTab(linkedTab);
      saveLastVisitedProjectTab(id, tabRole, linkedTab);
    }
    setSearchParams((params) => {
      const next = new URLSearchParams(params);
      next.delete("tab");
      return next;
    }, { replace: true });
  }, [linkedTab, id, tabRole, setSearchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!linkedMaterialParam) return;
    setLinkedMaterial({ materialId: linkedMaterialParam, locationId: linkedLocationParam || "", openActions: linkedReviewParam });
    setSearchParams((params) => {
      const next = new URLSearchParams(params);
      // Also drop "tab": this runs after the tab link above and would put it back.
      next.delete("tab");
      next.delete("materialId");
      next.delete("locationId");
      next.delete("review");
      return next;
    }, { replace: true });
  }, [linkedMaterialParam, linkedLocationParam, linkedReviewParam, setSearchParams]);
  const clearLinkedMaterial = useCallback(() => setLinkedMaterial(null), []);

  // Chat push: the chat opens from the link, then the flag is dropped from the URL.
  const clearLinkedChat = useCallback(() => {
    setSearchParams((params) => {
      const next = new URLSearchParams(params);
      next.delete("chat");
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  // Deep link from a notification (e.g. task overdue): open that task.
  useEffect(() => {
    if (!linkedTaskId) return undefined;
    let active = true;
    setActiveTab("Task");
    setShowCreateTask(false);
    setSelectedTask(null);
    setTaskDetailsLoading(true);
    getTask(linkedTaskId)
      .then((task) => {
        if (!active) return;
        // A link can name a task from another project; don't open it under this one.
        if (String(task?.projectId?._id || task?.projectId) !== String(id)) {
          toast.error("This task does not belong to this project.");
          return;
        }
        setSelectedTask(task);
      })
      .catch((error) => {
        if (active) toast.error(error.response?.data?.message || "Could not load task details.");
      })
      .finally(() => {
        if (!active) return;
        setTaskDetailsLoading(false);
        setSearchParams((params) => {
          const next = new URLSearchParams(params);
          next.delete("taskId");
          return next;
        }, { replace: true });
      });
    return () => { active = false; };
  }, [id, linkedTaskId, setSearchParams]);

  const allTasks = tasks.map((task) => ({
    ...task,
    id: task._id,
    name: task.title,
    progress: task.totalQuantity > 0 ? Math.min(100, Math.round((task.progressQuantity / task.totalQuantity) * 100)) : 0,
    category: typeof task.categoryId === "object" ? task.categoryId?.name : "",
  }));
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Same rule as the backend overdue job: past endDate and not completed.
  const isTaskDelayed = (task) => Boolean(task.endDate) && new Date(task.endDate) < now && task.status !== "Completed";
  // Schedule windows are based on the task's end (due) date, counted in whole days from today.
  const isDueWithinDays = (task, days) => {
    if (!task.endDate) return false;
    const due = new Date(task.endDate);
    const windowEnd = new Date(startOfToday);
    windowEnd.setDate(windowEnd.getDate() + days);
    return due >= startOfToday && due < windowEnd;
  };
  const scheduleDays = { today: 1, next3: 3, next7: 7 };
  const visibleTasks = allTasks.filter((task) => {
    const matchesQuick = quickFilters.every((filter) => (
      filter === "In Progress" ? task.status === "In Progress"
        : filter === "Delayed" ? isTaskDelayed(task)
          : filter === "Task open issue" ? task.openIssueCount > 0
          : true
    ));
    const matchesSchedule = !scheduleFilter.length
      || scheduleFilter.some((option) => isDueWithinDays(task, scheduleDays[option]));
    const matchesStatus = !statusFilter.length || statusFilter.includes(task.status);
    const matchesCategory = !categoryFilter.length || categoryFilter.includes(task.category);
    // A task matches when at least one of its issues carries a chosen tag.
    const matchesTags = !tagFilter.length || (task.issueTags || []).some((tag) => tagFilter.includes(tag));
    const query = taskSearch.trim().toLowerCase();
    const matchesSearch = !query || `${task.taskNumber} ${task.title}`.toLowerCase().includes(query);
    return matchesQuick && matchesSchedule && matchesStatus && matchesCategory && matchesTags && matchesSearch;
  });

  const openTask = async (task, { update = false } = {}) => {
    setSelectedTask(null);
    setOpenTaskInUpdate(update);
    setTaskDetailsLoading(true);
    try {
      setSelectedTask(await getTask(task._id));
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not load task details.");
    } finally {
      setTaskDetailsLoading(false);
    }
  };

  // Task row for the shared ListItemCard (same card as the indent list).
  const toTaskCard = (task) => {
    const start = formatShortDate(task.startDate, "");
    const end = formatShortDate(task.endDate, "");
    const assignees = (task.assignees || []).map((person) => person?.name).filter(Boolean);
    return {
      id: task.id,
      title: task.name,
      iconVariant: "done",
      statuses: [
        task.status === "Completed"
          ? { label: "Completed", tone: "green", variant: "compact" }
          : { label: `${task.progress}%`, tone: "orange", variant: "compact" },
        ...(task.openIssueCount > 0
          ? [{ label: `${task.openIssueCount} Open issue${task.openIssueCount === 1 ? "" : "s"}`, tone: "red", variant: "compact" }]
          : []),
        ...(task.deletionRequest?.requestedAt
          ? [{ label: "Delete requested", tone: "red", variant: "compact" }]
          : []),
      ],
      details: [
        { label: "Task ID", value: task.taskNumber || "—" },
        { label: "Schedule", value: start || end ? `${start || "—"} – ${end || "—"}` : "—" },
        { label: "Assigned To", value: assignees.length ? `${assignees[0]}${assignees.length > 1 ? ` +${assignees.length - 1}` : ""}` : "—" },
      ],
      onClick: () => openTask(task),
      action: (
        // Same MUI button as the material list's Update.
        <MuiButton
          variant="outlined"
          startIcon={<AddOutlinedIcon />}
          aria-label={`Update progress of ${task.name}`}
          onClick={() => openTask(task, { update: true })}
          sx={{
            py: { xs: 0.25, md: 0.75 },
            fontSize: { xs: "var(--font-caption-font-size)", md: "inherit" },
            borderColor: "var(--color-dashboard-border)",
            color: "var(--palette-primary-main)",
            textTransform: "none",
            whiteSpace: "nowrap",
          }}
        >
          Update
        </MuiButton>
      ),
    };
  };

  useEffect(() => {
    let active = true;
    setTasksLoading(true);
    getTasks(id)
      .then((nextTasks) => { if (active) setTasks(nextTasks); })
      .catch((error) => {
        if (active) toast.error(error.response?.data?.message || "Could not load project tasks.");
      })
      .finally(() => { if (active) setTasksLoading(false); });
    return () => { active = false; };
  }, [id]);

  useEffect(() => {
    if (!socket) return undefined;
    const refreshIfProjectTask = (payload) => {
      const task = payload?.task || payload;
      const eventProjectId = task?.projectId?._id || task?.projectId;
      const isKnownTask = tasks.some((item) => item._id === String(payload?.taskId || task?._id || ""));
      if (String(eventProjectId || "") === String(id) || isKnownTask) {
        getTasks(id).then(setTasks).catch((error) => toast.error(error.response?.data?.message || "Could not refresh tasks."));
      }
    };
    ["task:created", "task:updated", "task:deleted", "task:assignee-added", "task:assignee-removed", "task:progress-updated", "task:attachment-added", "task:attachment-removed", "task:issue-created", "task:issue-status-updated"].forEach((eventName) => socket.on(eventName, refreshIfProjectTask));
    return () => {
      ["task:created", "task:updated", "task:deleted", "task:assignee-added", "task:assignee-removed", "task:progress-updated", "task:attachment-added", "task:attachment-removed", "task:issue-created", "task:issue-status-updated"].forEach((eventName) => socket.off(eventName, refreshIfProjectTask));
    };
  }, [socket, id, tasks]);

  useEffect(() => {
    let active = true;
    setTaskMetaLoading(true);
    Promise.all([getTaskCategories(), getTaskUnits()])
      .then(([categories, units]) => {
        if (!active) return;
        setTaskCategories(categories);
        setTaskUnits(units);
      })
      .catch((error) => toast.error(error.response?.data?.message || "Could not load task categories and units."))
      .finally(() => { if (active) setTaskMetaLoading(false); });
    // The Tags filter still works from the tasks' own tags if this fails.
    getTaskIssueTags()
      .then((tags) => { if (active) setIssueTags(tags.map((tag) => tag.name)); })
      .catch(() => {});
    return () => { active = false; };
  }, [id]);

  const tagOptions = Array.from(new Set([...issueTags, ...allTasks.flatMap((task) => task.issueTags || [])]))
    .sort((first, second) => first.localeCompare(second));
  const categoryOptions = Array.from(new Set([...taskCategories.map((category) => category.name), ...allTasks.map((task) => task.category).filter(Boolean)]));

  // The Filters page shows the same filters as the chips above the task list.
  const toOptions = (values) => values.map((value) => ({ value, label: value }));
  const taskFilterGroups = [
    { key: "quick", label: "Quick filters", options: toOptions(["In Progress", "Delayed", "Task open issue"]) },
    { key: "schedule", label: "Schedule", options: [
      { value: "today", label: "Today" },
      { value: "next3", label: "Next 3 days" },
      { value: "next7", label: "Next 7 days" },
    ] },
    { key: "status", label: "Status", options: toOptions(["Pending", "In Progress", "Completed"]) },
    { key: "category", label: "Category", options: toOptions(categoryOptions), emptyText: "No categories yet." },
    { key: "tags", label: "Tags", options: toOptions(tagOptions), emptyText: "No issue tags yet." },
  ];
  const appliedTaskFilters = {
    quick: quickFilters,
    schedule: scheduleFilter,
    status: statusFilter,
    category: categoryFilter,
    tags: tagFilter,
  };
  const activeTaskFilterCount = countTaskFilters(appliedTaskFilters);
  const applyTaskFilters = (filters) => {
    setQuickFilters(filters.quick);
    setScheduleFilter(filters.schedule);
    setStatusFilter(filters.status);
    setCategoryFilter(filters.category);
    setTagFilter(filters.tags);
    setFilterPanelGroup(null);
  };

  const renderTasksSection = () => (
    <Box sx={{ width: "100%", pt: 1 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 2.5 }}>
        <Typography sx={{ fontSize: "2.1rem", fontWeight: 800, color: "#1f2937", lineHeight: 1.2 }}>
          Tasks
        </Typography>
      </Box>

          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1.5, mb: 2.25, flexWrap: { xs: "nowrap", md: "wrap" } }}>
        <Box
          sx={{
            flex: 1,
            minWidth: { xs: 0, md: 260 },
            maxWidth: 700,
            display: "flex",
            alignItems: "center",
            gap: 1,
            height: 42,
            border: "1px solid #dfe3e6",
            borderRadius: "8px",
            background: "#ffffff",
            px: 1.4,
            boxSizing: "border-box",
            transition: "border-color 0.2s ease, box-shadow 0.2s ease",
            "&:hover": {
              borderColor: "#f97316",
              boxShadow: "0 0 0 1px rgba(249,115,22,0.12)",
            },
          }}
        >
          <SearchOutlinedIcon sx={{ color: "#6b7280", fontSize: 22 }} />
          <Box
            component="input"
            placeholder="Search by ID or task name"
            value={taskSearch}
            onChange={(event) => setTaskSearch(event.target.value)}
            sx={{
              width: "100%",
              border: "none",
              outline: "none",
              background: "transparent",
              fontSize: 14,
              color: "#111827",
              fontWeight: 500,
              padding: 0,
              "::placeholder": { color: "#6b7280", opacity: 1 },
            }}
          />
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1, ml: "auto" }}>
          <Box
            component="button"
            type="button"
            aria-haspopup="dialog"
            aria-expanded={Boolean(filterPanelGroup)}
            aria-label={activeTaskFilterCount ? `Filters, ${activeTaskFilterCount} selected` : "Filters"}
            onClick={() => setFilterPanelGroup("quick")}
            className={activeTaskFilterCount ? "task-filter-button task-filter-button--active" : "task-filter-button"}
            sx={{
              display: "inline-flex",
              position: "relative",
              p: 0,
              alignItems: "center",
              justifyContent: "center",
              width: 42,
              height: 42,
              border: "1px solid #d1d5db",
              borderRadius: "8px",
              background: "#ffffff",
              color: "#111827",
              transition: "box-shadow 0.2s ease, border-color 0.2s ease, transform 0.15s ease",
              "&:hover": {
                borderColor: "#f97316",
                boxShadow: "0 0 0 1px rgba(249,115,22,0.12)",
                transform: "translateY(-1px)",
              },
              "&:hover .MuiSvgIcon-root": {
                color: "#f97316",
              },
            }}
          >
            <FilterAltOutlinedIcon sx={{ fontSize: 22, color: "#374151" }} />
            {activeTaskFilterCount > 0 && <span className="task-filter-button__count" aria-hidden="true">{activeTaskFilterCount}</span>}
          </Box>

          <Box
            sx={{
              alignItems: "center",
              height: 42,
              border: "1px solid #d1d5db",
              borderRadius: "8px",
              background: "#ffffff",
              color: "#111827",
              fontWeight: 700,
              fontSize: 15,
              minWidth: 128,
              // Display-only for now; hidden on phones so search and filter fit on one line.
              display: { xs: "none", md: "inline-flex" },
              overflow: "hidden",
              transition: "box-shadow 0.2s ease, border-color 0.2s ease",
              "&:hover": {
                borderColor: "#f97316",
                boxShadow: "0 0 0 1px rgba(249,115,22,0.12)",
              },
            }}
          >
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 36,
                height: "100%",
                borderRight: "1px solid #dfe3e6",
                background: "#ffffff",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 0.8 }}>
                <SwapVertOutlinedIcon sx={{ fontSize: 20, color: "#ff642d" }} />
              </Box>
            </Box>

            <Box component="span" sx={{ px: 1.1, color: "#111827", whiteSpace: "nowrap", lineHeight: 1 }}>Sort By</Box>

            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 28,
                height: "100%",
                borderLeft: "1px solid #dfe3e6",
                background: "#ffffff",
              }}
            >
              <ExpandMoreOutlinedIcon sx={{ fontSize: 18, color: "#f97316" }} />
            </Box>
          </Box>
        </Box>
      </Box>

      {/* Phones: tighter chips so all filters fit on two lines, each line filled edge to edge. */}
      <Box sx={{ display: "flex", alignItems: "center", gap: { xs: 0.5, md: 1.25 }, flexWrap: "wrap", "& > *": { flex: { xs: "1 1 auto", md: "0 0 auto" }, whiteSpace: "nowrap" }, mb: 2.5 }}>
        {["In Progress", "Task with Work order", "Delayed", "Task open issue"].map((filter) => {
          // Work order has no data to filter on yet, so it stays display-only.
          const isToggle = filter !== "Task with Work order";
          const isActive = quickFilters.includes(filter);
          return (
          <Box
            key={filter}
            {...(isToggle ? {
              component: "button",
              type: "button",
              "aria-pressed": isActive,
              className: isActive ? "task-quick-filter task-quick-filter--active" : "task-quick-filter",
              onClick: () => setQuickFilters((current) => (current.includes(filter)
                ? current.filter((value) => value !== filter)
                : [...current, filter])),
            } : {})}
            sx={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              minHeight: 34,
              border: "1px solid #dfe3e6",
              borderRadius: "8px",
              background: "#ffffff",
              px: { xs: 0.75, md: 1.5 },
              py: 0,
              color: "#111827",
              fontWeight: 600,
              fontSize: { xs: "var(--font-task-filter-chip-mobile-font-size)", md: 12 },
              overflow: "hidden",
              transition: "border-color 0.2s ease, box-shadow 0.2s ease",
              "&:hover": {
                borderColor: "#f97316",
                boxShadow: "0 0 0 1px rgba(249,115,22,0.12)",
              },
            }}
          >
            <Box component="span" sx={{ px: { xs: 0, md: 0.3 }, py: 0.55, display: "inline-flex", alignItems: "center" }}>
              {filter}
            </Box>
          </Box>
          );
        })}
        {["Schedule", "Status", "Category", "Tags"].map((filter) => (
          <Box
            key={filter}
            component="button"
            type="button"
            aria-haspopup="dialog"
            aria-expanded={filter === "Schedule" ? Boolean(scheduleAnchor) : filter === "Status" ? Boolean(statusAnchor) : filter === "Tags" ? filterPanelGroup === "tags" : Boolean(categoryAnchor)}
            onClick={filter === "Schedule" ? (event) => {
              setScheduleDraft(scheduleFilter);
              setScheduleAnchor(event.currentTarget);
            } : filter === "Status" ? (event) => {
              setStatusDraft(statusFilter);
              setStatusAnchor(event.currentTarget);
            } : filter === "Tags" ? () => {
              setFilterPanelGroup("tags");
            } : (event) => {
              setCategoryDraft(categoryFilter);
              setCategoryAnchor(event.currentTarget);
            }}
            sx={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              minHeight: 34,
              border: "1px solid #dfe3e6",
              borderRadius: "8px",
              background: "#ffffff",
              px: 0,
              py: 0,
              color: "#111827",
              fontWeight: 600,
              fontSize: { xs: "var(--font-task-filter-chip-mobile-font-size)", md: 12 },
              overflow: "hidden",
              cursor: "pointer",
              fontFamily: "inherit",
              transition: "border-color 0.2s ease, box-shadow 0.2s ease",
              "&:hover": { borderColor: "#f97316", boxShadow: "0 0 0 1px rgba(249,115,22,0.12)" },
            }}
          >
            <Box component="span" sx={{ flex: 1, justifyContent: "center", px: { xs: 0.75, md: 1.2 }, py: 0.55, display: "inline-flex", alignItems: "center" }}>
              {filter}
              {filter === "Schedule" && scheduleFilter.length > 0 ? ` (${scheduleFilter.length})` : ""}
              {filter === "Status" && statusFilter.length > 0 ? ` (${statusFilter.length})` : ""}
              {filter === "Category" && categoryFilter.length > 0 ? ` (${categoryFilter.length})` : ""}
              {filter === "Tags" && tagFilter.length > 0 ? ` (${tagFilter.length})` : ""}
            </Box>
            <Box component="span" sx={{ width: { xs: 18, md: 22 }, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", color: "#111827", fontSize: 12, borderLeft: "1px solid #e5e7eb", height: "100%" }}>
              <ExpandMoreOutlinedIcon sx={{ fontSize: 16 }} />
            </Box>
          </Box>
        ))}
        <Popover
          open={Boolean(scheduleAnchor)}
          anchorEl={scheduleAnchor}
          onClose={() => setScheduleAnchor(null)}
          anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
          transformOrigin={{ vertical: "top", horizontal: "left" }}
          slotProps={{ paper: { className: "task-schedule-popover" } }}
        >
          <Box className="task-schedule-popover__options" role="group" aria-label="Schedule filters">
            {[
              { value: "today", label: "Today" },
              { value: "next7", label: "Next 7 Day" },
              { value: "next3", label: "Next 3 day" },
            ].map((option) => (
              <label className="task-schedule-option" key={option.value}>
                <Checkbox
                  checked={scheduleDraft.includes(option.value)}
                  onChange={(event) => setScheduleDraft((current) => event.target.checked
                    ? [...current, option.value]
                    : current.filter((value) => value !== option.value))}
                  icon={<span className="task-schedule-checkbox" />}
                  checkedIcon={<span className="task-schedule-checkbox task-schedule-checkbox--checked">✓</span>}
                  inputProps={{ "aria-label": option.label }}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </Box>
          <Box className="task-schedule-popover__actions">
            <button type="button" className="task-schedule-clear" onClick={() => setScheduleDraft([])}>Clear All</button>
            <button type="button" className="task-schedule-apply" onClick={() => {
              setScheduleFilter(scheduleDraft);
              setScheduleAnchor(null);
            }}>Apply</button>
          </Box>
        </Popover>
        <Popover
          open={Boolean(statusAnchor)}
          anchorEl={statusAnchor}
          onClose={() => setStatusAnchor(null)}
          anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
          transformOrigin={{ vertical: "top", horizontal: "left" }}
          slotProps={{ paper: { className: "task-schedule-popover task-status-popover" } }}
        >
          <Box className="task-schedule-popover__options task-status-popover__options" role="group" aria-label="Task status filters">
            {["Pending", "In Progress", "Completed"].map((option) => (
              <label className="task-schedule-option" key={option}>
                <Checkbox
                  checked={statusDraft.includes(option)}
                  onChange={(event) => setStatusDraft((current) => event.target.checked
                    ? [...current, option]
                    : current.filter((value) => value !== option))}
                  icon={<span className="task-schedule-checkbox" />}
                  checkedIcon={<span className="task-schedule-checkbox task-schedule-checkbox--checked">✓</span>}
                  inputProps={{ "aria-label": option }}
                />
                <span>{option}</span>
              </label>
            ))}
          </Box>
          <Box className="task-schedule-popover__actions task-status-popover__actions">
            <button type="button" className="task-schedule-clear" onClick={() => setStatusDraft([])}>Clear All</button>
            <button type="button" className="task-schedule-apply" onClick={() => {
              setStatusFilter(statusDraft);
              setStatusAnchor(null);
            }}>Apply</button>
          </Box>
        </Popover>
        <Popover
          open={Boolean(categoryAnchor)}
          anchorEl={categoryAnchor}
          onClose={() => setCategoryAnchor(null)}
          anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
          transformOrigin={{ vertical: "top", horizontal: "left" }}
          slotProps={{ paper: { className: "task-schedule-popover task-category-popover" } }}
        >
          <Box className="task-schedule-popover__options task-category-popover__options" role="group" aria-label="Task category filters">
            {categoryOptions.map((option) => (
              <label className="task-schedule-option" key={option}>
                <Checkbox
                  checked={categoryDraft.includes(option)}
                  onChange={(event) => setCategoryDraft((current) => event.target.checked
                    ? [...current, option]
                    : current.filter((value) => value !== option))}
                  icon={<span className="task-schedule-checkbox" />}
                  checkedIcon={<span className="task-schedule-checkbox task-schedule-checkbox--checked">✓</span>}
                  inputProps={{ "aria-label": option }}
                />
                <span>{option}</span>
              </label>
            ))}
          </Box>
          <Box className="task-schedule-popover__actions task-category-popover__actions">
            <button type="button" className="task-schedule-clear" onClick={() => setCategoryDraft([])}>Clear All</button>
            <button type="button" className="task-schedule-apply" onClick={() => {
              setCategoryFilter(categoryDraft);
              setCategoryAnchor(null);
            }}>Apply</button>
          </Box>
        </Popover>
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.4 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 700, color: "#111827", mb: 0.3 }}>
          {tasksLoading ? "Loading tasks…" : `${visibleTasks.length} ${visibleTasks.length === 1 ? "Task" : "Tasks"}`}
        </Typography>

        {!tasksLoading && visibleTasks.length === 0 ? (
          <Typography sx={{ py: 3, color: "#6b7280", textAlign: "center" }}>{tasks.length ? "No tasks match the selected filters." : "No tasks have been created for this project yet."}</Typography>
        ) : (
          <ListItemCardList sections={[{ name: "", items: visibleTasks.map(toTaskCard) }]} />
        )}
      </Box>

      <TaskFilterPanel
        open={Boolean(filterPanelGroup)}
        initialGroup={filterPanelGroup}
        groups={taskFilterGroups}
        filters={appliedTaskFilters}
        onClose={() => setFilterPanelGroup(null)}
        onApply={applyTaskFilters}
      />

      <BottomActionBar aria-label="Task actions" floatingOnPhone>
        <Button variant="contained" size="compact" startIcon={<AddOutlinedIcon />} onClick={() => setShowCreateTask(true)}>Add Task</Button>
      </BottomActionBar>
    </Box>
  );

  const handleInventoryChange = (event) => {
    setInventoryForm((previous) => ({
      ...previous,
      [event.target.name]: event.target.value,
    }));
  };

  const handleAddInventory = async () => {
    if (inventorySaving) return;
    const quantity = Number(inventoryForm.quantity);
    const unitPrice = Number(inventoryForm.pricePerUnit);
    if (!inventoryForm.name.trim() || !inventoryForm.unit.trim() || !(quantity > 0)
      || inventoryForm.pricePerUnit === "" || !(unitPrice >= 0)) {
      toast.error("Enter the material name, unit, a quantity above zero and a unit price.");
      return;
    }
    setInventorySaving(true);
    try {
      await addProjectStockByName({ projectId: id, ...inventoryForm, quantity, unitPrice });
      toast.success("Inventory added");
      setOpenInventoryModal(false);
      setInventoryForm({
        name: "",
        unit: "",
        supplierName: "",
        companyName: "",
        quantity: "",
        pricePerUnit: "",
        purchaseDate: new Date().toISOString().split("T")[0],
      });
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || "Failed to add inventory");
    } finally {
      setInventorySaving(false);
    }
  };


  const searchSiteMembers = async (searchValue) => {
    setMemberSearch(searchValue);
    if (!searchValue.trim()) {
      setSiteMembers([]);
      return;
    }

    setMemberSearchLoading(true);
    try {
      const response = await axiosInstance.get("/site-members", {
        params: { search: searchValue.trim() },
      });
      const members = Array.isArray(response.data?.members)
        ? response.data.members
        : [];
      setSiteMembers(members.filter((member) => member.role === "Site Engineer"));
    } catch (error) {
      console.error("Search site members error:", error);
      toast.error(error.response?.data?.message || "Unable to search site members.");
      setSiteMembers([]);
    } finally {
      setMemberSearchLoading(false);
    }
  };

  const inviteSiteMember = async (event) => {
    event.preventDefault();

    const name = inviteName.trim();
    const email = inviteEmail.trim().toLowerCase();

    if (!name || !email || !inviteRole) {
      toast.error("Name, email, and role are required.");
      return;
    }

    setSendingInvite(true);
    try {
      await axiosInstance.post("/site-members/invite", {
        name,
        email,
        role: inviteRole,
      });

      toast.success("Invitation sent. The member can be assigned after activating their account.");
      setOpenInviteDialog(false);
      setInviteName("");
      setInviteEmail("");
      setInviteRole("Site Engineer");
      setMemberSearch("");
      setSiteMembers([]);
    } catch (error) {
      console.error("Invite site member error:", error);
      toast.error(error.response?.data?.message || "Unable to send invitation.");
    } finally {
      setSendingInvite(false);
    }
  };

  const assignSiteEngineer = async (member) => {
    if (!member?._id) return;

    if (assignedSiteEngineerIds.has(member._id)) {
      toast.info("This Site Engineer is already assigned to the project.");
      return;
    }

    setAssigningMemberId(member._id);

    try {
      await axiosInstance.post(`/site-members/projects/${id}/assign`, {
        userId: member._id,
      });
      setProject((previous) => ({
        ...previous,
        siteEngineers: [...getAssignedSiteEngineers(previous), member],
      }));
      await fetchProject();
      setSiteMembers([]);
      setMemberSearch("");
      toast.success("Site Engineer assigned successfully.");
    } catch (error) {
      console.error("Assign Site Engineer error:", error);
      toast.error(error.response?.data?.message || "Could not assign Site Engineer.");
    } finally {
      setAssigningMemberId("");
    }
  };

  const fetchProject = useCallback(async () => {
    try {
      const res = await axiosInstance.get(`/projects/${id}`);
      console.log(res);

      if (res.status === 200) {
        setProject(res.data.project);
        setLoading(false);
      }
    } catch (err) {
      console.error(err);
      toast.error("Error fetching project");
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchProject();

    const authenticatedSocket = createAuthenticatedSocket();
    socketRef.current = authenticatedSocket;
    setSocket(authenticatedSocket);
    if (!authenticatedSocket) return undefined;

    // Join the authenticated project room used by project updates and chat.
    const leaveProjectRoom = joinProjectRoom(authenticatedSocket, id, { isChat: true });
    const handleNewReport = (data) => {
      setProject((prevData) => {
        if (!prevData) return prevData;
        const reports = Array.isArray(prevData.reports) ? prevData.reports : [];
        if (reports.some((report) => report._id === data.newReport._id)) {
          return prevData;
        }
        return {
          ...prevData,
          reports: [
            ...reports,
            {
              ...data.newReport,
              siteEngineerId: {
                ...data.newReport.siteEngineerId,
                name: data.siteEngName
              }
            }
          ]
        };
      });
      toast.info(`New report received: ${data.projectTitle}`, {
        onClick: () => {
          if (data.newReport?._id) {
            navigate(isSiteEngineer
              ? `/site-engineer/projects/${id}/report`
              : `/founder/view-report/${data.newReport._id}`);
          }
        }
      });
    };
    const handleMiscNew = (data) => {
      toast.info(`New misc expense added: ${data.itemName}`);
      fetchProject();
    };
    const handleReportReviewed = (data) => {
      setProject((previous) => ({
        ...previous,
        reports: (previous?.reports || []).map((report) =>
          report._id?.toString() === data.reportId?.toString()
            ? {
                ...report,
                contractorStatus: data.contractorStatus,
                contractorComment: data.contractorComment,
              }
            : report,
        ),
      }));
      toast.info("Report has Been Reviewed");
    };
    const handleProjectCompleted = () => {
      toast.info("Project has been completed");
      setProject((previous) => ({ ...previous, status: "Completed" }));
      if (isSiteEngineer) navigate(projectListPath);
    };
    const handleProjectDeleted = () => {
      toast.info("Project has been deleted");
      navigate(projectListPath);
    };
    const handleTitleUpdated = (data) => {
      setProject((previous) => ({ ...previous, title: data.title }));
      toast.info("Title Updated");
    };
    const handleMiscUpdated = (data) => {
      toast.info(`Expense ${data.itemName} was ${data.status}`);
    };

    authenticatedSocket.on("report:new", handleNewReport);
    authenticatedSocket.on("misc:new", handleMiscNew);
    authenticatedSocket.on("report:reviewed", handleReportReviewed);
    authenticatedSocket.on("project:completed", handleProjectCompleted);
    authenticatedSocket.on("project:deleted", handleProjectDeleted);
    authenticatedSocket.on("project:titleUpdated", handleTitleUpdated);
    authenticatedSocket.on("misc:updated", handleMiscUpdated);

    return () => {
      leaveProjectRoom();
      authenticatedSocket.off("report:new", handleNewReport);
      authenticatedSocket.off("misc:new", handleMiscNew);
      authenticatedSocket.off("report:reviewed", handleReportReviewed);
      authenticatedSocket.off("project:completed", handleProjectCompleted);
      authenticatedSocket.off("project:deleted", handleProjectDeleted);
      authenticatedSocket.off("project:titleUpdated", handleTitleUpdated);
      authenticatedSocket.off("misc:updated", handleMiscUpdated);
      authenticatedSocket.disconnect();
      socketRef.current = null;
    };
  }, [id, isSiteEngineer, navigate, projectListPath, fetchProject]);

  console.log(project)

  if (loading) return <PageLoader />;

  // Safe checks for when project is not loaded due to error
  if (!project) {
    return (
      <Box sx={{ minHeight: "100vh", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <Box className="container py-5">
          <Typography variant="h6" color="error">
            {t("project.unable_load")}
          </Typography>
        </Box>
      </Box>
    );
  }

  return (
    <Box
      className="project-overview-page"
      sx={{
        // Fill AppLayout's scroll area; the bottom nav and bottom action bar take space from the viewport.
        height: "100%",
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        backgroundColor: "#f9fafb",
      }}
    >

      <Box className="project-overview-main">
        <Box className="project-overview-rail-wrap">
          <Box ref={railRef} className="project-overview-rail" aria-label="Project action navigation">
            {actionTabs.map(({ label, icon: Icon }) => (
              <Box
                key={label}
                component="button"
                type="button"
                className={`project-overview-rail-item${activeTab === label ? " active" : ""}`}
                onClick={() => handleTabChange(label)}
              >
                {Icon && <Icon className="project-overview-rail-icon" />}
                <span>{label}</span>
              </Box>
            ))}
            {chatInNavbar ? createPortal(
              <ChatModal
                projectId={id}
                participants={[project?.contractor, ...getAssignedSiteEngineers(project)].filter(Boolean)}
                socket={socket}
                iconOnly
                autoOpen={linkedChat}
                onAutoOpened={clearLinkedChat}
              />,
              navbarActionsSlot
            ) : <ChatModal
              projectId={id}
              participants={[project?.contractor, ...getAssignedSiteEngineers(project)].filter(Boolean)}
              autoOpen={linkedChat}
              onAutoOpened={clearLinkedChat}
              showIcon
              socket={socket}
              buttonClassName="project-overview-rail-chat"
              buttonStyle={{
                width: "auto",
                minWidth: 0,
                height: 30,
                padding: "0 18px",
              }}
              buttonSx={{
                borderRadius: "5px",
                background: "linear-gradient(180deg, #ff9d2b 0%, #f97316 100%)",
                color: "#fff",
                boxShadow: "0 8px 18px rgba(249, 115, 22, 0.25)",
                fontSize: "0.8rem",
                fontWeight: 700,
                textTransform: "none",
                "&:hover": {
                  background: "linear-gradient(180deg, #ff9d2b 0%, #f97316 100%)",
                  boxShadow: "0 8px 18px rgba(249, 115, 22, 0.25)",
                },
              }}
            />}
          </Box>
        </Box>

        <Box className="project-overview-content">
        {activeTab === "Overview" && (
          <>
            <ProjectOverviewMobile
              project={project}
              projectId={id}
              homePath={isSiteEngineer ? "/site-engineer/home" : "/founder/home"}
              onOpenTab={handleTabChange}
              onOpenReport={isSiteEngineer ? undefined : (reportId) => navigate(`/founder/view-report/${reportId}`)}
              onEdit={isSiteEngineer ? undefined : () => setOpenEditModal(true)}
              membersCard={isPhone && !isSiteEngineer && project.status !== "Completed" && (
                <ManageSiteMembersMobile
                  projectId={id}
                  engineers={assignedSiteEngineers}
                  assignedIds={assignedSiteEngineerIds}
                  onAssigned={(member) => {
                    setProject((previous) => ({
                      ...previous,
                      siteEngineers: [...getAssignedSiteEngineers(previous), member],
                    }));
                    fetchProject();
                  }}
                  onMembersChanged={fetchProject}
                  onInvite={() => setOpenInviteDialog(true)}
                />
              )}
            />

            {/* MANAGE SITE MEMBERS */}
            {!isPhone && !isSiteEngineer && project.status !== "Completed" && <Box
              sx={{
                backgroundColor: "#fff",
                borderRadius: "16px",
                p: { xs: 2.5, md: 3 },
                mb: 4,
                boxShadow: "0 12px 30px rgba(0,0,0,0.06)",
              }}
            >
              <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
                Manage Site Members
              </Typography>
              <Typography variant="body2" sx={{ color: "#667085", mb: 2 }}>
                Search for an active Site Engineer in your organization and assign them to this project. New members must activate their account before they can be assigned.
              </Typography>

              <Box sx={{ display: "flex", flexDirection: { xs: "column", sm: "row" }, gap: 1.5, mb: 2 }}>
                <TextField
                  fullWidth
                  size="small"
                  label="Search Site Engineers"
                  placeholder="Enter name or email"
                  value={memberSearch}
                  onChange={(event) => searchSiteMembers(event.target.value)}
                  inputProps={{ maxLength: 100 }}
                />
                <Button
                  variant="outlined"
                  className="project-members-invite"
                  onClick={() => setOpenInviteDialog(true)}
                >
                  + Invite New Member
                </Button>
              </Box>

              {memberSearchLoading && <CircularProgress size={24} sx={{ mb: 1 }} />}

              {memberSearch.trim() && !memberSearchLoading && (
                <Box sx={{ mt: 1.5, display: "grid", gap: 1 }}>
                  {siteMembers.length > 0 ? siteMembers.map((member) => (
                    <Box
                      key={member._id}
                      sx={{
                        border: "1px solid #e5e7eb",
                        borderRadius: 2,
                        p: 1.5,
                        display: "flex",
                        flexDirection: { xs: "column", sm: "row" },
                        alignItems: { sm: "center" },
                        justifyContent: "space-between",
                        gap: 1.5,
                      }}
                    >
                      <Box>
                        <Typography sx={{ fontWeight: 600 }}>{member.name}</Typography>
                        <Typography variant="body2" color="text.secondary">{member.email}</Typography>
                        <Typography variant="caption" color="text.secondary">{member.role}</Typography>
                      </Box>
                      {!assignedSiteEngineerIds.has(member._id) && (
                        <Button
                          variant="contained"
                          disabled={Boolean(assigningMemberId)}
                          onClick={() => assignSiteEngineer(member)}
                        >
                          {assigningMemberId === member._id ? "Assigning..." : "Assign"}
                        </Button>
                      )}
                    </Box>
                  )) : (
                    <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
                      No active Site Engineers found for this search.
                    </Typography>
                  )}
                </Box>
              )}

              <Box sx={{ mt: 2, p: 1.5, borderRadius: 2, backgroundColor: "#f8fafc" }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  Currently assigned site engineers
                </Typography>
                {assignedSiteEngineers.length > 0 ? (
                  <Box component="ul" sx={{ mt: 0.75, mb: 0, pl: 2.5 }}>
                    {assignedSiteEngineers.map((engineer, index) => (
                      <li key={typeof engineer === "object" ? engineer?._id || index : engineer} className="project-members__engineer">
                        <Typography component="span" variant="body2" sx={{ fontWeight: 500 }}>
                          {typeof engineer === "object" ? engineer?.name || "Site Engineer" : "Site Engineer"}
                        </Typography>
                        {typeof engineer === "object" && engineer?.email && (
                          <>
                            {" — "}
                            <Typography
                              component="a"
                              variant="body2"
                              href={`mailto:${engineer.email}`}
                              sx={{ color: "text.secondary", overflowWrap: "anywhere", textDecoration: "none", "&:hover": { textDecoration: "underline" } }}
                            >
                              {engineer.email}
                            </Typography>
                          </>
                        )}
                        {typeof engineer === "object" && (
                          <SiteEngineerMembershipActions projectId={id} engineer={engineer} onChanged={fetchProject} />
                        )}
                      </li>
                    ))}
                  </Box>
                ) : (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    No site engineers assigned yet.
                  </Typography>
                )}
              </Box>
            </Box>}


          </>
        )}

        {/* REPORTS SECTION */}

        {activeTab === "Task" ? (
          showCreateTask ? (
            <CreateTaskForm
              projectId={id}
              siteEngineers={assignedSiteEngineers}
              categories={taskCategories}
              units={taskUnits}
              onUnitsChange={setTaskUnits}
              onManageCategories={() => setTaskCategoriesManagerOpen(true)}
              loading={taskMetaLoading}
              allowAssignment={!isSiteEngineer}
              onAddMembers={isSiteEngineer ? undefined : () => setOpenInviteDialog(true)}
              onBack={() => setShowCreateTask(false)}
              onDone={async ({ attachments, galleryAssetIds, ...taskData }) => {
                const createdTask = await createTask({ ...taskData, projectId: id });
                if (attachments.length) {
                  try {
                    await uploadTaskAttachments(createdTask._id, attachments);
                  } catch (error) {
                    toast.error(error.response?.data?.message || "Task created, but photo upload failed.");
                  }
                }
                if (galleryAssetIds.length) {
                  try {
                    await uploadTaskGalleryAttachments(createdTask._id, galleryAssetIds);
                  } catch (error) {
                    toast.error(error.response?.data?.message || "Task created, but gallery photo upload failed.");
                  }
                }
                setTasks(await getTasks(id));
                toast.success("Task created successfully.");
                setShowCreateTask(false);
              }}
            />
          ) : taskDetailsLoading ? (
            <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}><CircularProgress /></Box>
          ) : selectedTask ? (
            <TaskProgressDetails
              task={selectedTask}
              startInProgressUpdate={openTaskInUpdate}
              assignees={getAssignedSiteEngineers(project)}
              categories={taskCategories}
              units={taskUnits}
              canDelete={!isSiteEngineer}
              canRequestDelete={isSiteEngineer && (selectedTask.assignees || []).some((person) => String(person?._id || person) === String(currentUserId))}
              canReviewDeletion={!isSiteEngineer}
              canRemoveAssignees={!isSiteEngineer}
              onAddMembers={isSiteEngineer ? undefined : () => setOpenInviteDialog(true)}
              canEdit={!isSiteEngineer || (selectedTask.assignees || []).some((person) => String(person?._id || person) === String(currentUserId))}
              socket={socket}
              onBack={() => setSelectedTask(null)}
              onTaskUpdated={async (changes) => {
                const hasTaskIdentity = String(changes?._id || changes?.id || "") === String(selectedTask._id);
                const isFullTaskSnapshot = hasTaskIdentity && Boolean(changes.title) && Boolean(changes.projectId);
                const isProgressSnapshot = hasTaskIdentity && changes.progressQuantity !== undefined && changes.totalQuantity !== undefined && !changes.title;
                if (changes && Object.keys(changes).length && !isFullTaskSnapshot && !isProgressSnapshot) await updateTask(selectedTask._id, changes);
                const refreshedTask = isFullTaskSnapshot ? changes : await getTask(selectedTask._id);
                setSelectedTask(refreshedTask);
                // Keep list-only fields (open issue count, issue tags) the detail endpoint doesn't send.
                setTasks((current) => current.map((task) => task._id === refreshedTask._id ? { ...task, ...refreshedTask } : task));
              }}
              onDeleteTask={async () => {
                await deleteTask(selectedTask._id);
                setTasks((current) => current.filter((task) => task._id !== selectedTask._id));
                setSelectedTask(null);
                toast.success("Task deleted successfully.");
              }}
              onTaskDeleted={() => {
                setTasks((current) => current.filter((task) => task._id !== selectedTask._id));
                setSelectedTask(null);
              }}
            />
          ) : renderTasksSection()
        // Report tab falls through to the coming-soon section for now.
        // ) : activeTab === "Report" ? (
        //   <Box className="project-reports-panel">
        //     <Reports
        //       projectId={id}
        //       projectTitle={project.title}
        //       onClose={() => handleTabChange("Overview")}
        //     />
        //   </Box>
        ) : activeTab === "Material" ? (
          <MaterialPage
            embedded
            projectId={id}
            projectName={project?.title}
            socket={socket}
            linkedMaterialId={linkedMaterial?.materialId || ""}
            linkedLocationId={linkedMaterial?.locationId || ""}
            linkedOpenActions={Boolean(linkedMaterial?.openActions)}
            onLinkedMaterialHandled={clearLinkedMaterial}
          />
        ) : activeTab !== "Overview" ? (
          <ComingSoon />
        ) : null}
        </Box>

      </Box>

      {!isSiteEngineer && <WageModal
        open={openWageModal}
        onClose={() => setOpenWageModal(false)}
        projectId={id}
      />}

      {!isSiteEngineer ? <MiscExpenseModal
        open={openMiscModal}
        onClose={() => setOpenMiscModal(false)}
        project={project}
        refreshProject={fetchProject}
      /> : (
        <AddMiscExpenseModal
          open={openMiscModal}
          onClose={() => setOpenMiscModal(false)}
          projectId={id}
          onSuccess={fetchProject}
        />
      )}

      {isSiteEngineer && (
        <Dialog
          open={openInventoryModal}
          onClose={() => setOpenInventoryModal(false)}
          fullWidth
          maxWidth="sm"
        >
          <DialogTitle>Add Inventory</DialogTitle>
          <DialogContent>
            <TextField fullWidth margin="normal" label="Material Name" name="name" value={inventoryForm.name} onChange={handleInventoryChange} />
            <TextField fullWidth margin="normal" label="Unit" name="unit" value={inventoryForm.unit} onChange={handleInventoryChange} />
            <TextField fullWidth margin="normal" label="Supplier Name" name="supplierName" value={inventoryForm.supplierName} onChange={handleInventoryChange} />
            <TextField fullWidth margin="normal" label="Company Name" name="companyName" value={inventoryForm.companyName} onChange={handleInventoryChange} />
            <TextField fullWidth margin="normal" type="number" label="Quantity" name="quantity" value={inventoryForm.quantity} onChange={handleInventoryChange} />
            <TextField fullWidth margin="normal" type="number" label="Price Per Unit" name="pricePerUnit" value={inventoryForm.pricePerUnit} onChange={handleInventoryChange} />
            <TextField fullWidth margin="normal" type="date" label="Purchase Date" name="purchaseDate" value={inventoryForm.purchaseDate} onChange={handleInventoryChange} InputLabelProps={{ shrink: true }} />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpenInventoryModal(false)}>Cancel</Button>
            <Button variant="contained" onClick={handleAddInventory} disabled={inventorySaving} state={inventorySaving ? "running" : undefined}>Add</Button>
          </DialogActions>
        </Dialog>
      )}

      {!isSiteEngineer && <Dialog
        open={openInviteDialog}
        onClose={() => {
          if (!sendingInvite) setOpenInviteDialog(false);
        }}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>Invite New Site Member</DialogTitle>
        <Box component="form" onSubmit={inviteSiteMember}>
          <DialogContent>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              An activation email will be sent. This member will become selectable for project assignment after activating their account.
            </Typography>
            <TextField
              fullWidth
              required
              margin="normal"
              label="Full name"
              value={inviteName}
              onChange={(event) => setInviteName(event.target.value)}
              inputProps={{ maxLength: 100 }}
            />
            <TextField
              fullWidth
              required
              margin="normal"
              type="email"
              label="Email address"
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
              inputProps={{ maxLength: 254 }}
            />
            <TextField
              fullWidth
              required
              select
              margin="normal"
              label="Role"
              value={inviteRole}
              onChange={(event) => setInviteRole(event.target.value)}
            >
              <MenuItem value="Site Engineer">Site Engineer</MenuItem>
              <MenuItem value="Site Supervisor">Site Supervisor</MenuItem>
            </TextField>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button
              onClick={() => setOpenInviteDialog(false)}
              disabled={sendingInvite}
            >
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={sendingInvite}>
              {sendingInvite ? "Sending..." : "Send Invitation"}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>}

      {!isSiteEngineer && openEditModal && <EditProjectDialog
        project={project}
        projectId={id}
        onClose={() => setOpenEditModal(false)}
        onSaved={(changes) => setProject((previous) => ({ ...previous, ...changes }))}
      />}

      <TaskCategoriesManager
        open={taskCategoriesManagerOpen}
        onClose={() => setTaskCategoriesManagerOpen(false)}
        onCategoriesChange={setTaskCategories}
      />

    </Box>
  );

}
