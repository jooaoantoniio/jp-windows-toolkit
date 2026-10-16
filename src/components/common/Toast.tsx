import { useEffect } from "react";
import { Icon, type IconName } from "./Icon";
import "./Toast.css";

export interface ToastMessage {
  /** Muda a cada aviso para reiniciar o temporizador, mesmo com texto igual. */
  id: number;
  title: string;
  message: string;
  icon?: IconName;
}

interface ToastProps {
  toast: ToastMessage | null;
  onClose: () => void;
  duration?: number;
}

/** Aviso temporário exibido no canto inferior direito da área principal. */
export function Toast({ toast, onClose, duration = 3500 }: ToastProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onClose, duration);
    return () => window.clearTimeout(timer);
  }, [toast, onClose, duration]);

  if (!toast) return null;

  return (
    <div key={toast.id} className="toast" role="status" aria-live="polite">
      <span className="toast__icon">
        <Icon name={toast.icon ?? "info"} size={18} />
      </span>
      <div className="toast__text">
        <div className="toast__title">{toast.title}</div>
        <div className="toast__message">{toast.message}</div>
      </div>
      <button type="button" className="toast__close" onClick={onClose} aria-label="Fechar aviso">
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
