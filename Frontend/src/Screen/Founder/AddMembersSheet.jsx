import { forwardRef, useState } from "react";
import { Dialog, Slide, useMediaQuery } from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import WhatsAppIcon from "@mui/icons-material/WhatsApp";
import PhoneRoundedIcon from "@mui/icons-material/PhoneRounded";
import MailOutlineRoundedIcon from "@mui/icons-material/MailOutlineRounded";
import ContactsRoundedIcon from "@mui/icons-material/ContactsRounded";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import Button from "../../Components/atoms/Button/Button";
import usePopup from "../../contexts/usePopup";
import "./AssignTaskDialog.css";
import "./AddMembersSheet.css";

const SlideUp = forwardRef(function SlideUp(props, ref) {
  return <Slide direction="up" ref={ref} {...props} />;
});

// The Contact Picker API exists only in some mobile browsers (for example Chrome on Android).
const canPickContacts = () => typeof navigator !== "undefined" && "contacts" in navigator && typeof window !== "undefined" && "ContactsManager" in window;

// Phone bottom sheet for inviting a new project member.
// The backend only sends invitations by email, so WhatsApp and mobile-number invites are shown as coming soon.
export default function AddMembersSheet({ open, onClose, onInviteByEmail }) {
  const { showPopup } = usePopup();
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [picking, setPicking] = useState(false);
  const contactsSupported = canPickContacts();

  const pickContact = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const [contact] = await navigator.contacts.select(["name", "email"], { multiple: false });
      if (!contact) return; // Cancelled.
      const name = contact.name?.find(Boolean) || "";
      const email = contact.email?.find(Boolean) || "";
      // A contact without an email opens the form with the email empty; the field is required there.
      onInviteByEmail({ name, email });
    } catch (error) {
      showPopup({ variant: "error", title: "Contacts could not be opened", message: error?.message || "Please enter the member's details instead." });
    } finally {
      setPicking(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      className="assign-task-dialog add-members-sheet"
      aria-labelledby="add-members-sheet-title"
      TransitionComponent={SlideUp}
      transitionDuration={reduceMotion ? 0 : undefined}
    >
      <header className="assign-task-dialog__header">
        <h2 id="add-members-sheet-title">Add Members</h2>
        <button type="button" className="assign-task-dialog__icon-button" onClick={onClose} aria-label="Close add members">
          <CloseRoundedIcon />
        </button>
      </header>

      <ul className="assign-task-dialog__list">
        <li>
          <button type="button" className="assign-task-dialog__row" disabled aria-describedby="add-members-coming-soon">
            <span className="assign-task-dialog__avatar assign-task-dialog__avatar--add" aria-hidden="true"><WhatsAppIcon /></span>
            <span className="add-members-sheet__label">Send Invite on Whatsapp</span>
            <StatusChips variant="compact" tone="gray" label="Coming soon" />
          </button>
        </li>
        <li>
          <button type="button" className="assign-task-dialog__row" disabled aria-describedby="add-members-coming-soon">
            <span className="assign-task-dialog__avatar assign-task-dialog__avatar--add" aria-hidden="true"><PhoneRoundedIcon /></span>
            <span className="add-members-sheet__label">Send Invite on Mobile Number</span>
            <StatusChips variant="compact" tone="gray" label="Coming soon" />
          </button>
        </li>
        <li>
          <button type="button" className="assign-task-dialog__row" onClick={() => onInviteByEmail({ name: "", email: "" })}>
            <span className="assign-task-dialog__avatar assign-task-dialog__avatar--add" aria-hidden="true"><MailOutlineRoundedIcon /></span>
            <span className="add-members-sheet__label">Send Invite by Email</span>
          </button>
        </li>
      </ul>
      <p id="add-members-coming-soon" className="add-members-sheet__note">WhatsApp and mobile number invites are coming soon.</p>

      <section className="add-members-sheet__contacts" aria-labelledby="add-members-contacts-title">
        <h3 id="add-members-contacts-title">All Contacts</h3>
        <div className="add-members-sheet__contacts-body">
          <ContactsRoundedIcon className="add-members-sheet__contacts-icon" aria-hidden="true" />
          {contactsSupported ? (
            <>
              <p>Pick someone from your phone's contacts to invite them.</p>
              <Button variant="outlined" size="compact" onClick={pickContact} disabled={picking} state={picking ? "running" : undefined}>
                View contacts
              </Button>
            </>
          ) : (
            <p>This browser can't open your phone's contacts. Use "Send Invite by Email" instead.</p>
          )}
        </div>
      </section>
    </Dialog>
  );
}
