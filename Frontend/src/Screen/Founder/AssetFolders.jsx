import { useCallback, useEffect, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import { Icon } from "../../Components/atoms/Icon/Icon";
import Input from "../../Components/atoms/Input/Input";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import usePopup from "../../contexts/usePopup";
import { createFolder, deleteFolder, getFolders, renameFolder } from "../../services/assetService";
import AssetActionsMenu from "./AssetActionsMenu";
import "./AssetFolders.css";

const errorMessage = (error) => error.response?.data?.message || "Please try again.";
const fileCountLabel = (count) => `${count} ${count === 1 ? "File" : "Files"}`;

// The Folders tab of the Assets page. `onOpen(folder)` shows the files of one folder.
// With a `projectId`, only the ready-made folders and those holding files of that project are listed.
export default function AssetFolders({ isFounder, currentUserId, refreshKey, projectId, projectSelect, onClearProject, onOpen }) {
  const { showPopup } = usePopup();
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  // null while closed; `folder` is set when renaming.
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState("");
  const [menu, setMenu] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadFolders = useCallback(async (isActive = () => true) => {
    setLoading(true);
    setLoadError("");
    try {
      const list = await getFolders(projectId);
      if (isActive()) setFolders(projectId ? list.filter((folder) => folder.isDefault || folder.fileCount > 0) : list);
    } catch (error) {
      if (isActive()) setLoadError(errorMessage(error));
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    let active = true;
    loadFolders(() => active);
    return () => { active = false; };
  }, [loadFolders, refreshKey]);

  const openForm = (folder = null) => {
    setForm({ folder, name: folder?.name || "" });
    setFormError("");
  };

  const saveFolder = async (event) => {
    event.preventDefault();
    if (busy) return;
    const name = form.name.trim();
    if (!name) {
      setFormError("Folder name is required.");
      return;
    }
    setBusy(true);
    try {
      if (form.folder) await renameFolder(form.folder.folderId, name);
      else await createFolder(name);
      showPopup({ variant: "success", title: form.folder ? "Folder renamed" : "Folder created", message: `${name} has been saved.` });
      setForm(null);
      // A new folder is empty, so the project filter would hide it.
      if (projectId && !form.folder) onClearProject();
      else await loadFolders();
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await deleteFolder(deleteTarget.folderId);
      showPopup({ variant: "success", title: "Folder deleted", message: `${deleteTarget.name} has been removed.` });
      setDeleteTarget(null);
      await loadFolders();
    } catch (error) {
      showPopup({ variant: "error", title: "Folder could not be deleted", message: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const canManage = (folder) => isFounder || String(folder.createdBy) === String(currentUserId);
  const query = search.trim().toLowerCase();
  const visible = folders.filter((folder) => folder.name.toLowerCase().includes(query));

  return (
    <>
      <section className="gallery-panel">
        <div className="gallery-panel-heading">
          <div className="gallery-panel-title-wrap">
            <Icon variant="folder-open" size="xl" gradient={null} />
            <div>
              <h2 className="gallery-panel-title">Project Folders</h2>
              <p className="gallery-item-count">{loading ? <Skeleton width="4rem" /> : `${folders.length} ${folders.length === 1 ? "Folder" : "Folders"}`}</p>
            </div>
          </div>
          <div className="gallery-controls">
            <Input className="gallery-search-input" icon="search" placeholder="Search folders..." aria-label="Search folders" value={search} onChange={(event) => setSearch(event.target.value)} />
            {projectSelect}
          </div>
        </div>

        {loading ? (
          <div className="asset-folders__grid" aria-label="Loading folders" aria-busy="true">
            {[0, 1, 2].map((key) => <div className="asset-folders__card" key={key}><div className="asset-folders__open"><Icon variant="folder-open" size="xxl" gradient={null} /><Skeleton width="60%" /><Skeleton width="30%" /></div></div>)}
          </div>
        ) : loadError ? (
          <div className="gallery-empty-state" role="alert">
            <h3 className="gallery-empty-title">Could not load folders</h3>
            <p className="gallery-empty-description">{loadError}</p>
            <Button variant="outlined" onClick={() => loadFolders()}>Retry</Button>
          </div>
        ) : visible.length ? (
          <div className="asset-folders__grid">
            {visible.map((folder) => (
              <div className="asset-folders__card" key={folder.folderId}>
                <button type="button" className="asset-folders__open" onClick={() => onOpen(folder)}>
                  <Icon variant="folder-open" size="xxl" gradient={null} />
                  <span className="asset-folders__name">{folder.name}</span>
                  <span className="asset-folders__count">{fileCountLabel(folder.fileCount)}</span>
                </button>
                {canManage(folder) && <span className="asset-folders__more">
                  <RoundIconButton icon="more-vert" aria-label={`More actions for ${folder.name}`} aria-haspopup="menu" onClick={(event) => setMenu({ anchorEl: event.currentTarget, folder })} />
                </span>}
              </div>
            ))}
          </div>
        ) : (
          <div className="gallery-empty-state" role="status">
            <h3 className="gallery-empty-title">{query || projectId ? "No folders found" : "No folders yet"}</h3>
            <p className="gallery-empty-description">{query || projectId ? "Try another search or project filter." : "Create a folder to keep your files organized."}</p>
          </div>
        )}
      </section>

      <div className="asset-folders__footer">
        <Button variant="contained" size="compact" icon="plus-math" onClick={() => openForm()}>New Folder</Button>
      </div>

      <Dialog
        open={Boolean(form)}
        onClose={() => !busy && setForm(null)}
        title={form?.folder ? "Rename Folder" : "Create Folder"}
        closeLabel="Close"
        closeIcon="close"
        closeDisabled={busy}
        size="xs"
      >
        <form className="asset-folders__form" onSubmit={saveFolder} noValidate>
          <Input
            size="free"
            required
            label="Folder Name"
            placeholder="Enter name"
            maxLength={60}
            value={form?.name || ""}
            disabled={busy}
            onChange={(event) => { const { value } = event.target; setForm((current) => ({ ...current, name: value })); setFormError(""); }}
            validationState={formError ? "error" : undefined}
            validationMessage={formError || undefined}
          />
          <Button type="submit" variant="contained" size="compact" disabled={busy} state={busy ? "running" : undefined}>Save</Button>
        </form>
      </Dialog>

      <AssetActionsMenu
        anchorEl={menu?.anchorEl}
        label="Folder actions"
        onClose={() => setMenu(null)}
        onRename={() => openForm(menu.folder)}
        onDelete={() => setDeleteTarget(menu.folder)}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !busy && setDeleteTarget(null)}
        title="Delete folder?"
        size="xs"
        actions={<>
          <Button variant="outlined" disabled={busy} onClick={() => setDeleteTarget(null)}>Cancel</Button>
          <Button variant="contained" disabled={busy} state={busy ? "running" : undefined} onClick={confirmDelete}>Delete</Button>
        </>}
      >
        <span>{deleteTarget?.name} will be removed. Its files are kept and move to the Files tab.</span>
      </Dialog>
    </>
  );
}
