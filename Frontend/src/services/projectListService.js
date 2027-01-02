import axiosInstance from "../utils/axiosInstance";

// The backend returns at most 20 projects per page.
const FOUNDER_PAGE_SIZE = 20;

// Window event fired after a project is added, renamed, deleted or assigned, so the sidebar list stays current.
export const PROJECTS_CHANGED_EVENT = "projects:changed";

export const notifyProjectsChanged = () => window.dispatchEvent(new Event(PROJECTS_CHANGED_EVENT));

// Every project the signed-in user can open. The backend scopes both lists to that user.
export const fetchProjectList = async (isSiteEngineer) => {
  if (isSiteEngineer) {
    const { data } = await axiosInstance.get("/projects/my-projects");
    return data.projects || [];
  }
  const projects = [];
  for (let page = 1; ; page += 1) {
    const { data } = await axiosInstance.get("/projects", { params: { page, limit: FOUNDER_PAGE_SIZE, status: "all" } });
    const pageProjects = data.projects || [];
    projects.push(...pageProjects);
    if (!pageProjects.length || projects.length >= (Number(data.total) || 0)) return projects;
  }
};
