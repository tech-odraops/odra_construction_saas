import axiosInstance from "../utils/axiosInstance";

// Project "Dashboard Info" endpoints (see the Dashboard Info tag in Backend swagger).
// The backend checks the caller can see the project; `limit` caps list items (1-20, default 5).
const section = (path, key) => async (projectId, { limit = 5 } = {}) => {
  const { data } = await axiosInstance.get(`/projects/${encodeURIComponent(projectId)}/dashboard${path}`, { params: { limit } });
  return data[key];
};

export const getOverallCompletion = section("/overall-completion", "overallCompletion");
export const getTaskProgress = section("/task-progress", "taskProgress");
export const getStockAlerts = section("/stock-alerts", "stockAlerts");
export const getActiveIssues = section("/active-issues", "activeIssues");
