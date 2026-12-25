import { Divider, ListItemIcon, ListItemText, Menu, MenuItem } from "@mui/material";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import ShareOutlinedIcon from "@mui/icons-material/ShareOutlined";
import "./AssetActionsMenu.css";

// Dropdown under the ⋯ button of a file or folder. An action without a handler is not shown.
export default function AssetActionsMenu({ anchorEl, label, onClose, onRename, onShare, onDelete }) {
  const run = (action) => () => {
    onClose();
    action();
  };

  return (
    <Menu
      anchorEl={anchorEl}
      open={Boolean(anchorEl)}
      onClose={onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      transformOrigin={{ vertical: "top", horizontal: "right" }}
      className="asset-actions-menu"
      slotProps={{ list: { "aria-label": label } }}
    >
      {onRename && <MenuItem onClick={run(onRename)}><ListItemIcon><EditOutlinedIcon fontSize="small" /></ListItemIcon><ListItemText>Rename</ListItemText></MenuItem>}
      {onShare && <MenuItem onClick={run(onShare)}><ListItemIcon><ShareOutlinedIcon fontSize="small" /></ListItemIcon><ListItemText>Share</ListItemText></MenuItem>}
      {onDelete && <Divider />}
      {onDelete && <MenuItem className="asset-actions-menu__delete" onClick={run(onDelete)}><ListItemIcon><DeleteOutlineOutlinedIcon fontSize="small" /></ListItemIcon><ListItemText>Delete</ListItemText></MenuItem>}
    </Menu>
  );
}
