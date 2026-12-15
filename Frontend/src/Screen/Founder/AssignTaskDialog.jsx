import { forwardRef, useEffect, useState } from "react";
import { Dialog, Slide, useMediaQuery } from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import PersonAddAlt1RoundedIcon from "@mui/icons-material/PersonAddAlt1Rounded";
import PersonRoundedIcon from "@mui/icons-material/PersonRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import "./AssignTaskDialog.css";

const memberId = (member) => String((typeof member === "object" ? member?._id : member) || "");
const memberName = (member) => (typeof member === "object" ? member?.name : member) || "Site Engineer";

const SlideUp = forwardRef(function SlideUp(props, ref) {
  return <Slide direction="up" ref={ref} {...props} />;
});

// Bottom-sheet picker for a task's assignee (phones). Lists the project's site engineers,
// the only people the backend accepts as assignees.
export default function AssignTaskDialog({ open, members = [], value, onChange, onClose, onAddMembers, emptyText = "No site engineers are on this project yet." }) {
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) {
      setSearching(false);
      setQuery("");
    }
  }, [open]);

  const needle = query.trim().toLowerCase();
  const visibleMembers = members.filter((member) => !needle || [memberName(member), member?.email, member?.role]
    .filter(Boolean)
    .some((text) => String(text).toLowerCase().includes(needle)));

  const closeSearch = () => {
    setSearching(false);
    setQuery("");
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      className="assign-task-dialog"
      aria-labelledby="assign-task-dialog-title"
      // While searching, the sheet grows to nearly full height.
      PaperProps={{ className: searching ? "assign-task-dialog__sheet--expanded" : undefined }}
      TransitionComponent={SlideUp}
      transitionDuration={reduceMotion ? 0 : undefined}
    >
      <header className="assign-task-dialog__header">
        {searching ? (
          <>
            <button type="button" className="assign-task-dialog__icon-button" onClick={closeSearch} aria-label="Close search">
              <CloseRoundedIcon />
            </button>
            <input
              autoFocus
              className="assign-task-dialog__search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search Contacts"
              aria-label="Search contacts"
              autoComplete="off"
            />
          </>
        ) : (
          <>
            <h2 id="assign-task-dialog-title">Assign Task</h2>
            <button type="button" className="assign-task-dialog__icon-button" onClick={() => setSearching(true)} aria-label="Search contacts">
              <SearchRoundedIcon />
            </button>
            <button type="button" className="assign-task-dialog__icon-button" onClick={onClose} aria-label="Close assign task">
              <CloseRoundedIcon />
            </button>
          </>
        )}
      </header>

      <ul className="assign-task-dialog__list">
        {onAddMembers && (
          <li>
            <button type="button" className="assign-task-dialog__row assign-task-dialog__row--add" onClick={onAddMembers}>
              <span className="assign-task-dialog__avatar assign-task-dialog__avatar--add" aria-hidden="true"><PersonAddAlt1RoundedIcon /></span>
              <span className="assign-task-dialog__add-label">Add New Members</span>
            </button>
          </li>
        )}
        {visibleMembers.map((member) => {
          const id = memberId(member);
          const selected = Boolean(value) && id === String(value);
          return (
            <li key={id || memberName(member)}>
              <button
                type="button"
                className={`assign-task-dialog__row${selected ? " assign-task-dialog__row--selected" : ""}`}
                aria-pressed={selected}
                // Tapping the current assignee again clears the assignment.
                onClick={() => onChange(selected ? "" : id)}
              >
                <span className="assign-task-dialog__avatar" aria-hidden="true"><PersonRoundedIcon /></span>
                <span className="assign-task-dialog__text">
                  <span className="assign-task-dialog__name">{memberName(member)}</span>
                  {member?.role && <span>{member.role}</span>}
                  {member?.email && <span>{member.email}</span>}
                </span>
                {selected && <CheckCircleRoundedIcon className="assign-task-dialog__check" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
      </ul>

      {visibleMembers.length === 0 && (
        <p className="assign-task-dialog__empty">
          {needle ? "No members match your search." : emptyText}
        </p>
      )}
    </Dialog>
  );
}
