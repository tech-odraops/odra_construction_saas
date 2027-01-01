import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { selectRole } from "../../redux/slices/authSlice";
import Button from "../../Components/atoms/Button/Button";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import DeletionRequestNotice from "../../Components/molecules/DeletionRequest/DeletionRequestNotice";
import RequestDeleteDialog from "../../Components/molecules/DeletionRequest/RequestDeleteDialog";
import usePopup from "../../contexts/usePopup";
import axios from "../../utils/axiosInstance";
import "./MaterialDeleteActions.css";

// More actions on a material: the Founder deletes it (or reviews a Site
// Engineer's delete request); a Site Engineer requests the delete.
// Deleting affects only this location's site. The server blocks deleting a
// material that an indent or PO of the site was raised against.
export default function MaterialDeleteActions({ materialId, materialName, locationId, openOnMount = false, onDeleted }) {
  const role = useSelector(selectRole);
  const isFounder = role === "Founder";
  const { showPopup } = usePopup();
  // Opened straight away when a delete-request notification links here.
  const [open, setOpen] = useState(openOnMount);
  const [requestOpen, setRequestOpen] = useState(false);
  const [material, setMaterial] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !materialId) return undefined;
    let active = true;
    setLoading(true);
    setError("");
    axios.get(`/inventory/materials/${encodeURIComponent(materialId)}`)
      .then(({ data }) => { if (active) setMaterial(data.material || null); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message || "The material could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, materialId]);

  // The material is shared, so a pending request may be about another site.
  const pending = material?.deletionRequest?.requestedAt ? material.deletionRequest : null;
  const request = pending && (!pending.locationId || String(pending.locationId) === String(locationId)) ? pending : null;
  const close = () => { if (!busy) setOpen(false); };

  const run = async (action) => {
    if (busy) return;
    setBusy(action);
    setError("");
    try {
      const base = `/inventory/materials/${encodeURIComponent(materialId)}`;
      if (action === "reject") {
        const { data } = await axios.post(`${base}/deletion-request/reject`);
        setMaterial(data.material || null);
        showPopup({ variant: "success", title: "Delete request rejected", message: "The Site Engineer was told." });
        return;
      }
      const { data } = action === "approve"
        ? await axios.post(`${base}/deletion-request/approve`, { locationId })
        : await axios.delete(base, { params: { locationId } });
      showPopup({ variant: "success", title: "Material deleted", message: data?.message || `${materialName} was deleted.` });
      setOpen(false);
      onDeleted?.();
    } catch (requestError) {
      // For example: "Can't delete Cement: it is used by indent MT005."
      setError(requestError.response?.data?.message || "Please try again.");
    } finally {
      setBusy("");
    }
  };

  const sendRequest = async (reason) => {
    try {
      const { data } = await axios.post(`/inventory/materials/${encodeURIComponent(materialId)}/deletion-request`, { reason, locationId });
      setMaterial(data.material || null);
      showPopup({ variant: "success", title: "Delete request sent", message: "The Founder will review it." });
      return true;
    } catch (requestError) {
      showPopup({ variant: "error", title: "Request not sent", message: requestError.response?.data?.message || "Please try again." });
      return false;
    }
  };

  if (!materialId) return null;

  return <>
    <RoundIconButton icon="more-vert" aria-label={`More actions for ${materialName}`} aria-haspopup="dialog" onClick={() => setOpen(true)} />
    <Dialog
      open={open}
      onClose={close}
      size="xs"
      title="Material actions"
      subtitle={materialName}
      closeLabel="Close material actions"
      closeDisabled={Boolean(busy)}
      actions={!loading && material && !request ? (isFounder
        ? <Button variant="contained" disabled={Boolean(busy)} state={busy === "delete" ? "running" : undefined} onClick={() => run("delete")}>Delete material</Button>
        : <Button variant="contained" onClick={() => setRequestOpen(true)}>Request delete</Button>) : undefined}
    >
      {loading ? (
        <div aria-label="Loading material" role="status"><Skeleton width="80%" /><Skeleton width="60%" /></div>
      ) : request ? (
        <DeletionRequestNotice
          request={request}
          itemLabel={materialName}
          canReview={isFounder}
          busy={busy}
          onApprove={() => run("approve")}
          onReject={() => run("reject")}
        />
      ) : material && (
        <p className="material-delete__hint">
          {isFounder
            ? "Deleting removes the material and its stock history from this site only. It can't be deleted once an indent or PO of this site uses it."
            : "Added this by mistake? Ask the Founder to delete it."}
        </p>
      )}
      {error && <p className="material-delete__error" role="alert">{error}</p>}
    </Dialog>
    <RequestDeleteDialog
      open={requestOpen}
      itemLabel={materialName}
      onClose={() => setRequestOpen(false)}
      onSubmit={sendRequest}
    />
  </>;
}
