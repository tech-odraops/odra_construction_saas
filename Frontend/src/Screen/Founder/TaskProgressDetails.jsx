import { createElement, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, Box, Button, IconButton, MenuItem, TextField, Typography, useMediaQuery } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import ScheduleOutlinedIcon from "@mui/icons-material/ScheduleOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import CategoryOutlinedIcon from "@mui/icons-material/CategoryOutlined";
import PersonOutlineRoundedIcon from "@mui/icons-material/PersonOutlineRounded";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import TaskIssuesPanel from "./TaskIssuesPanel";
import AssignTaskDialog from "./AssignTaskDialog";
import TaskProgressUpdate from "./TaskProgressUpdate";
import { popupToast as toast } from "../../utils/popupToast.js";
import RequestDeleteDialog from "../../Components/molecules/DeletionRequest/RequestDeleteDialog";
import DeletionRequestNotice from "../../Components/molecules/DeletionRequest/DeletionRequestNotice";
import {
  addTaskAssignees,
  approveTaskDeletion,
  rejectTaskDeletion,
  requestTaskDeletion,
  getTaskActivity,
  getTaskProgress,
  removeTaskAttachment,
  removeTaskAssignee,
  uploadTaskAttachments,
} from "../../services/taskService";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";
import AtomButton from "../../Components/atoms/Button/Button";
import AtomDialog from "../../Components/atoms/Dialog/Dialog";
import Input from "../../Components/atoms/Input/Input";
import "./TaskProgressDetails.css";

function InfoCell({ icon, label, children }) {
  return (
    <Box className="task-progress-info-cell">
      {createElement(icon, { className: "task-progress-info-cell__icon" })}
      <Box>
        <Typography component="span" className="task-progress-info-cell__label">{label}</Typography>
        <Box className="task-progress-info-cell__value">{children}</Box>
      </Box>
    </Box>
  );
}

function DetailPanel({ title, action, icon: Icon, children, className = "" }) {
  return (
    <Box className={`task-progress-panel ${className}`}>
      <Box className="task-progress-panel__heading">
        <Box className="task-progress-panel__title">{Icon && <Icon />}<Typography component="h2">{title}</Typography></Box>
        {action}
      </Box>
      {children}
    </Box>
  );
}

const formatDate = (value) => value
  ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
  : "Not set";

function getPersonId(person) {
  const id = person && typeof person === "object" ? person._id || person.id : person;
  return id == null ? "" : String(id);
}

function getInitials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase() || "SE";
}

export default function TaskProgressDetails({
  task,
  assignees = [],
  categories = [],
  units = [],
  canDelete = true,
  // Site Engineers ask the Founder to delete instead of deleting.
  canRequestDelete = false,
  // The Founder approves or rejects a Site Engineer's delete request.
  canReviewDeletion = false,
  canRemoveAssignees = true,
  canEdit = true,
  socket,
  onBack,
  onTaskUpdated,
  onDeleteTask,
  // Called after an approved delete request removed the task.
  onTaskDeleted,
  onAddMembers,
  // Opens straight on the progress update (the task list's Update button); Back then returns to the list.
  startInProgressUpdate = false,
}) {
  const { t } = useTranslation();
  const taskPhotoInputRef = useRef(null);
  const taskId = task?._id || task?.id;
  const [progressRecords, setProgressRecords] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [activities, setActivities] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState("");
  const [taskPhotos, setTaskPhotos] = useState([]);
  const [uploadingTaskPhotos, setUploadingTaskPhotos] = useState(false);
  const [removingPhotoId, setRemovingPhotoId] = useState("");
  const [showProgressUpdate, setShowProgressUpdate] = useState(startInProgressUpdate);
  const [selectedAssignee, setSelectedAssignee] = useState("");
  const [savingAssignees, setSavingAssignees] = useState(false);
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const isPhone = useMediaQuery((theme) => theme.breakpoints.down("md"));
  const [editNameOpen, setEditNameOpen] = useState(false);
  const [taskDateRangeError, setTaskDateRangeError] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletingTask, setDeletingTask] = useState(false);
  const [requestDeleteOpen, setRequestDeleteOpen] = useState(false);
  const [deletionBusy, setDeletionBusy] = useState("");
  const [taskForm, setTaskForm] = useState({
    title: task?.title || "",
    description: task?.description || "",
    categoryId: task?.categoryId?._id || "",
    progressUnitId: task?.progressUnitId?._id || "",
    totalQuantity: task?.totalQuantity ?? "",
    startDate: task?.startDate ? String(task.startDate).slice(0, 10) : "",
    endDate: task?.endDate ? String(task.endDate).slice(0, 10) : "",
  });
  const [savingName, setSavingName] = useState(false);
  const onTaskUpdatedRef = useRef(onTaskUpdated);
  const onBackRef = useRef(onBack);

  useEffect(() => { onTaskUpdatedRef.current = onTaskUpdated; }, [onTaskUpdated]);
  useEffect(() => { onBackRef.current = onBack; }, [onBack]);
  useEffect(() => {
    setTaskForm({
      title: task?.title || "",
      description: task?.description || "",
      categoryId: task?.categoryId?._id || "",
      progressUnitId: task?.progressUnitId?._id || "",
      totalQuantity: task?.totalQuantity ?? "",
      startDate: task?.startDate ? String(task.startDate).slice(0, 10) : "",
      endDate: task?.endDate ? String(task.endDate).slice(0, 10) : "",
    });
  }, [task]);

  useEffect(() => {
    let active = true;
    setHistoryLoading(true);
    getTaskProgress(taskId)
      .then((records) => { if (active) setProgressRecords(records); })
      .catch((error) => toast.error(error.response?.data?.message || "Could not load task progress history."))
      .finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [taskId]);

  useEffect(() => {
    let active = true;
    setActivityLoading(true);
    setActivityError("");
    getTaskActivity(taskId)
      .then((records) => { if (active) setActivities(records); })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.message || "Could not load the task activity timeline.";
        setActivityError(message);
      })
      .finally(() => { if (active) setActivityLoading(false); });
    return () => { active = false; };
  }, [taskId]);

  useEffect(() => {
    if (!socket || !taskId) return undefined;
    const joinTaskRoom = () => socket.emit("task:join", { taskId });
    const refreshTask = (payload) => {
      const eventTaskId = payload?.taskId || payload?.task?._id;
      if (String(eventTaskId || "") !== String(taskId)) return;
      onTaskUpdatedRef.current?.();
      if (payload.progress || payload.attachments) {
        getTaskProgress(taskId).then(setProgressRecords).catch(() => {});
      }
      getTaskActivity(taskId).then(setActivities).catch(() => {});
    };
    const handleTaskDeleted = (payload) => {
      if (String(payload?.taskId) !== String(taskId)) return;
      toast.info("This task was deleted.");
      onBackRef.current?.();
    };
    const handleRoomError = (error) => toast.error(error?.message || "Could not join task updates.");
    socket.on("connect", joinTaskRoom);
    if (socket.connected) joinTaskRoom();
    ["task:updated", "task:assignee-added", "task:assignee-removed", "task:progress-updated", "task:attachment-added", "task:attachment-removed"].forEach((eventName) => socket.on(eventName, refreshTask));
    socket.on("task:deleted", handleTaskDeleted);
    socket.on("room:error", handleRoomError);
    return () => {
      socket.off("connect", joinTaskRoom);
      ["task:updated", "task:assignee-added", "task:assignee-removed", "task:progress-updated", "task:attachment-added", "task:attachment-removed"].forEach((eventName) => socket.off(eventName, refreshTask));
      socket.off("task:deleted", handleTaskDeleted);
      socket.off("room:error", handleRoomError);
      if (socket.connected) socket.emit("task:leave", { taskId });
    };
  }, [socket, taskId]);

  const totalQuantity = Number(task?.totalQuantity) || 0;
  const currentQuantity = Number(task?.progressQuantity) || 0;
  const progressPercent = totalQuantity > 0 ? Math.min(100, Math.round((currentQuantity / totalQuantity) * 100)) : 0;
  const taskIsComplete = task?.status === "Completed" || (totalQuantity > 0 && currentQuantity >= totalQuantity);
  const taskCanEdit = canEdit && !taskIsComplete;
  const taskCanRemoveAssignees = canRemoveAssignees && !taskIsComplete;
  useEffect(() => {
    if (taskIsComplete) setEditNameOpen(false);
  }, [taskIsComplete]);
  const assignedIds = new Set((task?.assignees || []).map((person) => String(person?._id || person)));
  const availableAssignees = assignees.filter((person) => !assignedIds.has(String(person?._id || person)));
  const assignedProfiles = (task?.assignees || []).map((assignment) => {
    const id = getPersonId(assignment);
    const projectProfile = assignees.find((person) => getPersonId(person) === id);
    return {
      ...(projectProfile && typeof projectProfile === "object" ? projectProfile : {}),
      ...(assignment && typeof assignment === "object" ? assignment : {}),
      _id: id,
    };
  });

  function handleChooseTaskPhotos(event) {
    const files = Array.from(event.target.files || []);
    const validFiles = files.filter((file) => file.size <= 5 * 1024 * 1024);
    if (files.length > 10) toast.error("Choose no more than 10 task photos at a time.");
    if (validFiles.length !== files.length) toast.error("Each photo must be 5 MB or smaller.");
    setTaskPhotos(validFiles.slice(0, 10));
  }

  async function handleUploadTaskPhotos() {
    if (!taskCanEdit || !taskPhotos.length) return;
    setUploadingTaskPhotos(true);
    try {
      await uploadTaskAttachments(taskId, taskPhotos);
      setTaskPhotos([]);
      if (taskPhotoInputRef.current) taskPhotoInputRef.current.value = "";
      await onTaskUpdatedRef.current?.();
      getTaskActivity(taskId).then(setActivities).catch(() => {});
      toast.success("Task photos uploaded.");
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not upload task photos.");
    } finally {
      setUploadingTaskPhotos(false);
    }
  }

  async function handleRemoveTaskPhoto(photo) {
    if (!taskCanEdit || !photo?._id) return;
    const confirmed = window.confirm(`Remove ${photo.originalName || "this photo"} from the task?`);
    if (!confirmed) return;
    setRemovingPhotoId(photo._id);
    try {
      await removeTaskAttachment(taskId, photo._id);
      await onTaskUpdatedRef.current?.();
      getTaskActivity(taskId).then(setActivities).catch(() => {});
      toast.success("Task photo removed.");
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not remove task photo.");
    } finally {
      setRemovingPhotoId("");
    }
  }

  async function handleAddAssignee(userId = selectedAssignee) {
    if (!taskCanEdit || !userId || savingAssignees) return;
    setSavingAssignees(true);
    try {
      await addTaskAssignees(taskId, [userId]);
      onTaskUpdated?.();
      getTaskActivity(taskId).then(setActivities).catch(() => {});
      setSelectedAssignee("");
      toast.success("Site Engineer assigned to task.");
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not assign Site Engineer.");
    } finally {
      setSavingAssignees(false);
    }
  }

  async function handleRemoveAssignee(userId) {
    if (!taskCanRemoveAssignees) return;
    setSavingAssignees(true);
    try {
      await removeTaskAssignee(taskId, userId);
      onTaskUpdated?.();
      getTaskActivity(taskId).then(setActivities).catch(() => {});
      toast.success("Site Engineer removed from task.");
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not remove Site Engineer.");
    } finally {
      setSavingAssignees(false);
    }
  }

  async function handleSaveTaskName(event) {
    event.preventDefault();
    if (!taskCanEdit) return;
    if (taskForm.startDate && taskForm.endDate && taskForm.startDate > taskForm.endDate) {
      setTaskDateRangeError(true);
      toast.error("Start date cannot be greater than the end date.");
      return;
    }
    setTaskDateRangeError(false);
    const title = taskForm.title.trim();
    if (!title) return;
    setSavingName(true);
    try {
      await onTaskUpdated?.({
        ...taskForm,
        title,
        totalQuantity: Number(taskForm.totalQuantity),
        startDate: taskForm.startDate || null,
        endDate: taskForm.endDate || null,
      });
      getTaskActivity(taskId).then(setActivities).catch(() => {});
      setEditNameOpen(false);
      toast.success("Task details updated.");
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not update task details.");
    } finally {
      setSavingName(false);
    }
  }

  const deletionRequest = task?.deletionRequest?.requestedAt ? task.deletionRequest : null;

  // Reloads the task after a delete-request change. The change itself already
  // succeeded, so a failed reload says so instead of reporting a failed request.
  async function refreshAfterDeletionChange() {
    try {
      await onTaskUpdatedRef.current?.();
    } catch {
      toast.error("The change was saved, but the task could not be reloaded. Go back and open it again.");
    }
  }

  async function handleRequestDelete(reason) {
    try {
      await requestTaskDeletion(taskId, reason);
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not send the delete request.");
      return false;
    }
    toast.success("Delete request sent to the Founder.");
    await refreshAfterDeletionChange();
    return true;
  }

  async function handleReviewDeletion(approve) {
    if (deletionBusy) return;
    setDeletionBusy(approve ? "approve" : "reject");
    try {
      if (approve) {
        await approveTaskDeletion(taskId);
        toast.success("Delete request approved. The task was deleted.");
        onTaskDeleted?.();
        return;
      }
      await rejectTaskDeletion(taskId);
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not review the delete request.");
      setDeletionBusy("");
      return;
    }
    toast.success("Delete request rejected. The Site Engineer was told.");
    await refreshAfterDeletionChange();
    setDeletionBusy("");
  }

  async function handleDeleteTask() {
    if (deletingTask) return;
    setDeletingTask(true);
    try {
      await onDeleteTask?.();
      setDeleteOpen(false);
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not delete task.");
    } finally {
      setDeletingTask(false);
    }
  }

  const taskCategory = typeof task?.categoryId === "object" ? task.categoryId?.name : "—";
  const unitName = typeof task?.progressUnitId === "object"
    ? task.progressUnitId?.abbreviation || task.progressUnitId?.name
    : "—";
  const photoAttachments = [
    ...(task?.attachments || []),
    ...progressRecords.flatMap((record) => record.attachments || []),
  ];
  const taskAttachmentIds = new Set((task?.attachments || []).map((attachment) => String(attachment._id)));

  if (showProgressUpdate) {
    return <TaskProgressUpdate
      task={task}
      canEdit={taskCanEdit}
      onBack={() => (startInProgressUpdate ? onBackRef.current?.() : setShowProgressUpdate(false))}
      onSaved={async (updatedTask) => {
        let taskRefreshError;
        try {
          await onTaskUpdatedRef.current?.(updatedTask);
        } catch (error) {
          taskRefreshError = error;
        }
        const [records, nextActivities] = await Promise.all([
          getTaskProgress(taskId),
          getTaskActivity(taskId),
        ]);
        setProgressRecords(records);
        setActivities(nextActivities);
        if (taskRefreshError) throw taskRefreshError;
      }}
    />;
  }

  return (
    <Box className="task-progress-page">
      <Box className="task-progress-layout">
        <Box className="task-progress-main-column">
          <Box className="task-progress-page__heading">
            <button type="button" className="task-progress-back" onClick={onBack} aria-label="Back to tasks"><ArrowBackRoundedIcon /></button>
            <Typography component="h1">Task Progress</Typography>
            <Box className="task-progress-page__tools">
              {taskCanEdit && <IconButton aria-label="Edit task details" onClick={() => setEditNameOpen(true)}><EditOutlinedIcon /></IconButton>}
              {canDelete && <IconButton aria-label="Delete task" onClick={() => setDeleteOpen(true)}><DeleteOutlineOutlinedIcon /></IconButton>}
              {canRequestDelete && !deletionRequest && <Tooltip title="Request delete"><IconButton aria-label="Request delete for this task" onClick={() => setRequestDeleteOpen(true)}><DeleteOutlineOutlinedIcon /></IconButton></Tooltip>}
            </Box>
          </Box>

          {deletionRequest && <DeletionRequestNotice
            request={deletionRequest}
            itemLabel={`${task.taskNumber || "this task"} · ${task.title}`}
            canReview={canReviewDeletion}
            busy={deletionBusy}
            onApprove={() => handleReviewDeletion(true)}
            onReject={() => handleReviewDeletion(false)}
          />}

          <Box className="task-progress-summary" aria-label={`${task.title} progress summary`}>
            <Box className="task-progress-summary__heading">
              <Box>
                <Typography component="h2">{task.title}</Typography>
                <Typography component="p">{task.description || "No description added yet."}</Typography>
              </Box>
              <Box className="task-progress-summary__status">
                <span>{task.status || "Pending"}</span>
                <strong>{progressPercent}%</strong>
              </Box>
            </Box>
            <Box sx={{ height: 7, mt: 1, borderRadius: 8, bgcolor: "#e6e8ec", overflow: "hidden" }}>
              <Box sx={{ width: `${progressPercent}%`, height: "100%", borderRadius: 8, bgcolor: "#ff572d", transition: "width .2s ease" }} />
            </Box>
          </Box>

          <Box className="task-progress-info-grid">
            <InfoCell icon={CategoryOutlinedIcon} label="Work Category">{taskCategory}</InfoCell>
            <InfoCell icon={PersonOutlineRoundedIcon} label="Assigned To">
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, alignItems: "center" }}>
                <Box className="task-progress-assignees">
                  {assignedProfiles.map((person, index) => {
                    const personId = person._id || `assignee-${index}`;
                    const name = person.name || "Site Engineer";
                    const details = [
                      person.email,
                      person.phoneNumber,
                      person.role || "Site Engineer",
                    ].filter(Boolean);
                    return (
                      <Box key={personId} className="task-progress-assignee-item">
                        <Tooltip
                          title={(
                            <Box sx={{ display: "grid", gap: 0.25, color: "inherit" }}>
                              <Typography component="span" sx={{ color: "inherit", fontSize: 13, fontWeight: 700 }}>{name}</Typography>
                              {details.map((detail, detailIndex) => (
                                <Typography key={`${detailIndex}-${detail}`} component="span" sx={{ color: "inherit", fontSize: 11 }}>{detail}</Typography>
                              ))}
                            </Box>
                          )}
                        >
                          <Avatar
                            alt={name}
                            src={person.profilePictureThumbnailUrl || undefined}
                            className="task-progress-assignee-avatar"
                          >
                            {getInitials(name)}
                          </Avatar>
                        </Tooltip>
                        {taskCanRemoveAssignees && person._id && (
                          <IconButton
                            size="small"
                            className="task-progress-assignee-remove"
                            aria-label={`Remove ${name}`}
                            onClick={() => handleRemoveAssignee(person._id)}
                            disabled={savingAssignees}
                          >
                            <CloseRoundedIcon fontSize="inherit" />
                          </IconButton>
                        )}
                      </Box>
                    );
                  })}
                  {!assignedProfiles.length && <span>Unassigned</span>}
                </Box>
                {isPhone ? (
                  <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => setAssignDialogOpen(true)} disabled={!taskCanEdit || savingAssignees} aria-haspopup="dialog">
                    {savingAssignees ? "Assigning…" : "Assign"}
                  </Button>
                ) : <>
                  <TextField select size="small" value={selectedAssignee} onChange={(event) => setSelectedAssignee(event.target.value)} SelectProps={{ displayEmpty: true }} sx={{ minWidth: 150 }} disabled={!taskCanEdit}>
                    <MenuItem value="">Add Site Engineer</MenuItem>
                    {availableAssignees.map((person) => <MenuItem key={person._id} value={person._id}>{person.name || person.email}</MenuItem>)}
                  </TextField>
                  <Button size="small" onClick={() => handleAddAssignee()} disabled={!taskCanEdit || !selectedAssignee || savingAssignees}>Add</Button>
                </>}
                {isPhone && taskCanEdit && (
                  <AssignTaskDialog
                    open={assignDialogOpen}
                    members={availableAssignees}
                    value=""
                    emptyText="Everyone on this project is already assigned to this task."
                    onChange={(userId) => {
                      setAssignDialogOpen(false);
                      handleAddAssignee(userId);
                    }}
                    onClose={() => setAssignDialogOpen(false)}
                    onAddMembers={onAddMembers ? () => {
                      setAssignDialogOpen(false);
                      onAddMembers();
                    } : undefined}
                  />
                )}
              </Box>
            </InfoCell>
            <InfoCell icon={CalendarMonthOutlinedIcon} label="Start Date">{task.startDate ? new Date(task.startDate).toLocaleDateString() : "Not set"}</InfoCell>
            <InfoCell icon={CalendarMonthOutlinedIcon} label="End Date">{task.endDate ? new Date(task.endDate).toLocaleDateString() : "Not set"}</InfoCell>
            <InfoCell icon={Inventory2OutlinedIcon} label="Unit for Work Update">{unitName}</InfoCell>
            <InfoCell icon={Inventory2OutlinedIcon} label="Total Qty / Units">{totalQuantity} {unitName}</InfoCell>
          </Box>

          <Box className="task-progress-description">
            <Typography component="h3">Description</Typography>
            <Typography component="p">{task.description || "No task description has been added."}</Typography>
          </Box>

          <TaskIssuesPanel taskId={taskId} assignees={assignees} canEdit={taskCanEdit} socket={socket} />

          <Box className="task-progress-attachments">
            <Button className="task-progress-record-button" type="button" variant="contained" onClick={() => setShowProgressUpdate(true)} disabled={!taskCanEdit}>
              Update Progress
            </Button>
          </Box>
        </Box>

        <Box className="task-progress-side-column">
          <DetailPanel title="Progress Updates" icon={TrendingUpRoundedIcon} className="task-progress-updates">
            {historyLoading ? <Typography>Loading progress history…</Typography> : progressRecords.length ? progressRecords.map((record) => (
              <Box className="task-progress-update" key={record._id}>
                <span className="task-progress-update__percent">{record.noProgress ? t("taskProgress.noProgressShort") : `+${record.completedQuantity} ${unitName}`}</span>
                <Box className="task-progress-update__content">
                  <strong>{record.description || "Progress recorded"}</strong>
                  <span>{record.updatedBy?.name ? `${record.updatedBy.name} · ` : ""}{formatDate(record.createdAt)}</span>
                </Box>
              </Box>
            )) : <Typography>No progress has been recorded yet.</Typography>}
          </DetailPanel>

          <DetailPanel title="Photos" icon={ImageOutlinedIcon} className="task-progress-photos">
            {photoAttachments.length ? (
              <Box className="task-progress-photo-grid" aria-label="Task photos">
                {photoAttachments.map((photo, index) => (
                  <Box className="task-progress-photo-grid__item" key={photo.key || photo._id || index}>
                    <a href={photo.url} target="_blank" rel="noreferrer">
                      <img src={photo.url} alt={photo.originalName || "Task photo"} />
                    </a>
                    {taskCanEdit && taskAttachmentIds.has(String(photo._id)) && (
                      <IconButton
                        size="small"
                        aria-label={`Remove ${photo.originalName || "task photo"}`}
                        onClick={() => handleRemoveTaskPhoto(photo)}
                        disabled={removingPhotoId === photo._id}
                        sx={{ position: "absolute", top: 4, right: 4, bgcolor: "rgba(255,255,255,.94)", "&:hover": { bgcolor: "#fff" } }}
                      >
                        <DeleteOutlineRoundedIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Box>
                ))}
              </Box>
            ) : <Box className="task-progress-empty-photos"><ImageOutlinedIcon /><span>No task or progress photos yet</span></Box>}
            <input
              ref={taskPhotoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
              onChange={handleChooseTaskPhotos}
            />
            <Box sx={{ display: "flex", gap: 1, mt: 1.5 }}>
              <Button type="button" variant="outlined" onClick={() => taskPhotoInputRef.current?.click()} startIcon={<AddRoundedIcon />} disabled={!taskCanEdit}>
                {taskPhotos.length ? `${taskPhotos.length} selected` : "Add task photos"}
              </Button>
              {taskPhotos.length > 0 && <Button type="button" variant="contained" onClick={handleUploadTaskPhotos} disabled={!taskCanEdit || uploadingTaskPhotos}>
                {uploadingTaskPhotos ? "Uploading…" : "Upload"}
              </Button>}
            </Box>
          </DetailPanel>

          <DetailPanel title="Activity Timeline" icon={ScheduleOutlinedIcon} className="task-progress-timeline">
            <Box className="task-progress-timeline__list" aria-label="Task activity history" tabIndex={0}>
              {activityLoading ? <Typography>Loading activity…</Typography> : activityError ? (
                <Typography role="alert" color="error">{activityError}</Typography>
              ) : activities.length ? activities.map((activity) => (
                <Box className="task-progress-timeline-item" key={activity._id}>
                  <span className="task-progress-timeline-item__icon"><DescriptionOutlinedIcon /></span>
                  <Box>
                    <strong>{activity.description || activity.action?.replaceAll("_", " ")}</strong>
                    <span>{activity.performedBy?.name || activity.performedByRole || "Team member"} · {formatDate(activity.createdAt)}</span>
                  </Box>
                </Box>
              )) : <Typography>No activity recorded yet.</Typography>}
            </Box>
          </DetailPanel>
        </Box>
      </Box>

      <AtomDialog
        open={editNameOpen}
        onClose={() => !savingName && setEditNameOpen(false)}
        size="xs"
        title="Edit Task Details"
        closeLabel="Close edit task details"
        closeDisabled={savingName}
        actions={<>
          <AtomButton variant="outlined" onClick={() => setEditNameOpen(false)} disabled={savingName}>Cancel</AtomButton>
          <AtomButton type="submit" form="task-edit-form" variant="contained" disabled={!taskCanEdit || !taskForm.title.trim() || !taskForm.categoryId || !taskForm.progressUnitId || Number(taskForm.totalQuantity) <= 0 || savingName} state={savingName ? "running" : undefined}>Save Changes</AtomButton>
        </>}
      >
        <form id="task-edit-form" className="task-edit-dialog__form" onSubmit={handleSaveTaskName} noValidate>
          <Input size="free" label="Task name" required autoFocus value={taskForm.title} onChange={(event) => setTaskForm((current) => ({ ...current, title: event.target.value }))} disabled={!taskCanEdit} />
          <Input size="free" type="textarea" rows={2} label="Description" value={taskForm.description} onChange={(event) => setTaskForm((current) => ({ ...current, description: event.target.value }))} disabled={!taskCanEdit} />
          <Input select size="free" label="Category" required value={taskForm.categoryId} onChange={(event) => setTaskForm((current) => ({ ...current, categoryId: event.target.value }))} disabled={!taskCanEdit}>
            <option value="" disabled>Select category</option>
            {categories.map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
          </Input>
          <Input select size="free" label="Progress unit" required value={taskForm.progressUnitId} onChange={(event) => setTaskForm((current) => ({ ...current, progressUnitId: event.target.value }))} disabled={!taskCanEdit}>
            <option value="" disabled>Select unit</option>
            {units.map((unit) => <option key={unit._id} value={unit._id}>{unit.name} ({unit.abbreviation})</option>)}
          </Input>
          <Input size="free" type="number" label="Total quantity" required min={0.01} step="any" value={taskForm.totalQuantity} onChange={(event) => setTaskForm((current) => ({ ...current, totalQuantity: event.target.value }))} disabled={!taskCanEdit} />
          <Input
            size="free"
            type="date"
            label="Start date"
            value={taskForm.startDate}
            onChange={(event) => { setTaskForm((current) => ({ ...current, startDate: event.target.value })); setTaskDateRangeError(false); }}
            validationState={taskDateRangeError ? "error" : undefined}
            validationMessage={taskDateRangeError ? "Start date cannot be greater than the end date." : undefined}
            disabled={!taskCanEdit}
          />
          <Input
            size="free"
            type="date"
            label="End date"
            value={taskForm.endDate}
            onChange={(event) => { setTaskForm((current) => ({ ...current, endDate: event.target.value })); setTaskDateRangeError(false); }}
            validationState={taskDateRangeError ? "error" : undefined}
            validationMessage={taskDateRangeError ? "End date must be greater than or equal to the start date." : undefined}
            disabled={!taskCanEdit}
          />
        </form>
      </AtomDialog>

      <RequestDeleteDialog
        open={requestDeleteOpen}
        itemLabel={task.title}
        onClose={() => setRequestDeleteOpen(false)}
        onSubmit={handleRequestDelete}
      />

      <AtomDialog
        open={deleteOpen}
        onClose={() => !deletingTask && setDeleteOpen(false)}
        size="xs"
        title="Delete Task"
        closeLabel="Close delete task"
        closeDisabled={deletingTask}
        actions={<>
          <AtomButton variant="outlined" onClick={() => setDeleteOpen(false)} disabled={deletingTask}>Cancel</AtomButton>
          <AtomButton variant="contained" onClick={handleDeleteTask} disabled={deletingTask} state={deletingTask ? "running" : undefined}>Delete</AtomButton>
        </>}
      >
        <p className="task-delete-dialog__text">Are you sure you want to delete <strong>{task.title}</strong>?</p>
      </AtomDialog>
    </Box>
  );
}
