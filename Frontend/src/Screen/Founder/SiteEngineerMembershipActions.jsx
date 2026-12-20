import { useEffect, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Input from "../../Components/atoms/Input/Input";
import usePopup from "../../contexts/usePopup";
import axiosInstance from "../../utils/axiosInstance";
import "./SiteEngineerMembershipActions.css";

const PAGE_LIMIT = 20;

// Other ongoing projects of the organization, for "Move to project…".
const loadOtherProjects = async (projectId) => {
  const projects = [];
  let page = 1;
  let total = Infinity;
  while (projects.length < total) {
    const { data } = await axiosInstance.get("/projects", { params: { page, limit: PAGE_LIMIT, status: "Ongoing" } });
    const current = data?.projects || [];
    projects.push(...current);
    total = Number(data?.total) || projects.length;
    if (!current.length) break;
    page += 1;
  }
  return projects.filter((project) => String(project._id) !== String(projectId));
};

// Founder actions on one Site Engineer of a project: Remove from project and
// Move to project…. The server refuses when the Site Engineer has created
// anything in the project; that message is shown as it comes.
export default function SiteEngineerMembershipActions({ projectId, engineer, onChanged }) {
  const { showPopup } = usePopup();
  const [mode, setMode] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [targetProjectId, setTargetProjectId] = useState("");
  const name = engineer?.name || "this Site Engineer";

  useEffect(() => {
    if (mode !== "move") return undefined;
    let active = true;
    setProjectsLoading(true);
    setTargetProjectId("");
    loadOtherProjects(projectId)
      .then((list) => { if (active) setProjects(list); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message || "Projects could not be loaded."); })
      .finally(() => { if (active) setProjectsLoading(false); });
    return () => { active = false; };
  }, [mode, projectId]);

  const open = (nextMode) => {
    setError("");
    setMode(nextMode);
  };
  const close = () => { if (!saving) setMode(""); };

  const submit = async () => {
    if (saving) return;
    if (mode === "move" && !targetProjectId) {
      setError("Choose the project to move them to.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const { data } = mode === "move"
        ? await axiosInstance.post(`/site-members/projects/${projectId}/move`, { userId: engineer._id, targetProjectId })
        : await axiosInstance.post(`/site-members/projects/${projectId}/remove`, { userId: engineer._id });
      showPopup({
        variant: "success",
        title: mode === "move" ? "Site Engineer moved" : "Site Engineer removed",
        message: data?.message || `${name} was updated.`,
      });
      setMode("");
      onChanged?.(engineer);
    } catch (requestError) {
      // Keep the dialog open with the reason, for example what they created here.
      setError(requestError.response?.data?.message || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!engineer?._id) return null;

  return (
    <span className="engineer-actions">
      <Button variant="outlined" size="compact" aria-label={`Move ${name} to another project`} onClick={() => open("move")}>Move</Button>
      <Button variant="outlined" size="compact" aria-label={`Remove ${name} from this project`} onClick={() => open("remove")}>Remove</Button>

      <Dialog
        open={Boolean(mode)}
        onClose={close}
        size="xs"
        title={mode === "move" ? `Move ${name}` : `Remove ${name}?`}
        subtitle={mode === "move"
          ? "They leave this project and its tasks, and join the project you choose."
          : "They lose access to this project and are taken off its tasks."}
        closeLabel="Close"
        closeDisabled={saving}
        actions={<>
          <Button variant="outlined" disabled={saving} onClick={close}>Cancel</Button>
          <Button
            variant="contained"
            disabled={saving || (mode === "move" && (projectsLoading || !projects.length))}
            state={saving ? "running" : undefined}
            onClick={submit}
          >
            {mode === "move" ? "Move" : "Remove"}
          </Button>
        </>}
      >
        {mode === "move" && (
          <Input
            select
            size="free"
            required
            label="Move to project"
            value={targetProjectId}
            disabled={saving || projectsLoading || !projects.length}
            onChange={(event) => { setTargetProjectId(event.target.value); setError(""); }}
            validationMessage={projectsLoading ? "Loading projects…" : !projects.length ? "There is no other ongoing project." : undefined}
          >
            <option value="" disabled>{projectsLoading ? "Loading…" : "Choose a project"}</option>
            {projects.map((project) => <option key={project._id} value={project._id}>{project.title}</option>)}
          </Input>
        )}
        {error && <p className="engineer-actions__error" role="alert">{error}</p>}
      </Dialog>
    </span>
  );
}
