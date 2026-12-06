import { useEffect } from "react";
import { useUiStore } from "../store/ui-store.js";
import { Icon } from "../lib/icons.jsx";

const ICONS = { info: "info", success: "check", warning: "warning", danger: "warning" };

export default function ToastRegion() {
  const toast = useUiStore((state) => state.toast);
  const clearToast = useUiStore((state) => state.clearToast);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => clearToast(), 5000);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);

  if (!toast) return null;
  return (
    <div className="toast-region" aria-live="polite" aria-atomic="true">
      <div className={`toast toast-${toast.tone ?? "info"}`} role="status">
        <span className="toast-icon">
          <Icon name={ICONS[toast.tone] ?? "info"} size={14} />
        </span>
        <span className="toast-message">{toast.message}</span>
        <button
          type="button"
          className="toast-dismiss"
          onClick={clearToast}
          aria-label="Dismiss notification"
        >
          <Icon name="close" size={12} />
        </button>
      </div>
    </div>
  );
}
