import { useState } from "react";
import { useGoogleLogin } from "@react-oauth/google";
import axiosInstance from "../utils/axiosInstance"
import { useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { loginSuccess } from "../redux/slices/authSlice";
import { logoutUser, SKIP_SESSION_EXPIRED } from "../services/authService";
import usePopup from "../contexts/usePopup";
import { getFCMToken } from "../services/notificationService";
import { getRoleHome } from "../utils/roleHome";
import Button from "./atoms/Button/Button";
import { Icon } from "./atoms/Icon/Icon";

export default function GoogleLoginButton({ disabled = false }) {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { showPopup } = usePopup();
  const [isSigningIn, setIsSigningIn] = useState(false);

  const showLoginError = (message) =>
    showPopup({ variant: "error", title: "Login failed", message });

  const login = useGoogleLogin({
    flow: "auth-code", // requests authorization code (not access token)
    scope: "openid profile email", // basic user info

    onSuccess: async ({ code }) => {
      setIsSigningIn(true);
      try {
        // Send the code to your backend for verification & token exchange
        const res = await axiosInstance.post("/auth/google", { code , origin: window.location.origin}, SKIP_SESSION_EXPIRED);

        if (!res.data.success) {
          showLoginError(res.data?.error || "Error during Google login");
          return;
        }

        // The backend set the JWT as an HTTP-only cookie.
        dispatch(loginSuccess(res.data));

        // generate token
        const fcmToken = await getFCMToken();
        if (fcmToken) {
          await axiosInstance.post("/notification/fcm-token", {
            fcmToken
          });
        }

        // The backend's redirect paths are older routes that no longer exist.
        const destination = getRoleHome(res.data.role);
        if (!destination) {
          await logoutUser();
          showPopup({
            variant: "error",
            title: "Role not configured",
            message: "Your account is authenticated, but a dashboard has not been configured for your role.",
          });
          return;
        }

        showPopup({
          variant: "success",
          title: "Success !",
          message: "Logged in with Google successfully!",
        });

        navigate(destination, { replace: true });
      } catch (err) {
        console.error("Error during backend exchange:", err);
        showLoginError(
          (err.response?.status === 403 && err.response.data?.error) ||
            "Google login failed. Please try again.",
        );
      } finally {
        setIsSigningIn(false);
      }
    },
    onError: (error) => {
      console.error("Google Login Failed:", error);
      showLoginError("Google login failed. Please try again.");
    },
  });

  return (
    <Button
      variant="neutral"
      fullWidth
      startIcon={isSigningIn ? undefined : <Icon variant="google" gradient={null} />}
      state={isSigningIn ? "running" : undefined}
      disabled={disabled || isSigningIn}
      onClick={() => login()}
    >
      Continue with Google
    </Button>
  );
}
