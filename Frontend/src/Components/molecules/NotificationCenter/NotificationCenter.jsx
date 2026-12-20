import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Popover from "@mui/material/Popover";
import useMediaQuery from "@mui/material/useMediaQuery";
import NotificationsNoneOutlinedIcon from "@mui/icons-material/NotificationsNoneOutlined";
import Button from "../../atoms/Button/Button";
import Skeleton from "../../atoms/Skeleton/Skeleton";
import usePopup from "../../../contexts/usePopup";
import {
  INBOX_EVENT,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../../../services/notificationCenterService";
import "./NotificationCenter.css";

const TYPE_LABELS = {
  chat: "Chat",
  task_assigned: "Task",
  task_overdue: "Overdue task",
  project_created: "Project",
  project_assigned: "Project",
  inventory: "Material",
  dpr: "Daily report",
};

const typeLabel = (type = "") => {
  if (TYPE_LABELS[type]) return TYPE_LABELS[type];
  if (type.includes("issue")) return "Issue";
  if (type.startsWith("task")) return "Task";
  if (type.startsWith("project")) return "Project";
  if (/indent|grn|goods|receipt|purchase|stock|transfer|inventory|material/i.test(type)) return "Material";
  return "Update";
};

const relativeFormatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const STEPS = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

const timeAgo = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  if (Math.abs(seconds) < 60) return "Just now";
  const [unit, size] = STEPS.find(([, step]) => Math.abs(seconds) >= step);
  return relativeFormatter.format(Math.round(seconds / size), unit);
};

const badgeText = (count) => (count > 99 ? "99+" : String(count));

export default function NotificationCenter({ className = "" }) {
  const navigate = useNavigate();
  const { showPopup } = usePopup();
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const panelId = useId();
  const titleId = useId();
  const buttonRef = useRef(null);
  const requestRef = useRef(0);

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState("idle"); // idle | loading | ready | error
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);

  const loadFirstPage = useCallback(async ({ quiet = false } = {}) => {
    const requestId = ++requestRef.current;
    if (!quiet) setStatus("loading");
    try {
      const page = await fetchNotifications();
      if (requestId !== requestRef.current) return;
      setItems(page.notifications);
      setHasMore(page.hasMore);
      setUnreadCount(page.unreadCount);
      setLoadMoreFailed(false);
      setStatus("ready");
    } catch {
      if (requestId !== requestRef.current) return;
      // A quiet (badge-only) load keeps whatever is shown.
      if (!quiet) setStatus("error");
    }
  }, []);

  // Badge count on first render.
  useEffect(() => {
    loadFirstPage({ quiet: true });
  }, [loadFirstPage]);

  // Live entries from the app's socket (see NotificationHandler in App.jsx).
  useEffect(() => {
    const handleInbox = (event) => {
      const entry = event.detail;
      if (!entry?._id) return;
      setItems((current) => (current.some((item) => item._id === entry._id) ? current : [entry, ...current]));
      if (!entry.readAt) setUnreadCount((count) => count + 1);
    };
    window.addEventListener(INBOX_EVENT, handleInbox);
    return () => window.removeEventListener(INBOX_EVENT, handleInbox);
  }, []);

  const openPanel = () => {
    setOpen(true);
    // Refresh on every open; keep the current list visible while it loads.
    loadFirstPage({ quiet: status === "ready" });
  };

  const closePanel = () => setOpen(false);

  const loadMore = async () => {
    if (loadingMore || !hasMore || !items.length) return;
    setLoadingMore(true);
    setLoadMoreFailed(false);
    try {
      const page = await fetchNotifications({ before: items[items.length - 1].createdAt });
      setItems((current) => {
        const known = new Set(current.map((item) => item._id));
        return [...current, ...page.notifications.filter((item) => !known.has(item._id))];
      });
      setHasMore(page.hasMore);
      setUnreadCount(page.unreadCount);
    } catch {
      setLoadMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  };

  const openItem = (item) => {
    if (!item.readAt) {
      const readAt = new Date().toISOString();
      setItems((current) => current.map((entry) => (entry._id === item._id ? { ...entry, readAt } : entry)));
      setUnreadCount((count) => Math.max(0, count - 1));
      markNotificationRead(item._id)
        .then((data) => {
          if (typeof data?.unreadCount === "number") setUnreadCount(data.unreadCount);
        })
        .catch(() => {
          // Put it back as unread; opening the page still goes ahead.
          setItems((current) => current.map((entry) => (entry._id === item._id ? { ...entry, readAt: null } : entry)));
          setUnreadCount((count) => count + 1);
        });
    }
    setOpen(false);
    if (item.url && item.url.startsWith("/") && !item.url.startsWith("//")) navigate(item.url);
  };

  const markAllRead = async () => {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await markAllNotificationsRead();
      const readAt = new Date().toISOString();
      setItems((current) => current.map((entry) => (entry.readAt ? entry : { ...entry, readAt })));
      setUnreadCount(0);
    } catch {
      showPopup({
        variant: "error",
        title: "Couldn't mark as read",
        message: "Please try again.",
      });
    } finally {
      setMarkingAll(false);
    }
  };

  const buttonLabel = unreadCount
    ? `Notifications, ${unreadCount} unread`
    : "Notifications";

  const renderBody = () => {
    if ((status === "loading" || status === "idle") && !items.length) {
      return (
        <ul className="notification-center__list" aria-busy="true" aria-label="Loading notifications">
          {[0, 1, 2, 3].map((key) => (
            <li key={key} className="notification-center__skeleton">
              <Skeleton width="55%" />
              <Skeleton width="90%" />
              <Skeleton width="30%" />
            </li>
          ))}
        </ul>
      );
    }

    if (status === "error" && !items.length) {
      return (
        <div className="notification-center__state" role="alert">
          <p className="notification-center__state-text">Couldn't load notifications.</p>
          <Button variant="outlined" size="compact" onClick={() => loadFirstPage()}>
            Try again
          </Button>
        </div>
      );
    }

    if (!items.length) {
      return (
        <div className="notification-center__state">
          <p className="notification-center__state-title">You're all caught up</p>
          <p className="notification-center__state-text">
            New messages, tasks, projects and other updates will show up here.
          </p>
        </div>
      );
    }

    return (
      <>
        <ul className="notification-center__list">
          {items.map((item) => {
            const unread = !item.readAt;
            return (
              <li key={item._id}>
                <button
                  type="button"
                  className={`notification-center__item${unread ? " notification-center__item--unread" : ""}`}
                  onClick={() => openItem(item)}
                >
                  <span
                    className={`notification-center__dot${unread ? "" : " notification-center__dot--read"}`}
                    aria-hidden="true"
                  />
                  <span className="notification-center__copy">
                    <span className="notification-center__item-title">
                      {unread && <span className="notification-center__sr-only">Unread: </span>}
                      {item.title}
                    </span>
                    {item.body && <span className="notification-center__item-body">{item.body}</span>}
                    <span className="notification-center__meta">
                      {typeLabel(item.type)} · <time dateTime={item.createdAt}>{timeAgo(item.createdAt)}</time>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {(hasMore || loadMoreFailed) && (
          <div className="notification-center__more">
            {loadMoreFailed && (
              <p className="notification-center__state-text" role="alert">Couldn't load older notifications.</p>
            )}
            <Button
              variant="outlined"
              size="compact"
              onClick={loadMore}
              disabled={loadingMore}
              state={loadingMore ? "running" : undefined}
            >
              {loadMoreFailed ? "Try again" : "Load older"}
            </Button>
          </div>
        )}
      </>
    );
  };

  return (
    <>
      <span className={`notification-center__trigger ${className}`.trim()}>
        <Button
          iconOnly
          border={false}
          hover={false}
          aria-label={buttonLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          className="contractor-notification-button"
          onClick={(event) => {
            buttonRef.current = event.currentTarget;
            if (open) closePanel();
            else openPanel();
          }}
        >
          <NotificationsNoneOutlinedIcon />
        </Button>
        {unreadCount > 0 && (
          <span className="notification-center__badge" aria-hidden="true">
            {badgeText(unreadCount)}
          </span>
        )}
      </span>

      <Popover
        id={panelId}
        open={open}
        anchorEl={buttonRef.current}
        onClose={closePanel}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        transitionDuration={reduceMotion ? 0 : "auto"}
        slotProps={{
          paper: {
            className: "notification-center__panel",
            role: "dialog",
            "aria-labelledby": titleId,
          },
        }}
      >
        <div className="notification-center__header">
          <h2 id={titleId} className="notification-center__title">Notifications</h2>
          <Button
            variant="outlined"
            size="compact"
            border={false}
            className="notification-center__mark-all"
            onClick={markAllRead}
            disabled={markingAll || unreadCount === 0}
            state={markingAll ? "running" : undefined}
          >
            Mark all as read
          </Button>
        </div>
        <div className="notification-center__scroll">{renderBody()}</div>
      </Popover>
    </>
  );
}
