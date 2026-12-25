import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { selectRole, selectUserId } from "../../redux/slices/authSlice";
import {
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import AddPhotoAlternateOutlinedIcon from "@mui/icons-material/AddPhotoAlternateOutlined";
import ArticleOutlinedIcon from "@mui/icons-material/ArticleOutlined";
import CloseOutlinedIcon from "@mui/icons-material/CloseOutlined";
import CloudUploadOutlinedIcon from "@mui/icons-material/CloudUploadOutlined";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import FolderIcon from "@mui/icons-material/Folder";
import FolderOpenOutlinedIcon from "@mui/icons-material/FolderOpenOutlined";
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import PictureAsPdfOutlinedIcon from "@mui/icons-material/PictureAsPdfOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import { Icon } from "../../Components/atoms/Icon/Icon";
import Checkbox from "../../Components/atoms/Checkbox/Checkbox";
import ConfirmDialog from "../../Components/atoms/Dialog/Dialog";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import AssetActionsMenu from "./AssetActionsMenu";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import usePopup from "../../contexts/usePopup";
import axiosInstance from "../../utils/axiosInstance";
import AssetFolders from "./AssetFolders";
import { deleteAsset, getAssets, downloadAssetBlob, getFolders, renameAsset, uploadAsset } from "../../services/assetService";
import "./Gallery.css";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const FILE_EXTENSIONS = [".pdf", ".xlsx", ".docx", ".txt", ".md"];
// Keys are the backend's Asset.fileType values.
const FILE_TYPES = {
  pdf: { label: "PDF", tone: "red" },
  xlsx: { label: "XLSX", tone: "green" },
  docx: { label: "DOCX", tone: "blue" },
  text: { label: "TXT", tone: "gray" },
  md: { label: "MD", tone: "gray" },
};
const IMAGE_FILTERS = { jpg: { label: "JPG" }, png: { label: "PNG" }, webp: { label: "WEBP" } };
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const PAGE_SIZE = 24;
const FOLDER_PAGE_SIZE = 6;

const getErrorMessage = (error, fallback) =>
  error.response?.data?.message || error.message || fallback;

const getProjectId = (asset) =>
  typeof asset.projectId === "string" ? asset.projectId : asset.projectId?._id;

const formatDate = (date) => {
  if (!date) return "-";
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime())
    ? "-"
    : parsed.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
};

const formatSize = (sizeMB = 0) => {
  const size = Number(sizeMB);
  if (!Number.isFinite(size) || size < 0.01) return "<0.01 MB";
  return `${size.toFixed(2)} MB`;
};

const parseTags = (value) => [...new Set(
  value.split(",").map((tag) => tag.trim()).filter(Boolean),
)];

const isAllowedFile = (file, assetType) => {
  if (file.size > MAX_FILE_SIZE) return false;
  if (assetType === "image") return IMAGE_TYPES.includes(file.type);

  const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  return FILE_EXTENSIONS.includes(extension);
};

// Opens the share sheet where this file type can be shared, otherwise downloads the file.
const shareOrSaveFile = async (blob, name) => {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
      // The browser refused, for example because loading the file took too long after the click.
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return "downloaded";
};

// Page numbers to show: first, last and those around the current one. 0 stands for a gap.
const pageNumbers = (current, last) => Array.from({ length: last }, (_, index) => index + 1)
  .filter((number) => number === 1 || number === last || Math.abs(number - current) <= 1)
  .flatMap((number, index, list) => (index && number - list[index - 1] > 1 ? [0, number] : [number]));

export default function Gallery() {
  const { showPopup } = usePopup();
  const [tab, setTab] = useState(0);
  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [typeFilters, setTypeFilters] = useState({ image: "", file: "" });
  const [selectedIds, setSelectedIds] = useState([]);
  const [menu, setMenu] = useState(null);
  // { asset, name, extension, error } while the rename box is open.
  const [renaming, setRenaming] = useState(null);
  const [renameBusy, setRenameBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState([]);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [assets, setAssets] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadProjectId, setUploadProjectId] = useState("");
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [tagsInput, setTagsInput] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState("");
  const [dragging, setDragging] = useState(false);
  const [previewAsset, setPreviewAsset] = useState(null);
  const fileInputRef = useRef(null);
  const assetRequestRef = useRef(0);

  const [openFolder, setOpenFolder] = useState(null);
  const [uploadFolders, setUploadFolders] = useState([]);
  const [uploadFolderId, setUploadFolderId] = useState("");

  const [folderPage, setFolderPage] = useState(1);
  const [folderSort, setFolderSort] = useState("newest");

  const showFolders = tab === 2 && !openFolder;
  const folderId = tab === 2 ? openFolder?.folderId : undefined;
  const assetType = tab === 0 ? "image" : "file";
  // The Files tab lists only files that are in no folder.
  const listFolderId = assetType === "file" ? folderId || "none" : undefined;
  const typeFilter = typeFilters[assetType];
  const role = useSelector(selectRole);
  const currentUserId = useSelector(selectUserId);
  const canDeleteAssets = role === "Founder";
  const notify = useCallback((title, message, variant = "error") => {
    showPopup({ title, message, variant });
  }, [showPopup]);
  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project._id, project.title])),
    [projects],
  );
  const hasMore = !openFolder && assets.length < total;
  const folderPages = Math.max(1, Math.ceil(total / FOLDER_PAGE_SIZE));
  const showFolder = (folder) => {
    setOpenFolder(folder);
    setSearch("");
    setDebouncedSearch("");
    setFolderPage(1);
    setFolderSort("newest");
    setTypeFilters((current) => ({ ...current, file: "" }));
  };
  const changeTab = (value) => {
    setTab(value);
    showFolder(null);
  };

  // Keeps the open folder's file count and size right after uploads and deletions.
  useEffect(() => {
    if (!folderId) return undefined;
    let active = true;
    getFolders()
      .then((folders) => {
        const latest = folders.find((folder) => folder.folderId === folderId);
        if (active && latest) setOpenFolder(latest);
      })
      .catch(() => {}); // The numbers already on screen stay.
    return () => { active = false; };
  }, [folderId, refreshKey]);

  useEffect(() => {
    let active = true;

    const fetchProjects = async () => {
      setProjectsLoading(true);
      try {
        let allProjects = [];

        if (role === "Site Engineer") {
          const { data } = await axiosInstance.get("/projects/my-projects");
          allProjects = data.projects || [];
        } else {
          let currentPage = 1;
          let projectTotal = Infinity;
          while (allProjects.length < projectTotal) {
            const { data } = await axiosInstance.get("/projects", {
              params: { page: currentPage, limit: 20, status: "all" },
            });
            const currentProjects = data.projects || [];
            allProjects = allProjects.concat(currentProjects);
            projectTotal = Number(data.total) || currentProjects.length;
            if (currentProjects.length === 0) break;
            currentPage += 1;
          }
        }

        if (active) {
          setProjects(allProjects);
          setUploadProjectId((current) => current || allProjects[0]?._id || "");
        }
      } catch (error) {
        if (active) notify("Unable to load projects", getErrorMessage(error, "Could not load projects."));
      } finally {
        if (active) setProjectsLoading(false);
      }
    };

    fetchProjects();
    return () => {
      active = false;
    };
  }, [notify, role]);

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      250,
    );
    return () => window.clearTimeout(timeout);
  }, [search]);

  useEffect(() => {
    if (showFolders) return undefined;
    const controller = new AbortController();
    const requestId = assetRequestRef.current + 1;
    assetRequestRef.current = requestId;
    let active = true;
    setLoading(true);
    setLoadingMore(false);
    setLoadError("");
    setAssets([]);
    setSelectedIds([]);
    setTotal(0);
    setPage(1);

    const fetchAssets = async () => {
      try {
        const data = await getAssets({
          assetType,
          fileType: typeFilter || undefined,
          folderId: listFolderId,
          search: debouncedSearch || undefined,
          sort: folderId ? folderSort : undefined,
          page: folderId ? folderPage : 1,
          limit: folderId ? FOLDER_PAGE_SIZE : PAGE_SIZE,
        }, { signal: controller.signal });
        if (!active || assetRequestRef.current !== requestId) return;
        // Deleting the last file of a page leaves it empty, so go back to one that has files.
        if (folderId && !data.assets?.length && data.total > 0 && folderPage > 1) {
          setFolderPage(Math.ceil(data.total / FOLDER_PAGE_SIZE));
          return;
        }
        setAssets(data.assets || []);
        setTotal(data.total || 0);
      } catch (error) {
        if (active && assetRequestRef.current === requestId && error.code !== "ERR_CANCELED") {
          const message = getErrorMessage(error, "Could not load assets.");
          setLoadError(message);
          notify("Unable to load assets", message);
        }
      } finally {
        if (active && assetRequestRef.current === requestId) setLoading(false);
      }
    };

    fetchAssets();
    return () => {
      active = false;
      controller.abort();
    };
  }, [assetType, typeFilter, folderId, listFolderId, folderPage, folderSort, showFolders, debouncedSearch, refreshKey, notify]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    const requestId = assetRequestRef.current;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const data = await getAssets({
        assetType,
        fileType: typeFilter || undefined,
        folderId: listFolderId,
        search: debouncedSearch || undefined,
        page: nextPage,
        limit: PAGE_SIZE,
      });
      if (assetRequestRef.current === requestId) {
        setAssets((current) => [...current, ...(data.assets || [])]);
        setPage(nextPage);
        setTotal(data.total || 0);
      }
    } catch (error) {
      if (assetRequestRef.current === requestId) {
        notify("Unable to load more assets", getErrorMessage(error, "Could not load more assets."));
      }
    } finally {
      if (assetRequestRef.current === requestId) setLoadingMore(false);
    }
  };

  const openUpload = () => {
    setUploadProjectId(projects[0]?._id || "");
    setSelectedFiles([]);
    setTagsInput("");
    setUploadFolderId(folderId || "");
    setUploadOpen(true);
    if (assetType === "file") {
      getFolders()
        .then(setUploadFolders)
        .catch((error) => notify("Unable to load folders", getErrorMessage(error, "Could not load folders.")));
    }
  };

  const chooseFiles = (fileList) => {
    const files = Array.from(fileList || []);
    const validFiles = files.filter((file) => isAllowedFile(file, assetType));
    if (validFiles.length !== files.length) {
      notify("Unsupported file", assetType === "image"
        ? "Choose JPG, PNG, or WEBP images up to 10 MB each."
        : "Choose PDF, XLSX, DOCX, TXT, or MD files up to 10 MB each.");
    }
    setSelectedFiles(validFiles);
  };

  const handleUpload = async (event) => {
    event.preventDefault();
    if (!uploadProjectId) {
      notify("Choose a project", "Select a project before uploading assets.");
      return;
    }
    if (!selectedFiles.length) {
      notify("Choose a file", `Choose at least one ${assetType === "image" ? "image" : "file"}.`);
      return;
    }

    const tags = parseTags(tagsInput);
    if (tags.length > 20 || tags.some((tag) => tag.length > 50)) {
      notify("Check the tags", "Use up to 20 tags, each no longer than 50 characters.");
      return;
    }

    const folderName = assetType === "file" && [openFolder, ...uploadFolders].find((folder) => folder && folder.folderId === uploadFolderId)?.name;
    setUploading(true);
    let uploaded = 0;
    let failure = null;
    for (const [index, file] of selectedFiles.entries()) {
      setUploadProgress(`Uploading ${index + 1} of ${selectedFiles.length}...`);
      try {
        await uploadAsset({ file, projectId: uploadProjectId, tags, assetType, folderId: assetType === "file" ? uploadFolderId : "" });
        uploaded += 1;
      } catch (error) {
        failure = error;
        break;
      }
    }

    setUploading(false);
    setUploadProgress("");
    if (uploaded) {
      setUploadOpen(false);
      setRefreshKey((current) => current + 1);
      if (failure) {
        notify("Some assets were not uploaded", `Uploaded ${uploaded} of ${selectedFiles.length}. ${getErrorMessage(failure, "One upload failed.")}`);
      } else {
        notify("Upload complete", `${uploaded} ${assetType === "image" ? "image(s)" : "file(s)"} uploaded${folderName ? ` to ${folderName}` : ""}.`, "success");
      }
    } else if (failure) {
      notify("Upload failed", getErrorMessage(failure, "Could not upload assets."));
    }
  };

  const canDelete = (asset) => canDeleteAssets || asset.uploaderId === currentUserId;
  const deletableAssets = assets.filter(canDelete);
  const selectedAssets = deletableAssets.filter((asset) => selectedIds.includes(asset.assetId));
  const toggleSelected = (assetId) => setSelectedIds((current) => (
    current.includes(assetId) ? current.filter((id) => id !== assetId) : [...current, assetId]
  ));

  const openRename = (asset) => {
    const fullName = asset.originalName || "Project file";
    const dot = fullName.lastIndexOf(".");
    setRenaming({ asset, name: dot > 0 ? fullName.slice(0, dot) : fullName, extension: dot > 0 ? fullName.slice(dot) : "", error: "" });
  };

  const saveRename = async (event) => {
    event.preventDefault();
    if (renameBusy) return;
    const name = renaming.name.trim();
    if (!name) {
      setRenaming((current) => ({ ...current, error: "File name is required." }));
      return;
    }
    setRenameBusy(true);
    try {
      await renameAsset(renaming.asset.assetId, name);
      setRenaming(null);
      setRefreshKey((current) => current + 1);
      notify("File renamed", "The new name has been saved.", "success");
    } catch (error) {
      setRenaming((current) => ({ ...current, error: getErrorMessage(error, "Could not rename the file.") }));
    } finally {
      setRenameBusy(false);
    }
  };

  const shareAsset = async (asset) => {
    if (sharing) return;
    setSharing(true);
    try {
      const name = asset.originalName || "Project file";
      const blob = await downloadAssetBlob(asset.assetId);
      const result = await shareOrSaveFile(blob, name);
      if (result === "downloaded") notify("File downloaded", `This browser can't share this file, so ${name} has been downloaded for you to send.`, "success");
    } catch {
      // The error body is a blob here, so it has no readable message.
      notify("Could not share the file", "Please try again.");
    } finally {
      setSharing(false);
    }
  };

  const confirmDelete = async () => {
    if (deleting || !deleteTargets.length) return;
    setDeleting(true);
    const results = await Promise.allSettled(deleteTargets.map((asset) => deleteAsset(asset.assetId)));
    const failures = results.filter((result) => result.status === "rejected");
    const deleted = results.length - failures.length;
    setDeleting(false);
    setDeleteTargets([]);
    if (deleted) setRefreshKey((current) => current + 1);
    if (failures.length) {
      const reason = getErrorMessage(failures[0].reason, "Please try again.");
      notify("Could not delete", results.length > 1 ? `Deleted ${deleted} of ${results.length}. ${reason}` : reason);
    } else {
      notify("Deleted", deleted > 1 ? `${deleted} items were removed.` : "The item was removed.", "success");
    }
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    if (!event.dataTransfer.files.length) return;
    openUpload();
    chooseFiles(event.dataTransfer.files);
  };

  const fileAccept = assetType === "image"
    ? "image/jpeg,image/png,image/webp"
    : ".pdf,.xlsx,.docx,.txt,.md";

  return (
    <div className="gallery-page">
      <header className="gallery-heading">
        {openFolder ? (
          <div className="gallery-folder-heading">
            <nav className="gallery-breadcrumb" aria-label="Breadcrumb">
              <button type="button" onClick={() => changeTab(0)}>Assets</button>
              <span aria-hidden="true">/</span>
              <button type="button" onClick={() => showFolder(null)}>Folders</button>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{openFolder.name}</span>
            </nav>
            <div className="gallery-folder-title">
              <RoundIconButton icon="arrow-back" aria-label="Back to folders" onClick={() => showFolder(null)} />
              <h1>{openFolder.name}</h1>
              <span className="gallery-folder-summary">
                <Icon variant="folder-open" size="sm" gradient={null} />
                {openFolder.fileCount} {openFolder.fileCount === 1 ? "File" : "Files"} · {openFolder.fileCount ? formatSize(openFolder.totalSizeMB) : "0 MB"}
              </span>
            </div>
          </div>
        ) : <div>
          <Typography component="h1" className="gallery-title">
            ODRA<span>OPS</span> Assets
          </Typography>
          <Typography component="p" className="gallery-subtitle">
            Manage all project images and documents in one place.
          </Typography>
        </div>}
        <Button
          variant="contained"
          className="gallery-primary-action"
          startIcon={<CloudUploadOutlinedIcon />}
          onClick={openUpload}
          disabled={projectsLoading || projects.length === 0}
        >
          {openFolder ? "Upload Files" : "Upload"}
        </Button>
      </header>

      <Tabs
        className="gallery-tabs"
        value={tab}
        onChange={(_event, value) => changeTab(value)}
        aria-label="Asset type"
      >
        <Tab icon={<ImageOutlinedIcon />} iconPosition="start" label="Images" />
        <Tab icon={<ArticleOutlinedIcon />} iconPosition="start" label="Files" />
        <Tab icon={<FolderIcon />} iconPosition="start" label="Folders" onClick={() => showFolder(null)} />
      </Tabs>

      {showFolders ? (
        <AssetFolders
          isFounder={canDeleteAssets}
          currentUserId={currentUserId}
          refreshKey={refreshKey}
          onOpen={showFolder}
        />
      ) : <section
        className={`gallery-panel${dragging ? " gallery-panel--dragging" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
        }}
        onDrop={handleDrop}
      >
        <div className="gallery-panel-heading">
          <div className="gallery-panel-title-wrap">
            {openFolder
              ? <Icon variant="folder-open" size="xl" gradient={null} />
              : assetType === "image" ? <ImageOutlinedIcon /> : <ArticleOutlinedIcon />}
            <div>
              <Typography component="h2" className="gallery-panel-title">
                {openFolder ? `${openFolder.name} Files` : assetType === "image" ? "Project Images" : "Project Files"}
              </Typography>
              <Typography component="p" className="gallery-item-count">
                {total} {assetType === "image" ? "Images" : "Files"}
              </Typography>
            </div>
          </div>

          <div className="gallery-controls">
            <Input
              className="gallery-search-input"
              size="md"
              icon="search"
              placeholder={openFolder ? `Search in ${openFolder.name}...` : `Search ${assetType === "image" ? "images" : "files"}...`}
              value={search}
              onChange={(event) => { setSearch(event.target.value); setFolderPage(1); }}
              aria-label={`Search ${assetType}s`}
            />
            <Input
              className="gallery-filter"
              select
              value={typeFilter}
              onChange={(event) => { const { value } = event.target; setTypeFilters((current) => ({ ...current, [assetType]: value })); setFolderPage(1); }}
              aria-label={`Filter ${assetType}s by type`}
              size="sm"
            >
              <option value="">{openFolder ? "All Formats" : assetType === "image" ? "All Images" : "All Files"}</option>
              {Object.entries(assetType === "image" ? IMAGE_FILTERS : FILE_TYPES).map(([value, { label }]) => <option value={value} key={value}>{label}</option>)}
            </Input>
            {openFolder && (
              <Input
                className="gallery-filter"
                select
                value={folderSort}
                onChange={(event) => { setFolderSort(event.target.value); setFolderPage(1); }}
                aria-label="Sort files"
                size="sm"
              >
                <option value="newest">Date Modified</option>
                <option value="name">Name</option>
                <option value="size">Size</option>
              </Input>
            )}
          </div>
        </div>

        {loading ? (
          <div className="gallery-empty-state" aria-label="Loading assets">
            <CircularProgress size="2rem" />
          </div>
        ) : loadError ? (
          <div className="gallery-empty-state" role="alert">
            <Typography component="h3" className="gallery-empty-title">
              Could not load {assetType === "image" ? "images" : "files"}
            </Typography>
            <Typography component="p" className="gallery-empty-description">
              {loadError}
            </Typography>
            <Button
              variant="outlined"
              className="gallery-secondary-action"
              onClick={() => setRefreshKey((current) => current + 1)}
            >
              Retry
            </Button>
          </div>
        ) : assets.length ? (
          assetType === "image" ? (
            <div className="gallery-image-grid">
              {assets.map((asset) => (
                <div className="gallery-image-card" key={asset.assetId}>
                  <button
                    type="button"
                    className="gallery-image-open"
                    aria-label={`Preview ${asset.originalName || "image"}`}
                    onClick={() => setPreviewAsset(asset)}
                  >
                    <img
                      src={asset.thumbnailUrl || asset.imageUrl}
                      alt={asset.originalName || "Project asset"}
                      loading="lazy"
                    />
                  </button>
                  <div className="gallery-image-overlay">
                    <Tooltip title={asset.originalName || projectNames.get(getProjectId(asset)) || "Project image"} truncate className="gallery-image-name">
                      {asset.originalName || projectNames.get(getProjectId(asset)) || "Project image"}
                    </Tooltip>
                    {canDelete(asset) && (
                    <Tooltip title="Delete image">
                      <IconButton
                        size="small"
                        aria-label="Delete image"
                        onClick={() => setDeleteTargets([asset])}
                        className="gallery-image-delete"
                      >
                        <DeleteOutlineOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    )}
                  </div>
                </div>
              ))}
              <button type="button" className="gallery-upload-tile" onClick={openUpload}>
                <AddPhotoAlternateOutlinedIcon />
                <strong>Upload Images</strong>
                <span>JPG, PNG, WEBP (Up to 10MB)</span>
              </button>
            </div>
          ) : (
            <>
              {selectedAssets.length > 0 && (
                <div className="gallery-selection" role="status">
                  <span>{selectedAssets.length} selected</span>
                  <Button variant="outlined" size="compact" onClick={() => setSelectedIds([])}>Clear</Button>
                  <Button variant="outlined" size="compact" onClick={() => setDeleteTargets(selectedAssets)}>Delete selected</Button>
                </div>
              )}
              <div className="gallery-file-table-wrap">
                <table className="gallery-file-table">
                  <thead>
                    <tr>
                      <th>
                        <Checkbox
                          aria-label="Select all files"
                          checked={deletableAssets.length > 0 && selectedAssets.length === deletableAssets.length}
                          disabled={!deletableAssets.length}
                          onChange={(event) => setSelectedIds(event.target.checked ? deletableAssets.map((asset) => asset.assetId) : [])}
                        />
                      </th>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Size</th>
                      <th>Uploaded On</th>
                      {openFolder && <th>Uploaded By</th>}
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assets.map((asset) => {
                      const name = asset.originalName || "Project file";
                      const type = FILE_TYPES[asset.fileType] || { label: "FILE", tone: "gray" };
                      return (
                        <tr key={asset.assetId}>
                          <td>
                            <Checkbox
                              aria-label={`Select ${name}`}
                              checked={selectedIds.includes(asset.assetId)}
                              disabled={!canDelete(asset)}
                              onChange={() => toggleSelected(asset.assetId)}
                            />
                          </td>
                          <td>
                            <div className="gallery-file-name">
                              {openFolder
                                ? <span className={`gallery-file-icon gallery-file-icon--${type.tone}`} aria-hidden="true">{asset.fileType === "pdf" ? <PictureAsPdfOutlinedIcon fontSize="inherit" /> : <DescriptionOutlinedIcon fontSize="inherit" />}</span>
                                : <span className={`gallery-file-badge gallery-file-badge--${type.tone}`} aria-hidden="true">{type.label}</span>}
                              <Tooltip title={name} truncate>{name}</Tooltip>
                            </div>
                          </td>
                          <td><StatusChips variant="compact" tone={type.tone === "red" ? "orange" : type.tone} label={type.label} /></td>
                          <td>{formatSize(asset.sizeMB)}</td>
                          <td>{formatDate(asset.uploadedOn)}</td>
                          {openFolder && <td className="gallery-file-uploader">{asset.uploaderName || "-"}</td>}
                          <td>
                            <div className="gallery-file-actions">
                              <Tooltip title="Download file">
                                <IconButton
                                  component="a"
                                  href={asset.fileUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  size="small"
                                  aria-label={`Download ${name}`}
                                >
                                  <DownloadOutlinedIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <RoundIconButton icon="more-horiz" aria-label={`More actions for ${name}`} aria-haspopup="menu" disabled={sharing} onClick={(event) => setMenu({ anchorEl: event.currentTarget, asset })} />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : (
          <div className="gallery-empty-state">
            <div className="gallery-empty-icon">
              {assetType === "image" ? <AddPhotoAlternateOutlinedIcon /> : <FolderOpenOutlinedIcon />}
            </div>
            <Typography component="h3" className="gallery-empty-title">
              {debouncedSearch || typeFilter
                ? `No ${assetType === "image" ? "images" : "files"} found`
                : `No ${assetType === "image" ? "images" : "files"} yet`}
            </Typography>
            <Typography component="p" className="gallery-empty-description">
              {debouncedSearch || typeFilter
                ? "Try another search or filter."
                : `Upload ${assetType === "image" ? "project images" : "project files"} to keep everything organized.`}
            </Typography>
            {!debouncedSearch && !typeFilter && (
              <Button
                variant="contained"
                className="gallery-primary-action"
                startIcon={<CloudUploadOutlinedIcon />}
                onClick={openUpload}
                disabled={projectsLoading || projects.length === 0}
              >
                Upload {assetType === "image" ? "Images" : "Files"}
              </Button>
            )}
          </div>
        )}

        {openFolder && !loading && !loadError && total > 0 && (
          <div className="gallery-pagination">
            <span role="status">Showing {(folderPage - 1) * FOLDER_PAGE_SIZE + 1}-{(folderPage - 1) * FOLDER_PAGE_SIZE + assets.length} of {total} {total === 1 ? "file" : "files"}</span>
            <nav aria-label="File pages">
              <Button variant="neutral" size="small" disabled={folderPage === 1} onClick={() => setFolderPage(folderPage - 1)}>Previous</Button>
              {pageNumbers(folderPage, folderPages).map((number, index) => (number
                ? <Button key={number} variant="neutral" size="small" className={number === folderPage ? "gallery-pagination__current" : undefined} aria-label={`Page ${number}`} aria-current={number === folderPage ? "page" : undefined} onClick={() => setFolderPage(number)}>{number}</Button>
                : <span key={`gap-${index}`} aria-hidden="true">…</span>))}
              <Button variant="neutral" size="small" disabled={folderPage >= folderPages} onClick={() => setFolderPage(folderPage + 1)}>Next</Button>
            </nav>
          </div>
        )}

        {hasMore && !loading && (
          <div className="gallery-load-more">
            <Button
              variant="outlined"
              className="gallery-secondary-action"
              onClick={loadMore}
              disabled={loadingMore}
              startIcon={loadingMore ? <CircularProgress size="1rem" /> : null}
            >
              {loadingMore ? "Loading..." : "Load more"}
            </Button>
          </div>
        )}
      </section>}

      <Dialog
        open={uploadOpen}
        onClose={() => !uploading && setUploadOpen(false)}
        fullWidth
        maxWidth="sm"
      >
        <form onSubmit={handleUpload}>
          <DialogTitle className="gallery-dialog-title">
            Upload {assetType === "image" ? "images" : "files"}
            <IconButton
              aria-label="Close upload dialog"
              onClick={() => setUploadOpen(false)}
              disabled={uploading}
            >
              <CloseOutlinedIcon />
            </IconButton>
          </DialogTitle>
          <DialogContent className="gallery-dialog-content">
            <Input
              className="gallery-dialog-input"
              label="Project"
              select
              value={uploadProjectId}
              onChange={(event) => setUploadProjectId(event.target.value)}
              disabled={uploading || projectsLoading}
              required
            >
              <option value="" disabled>Select a project</option>
              {projects.map((project) => (
                <option value={project._id} key={project._id}>
                  {project.title}
                </option>
              ))}
            </Input>

            {assetType === "file" && (
              <Input
                className="gallery-dialog-input"
                label="Folder"
                select
                value={uploadFolderId}
                onChange={(event) => setUploadFolderId(event.target.value)}
                disabled={uploading}
              >
                <option value="">No folder</option>
                {/* The open folder is listed even before the folders have loaded. */}
                {openFolder && !uploadFolders.some((folder) => folder.folderId === openFolder.folderId) && <option value={openFolder.folderId}>{openFolder.name}</option>}
                {uploadFolders.map((folder) => <option value={folder.folderId} key={folder.folderId}>{folder.name}</option>)}
              </Input>
            )}

            <Input
              className="gallery-dialog-input"
              label="Tags (comma-separated)"
              placeholder="e.g. foundation, site progress"
              value={tagsInput}
              onChange={(event) => setTagsInput(event.target.value)}
              disabled={uploading}
            />

            <input
              ref={fileInputRef}
              className="gallery-file-input"
              type="file"
              accept={fileAccept}
              multiple
              onChange={(event) => {
                chooseFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <button
              type="button"
              className="gallery-dialog-file-picker"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              <CloudUploadOutlinedIcon />
              <span>{selectedFiles.length
                ? `${selectedFiles.length} file(s) selected`
                : `Choose ${assetType === "image" ? "images" : "files"}`}</span>
              <small>Maximum 10 MB per file</small>
            </button>

            {selectedFiles.length > 0 && (
              <div className="gallery-selected-files">
                {selectedFiles.map((file, index) => (
                  <Typography key={`${file.name}-${index}`} component="div">
                    {file.name} <span>{formatSize(file.size / (1024 * 1024))}</span>
                  </Typography>
                ))}
              </div>
            )}
            {uploadProgress && (
              <Typography className="gallery-upload-progress" role="status">
                {uploadProgress}
              </Typography>
            )}
          </DialogContent>
          <DialogActions className="gallery-dialog-actions">
            <Button onClick={() => setUploadOpen(false)} disabled={uploading} variant="primary">
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              className="gallery-primary-action"
              disabled={uploading || projectsLoading}
              state={uploading ? "running" : undefined}
              startIcon={!uploading && <CloudUploadOutlinedIcon />}
            >
              {uploading ? "Uploading..." : "Upload"}
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      <AssetActionsMenu
        anchorEl={menu?.anchorEl}
        label="File actions"
        onClose={() => setMenu(null)}
        onRename={menu && canDelete(menu.asset) ? () => openRename(menu.asset) : undefined}
        onShare={() => shareAsset(menu.asset)}
        onDelete={menu && canDelete(menu.asset) ? () => setDeleteTargets([menu.asset]) : undefined}
      />

      <ConfirmDialog
        open={Boolean(renaming)}
        onClose={() => !renameBusy && setRenaming(null)}
        title="Rename File"
        closeLabel="Close"
        closeIcon="close"
        closeDisabled={renameBusy}
        size="xs"
        actions={<>
          <Button variant="outlined" disabled={renameBusy} onClick={() => setRenaming(null)}>Cancel</Button>
          <Button type="submit" form="asset-rename-form" variant="contained" disabled={renameBusy} state={renameBusy ? "running" : undefined}>Save</Button>
        </>}
      >
        <form id="asset-rename-form" onSubmit={saveRename} noValidate>
          <Input
            size="free"
            required
            label="File Name"
            maxLength={200}
            suffix={renaming?.extension}
            value={renaming?.name || ""}
            disabled={renameBusy}
            onChange={(event) => { const { value } = event.target; setRenaming((current) => ({ ...current, name: value, error: "" })); }}
            validationState={renaming?.error ? "error" : undefined}
            validationMessage={renaming?.error || undefined}
          />
        </form>
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteTargets.length > 0}
        onClose={() => !deleting && setDeleteTargets([])}
        title={deleteTargets.length > 1 ? `Delete ${deleteTargets.length} files?` : `Delete ${assetType === "image" ? "image" : "file"}?`}
        size="xs"
        actions={<>
          <Button variant="outlined" disabled={deleting} onClick={() => setDeleteTargets([])}>Cancel</Button>
          <Button variant="contained" disabled={deleting} state={deleting ? "running" : undefined} onClick={confirmDelete}>Delete</Button>
        </>}
      >
        <span>{deleteTargets.length > 1 ? "These files" : deleteTargets[0]?.originalName || "This item"} will be removed permanently.</span>
      </ConfirmDialog>

      <Dialog
        open={Boolean(previewAsset)}
        onClose={() => setPreviewAsset(null)}
        maxWidth="lg"
        fullWidth
      >
        {previewAsset && (
          <>
            <DialogTitle className="gallery-dialog-title">
              {previewAsset.originalName || "Project image"}
              <IconButton aria-label="Close image preview" onClick={() => setPreviewAsset(null)}>
                <CloseOutlinedIcon />
              </IconButton>
            </DialogTitle>
            <DialogContent className="gallery-preview-content">
              <img
                className="gallery-preview-image"
                src={previewAsset.imageUrl}
                alt={previewAsset.originalName || "Project image"}
              />
              <Typography className="gallery-preview-meta">
                {projectNames.get(getProjectId(previewAsset)) || "Project"} - {formatDate(previewAsset.uploadedOn)}
              </Typography>
              {previewAsset.tags?.length > 0 && (
                <Typography className="gallery-preview-meta">
                  Tags: {previewAsset.tags.join(", ")}
                </Typography>
              )}
            </DialogContent>
          </>
        )}
      </Dialog>
    </div>
  );
}
