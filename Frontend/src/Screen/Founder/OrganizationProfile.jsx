
import { useEffect, useMemo, useRef, useState } from "react"
import { useDispatch } from "react-redux";
import { updateUser } from "../../redux/slices/authSlice";
import { useNavigate } from "react-router-dom";
import { Avatar, Box, CircularProgress, MenuItem, TextField, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import usePopup from "../../contexts/usePopup";
import axiosInstance from "../../utils/axiosInstance";
import { Dialog, DialogContent } from "@mui/material";
import AddPhotoAlternateOutlinedIcon from "@mui/icons-material/AddPhotoAlternateOutlined";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import CameraCapture from "../../Components/atoms/CameraCapture/CameraCapture";
import { getAssets } from "../../services/assetService";
import "./OrganizationProfile.css";

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

export default function OrganizationProfile() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { showPopup } = usePopup();
  const fileInputRef = useRef(null);
  const galleryRequestRef = useRef(0);
  const [organization, setOrganization] = useState({ name: "", logoUrl: null });
  const [name, setName] = useState("");
  const [selectedLogo, setSelectedLogo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryProjects, setGalleryProjects] = useState([]);
  const [galleryProjectId, setGalleryProjectId] = useState("");
  const [galleryAssets, setGalleryAssets] = useState([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [galleryError, setGalleryError] = useState("");

  useEffect(() => {
    let active = true;
    axiosInstance.get("/profile/organization")
      .then(({ data }) => {
        if (!active) return;
        const profile = data.organization || {};
        setOrganization(profile);
        setName(profile.name || "");
        dispatch(updateUser({ organizationName: profile.name || "" }));
      })
      .catch((error) => {
        if (!active) return;
        showPopup({ variant: "error", title: "Could not load profile", message: error.response?.data?.message || "Please try again." });
      })
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [dispatch, showPopup]);
  const [logoDialogOpen, setLogoDialogOpen] = useState(false);
  const [cameraCaptureOpen, setCameraCaptureOpen] = useState(false);

  function closeLogoDialog() {
    setCameraCaptureOpen(false);
    setLogoDialogOpen(false);
  }

  async function loadProjectAssets(projectId) {
    const requestId = ++galleryRequestRef.current;
    setGalleryProjectId(projectId);
    setGalleryAssets([]);
    setGalleryError("");
    if (!projectId) return;
    setGalleryLoading(true);
    try {
      const response = await getAssets({ projectId, assetType: "image", page: 1, limit: 100 });
      if (requestId === galleryRequestRef.current) {
        setGalleryAssets((response.assets || []).filter((asset) => String(asset.projectId) === String(projectId)));
      }
    } catch (error) {
      if (requestId === galleryRequestRef.current) {
        setGalleryError(error.response?.data?.message || "Could not load this project's gallery.");
      }
    } finally {
      if (requestId === galleryRequestRef.current) setGalleryLoading(false);
    }
  }

  async function openOdraOpsGallery() {
    galleryRequestRef.current += 1;
    closeLogoDialog();
    setGalleryOpen(true);
    setGalleryLoading(true);
    setGalleryError("");
    try {
      const { data } = await axiosInstance.get("/projects");
      const projects = data.projects || [];
      setGalleryProjects(projects);
      if (!projects.length) {
        setGalleryProjectId("");
        setGalleryAssets([]);
        return;
      }
      await loadProjectAssets(String(projects[0]._id));
    } catch (error) {
      setGalleryError(error.response?.data?.message || "Could not load your projects.");
    } finally {
      setGalleryLoading(false);
    }
  }

  function openLogoOptions() {
    setCameraCaptureOpen(false);
    setLogoDialogOpen(true);
  }

  function selectImage(file) {
    if (!file) return false;
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      showPopup({ variant: "error", title: "Unsupported file", message: "Choose a JPG, PNG, or WEBP image." });
      return false;
    }
    if (file.size > MAX_LOGO_BYTES) {
      showPopup({ variant: "error", title: "Image too large", message: "Choose an image that is 5 MB or smaller." });
      return false;
    }
    setSelectedLogo(file);
    return true;
  }

  function openCameraCapture() {
    setLogoDialogOpen(false);
    setCameraCaptureOpen(true);
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!name.trim()) {
      showPopup({ variant: "error", title: "Organization name required", message: "Enter an organization name before saving." });
      return;
    }
    const formData = new FormData();
    formData.append("name", name.trim());
    if (selectedLogo instanceof Blob) {
      formData.append("logo", selectedLogo);
    } else if (selectedLogo?.type === "gallery") {
      formData.append("galleryAssetId", selectedLogo.asset.assetId);
    }
    setSaving(true);
    try {
      const { data } = await axiosInstance.patch("/profile/organization", formData);
      const profile = data.organization || {};
      setOrganization(profile);
      setName(profile.name || name.trim());
      setSelectedLogo(null);
      dispatch(updateUser({ organizationName: profile.name || name.trim() }));
      window.dispatchEvent(new CustomEvent("profile:updated", { detail: { name: profile.name || name.trim(), avatarUrl: profile.logoThumbnailUrl || null } }));
      showPopup({ variant: "success", title: "Changes saved", message: data.message || "Your organization profile has been updated." });
    } catch (error) {
      showPopup({ variant: "error", title: "Save failed", message: error.response?.data?.message || "Could not update your organization profile. Please try again." });
    } finally {
      setSaving(false);
    }
  }

  const selectedLogoUrl = useMemo(
    () => selectedLogo instanceof Blob ? URL.createObjectURL(selectedLogo) : selectedLogo?.type === "gallery" ? selectedLogo.asset.thumbnailUrl || selectedLogo.asset.imageUrl : null,
    [selectedLogo]
  );
  useEffect(() => () => { if (selectedLogoUrl) URL.revokeObjectURL(selectedLogoUrl); }, [selectedLogoUrl]);
  const logoUrl = selectedLogoUrl || organization.logoUrl;

  return (
    <>
    <main className="organization-profile">
      <Box className="organization-profile__heading">
        <Button iconOnly border={false} hover={false} aria-label="Back to dashboard" onClick={() => navigate(-1)} className="organization-profile__back"><ArrowBackRoundedIcon /></Button>
        <Box>
          <Typography component="h1">Organisation Profile</Typography>
          <Typography component="p">Update your organisation details and logo. This information will be used across your reports and projects.</Typography>
        </Box>
      </Box>
      <Box component="form" className="organization-profile__form" onSubmit={handleSave}>
        {loading ? <Box sx={{ minHeight: 240, display: "grid", placeItems: "center" }}><CircularProgress /></Box> : <>
          <Box className="organization-profile__details">
            <button className="organization-profile__logo-picker" type="button" onClick={openLogoOptions} aria-label="Upload organization logo">
              <Avatar className="organization-profile__logo-circle" src={logoUrl || undefined} alt="Organization logo" sx={{ width: 128, height: 128 }}>{!logoUrl && <AddRoundedIcon />}</Avatar>
              <span className="organization-profile__logo-add"><AddRoundedIcon /></span>
              <span className="organization-profile__logo-title">Upload Organisation Logo</span>
              <span className="organization-profile__logo-hint">PNG, JPG or WEBP (up to 5 MB)</span>
            </button>
            <Box className="organization-profile__fields">
              <Input id="organization-name" value={name} onChange={(event) => setName(event.target.value)} label="Organisation Name" placeholder="Enter organisation name" maxLength={120} />
              <Typography component="p">This name will be displayed across your workspace.</Typography>
            </Box>
          </Box>

          <Button type="submit" variant="contained" disabled={saving} className="organization-profile__save">{saving ? "Saving…" : "Save Changes"}</Button>
        </>}
      </Box>
    </main>


      <input
        ref={fileInputRef}
        className="organization-profile__file-input"
        type="file"
        accept="image/png,image/jpeg,image/svg+xml"
        onChange={(event) => selectImage(event.target.files?.[0])}
      />

      <Dialog
        open={logoDialogOpen}
        onClose={closeLogoDialog}
        maxWidth="md"
        fullWidth
        PaperProps={{ className: "organization-logo-dialog" }}
      >
        <Box className="organization-logo-dialog__heading">
          <Typography component="h2">Add Organisation Logo</Typography>
          <Button iconOnly border={false} aria-label="Close logo options" onClick={closeLogoDialog}>
            <CloseRoundedIcon />
          </Button>
        </Box>

        <DialogContent className="organization-logo-dialog__options">
          <button
            type="button"
            className="organization-logo-option"
            onClick={openOdraOpsGallery}
          >
            <span className="organization-logo-option__icon"><AddPhotoAlternateOutlinedIcon /></span>
            <strong>ODRAOPS Gallery</strong>
            <span>Choose a logo from ODRAOPS</span>
          </button>
          <button type="button" className="organization-logo-option" onClick={() => fileInputRef.current?.click()}>
            <span className="organization-logo-option__icon"><ImageOutlinedIcon /></span>
            <strong>Choose from Gallery</strong>
            <span>Upload an image from your device</span>
          </button>
          <button type="button" className="organization-logo-option" onClick={openCameraCapture}>
            <span className="organization-logo-option__icon"><PhotoCameraOutlinedIcon /></span>
            <strong>Take Photo</strong>
            <span>Capture a new photo</span>
          </button>
        </DialogContent>
      </Dialog>
      <Dialog open={galleryOpen} onClose={() => setGalleryOpen(false)} maxWidth="md" fullWidth>
        <Box className="organization-gallery-dialog">
          <Box className="organization-gallery-dialog__heading">
            <Typography component="h2">ODRAOPS Gallery</Typography>
            <Button iconOnly border={false} aria-label="Close ODRAOPS Gallery" onClick={() => setGalleryOpen(false)}>
              <CloseRoundedIcon />
            </Button>
          </Box>
          {galleryProjects.length > 0 && <TextField
            select
            fullWidth
            size="small"
            label="Project"
            value={galleryProjectId}
            onChange={(event) => loadProjectAssets(event.target.value)}
            sx={{ mb: 2 }}
          >
            {galleryProjects.map((project) => <MenuItem key={project._id} value={String(project._id)}>{project.title || project.name || "Project"}</MenuItem>)}
          </TextField>}
          {galleryLoading ? <Box className="organization-gallery-dialog__state"><CircularProgress size={24} /><Typography>Loading project photos…</Typography></Box>
            : galleryError ? <Typography role="alert" color="error">{galleryError}</Typography>
              : !galleryProjects.length ? <Typography>No projects are available.</Typography>
                : !galleryAssets.length ? <Typography>No uploaded images in this project's gallery.</Typography>
                  : <Box className="organization-gallery-dialog__grid">{galleryAssets.map((asset) => <button key={asset.assetId} type="button" aria-label={`Use ${asset.originalName || "project photo"} as organization logo`} onClick={() => { setSelectedLogo({ type: "gallery", asset }); setGalleryOpen(false); }}>
                    <img src={asset.thumbnailUrl || asset.imageUrl} alt={asset.originalName || "Project photo"} />
                    <span>{asset.originalName || "Project photo"}</span>
                  </button>)}</Box>}
        </Box>
      </Dialog>
      <CameraCapture
        open={cameraCaptureOpen}
        facingMode="user"
        title="Take Photo"
        cropImage={true}
        onCapture={selectImage}
        onClose={(reason) => {
          setCameraCaptureOpen(false);
          setLogoDialogOpen(reason === "cancel");
        }}
      />
    </>
  );
}
