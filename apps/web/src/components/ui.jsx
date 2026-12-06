import { cloneElement, isValidElement, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../lib/icons.jsx";

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  iconAfter,
  className = "",
  children,
  type = "button",
  ...props
}) {
  return (
    <button
      type={type}
      className={["btn", `btn-${variant}`, `btn-${size}`, className].filter(Boolean).join(" ")}
      {...props}
    >
      {icon ? <Icon name={icon} size={size === "sm" ? 15 : 17} /> : null}
      {children ? <span>{children}</span> : null}
      {iconAfter ? <Icon name={iconAfter} size={size === "sm" ? 15 : 17} /> : null}
    </button>
  );
}

export function IconButton({ icon, label, className = "", size = 16, ...props }) {
  return (
    <button
      type="button"
      className={["icon-btn", className].filter(Boolean).join(" ")}
      aria-label={label}
      title={label}
      {...props}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

export function Field({ label, htmlFor, hint, error, children, className = "" }) {
  const generatedId = useId();
  const id = htmlFor ?? generatedId;
  const control = isValidElement(children)
    ? cloneElement(children, { id: children.props.id ?? id })
    : children;
  return (
    <div className={["field", className].filter(Boolean).join(" ")}>
      {label ? (
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
      ) : null}
      {control}
      {error ? <p className="field-error">{error}</p> : null}
      {hint && !error ? <p className="field-hint">{hint}</p> : null}
    </div>
  );
}

export function TextInput({ className = "", ...props }) {
  return <input className={["input", className].filter(Boolean).join(" ")} {...props} />;
}

export function TextArea({ className = "", rows = 3, ...props }) {
  return (
    <textarea rows={rows} className={["input", "textarea", className].filter(Boolean).join(" ")} {...props} />
  );
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
  disabled,
  id,
  className = "",
  ...props
}) {
  return (
    <div className={["number-wrap", className].filter(Boolean).join(" ")}>
      <input
        id={id}
        className="input number-input"
        type="number"
        value={Number.isFinite(Number(value)) ? Number(value) : 0}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => {
          const raw = event.target.value === "" ? "" : Number(event.target.value);
          if (raw === "") return onChange(min ?? 0);
          if (Number.isFinite(raw)) onChange(raw);
        }}
        {...props}
      />
      {suffix ? <span className="number-suffix">{suffix}</span> : null}
    </div>
  );
}

export function Select({ value, onChange, children, className = "", ...props }) {
  return (
    <select
      className={["input", "select", className].filter(Boolean).join(" ")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      {...props}
    >
      {children}
    </select>
  );
}

export function Toggle({ checked, onChange, label, description, disabled = false }) {
  const id = useId();
  return (
    <div className={["toggle-row", disabled ? "is-disabled" : ""].filter(Boolean).join(" ")}>
      <div className="toggle-copy">
        {label ? (
          <label htmlFor={id} className="toggle-label">
            {label}
          </label>
        ) : null}
        {description ? <p className="toggle-hint">{description}</p> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={Boolean(checked)}
        aria-label={label ?? "Toggle setting"}
        className={["switch", checked ? "is-on" : ""].filter(Boolean).join(" ")}
        onClick={() => !disabled && onChange(!checked)}
        disabled={disabled}
      >
        <span className="switch-thumb" />
      </button>
    </div>
  );
}

export function Badge({ tone = "neutral", dot = false, children, className = "" }) {
  return (
    <span className={["badge", `badge-${tone}`, className].filter(Boolean).join(" ")}>
      {dot ? <span className="badge-dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export function Section({ title, action, children, className = "" }) {
  return (
    <section className={["section", className].filter(Boolean).join(" ")}>
      {(title || action) && (
        <header className="section-head">
          <h3>{title}</h3>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function SegmentedControl({ value, options, onChange, label, disabled = false }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          className={value === option.value ? "is-active" : ""}
          onClick={() => onChange(option.value)}
          disabled={disabled || option.disabled}
          title={option.title}
        >
          {option.icon ? <Icon name={option.icon} size={14} /> : null}
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Dialog({ open, onClose, title, eyebrow, children, footer, wide = false }) {
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = requestAnimationFrame(() => dialogRef.current?.focus());

    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = [
        ...dialogRef.current.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      cancelAnimationFrame(timer);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        className={["dialog", wide ? "dialog-wide" : ""].filter(Boolean).join(" ")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="dialog-head">
          <div>
            {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
            <h2 id={titleId}>{title}</h2>
          </div>
          <IconButton icon="close" label="Close dialog" onClick={onClose} />
        </header>
        <div className="dialog-body">{children}</div>
        {footer ? <footer className="dialog-foot">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

export function EmptyState({ icon = "activity", title, description, action }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name={icon} size={22} />
      </span>
      <div>
        <p className="empty-title">{title}</p>
        {description ? <p className="empty-copy">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Spinner({ label = "Loading" }) {
  return <span className="spinner" role="status" aria-label={label} />;
}
