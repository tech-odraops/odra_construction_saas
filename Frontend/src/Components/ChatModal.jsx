
import * as React from 'react';
import Box from '@mui/material/Box';
import Badge from '@mui/material/Badge';
import Modal from '@mui/material/Modal';
import axiosInstance from "../utils/axiosInstance";
import ProjectChat from './ProjectChat';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import Button from './atoms/Button/Button';
import RoundIconButton from './atoms/RoundIconButton/RoundIconButton';
import { io } from 'socket.io-client';
import { useSelector } from 'react-redux';
import { selectIsLogin } from '../redux/slices/authSlice';

const style = {
  position: 'absolute',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  width: "min(92vw, 1100px)",
  height: "78vh",
  maxHeight: "720px",
  minHeight: "420px",
  bgcolor: 'background.paper',
  border: 'none',
  boxShadow: 24,
  borderRadius: "8px",
  p: 0,
  overflow: 'hidden',
};

export default function ChatModal({
  projectId,
  participants = [],
  showIcon = false,
  socket,
  buttonLabel = "Chat",
  buttonClassName = "",
  buttonSx = {},
  buttonStyle = {},
  iconOnly = false,
  autoOpen = false,
  onAutoOpened,
}) {

  const isLogin = useSelector(selectIsLogin);
  const [open, setOpen] = React.useState(false);
  const [unreadCount, setUnreadCount] = React.useState(0);

  // Fetch unread message count
  const fetchUnreadCount = async () => {
    try {
      if (!isLogin) return;

      const res = await axiosInstance.get(
        `/chat/${projectId}/unread`
      );

      setUnreadCount(res.data.count || 0);

    } catch (error) {
      console.error('Failed to fetch unread count:', error);
    }
  };

  // Mark messages as read
  const markAsRead = async () => {
    try {
      if (!isLogin) return;

      await axiosInstance.post(
        `/chat/${projectId}/read`,
        {}
      );

      setUnreadCount(0);

    } catch (error) {
      console.error('Failed to mark as read:', error);
    }
  };

  React.useEffect(() => {
    if (!projectId) return;

    setUnreadCount(0);
    fetchUnreadCount();

    // Set up socket to listen for new messages
    const socket = io(import.meta.env.VITE_API_URL, {
      transports: ["websocket"],
      // The browser sends the HTTP-only auth cookie with the handshake.
      withCredentials: true
    });
    if (!socket) return;

    const handleNewMessage = async (data) => {
      if (String(data?.projectId) !== String(projectId)) return;

      // Modal is open: mark messages as read
      if (open) {
        await markAsRead();
      } 
      // Modal is closed: update unread count
      else {
        fetchUnreadCount();
      }
    };

    socket.on("chat:new", handleNewMessage);

    // Periodically refresh unread count
    const interval = setInterval(() => {
      if (!open) {
        fetchUnreadCount();
      }
    }, 5000);

    return () => {
      socket.off("chat:new", handleNewMessage);
      clearInterval(interval);
    };

  }, [projectId, open, socket]);

  const handleOpen = () => {
    setOpen(true);
    markAsRead();
  };

  // Opened from a chat push notification link.
  React.useEffect(() => {
    if (!autoOpen || !projectId) return;
    handleOpen();
    if (typeof onAutoOpened === "function") onAutoOpened();
  }, [autoOpen, projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleClose = async () => {
    await markAsRead();
    setOpen(false);
  };

  return (
    <div>
      <Badge badgeContent={unreadCount} color="error">

        {iconOnly ? (
          <RoundIconButton
            icon="chat-bubble"
            className={buttonClassName}
            onClick={handleOpen}
            aria-label={unreadCount ? `Project chat, ${unreadCount} unread` : "Project chat"}
          />
        ) : (
        <Button
          className={buttonClassName}
          onClick={handleOpen}
          variant="contained"
          color="primary"
          size="small"
          startIcon={
            showIcon ? <ChatBubbleOutlineIcon /> : undefined
          }
          sx={{
            borderRadius: 5,
            padding: 0,
            ...buttonSx
          }}
          style={buttonStyle}
          border={false}
        >
          {buttonLabel}
        </Button>
        )}

      </Badge>

      <Modal
        open={open}
        onClose={handleClose}
        aria-labelledby="modal-modal-title"
        aria-describedby="modal-modal-description"
      >
        <Box sx={style}>
          <ProjectChat
            projectId={projectId}
            participants={participants}
            onMessageSent={markAsRead}
            socket={socket}
          />
        </Box>
      </Modal>

    </div>
  );
}
