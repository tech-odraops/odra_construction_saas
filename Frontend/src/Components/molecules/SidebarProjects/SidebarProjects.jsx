import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Button from "../../atoms/Button/Button";
import RoundIconButton from "../../atoms/RoundIconButton/RoundIconButton";
import Skeleton from "../../atoms/Skeleton/Skeleton";
import Tooltip from "../../atoms/Tooltip/Tooltip";
import { fetchProjectList, PROJECTS_CHANGED_EVENT } from "../../../services/projectListService";
import "./SidebarProjects.css";

const SKELETON_WIDTHS = ["70%", "50%", "60%"];

// Project pages use both /project/:id and /projects/:id.
const PROJECT_ROUTE = /^\/(?:founder|site-engineer)\/projects?\/([^/]+)/;

// The sidebar's Projects item with a list of the user's projects under it.
// The list opens when the user enters Projects and closes when they leave.
export default function SidebarProjects({ item, isSiteEngineer = false }) {
  const { label, path } = item;
  const { pathname } = useLocation();
  const listId = useId();
  const currentId = pathname.match(PROJECT_ROUTE)?.[1];
  const inProjects = pathname === path || Boolean(currentId);
  const [open, setOpen] = useState(inProjects);
  const [projects, setProjects] = useState(null);
  const [failed, setFailed] = useState(false);
  const latestRequest = useRef(0);
  const currentRef = useRef(null);

  useEffect(() => { setOpen(inProjects); }, [inProjects]);

  const load = useCallback(async () => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    setFailed(false);
    try {
      const list = await fetchProjectList(isSiteEngineer);
      if (request === latestRequest.current) setProjects(list);
    } catch (error) {
      if (request !== latestRequest.current) return;
      console.error("Sidebar projects error:", error);
      setFailed(true);
    }
  }, [isSiteEngineer]);

  // Loads on open, and again whenever a project changes while the list is open.
  useEffect(() => {
    if (!open) return undefined;
    load();
    window.addEventListener(PROJECTS_CHANGED_EVENT, load);
    return () => {
      latestRequest.current += 1;
      window.removeEventListener(PROJECTS_CHANGED_EVENT, load);
    };
  }, [open, load]);

  // Keeps the open project visible when the list is long enough to scroll.
  useEffect(() => {
    if (open) currentRef.current?.scrollIntoView({ block: "nearest" });
  }, [open, currentId, projects]);

  // With a project open and listed, the highlight sits on that project instead of on "Projects".
  const highlighted = inProjects && !(open && projects?.some((project) => project._id === currentId));

  const renderList = () => {
    // A failed refresh keeps the list that is already there.
    if (projects?.length) {
      return (
        <ul className="sidebar-projects__list">
          {projects.map((project) => {
            const current = project._id === currentId;
            return (
              <li key={project._id} ref={current ? currentRef : undefined}>
                <Tooltip title={project.title} placement="right">
                  <Link
                    to={`${path}/${project._id}`}
                    className={`sidebar-projects__project${current ? " sidebar-projects__project--current" : ""}`}
                    aria-current={current ? "page" : undefined}
                  >
                    {project.title}
                  </Link>
                </Tooltip>
              </li>
            );
          })}
        </ul>
      );
    }
    if (failed) {
      return (
        <div className="sidebar-projects__message" role="alert">
          <span>Could not load projects.</span>
          <Button variant="outlined" size="small" onClick={load}>Retry</Button>
        </div>
      );
    }
    if (projects) return <p className="sidebar-projects__message">No projects yet.</p>;
    return (
      <div role="status" aria-label="Loading projects">
        {SKELETON_WIDTHS.map((width) => (
          <div key={width} className="sidebar-projects__loading"><Skeleton width={width} /></div>
        ))}
      </div>
    );
  };

  return (
    <div className="sidebar-projects">
      <div className={`sidebar-projects__header${inProjects ? " sidebar-projects__header--active" : ""}${highlighted ? " sidebar-projects__header--highlighted" : ""}`}>
        <Link
          to={path}
          className="sidebar-projects__link"
          aria-current={pathname === path ? "page" : undefined}
          onClick={() => setOpen(true)}
        >
          <item.Icon className="sidebar-projects__icon" aria-hidden="true" />
          <span>{label}</span>
        </Link>
        <RoundIconButton
          icon="collapse"
          className="sidebar-projects__toggle"
          aria-label={open ? "Hide project list" : "Show project list"}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((previous) => !previous)}
        />
      </div>
      {open && <div id={listId} className="sidebar-projects__panel">{renderList()}</div>}
    </div>
  );
}
