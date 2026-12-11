import { useRef, useState } from "react";
import { Alert, Box, Checkbox, FormControlLabel, Slider, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import { useTranslation } from "react-i18next";
import { popupToast as toast } from "../../utils/popupToast.js";
import { recordTaskProgress, uploadProgressAttachments } from "../../services/taskService";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import "./TaskProgressUpdate.css";

const MAX_PHOTOS = 10;
const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
const ACCEPTED_PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export default function TaskProgressUpdate({ task, canEdit, onBack, onSaved }) {
  const { t } = useTranslation();
  const taskId = task?._id || task?.id;
  const inputRef = useRef(null);
  const total = Number(task?.totalQuantity) || 0;
  const current = Number(task?.progressQuantity) || 0;
  const initial = total > 0 ? Math.min(100, (current / total) * 100) : 0;
  const [percent, setPercent] = useState(initial);
  const [complete, setComplete] = useState(false);
  const [noProgress, setNoProgress] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [details, setDetails] = useState({ material: "", skilledWorkers: "", unskilledWorkers: "", remarks: "" });
  const [expanded, setExpanded] = useState({});
  const [saving, setSaving] = useState(false);
  const hasValidTotal = Number.isFinite(total) && total > 0;

  function updateDetail(key, value) {
    setDetails((previous) => ({ ...previous, [key]: value }));
  }

  function choosePhotos(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    const acceptedFiles = files.filter((file) => {
      if (!ACCEPTED_PHOTO_TYPES.has(file.type)) {
        toast.error(t("taskProgress.photoTypeError"));
        return false;
      }
      if (file.size > MAX_PHOTO_SIZE) {
        toast.error(t("taskProgress.photoSizeError"));
        return false;
      }
      return true;
    });
    const remainingSlots = MAX_PHOTOS - photos.length;
    if (acceptedFiles.length > remainingSlots) toast.error(t("taskProgress.photoLimitError", { count: MAX_PHOTOS }));
    setPhotos((previous) => [...previous, ...acceptedFiles.slice(0, remainingSlots)]);
  }

  async function save(event) {
    event.preventDefault();
    if (!canEdit || saving) return;
    if (!hasValidTotal) {
      toast.error(t("taskProgress.totalRequired"));
      return;
    }

    const targetQuantity = complete ? total : (total * percent) / 100;
    const quantity = noProgress ? 0 : Math.min(total - current, Math.max(0, targetQuantity - current));
    if (!noProgress && quantity <= 0) {
      toast.info(t("taskProgress.increaseProgress"));
      return;
    }

    const skilledWorkers = details.skilledWorkers.trim();
    const unskilledWorkers = details.unskilledWorkers.trim();
    if ([skilledWorkers, unskilledWorkers].some((value) => value && (!/^\d+$/.test(value) || Number(value) < 0))) {
      toast.error(t("taskProgress.workerCountError"));
      return;
    }

    const labourDetails = [
      skilledWorkers && `${t("taskProgress.skilledWorkers")}: ${skilledWorkers}`,
      unskilledWorkers && `${t("taskProgress.unskilledWorkers")}: ${unskilledWorkers}`,
    ].filter(Boolean).join(", ");
    const description = [
      noProgress && t("taskProgress.noProgressToday"),
      details.material.trim() && `${t("taskProgress.materialUsed")}: ${details.material.trim()}`,
      labourDetails && `${t("taskProgress.labourWorked")}: ${labourDetails}`,
      details.remarks.trim(),
    ].filter(Boolean).join("\n");
    if (description.length > 2000) {
      toast.error(t("taskProgress.descriptionTooLong"));
      return;
    }

    setSaving(true);
    let result;
    try {
      result = await recordTaskProgress(taskId, { completedQuantity: quantity, description, noProgress });
    } catch (error) {
      toast.error(error.response?.data?.message || t("taskProgress.saveError"));
      setSaving(false);
      return;
    }

    let photoUploadFailed = false;
    if (photos.length) {
      try {
        await uploadProgressAttachments(taskId, result.progress._id, photos);
      } catch {
        photoUploadFailed = true;
      }
    }

    let refreshFailed = false;
    try {
      await onSaved?.(result.task);
    } catch {
      refreshFailed = true;
    }

    if (photoUploadFailed) toast.error(t("taskProgress.photoUploadPartialError"));
    if (refreshFailed) toast.info(t("taskProgress.refreshError"));
    if (!photoUploadFailed && !refreshFailed) {
      toast.success(t(noProgress ? "taskProgress.noProgressSaved" : "taskProgress.saved"));
    }
    setSaving(false);
    onBack?.();
  }

  return <Box className="task-progress-page">
    <Box className="task-update-heading">
      <Button
        className="task-progress-back"
        variant="primary"
        border={false}
        hover={false}
        aria-label={t("taskProgress.backToTask")}
        onClick={onBack}
        style={{ width: 22, minWidth: 22, height: 28, padding: 0, border: 0, borderRadius: 0, background: "transparent", color: "#667085" }}
      >
        <ArrowBackRoundedIcon />
      </Button>
      <Typography component="h1">{task?.title || task?.name}</Typography>
    </Box>
    <Box className="task-update-summary">
      <strong>{t("taskProgress.taskDetails")}</strong>
      <span>{initial.toFixed(0)} / 100 %<ExpandMoreRoundedIcon /></span>
    </Box>
    <Box component="form" onSubmit={save} className="task-update-grid">
      <Box className="task-update-card">
        {!hasValidTotal && <Alert severity="warning" role="status">{t("taskProgress.totalRequired")}</Alert>}
        <Box className="task-update-mode" role="group" aria-label={t("taskProgress.updateMode")}>
          <Button type="button" variant={noProgress ? "outlined" : "contained"} aria-pressed={!noProgress} onClick={() => setNoProgress(false)} disabled={!canEdit}>
            {t("taskProgress.updateProgress")}
          </Button>
          <Button type="button" variant={noProgress ? "contained" : "outlined"} aria-pressed={noProgress} onClick={() => { setNoProgress(true); setPhotos([]); }} disabled={!canEdit}>
            {t("taskProgress.noProgressMode")}
          </Button>
        </Box>
        <Typography component="label" className="task-update-label" htmlFor="task-progress-slider">{t("taskProgress.progressPercent")} <b>*</b></Typography>
        <Box className="task-update-slider">
          <Slider id="task-progress-slider" min={initial} max={100} step={0.1} value={complete ? 100 : percent} onChange={(_, value) => setPercent(value)} disabled={!canEdit || !hasValidTotal || complete || noProgress} aria-label={t("taskProgress.progressPercent")} />
          <strong>{complete ? 100 : Math.round(percent)}%</strong>
        </Box>
        <FormControlLabel
          className="task-update-check"
          control={<Checkbox
            checked={complete}
            onChange={(event) => {
              setComplete(event.target.checked);
              if (event.target.checked) setPercent(100);
            }}
            disabled={!canEdit || !hasValidTotal || noProgress}
            size="small"
            sx={{ color: "#ff572d", "&.Mui-checked": { color: "#ff572d" }, p: "2px 7px 2px 0" }}
          />}
          label={<><b>{t("taskProgress.markComplete")}</b><small>{t("taskProgress.markCompleteHelp")}</small></>}
        />

        <Typography className="task-update-label">{t("taskProgress.photos", { selected: photos.length, limit: MAX_PHOTOS })}</Typography>
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={!canEdit || noProgress} onChange={choosePhotos} aria-label={t("taskProgress.choosePhotos")} />
        <Button type="button" variant="outlined" className="task-update-photo" onClick={() => inputRef.current?.click()} disabled={!canEdit || noProgress || photos.length >= MAX_PHOTOS} aria-label={t("taskProgress.choosePhotos")}>
          <AddRoundedIcon />
        </Button>
        {photos.length > 0 && <Box component="ul" className="task-update-photo-list" aria-label={t("taskProgress.selectedPhotos")}>
          {photos.map((photo, index) => <li key={`${photo.name}-${photo.lastModified}-${index}`}>
            <span>{photo.name}</span>
            <Button type="button" variant="outlined" size="compact" aria-label={t("taskProgress.removePhoto", { name: photo.name })} onClick={() => setPhotos((currentPhotos) => currentPhotos.filter((_, photoIndex) => photoIndex !== index))}>
              <DeleteOutlineRoundedIcon />
            </Button>
          </li>)}
        </Box>}
      </Box>
      <Box className="task-update-card task-update-additional">
        <Typography component="h2">{t("taskProgress.optionalDetails")}</Typography>
        {[
          ["material", t("taskProgress.materialUsed")],
          ["labour", t("taskProgress.labourWorked")],
          ["remarks", t("taskProgress.remarks")],
        ].map(([key, label]) => <Box className="task-update-detail" key={key}>
          <Button type="button" variant="outlined" className="task-update-detail__toggle" aria-expanded={Boolean(expanded[key])} onClick={() => setExpanded((value) => ({ ...value, [key]: !value[key] }))}>
            {label}{expanded[key] ? <ExpandMoreRoundedIcon className="is-expanded" /> : <AddRoundedIcon className="task-update-detail__plus" />}
          </Button>
          {expanded[key] && (key === "remarks" ? (
            <Input className="task-update-remarks" type="textarea" label={t("taskProgress.remarks")} value={details.remarks} onChange={(event) => updateDetail("remarks", event.target.value)} rows={3} size="free" />
          ) : key === "labour" ? (
            <Box className="task-update-labour-fields">
              <Input type="number" min="0" step="1" label={t("taskProgress.skilledWorkers")} value={details.skilledWorkers} onChange={(event) => updateDetail("skilledWorkers", event.target.value)} size="free" />
              <Input type="number" min="0" step="1" label={t("taskProgress.unskilledWorkers")} value={details.unskilledWorkers} onChange={(event) => updateDetail("unskilledWorkers", event.target.value)} size="free" />
            </Box>
          ) : (
            <Input className="task-update-material" label={t("taskProgress.materialUsed")} value={details.material} onChange={(event) => updateDetail("material", event.target.value)} size="free" />
          ))}
        </Box>)}
      </Box>
      <Box className="task-update-actions">
        <Button type="submit" variant="contained" className="task-update-save-button" disabled={!canEdit || saving || !hasValidTotal} state={saving ? "running" : undefined}>
          {saving ? t("taskProgress.saving") : t("taskProgress.saveUpdate")}
        </Button>
      </Box>
    </Box>
  </Box>;
}
