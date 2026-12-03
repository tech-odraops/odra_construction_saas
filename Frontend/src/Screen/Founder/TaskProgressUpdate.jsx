import { useRef, useState } from "react";
import { Box, Button, Slider, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import { popupToast as toast } from "../../utils/popupToast.js";
import { recordTaskProgress, uploadProgressAttachments } from "../../services/taskService";

export default function TaskProgressUpdate({ task, canEdit, onBack, onSaved }) {
  const taskId = task?._id || task?.id;
  const inputRef = useRef(null);
  const total = Number(task?.totalQuantity) || 0;
  const current = Number(task?.progressQuantity) || 0;
  const initial = total ? Math.min(100, Math.round(current / total * 100)) : 0;
  const [percent, setPercent] = useState(initial);
  const [complete, setComplete] = useState(false);
  const [noProgress, setNoProgress] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [details, setDetails] = useState({ material: "", skilledWorkers: "", unskilledWorkers: "", remarks: "" });
  const [expanded, setExpanded] = useState({});
  const [saving, setSaving] = useState(false);
  async function save(event) {
    event.preventDefault();
    const target = complete ? 100 : percent;
    const quantity = Math.max(0, total * target / 100 - current);
    if (!canEdit || noProgress || saving) return;
    if (quantity <= 0) { toast.info("Increase progress before saving an update."); return; }
    setSaving(true);
    try {
      const labour = [details.skilledWorkers && `Skilled workers: ${details.skilledWorkers}`, details.unskilledWorkers && `Unskilled workers: ${details.unskilledWorkers}`].filter(Boolean).join(", ");
      const description = [details.material && `Material Used: ${details.material}`, labour && `Labour worked: ${labour}`, details.remarks].filter(Boolean).join("\n");
      const result = await recordTaskProgress(taskId, { completedQuantity: quantity, description });
      if (photos.length) await uploadProgressAttachments(taskId, result.progress._id, photos);
      await onSaved?.();
      toast.success("Task progress updated.");
      onBack?.();
    } catch (error) { toast.error(error.response?.data?.message || "Could not save task progress."); }
    finally { setSaving(false); }
  }
  return <Box className="task-progress-page">
    <Box className="task-update-heading"><button type="button" className="task-progress-back" onClick={onBack} aria-label="Back to task"><ArrowBackRoundedIcon /></button><Typography component="h1">{task?.title || task?.name}</Typography></Box>
    <Box className="task-update-summary"><strong>TASK DETAILS</strong><span>{initial}/100 %<ExpandMoreRoundedIcon /></span></Box>
    <Box component="form" onSubmit={save} className="task-update-grid">
      <Box className="task-update-card">
        <Box className="task-update-mode"><button type="button" className={!noProgress ? "selected" : ""} onClick={() => setNoProgress(false)}>Update progress</button><button type="button" className={noProgress ? "selected" : ""} onClick={() => setNoProgress(true)}>No progress today</button></Box>
        <label className="task-update-label" htmlFor="task-progress-slider">Progress (%) <b>*</b></label>
        <Box className="task-update-slider"><Slider id="task-progress-slider" min={initial} max={100} value={complete ? 100 : percent} onChange={(_, value) => setPercent(value)} disabled={!canEdit || noProgress || complete} /><strong>{complete ? 100 : percent}%</strong></Box>
        <label className="task-update-check"><input type="checkbox" checked={complete} onChange={(event) => { setComplete(event.target.checked); if (event.target.checked) setPercent(100); }} disabled={!canEdit || noProgress} /><span><b>Mark as Complete</b><small>Sets task progress to 100%</small></span></label>
        <Typography className="task-update-label">Photo/Video (0/30)</Typography><input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(event) => setPhotos(Array.from(event.target.files || []).slice(0, 10))} /><button type="button" className="task-update-photo" onClick={() => inputRef.current?.click()} disabled={!canEdit || noProgress}><AddRoundedIcon /></button>{photos.length > 0 && <small>{photos.length} file(s) selected</small>}
      </Box>
      <Box className="task-update-card task-update-additional"><Typography component="h2">Add additional details (Optional)</Typography>{[["Material Used", "material"], ["Labour worked", "labour"], ["Remarks", "remarks"]].map(([label, key]) => <Box className="task-update-detail" key={key}>
        <button type="button" className="task-update-detail__toggle" aria-expanded={Boolean(expanded[key])} onClick={() => setExpanded((value) => ({ ...value, [key]: !value[key] }))}>{label}{expanded[key] ? <ExpandMoreRoundedIcon className="is-expanded" /> : <AddRoundedIcon className="task-update-detail__plus" />}</button>
        {expanded[key] && (key === "remarks" ? <textarea className="task-update-remarks" aria-label="Remarks" value={details.remarks} onChange={(event) => setDetails((value) => ({ ...value, remarks: event.target.value }))} /> : key === "labour" ? <Box className="task-update-labour-fields">
          <label>Skilled workers<input type="number" min="0" placeholder="Enter Count" value={details.skilledWorkers} onChange={(event) => setDetails((value) => ({ ...value, skilledWorkers: event.target.value }))} /></label>
          <label>Unskilled workers<input type="number" min="0" placeholder="Enter Count" value={details.unskilledWorkers} onChange={(event) => setDetails((value) => ({ ...value, unskilledWorkers: event.target.value }))} /></label>
        </Box> : <input className="task-update-material" aria-label="Material Used" value={details.material} onChange={(event) => setDetails((value) => ({ ...value, material: event.target.value }))} />)}
      </Box>)}</Box>
      <Box className="task-update-actions"><Button type="submit" variant="contained" disabled={!canEdit || saving || noProgress}>{saving ? "Saving..." : "Save Update"}</Button></Box>
    </Box>
  </Box>;
}
