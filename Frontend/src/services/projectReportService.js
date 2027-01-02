import axiosInstance from "../utils/axiosInstance";

const projectPath = (projectId) => `/project-reports/projects/${encodeURIComponent(projectId)}`;

// Builds and saves a report. `photos` are File objects added on the form.
export const createProjectReport = async (projectId, { parts, photos = [], ...fields }) => {
  const formData = new FormData();
  Object.entries(fields).forEach(([key, value]) => formData.append(key, value));
  formData.append("parts", parts.join(","));
  photos.forEach((photo) => formData.append("photos", photo));
  const { data } = await axiosInstance.post(projectPath(projectId), formData);
  return data.report;
};

// { reports: [{ _id, type, from, to, parts, createdBy, createdAt }], pagination }, newest first.
export const fetchProjectReports = async (projectId, { page = 1, limit } = {}) => {
  const { data } = await axiosInstance.get(projectPath(projectId), { params: { page, limit } });
  return data;
};

// The organization's logo as a PNG data URL, or null when none was uploaded.
export const fetchReportLogo = async () => {
  const { data } = await axiosInstance.get("/project-reports/organization-logo");
  return data.logo;
};

// The saved report with its content. Photo links expire after 15 minutes.
export const fetchProjectReport = async (reportId) => {
  const { data } = await axiosInstance.get(`/project-reports/${encodeURIComponent(reportId)}`);
  return data.report;
};
