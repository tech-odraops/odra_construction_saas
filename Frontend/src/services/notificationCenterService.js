import axiosInstance from "../utils/axiosInstance";

// Notification center (bell). The backend scopes every call to the signed-in user.
export const NOTIFICATION_PAGE_SIZE = 20;

// Window event that App's socket handler fires for each new entry ("inbox:new").
export const INBOX_EVENT = "notifications:inbox";

export const fetchNotifications = async ({ before } = {}) => {
  const params = { limit: NOTIFICATION_PAGE_SIZE };
  if (before) params.before = before;
  const { data } = await axiosInstance.get("/notification", { params });
  return {
    notifications: Array.isArray(data?.notifications) ? data.notifications : [],
    hasMore: Boolean(data?.hasMore),
    unreadCount: Number(data?.unreadCount) || 0,
  };
};

export const markNotificationRead = async (id) => {
  const { data } = await axiosInstance.patch(`/notification/${encodeURIComponent(id)}/read`);
  return data;
};

export const markAllNotificationsRead = async () => {
  const { data } = await axiosInstance.patch("/notification/read-all");
  return data;
};
