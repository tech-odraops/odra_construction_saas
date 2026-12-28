import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import VisibilityOffOutlinedIcon from "@mui/icons-material/VisibilityOffOutlined";
import { Icon } from "../Icon/Icon";
import Button from "../Button/Button";
import { colors, componentStyles } from "../../../shared-theme/themePrimitives";
import "./Input.css";
import i18n from "../../../i18n";

const ValidationMessages = {
  error: i18n.t("validation.required"),
  success: i18n.t("validation.success"),
};

export default function Input({
  className = "",
  disabled = false,
  icon,
  iconColor,
  endIcon,
  endIconColor,
  suffix,
  id,
  label,
  looksGood = true,
  required = false,
  size = "md",
  style,
  type = "text",
  rows = 1,
  validationState,
  validationMessage,
  select = false,
  suggestions = false,
  children,
  "aria-describedby": ariaDescribedBy,
  ...props
}) {
  const generatedId = useId();
  const [showPassword, setShowPassword] = useState(false);
  const textareaRef = useRef(null);
  const textareaHeights = useRef({ fitted: 0, manual: 0 });

  const inputId = id || generatedId;
  const messageId = `${inputId}-message`;
  
  const message = validationMessage ? validationMessage :looksGood
    ? ValidationMessages[validationState]
    : { ...ValidationMessages, success: undefined }[validationState];
  
  const isTextarea = type === "textarea";
  const isSelect = select;
  const isPassword = type === "password";
  const inputType = isPassword && showPassword ? "text" : type;

  // Textareas start one field tall, grow with their content and never shrink below a height the user dragged to.
  const fitTextarea = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    const height = Math.max(textarea.scrollHeight, textareaHeights.current.manual);
    textareaHeights.current.fitted = height;
    textarea.style.height = `${height}px`;
  };
  useLayoutEffect(fitTextarea, [isTextarea, props.value]);
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!isTextarea || !textarea || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => {
      const height = textarea.offsetHeight;
      if (Math.abs(height - textareaHeights.current.fitted) > 1) {
        textareaHeights.current.manual = height;
        textareaHeights.current.fitted = height;
      }
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [isTextarea]);

  const classes = [
    "input-atom",
    `input-atom--size-${size}`,
    isTextarea && "input-atom--textarea",
    (isSelect || suggestions) && "input-atom--select",
    disabled && "input-atom--disabled",
    validationState && `input-atom--${validationState}`,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const describedBy =
    [ariaDescribedBy, message && messageId].filter(Boolean).join(" ") ||
    undefined;

  return (
    <div className="input-atom__field" style={componentStyles.input}>
      {label && (
        <label className="input-atom__label" htmlFor={inputId}>
          {label}
          {required && (
            <span className="input-atom__required" aria-hidden="true">
              {" "}
              *
            </span>
          )}
        </label>
      )}

      <div className={classes} style={style}>
        {(disabled || icon) && (
          <Icon
            variant={disabled ? "lock" : icon}
            size="lg"
            gradient="primary"
            className="input-atom__icon"
            style={
              iconColor && !disabled
                ? { "--input-icon-color": iconColor }
                : undefined
            }
          />
        )}

        {isTextarea ? (
          <textarea
            {...props}
            ref={textareaRef}
            onInput={(event) => { fitTextarea(); props.onInput?.(event); }}
            id={inputId}
            rows={rows}
            required={required}
            className="input-atom__control"
            disabled={disabled}
            aria-invalid={validationState === "error" || undefined}
            aria-describedby={describedBy}
          />
        ) : isSelect ? (<>
          <select
            {...props}
            id={inputId}
            required={required}
            className="input-atom__control"
            disabled={disabled}
            aria-invalid={validationState === "error" || undefined}
            aria-describedby={describedBy}
          >
            {children}
          </select>
          <Icon variant="collapse" gradient={null} className="input-atom__select-arrow" />
        </>) : (
          <input
            {...props}
            id={inputId}
            type={inputType}
            required={required}
            className="input-atom__control"
            disabled={disabled}
            aria-invalid={validationState === "error" || undefined}
            aria-describedby={describedBy}
          />
        )}

        {suggestions && !isSelect && <Icon variant="collapse" gradient={null} className="input-atom__select-arrow" />}

        {isPassword && (
          <Button
            iconOnly
            border={false}
            className="input-atom__password-toggle"
            type="button"
            bgColor="transparent"
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword((visible) => !visible)}
            disabled={disabled}
          >
            {showPassword ? (
              <VisibilityOffOutlinedIcon sx={{ fontSize: 18 }} />
            ) : (
              <VisibilityOutlinedIcon sx={{ fontSize: 18 }} />
            )}
          </Button>
        )}

        {!isTextarea && suffix && (
          <span className="input-atom__suffix" aria-hidden="true">{suffix}</span>
        )}

        {!isTextarea && (endIcon || validationState === "success") && (
          <Icon
            variant={validationState === "success" ? "check-mark" : endIcon}
            size="md"
            gradient={validationState === "success" ? "success" : "primary"}
            className="input-atom__end-icon"
            style={
              validationState !== "success" && endIconColor
                ? {
                    "--input-icon-color": endIconColor,
                  }
                : {
                    "--input-icon-color": colors.inputSuccess,
                  }
            }
          />
        )}
      </div>

      {message && (
        <span id={messageId} className="input-atom__message" aria-live="polite">
          {message}
        </span>
      )}
    </div>
  );
}
