import { useEffect, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import usePopup from "../../contexts/usePopup";
import axiosInstance from "../../utils/axiosInstance";
import SiteEngineerMembershipActions from "./SiteEngineerMembershipActions";
import "./ManageSiteMembersMobile.css";

const SEARCH_DELAY_MS = 300;

// "Manage Site Members" card for phones and tablets: search, assign, invite and the assigned list.
export default function ManageSiteMembersMobile({ projectId, engineers, assignedIds, onAssigned, onMembersChanged, onInvite }) {
  const { showPopup } = usePopup();
  const [search, setSearch] = useState("");
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [assigningId, setAssigningId] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const query = search.trim();

  useEffect(() => {
    setMembers([]);
    setError("");
    setLoading(Boolean(query));
    if (!query) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { data } = await axiosInstance.get("/site-members", { params: { search: query } });
        if (active) setMembers((data?.members || []).filter((member) => member.role === "Site Engineer"));
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.message || "Could not search site engineers.");
      } finally {
        if (active) setLoading(false);
      }
    }, SEARCH_DELAY_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, reloadKey]);

  const assign = async (member) => {
    if (assigningId) return;
    setAssigningId(member._id);
    try {
      await axiosInstance.post(`/site-members/projects/${projectId}/assign`, { userId: member._id });
      onAssigned(member);
      setSearch("");
      showPopup({ title: "Site engineer assigned", message: `${member.name} was assigned to this project.`, variant: "success" });
    } catch (requestError) {
      showPopup({ title: "Could not assign", message: requestError.response?.data?.message || "Could not assign the site engineer.", variant: "error" });
    } finally {
      setAssigningId("");
    }
  };

  return (
    <section className="project-mobile__card manage-members" aria-labelledby="manage-members-title">
      <h2 id="manage-members-title" className="manage-members__title">Manage Site Members</h2>
      <p className="manage-members__muted">
        Search for an active Site Engineer in your organization and assign them to this project. New members must activate their account before they can be assigned.
      </p>

      <Input
        size="free"
        type="search"
        icon="search"
        label="Search Site Engineers"
        placeholder="Enter name or email"
        value={search}
        maxLength={100}
        autoComplete="off"
        onChange={(event) => setSearch(event.target.value)}
      />

      {query && (loading ? (
        <div className="manage-members__list" role="status" aria-label="Searching site engineers">
          {[0, 1].map((item) => <Skeleton key={item} width="100%" />)}
        </div>
      ) : error ? (
        <div className="manage-members__row" role="alert">
          <span className="manage-members__error">{error}</span>
          <Button variant="outlined" size="compact" onClick={() => setReloadKey((key) => key + 1)}>Try again</Button>
        </div>
      ) : !members.length ? (
        <p className="manage-members__muted" role="status">No active Site Engineers found for this search.</p>
      ) : (
        <ul className="manage-members__list" aria-label="Search results">
          {members.map((member) => (
            <li key={member._id} className="manage-members__row">
              <span className="manage-members__person">
                <strong>{member.name}</strong>
                <span className="manage-members__muted">{member.email}</span>
              </span>
              {assignedIds.has(String(member._id)) ? (
                <StatusChips variant="compact" tone="green" label="Assigned" />
              ) : (
                <Button
                  variant="contained"
                  size="compact"
                  aria-label={`Assign ${member.name}`}
                  disabled={Boolean(assigningId)}
                  state={assigningId === member._id ? "running" : undefined}
                  onClick={() => assign(member)}
                >
                  Assign
                </Button>
              )}
            </li>
          ))}
        </ul>
      ))}

      <div className="manage-members__assigned">
        <h3 className="manage-members__subtitle">Currently assigned site engineers</h3>
        {engineers.length ? (
          <ul className="manage-members__list">
            {engineers.map((engineer, index) => (
              <li key={engineer?._id || index} className="manage-members__row">
                <span className="manage-members__person">
                  <strong>{engineer?.name || "Site Engineer"}</strong>
                  {engineer?.email && <a className="manage-members__muted" href={`mailto:${engineer.email}`}>{engineer.email}</a>}
                </span>
                <SiteEngineerMembershipActions projectId={projectId} engineer={engineer} onChanged={onMembersChanged} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="manage-members__muted">No site engineers assigned yet.</p>
        )}
      </div>

      <Button variant="outlined" icon="plus-math" fullWidth onClick={onInvite}>Invite New Member</Button>
    </section>
  );
}
