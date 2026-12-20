import { useState } from "react";
import { ListItemIcon, ListItemText, Menu, MenuItem } from "@mui/material";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import PersonRemoveOutlinedIcon from "@mui/icons-material/PersonRemoveOutlined";
import Button from "../../Components/atoms/Button/Button";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";
import SiteEngineerMembershipActions from "./SiteEngineerMembershipActions";
import "./SiteEngineerAvatars.css";

const initialsOf = (name) => String(name || "Site Engineer")
  .trim()
  .split(/\s+/)
  .slice(0, 2)
  .map((part) => part[0])
  .join("")
  .toUpperCase();

// Assigned Site Engineers as round avatars. Choosing one opens its options
// (a menu on desktop, a bottom sheet when `sheet` is set) with Move and Remove.
export default function SiteEngineerAvatars({ projectId, engineers, onChanged, sheet = false }) {
  const [anchor, setAnchor] = useState(null);
  const [selected, setSelected] = useState(null);
  const [action, setAction] = useState({ engineer: null, mode: "" });

  const people = engineers.filter((engineer) => engineer && typeof engineer === "object" && engineer._id);

  const openOptions = (event, engineer) => {
    setAnchor(event.currentTarget);
    setSelected(engineer);
  };
  const closeOptions = () => {
    setAnchor(null);
    setSelected(null);
  };
  const choose = (mode) => {
    const engineer = selected;
    closeOptions();
    setAction({ engineer, mode });
  };

  if (!people.length) {
    return <p className="site-member-avatars__empty">No site engineers assigned yet.</p>;
  }

  const selectedName = selected?.name || "Site Engineer";

  return (
    <>
      <ul className="site-member-avatars" aria-label="Assigned site engineers">
        {people.map((engineer) => {
          const name = engineer.name || "Site Engineer";
          const isOpen = String(selected?._id) === String(engineer._id);
          const avatar = (
            <button
              type="button"
              className={`site-member-avatars__button${isOpen ? " is-active" : ""}`}
              aria-label={`Options for ${name}`}
              aria-haspopup={sheet ? "dialog" : "menu"}
              aria-expanded={isOpen}
              onClick={(event) => openOptions(event, engineer)}
            >
              <span className="site-member-avatars__circle" aria-hidden="true">{initialsOf(name)}</span>
              <span className="site-member-avatars__name" aria-hidden="true">{name.split(/\s+/)[0]}</span>
            </button>
          );
          return (
            <li key={engineer._id} className="site-member-avatars__item">
              {sheet ? avatar : (
                <Tooltip title={engineer.email ? `${name} · ${engineer.email}` : name}>{avatar}</Tooltip>
              )}
            </li>
          );
        })}
      </ul>

      {sheet ? (
        <Dialog
          open={Boolean(selected)}
          onClose={closeOptions}
          size="xs"
          title={selectedName}
          subtitle={selected?.email}
          closeLabel="Close"
          bodyClassName="site-member-avatars__sheet"
        >
          <Button variant="outlined" fullWidth startIcon={<SwapHorizRoundedIcon fontSize="small" />} onClick={() => choose("move")}>
            Move to another project
          </Button>
          <Button variant="outlined" fullWidth startIcon={<PersonRemoveOutlinedIcon fontSize="small" />} onClick={() => choose("remove")}>
            Remove from project
          </Button>
        </Dialog>
      ) : (
        <Menu
          anchorEl={anchor}
          open={Boolean(anchor && selected)}
          onClose={closeOptions}
          slotProps={{ paper: { className: "site-member-avatars__menu" } }}
        >
          <div className="site-member-avatars__menu-header">
            <span className="site-member-avatars__menu-name">{selectedName}</span>
            {selected?.email && <span className="site-member-avatars__menu-email">{selected.email}</span>}
          </div>
          <MenuItem onClick={() => choose("move")}>
            <ListItemIcon className="site-member-avatars__menu-icon"><SwapHorizRoundedIcon fontSize="small" /></ListItemIcon>
            <ListItemText>Move to another project</ListItemText>
          </MenuItem>
          <MenuItem className="site-member-avatars__menu-danger" onClick={() => choose("remove")}>
            <ListItemIcon className="site-member-avatars__menu-icon"><PersonRemoveOutlinedIcon fontSize="small" /></ListItemIcon>
            <ListItemText>Remove from project</ListItemText>
          </MenuItem>
        </Menu>
      )}

      <SiteEngineerMembershipActions
        projectId={projectId}
        engineer={action.engineer}
        mode={action.mode}
        onClose={() => setAction({ engineer: null, mode: "" })}
        onChanged={onChanged}
      />
    </>
  );
}
