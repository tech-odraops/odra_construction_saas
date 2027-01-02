import { useEffect, useState } from "react";
import axiosInstance from "../utils/axiosInstance";
import GoogleLoginButton from "../Components/GoogleLoginButton";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useDispatch, useSelector } from "react-redux";
import { loginSuccess, selectIsLogin, selectRole } from "../redux/slices/authSlice";
import { logoutUser, SKIP_SESSION_EXPIRED } from "../services/authService";
import { getFCMToken } from "../services/notificationService";
import Button from "../Components/atoms/Button/Button";
import Input from "../Components/atoms/Input/Input";
import {
  emailValidator,
  minLengthValidator,
  requiredValidator,
} from "../utils/validation";
import { getRoleHome } from "../utils/roleHome";
import logo from "../assets/odraops-logo.png";
import loginSketch from "../assets/login-sketch.jpg";
import usePopup from "../contexts/usePopup";
import { Icon } from "../Components/atoms/Icon/Icon";
import "./Login.css";

export default function Login() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const [searchParams] = useSearchParams();
  const { t } = useTranslation();
  const initialResetToken = searchParams.get("token") || "";

  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { showPopup, dismissPopup } = usePopup();
  const [validationStates, setValidationStates] = useState({});
  const [validationMessages, setValidationMessages] = useState({});
  const [recoveryStep, setRecoveryStep] = useState(
    initialResetToken ? "verifying" : "signin",
  );
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [passwordData, setPasswordData] = useState({
    password: "",
    confirmPassword: "",
  });

  // This is the home page, so someone already signed in when it opens goes to
  // their dashboard. Read once: a fresh sign-in navigates from handleSubmit.
  const isLogin = useSelector(selectIsLogin);
  const role = useSelector(selectRole);
  const [signedInHome] = useState(() =>
    isLogin && !initialResetToken ? getRoleHome(role) : undefined,
  );

  useEffect(() => {
    const currentToken = searchParams.get("token") || "";
    setResetToken(currentToken);

    if (!currentToken) {
      setRecoveryStep("signin");
      return;
    }

    let isMounted = true;

    const validateResetLink = async () => {
      try {
        await axiosInstance.post("/auth/validate-reset-token", {
          token: currentToken,
        });

        if (isMounted) {
          setRecoveryStep("password");
        }
      } catch {
        if (isMounted) {
          setRecoveryStep("expired");
        }
      }
    };

    setRecoveryStep("verifying");
    validateResetLink();

    return () => {
      isMounted = false;
    };
  }, [searchParams]);

  function setFieldError(name, message) {
    setValidationStates((prev) => ({ ...prev, [name]: message ? "error" : undefined }));
    setValidationMessages((prev) => ({ ...prev, [name]: message }));
  }

  function getFieldError(name, value) {
    if (!requiredValidator(value)) return t("validation.required");
    if (name === "email" && !emailValidator(value)) return t("validation.invalid_email");
    if (name === "password" && !minLengthValidator(value, 5)) {
      return "Password must be at least 5 characters.";
    }
    return undefined;
  }

  function handleChange(event) {
    const { name, value } = event.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setFieldError(name, undefined);
  }

  // Leaving an empty field is not an error yet; submitting checks it.
  function handleBlur(event) {
    const { name, value } = event.target;
    if (value) setFieldError(name, getFieldError(name, value));
  }

  function handlePasswordChange(event) {
    const { name, value } = event.target;
    setPasswordData((prev) => ({ ...prev, [name]: value }));
    setFieldError(name === "password" ? "newPassword" : name, undefined);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;

    const emailError = getFieldError("email", formData.email);
    const passwordError = getFieldError("password", formData.password);
    setFieldError("email", emailError);
    setFieldError("password", passwordError);
    if (emailError || passwordError) return;

    setIsSubmitting(true);
    // Stays busy after a successful sign-in until the dashboard opens.
    let isLeaving = false;
    try {
      const { email, password } = formData;
      const response = await axiosInstance.post(
        "/auth/signIn",
        { email, password },
        // A failed login is not an expired session.
        { headers: { "Content-Type": "application/json" }, ...SKIP_SESSION_EXPIRED },
      );

      if (response.status === 200) {
        // The backend set the JWT as an HTTP-only cookie; the response only
        // carries user details, which go to Redux (persisted).
        dispatch(loginSuccess(response.data));

        showPopup({
          variant: "success",
          title: "Success!",
          message: "Logged in successfully.",
        });

        // generating fcm token
        const fcmToken = await getFCMToken();
        if (fcmToken) {
          await axiosInstance.post("/notification/fcm-token", {
            fcmToken,
          });
        }

        const destination = getRoleHome(response.data.role);

        if (!destination) {
          // Also clears the auth cookie the backend just set.
          await logoutUser();

          showPopup({
            variant: "error",
            title: "Role not configured",
            message:
              "Your account is authenticated, but a dashboard has not been configured for your role.",
          });

          return;
        }

        const requestedPath = searchParams.get("redirect");
        const canReturnToRequestedPath =
          typeof requestedPath === "string" &&
          requestedPath.startsWith("/") &&
          !requestedPath.startsWith("//") &&
          (response.data.role === "Founder"
            ? requestedPath.startsWith("/founder/")
            : requestedPath.startsWith("/site-engineer/"));

        isLeaving = true;
        window.setTimeout(
          () => navigate(canReturnToRequestedPath ? requestedPath : destination, { replace: true }),
          1200,
        );
      }
    } catch (e) {
      const status = e.response?.status;
      const data = e.response?.data;

      if (status === 401) {
        setFieldError("password", data?.error || "Invalid email or password.");
        return;
      }

      const message =
        status === 422
          ? data?.error?.[0]?.msg
          : status === 403 || status === 404
            ? data?.error
            : "Something went wrong. Please try again.";
      showPopup({
        variant: "error",
        title: "Login failed",
        message: message || "Please check your details and try again.",
      });
    } finally {
      if (!isLeaving) setIsSubmitting(false);
    }
  }

  function beginPasswordRecovery() {
    dismissPopup();
    setRecoveryStep("email");
    setValidationStates({});
    setValidationMessages({});
  }

  function returnToSignIn() {
    navigate("/", { replace: true });
    setRecoveryStep("signin");
    dismissPopup();
    setValidationStates({});
    setValidationMessages({});
  }

  function showRecoveryError(error, fallbackMessage) {
    showPopup({
      variant: "error",
      title: "Password reset failed",
      message: error.response?.data?.message || fallbackMessage,
    });
  }

  async function sendResetLink(event) {
    event.preventDefault();
    if (isSubmitting) return;

    const emailError = getFieldError("email", formData.email);
    setFieldError("email", emailError);
    if (emailError) return;

    setIsSubmitting(true);
    try {
      await axiosInstance.post("/auth/forgot-password", {
        email: formData.email,
      });
      setRecoveryStep("emailSent");
      dismissPopup();
    } catch (error) {
      showRecoveryError(error, "Unable to send a reset link. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function resetPassword(event) {
    event.preventDefault();
    if (isSubmitting) return;

    const { password, confirmPassword } = passwordData;
    const validPassword =
      /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d@$!%*#?&^()_\-+=.]{8,}$/.test(
        password,
      );

    const newPasswordError = validPassword
      ? undefined
      : "Use at least 8 characters with a letter and a number. Spaces are not allowed.";
    const confirmError =
      password === confirmPassword ? undefined : "Passwords do not match.";
    setFieldError("newPassword", newPasswordError);
    setFieldError("confirmPassword", confirmError);
    if (newPasswordError || confirmError) return;

    setIsSubmitting(true);
    try {
      await axiosInstance.post("/auth/reset-password", {
        token: resetToken,
        newPassword: password,
      });
      dismissPopup();
      setRecoveryStep("success");
    } catch (error) {
      showRecoveryError(error, "Unable to reset your password. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const headings = {
    signin: [t("auth.welcome_back"), t("auth.sign_in_continue")],
    verifying: ["Checking your link", "Please wait while we check your password reset link."],
    email: ["Forgot password?", "Enter your email and we’ll send you a reset link."],
    emailSent: [
      "Check your email",
      `If an account exists for ${formData.email}, we’ve sent a reset link. Open it to choose a new password.`,
    ],
    password: ["Create a new password", "Use at least 8 characters, with a letter and a number."],
    expired: ["This link has expired", "Reset links only work for a short time. Request a new one to carry on."],
    success: ["Password updated", "You can now sign in with your new password."],
  };
  const badges = { emailSent: "mail", expired: "link-off", success: "done" };
  const [title, text] = headings[recoveryStep];

  if (signedInHome) return <Navigate to={signedInHome} replace />;

  const fieldProps = (name) => ({
    size: "free",
    "aria-required": true,
    validationState: validationStates[name],
    validationMessage: validationMessages[name],
  });
  const submitProps = {
    type: "submit",
    variant: "contained",
    fullWidth: true,
    state: isSubmitting ? "running" : undefined,
    disabled: isSubmitting,
  };
  const emailField = (
    <Input
      id="login-email"
      label={t("auth.email")}
      name="email"
      type="email"
      autoComplete="email"
      placeholder={t("auth.email_placeholder")}
      value={formData.email}
      onChange={handleChange}
      onBlur={handleBlur}
      {...fieldProps("email")}
    />
  );
  const backButton = (
    <Button
      variant="neutral"
      border={false}
      fullWidth
      icon="arrow-back"
      disabled={isSubmitting}
      onClick={returnToSignIn}
    >
      Back to sign in
    </Button>
  );

  return (
    <div className="login-page">
      <header className="login-header">
        <img className="login-logo" src={logo} alt="Odra Ops" width="1046" height="174" />
      </header>

      <div
        className="login-sketch"
        style={{ "--login-sketch-image": `url("${loginSketch}")` }}
        aria-hidden="true"
      />

      <main className="login-main">
        <div className="login-content">
          {badges[recoveryStep] && (
            <span className="login-badge">
              <Icon variant={badges[recoveryStep]} size="xl" gradient="primary" />
            </span>
          )}

          <div className="login-heading" aria-live="polite">
            <h1 className="login-title">{title}</h1>
            <p className="login-text">{text}</p>
          </div>

          {recoveryStep === "signin" && (
            <>
              <form className="login-form" noValidate onSubmit={handleSubmit}>
                {emailField}
                <div className="login-password">
                  <Input
                    id="login-password"
                    label={t("auth.password")}
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    placeholder={t("auth.password_placeholder")}
                    value={formData.password}
                    onChange={handleChange}
                    onBlur={handleBlur}
                    {...fieldProps("password")}
                  />
                  <div className="login-recovery">
                    <Button
                      variant="outlined"
                      size="small"
                      border={false}
                      disabled={isSubmitting}
                      onClick={beginPasswordRecovery}
                    >
                      Forgot password?
                    </Button>
                  </div>
                </div>
                <Button {...submitProps}>
                  {isSubmitting ? "Signing in…" : t("auth.sign_in")}
                </Button>
              </form>
              <div className="login-divider">or</div>
              <GoogleLoginButton disabled={isSubmitting} />
              <p className="login-note">New here? Your company admin creates your account.</p>
            </>
          )}

          {recoveryStep === "email" && (
            <form className="login-form" noValidate onSubmit={sendResetLink}>
              {emailField}
              <Button {...submitProps}>Send reset link</Button>
              {backButton}
            </form>
          )}

          {recoveryStep === "password" && (
            <form className="login-form" noValidate onSubmit={resetPassword}>
              <Input
                id="new-password"
                label="New password"
                name="password"
                type="password"
                autoComplete="new-password"
                placeholder="Enter new password"
                value={passwordData.password}
                onChange={handlePasswordChange}
                {...fieldProps("newPassword")}
              />
              <Input
                id="confirm-password"
                label="Confirm password"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                placeholder="Enter it again"
                value={passwordData.confirmPassword}
                onChange={handlePasswordChange}
                {...fieldProps("confirmPassword")}
              />
              <Button {...submitProps}>Reset password</Button>
            </form>
          )}

          {recoveryStep === "expired" && (
            <div className="login-form">
              <Button variant="contained" fullWidth onClick={beginPasswordRecovery}>
                Request new link
              </Button>
              {backButton}
            </div>
          )}

          {(recoveryStep === "emailSent" || recoveryStep === "success") && (
            <Button variant="contained" fullWidth onClick={returnToSignIn}>
              {recoveryStep === "success" ? "Go to sign in" : "Back to sign in"}
            </Button>
          )}
        </div>
      </main>

      <p className="login-footer">© 2026 PBM Intel. All rights reserved.</p>
    </div>
  );
}
