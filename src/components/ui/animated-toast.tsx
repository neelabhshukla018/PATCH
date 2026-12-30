"use client";

import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import * as React from "react";
import { cn } from "@/lib/utils";

// Toast Types
export type ToastType = "success" | "error" | "warning" | "info" | "default";
export type ToastPosition =
  | "top-right"
  | "top-left"
  | "top-center"
  | "bottom-right"
  | "bottom-left"
  | "bottom-center";

export interface Toast {
  id: string;
  title?: string;
  message: string;
  type?: ToastType;
  duration?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
}

interface ToastContextType {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, "id">) => string;
  removeToast: (id: string) => void;
  clearAll: () => void;
}

const ToastContext = React.createContext<ToastContextType | null>(null);

// Toast Provider
interface AnimatedToastProviderProps {
  children: React.ReactNode;
  position?: ToastPosition;
  maxToasts?: number;
}

export function AnimatedToastProvider({
  children,
  position = "bottom-right",
  maxToasts = 5,
}: AnimatedToastProviderProps) {
  const [toasts, setToasts] = React.useState<Toast[]>([]);

  const addToast = React.useCallback(
    (toast: Omit<Toast, "id">) => {
      const id =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
      setToasts((prev) => {
        const newToasts = [...prev, { ...toast, id }];
        return newToasts.slice(-maxToasts);
      });
      return id;
    },
    [maxToasts]
  );

  const removeToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearAll = React.useCallback(() => {
    setToasts([]);
  }, []);

  const positionClasses: Record<ToastPosition, string> = {
    "top-right": "top-4 right-4 items-end",
    "top-left": "top-4 left-4 items-start",
    "top-center": "top-4 left-1/2 -translate-x-1/2 items-center",
    "bottom-right": "bottom-4 right-4 items-end",
    "bottom-left": "bottom-4 left-4 items-start",
    "bottom-center": "bottom-4 left-1/2 -translate-x-1/2 items-center",
  };

  const isTop = position.startsWith("top");
  const isLeft = position.endsWith("left");

  return (
    <ToastContext.Provider value={{ toasts, addToast, removeToast, clearAll }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className={cn(
          "pointer-events-none fixed z-[100] flex max-w-[calc(100vw-2rem)] flex-col gap-2.5",
          positionClasses[position]
        )}
      >
        <AnimatePresence mode="popLayout">
          {(isTop ? toasts : [...toasts].reverse()).map((toast, index) => (
            <ToastItem
              key={toast.id}
              toast={toast}
              index={index}
              onRemove={() => removeToast(toast.id)}
              isTop={isTop}
              isLeft={isLeft}
            />
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

// Toast Item
interface ToastItemProps {
  toast: Toast;
  index: number;
  onRemove: () => void;
  isTop: boolean;
  isLeft: boolean;
}

function ToastItem({ toast, index, onRemove, isTop, isLeft }: ToastItemProps) {
  const { type = "default", title, message, duration = 4500, action } = toast;

  React.useEffect(() => {
    if (duration > 0) {
      const timer = window.setTimeout(onRemove, duration);
      return () => window.clearTimeout(timer);
    }
  }, [duration, onRemove]);

  // Strict monochrome black & white icon treatment
  const icons: Record<ToastType, React.ReactNode> = {
    success: (
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#111110] text-white">
        <CheckCircle2 className="h-3.5 w-3.5" />
      </span>
    ),
    error: (
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#111110] text-white ring-2 ring-[#111110]/20">
        <AlertCircle className="h-3.5 w-3.5" />
      </span>
    ),
    warning: (
      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#111110] bg-white text-[#111110]">
        <AlertTriangle className="h-3.5 w-3.5" />
      </span>
    ),
    info: (
      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#111110]/25 bg-[#f4f4f2] text-[#111110]">
        <Info className="h-3.5 w-3.5" />
      </span>
    ),
    default: (
      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#111110]/15 bg-[#f4f4f2] text-[#525252]">
        <Bell className="h-3.5 w-3.5" />
      </span>
    ),
  };

  const accentBorderColors: Record<ToastType, string> = {
    success: "border-l-[#111110]",
    error: "border-l-[#111110]",
    warning: "border-l-[#525252]",
    info: "border-l-[#8b8980]",
    default: "border-l-[#d4d4d0]",
  };

  const progressBarColors: Record<ToastType, string> = {
    success: "bg-[#111110]",
    error: "bg-[#111110]",
    warning: "bg-[#525252]",
    info: "bg-[#737373]",
    default: "bg-[#a3a3a3]",
  };

  return (
    <motion.div
      layout
      role={type === "error" ? "alert" : "status"}
      initial={{ opacity: 0, y: isTop ? -20 : 20, scale: 0.9 }}
      animate={{
        opacity: 1,
        y: 0,
        scale: 1,
        transition: {
          type: "spring",
          stiffness: 500,
          damping: 30,
          delay: index * 0.05,
        },
      }}
      exit={{
        opacity: 0,
        scale: 0.9,
        x: isLeft ? -100 : 100,
        transition: { duration: 0.2 },
      }}
      className={cn(
        "pointer-events-auto relative w-full min-w-[300px] max-w-[400px] overflow-hidden rounded-xl border border-[#111110]/12 border-l-[3px] bg-white p-4 text-[#111110] shadow-[0_18px_40px_-14px_rgba(17,17,16,0.18),0_2px_8px_-2px_rgba(17,17,16,0.06)]",
        accentBorderColors[type]
      )}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0">{icons[type]}</div>
        <div className="min-w-0 flex-1">
          {title && (
            <p className="text-sm font-semibold leading-snug tracking-tight text-[#111110]">
              {title}
            </p>
          )}
          <p
            className={cn(
              "text-sm leading-relaxed text-[#525252]",
              title && "mt-0.5 text-[13px]"
            )}
          >
            {message}
          </p>
          {action && (
            <button
              type="button"
              onClick={() => {
                action.onClick();
                onRemove();
              }}
              className="mt-2.5 inline-flex items-center rounded-md bg-[#111110] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#2a2a28]"
            >
              {action.label}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label="Dismiss notification"
          className="shrink-0 rounded-md p-1 text-[#737373] transition-colors hover:bg-[#f4f4f2] hover:text-[#111110]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Linear countdown progress bar */}
      {duration > 0 && (
        <motion.div
          initial={{ scaleX: 1 }}
          animate={{ scaleX: 0 }}
          transition={{ duration: duration / 1000, ease: "linear" }}
          className={cn(
            "absolute right-0 bottom-0 left-0 h-[2px] origin-left",
            progressBarColors[type]
          )}
        />
      )}
    </motion.div>
  );
}

// Hook to use toast
export function useAnimatedToast() {
  const context = React.useContext(ToastContext);
  if (!context) {
    throw new Error(
      "useAnimatedToast must be used within AnimatedToastProvider"
    );
  }
  return context;
}

// Standalone Toast Components

// Minimal Toast
interface MinimalToastProps {
  open: boolean;
  onClose: () => void;
  message: string;
  type?: ToastType;
}

export function MinimalToast({
  open,
  onClose,
  message,
  type = "default",
}: MinimalToastProps) {
  React.useEffect(() => {
    if (open) {
      const timer = window.setTimeout(onClose, 3000);
      return () => window.clearTimeout(timer);
    }
  }, [open, onClose]);

  const variantClasses: Record<ToastType, string> = {
    success: "bg-[#111110] text-white border-[#111110]",
    error: "bg-[#111110] text-white border-white/25 ring-2 ring-[#111110]/20",
    warning: "bg-white text-[#111110] border-[#111110]",
    info: "bg-white text-[#111110] border-[#111110]/20",
    default: "bg-[#111110] text-white border-[#111110]",
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role={type === "error" ? "alert" : "status"}
          initial={{ opacity: 0, y: 50 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 50 }}
          transition={{ type: "spring", stiffness: 500, damping: 32 }}
          className={cn(
            "fixed bottom-8 left-1/2 z-[100] -translate-x-1/2 rounded-full border px-5 py-2.5 text-sm font-medium shadow-[0_14px_32px_-12px_rgba(17,17,16,0.28)]",
            variantClasses[type]
          )}
        >
          {message}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Undo Toast
interface UndoToastProps {
  open: boolean;
  onClose: () => void;
  onUndo: () => void;
  message: string;
  duration?: number;
}

export function UndoToast({
  open,
  onClose,
  onUndo,
  message,
  duration = 5000,
}: UndoToastProps) {
  React.useEffect(() => {
    if (!open || duration <= 0) return;
    const timer = window.setTimeout(onClose, duration);
    return () => window.clearTimeout(timer);
  }, [open, duration, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="status"
          initial={{ opacity: 0, y: 50, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 50, scale: 0.9 }}
          transition={{ type: "spring", stiffness: 450, damping: 30 }}
          className="fixed bottom-8 left-1/2 z-[100] -translate-x-1/2 overflow-hidden rounded-xl border border-white/10 bg-[#111110] text-white shadow-[0_20px_48px_-14px_rgba(17,17,16,0.45)]"
        >
          <div className="flex items-center gap-4 px-4 py-3">
            <span className="text-sm text-white/95">{message}</span>
            <button
              type="button"
              onClick={() => {
                onUndo();
                onClose();
              }}
              className="rounded-md bg-white px-3 py-1 text-xs font-semibold text-[#111110] transition-colors hover:bg-neutral-200"
            >
              Undo
            </button>
          </div>
          {duration > 0 && (
            <motion.div
              key="undo-progress"
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: duration / 1000, ease: "linear" }}
              className="h-[2px] w-full origin-left bg-white"
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Notification Toast (with avatar/image)
interface NotificationToastProps {
  open: boolean;
  onClose: () => void;
  title: string;
  message: string;
  avatar?: string;
  time?: string;
}

export function NotificationToast({
  open,
  onClose,
  title,
  message,
  avatar,
  time,
}: NotificationToastProps) {
  React.useEffect(() => {
    if (open) {
      const timer = window.setTimeout(onClose, 5000);
      return () => window.clearTimeout(timer);
    }
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="status"
          initial={{ opacity: 0, x: 100, scale: 0.9 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 100, scale: 0.9 }}
          transition={{ type: "spring", stiffness: 400, damping: 25 }}
          className="fixed top-4 right-4 z-[100] w-80 overflow-hidden rounded-xl border border-[#111110]/12 bg-white text-[#111110] shadow-[0_24px_48px_-16px_rgba(17,17,16,0.22)]"
        >
          <div className="p-4">
            <div className="flex items-start gap-3">
              {avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatar}
                  alt=""
                  width={40}
                  height={40}
                  className="h-10 w-10 rounded-full border border-[#111110]/10 object-cover grayscale"
                />
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#111110] text-white">
                  <Bell className="h-4 w-4" />
                </div>
              )}
              <div className="min-w-0 flex-1 pr-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-[#111110]">
                    {title}
                  </p>
                  {time && (
                    <span className="shrink-0 text-xs text-[#737373]">
                      {time}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 text-[13px] text-[#525252]">
                  {message}
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dismiss notification"
            className="absolute top-2.5 right-2.5 rounded-full p-1 text-[#737373] transition-colors hover:bg-[#f4f4f2] hover:text-[#111110]"
          >
            <X className="h-4 w-4" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Stacked Notifications
export interface StackedToast {
  id: string;
  title: string;
  message: string;
  type?: ToastType;
}

interface StackedNotificationsProps {
  toasts: StackedToast[];
  onRemove: (id: string) => void;
  maxVisible?: number;
}

export function StackedNotifications({
  toasts,
  onRemove,
  maxVisible = 3,
}: StackedNotificationsProps) {
  const visibleToasts = toasts.slice(0, maxVisible);
  const hiddenCount = Math.max(0, toasts.length - maxVisible);

  const icons: Record<ToastType, React.ReactNode> = {
    success: (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#111110] text-white">
        <CheckCircle2 className="h-3.5 w-3.5" />
      </span>
    ),
    error: (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#111110] text-white ring-2 ring-[#111110]/20">
        <AlertCircle className="h-3.5 w-3.5" />
      </span>
    ),
    warning: (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#111110] bg-white text-[#111110]">
        <AlertTriangle className="h-3.5 w-3.5" />
      </span>
    ),
    info: (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#111110]/25 bg-[#f4f4f2] text-[#111110]">
        <Info className="h-3.5 w-3.5" />
      </span>
    ),
    default: (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#111110]/15 bg-[#f4f4f2] text-[#525252]">
        <Bell className="h-3.5 w-3.5" />
      </span>
    ),
  };

  return (
    <div className="fixed top-4 right-4 z-[100] w-80">
      <AnimatePresence mode="popLayout">
        {visibleToasts.map((toast, index) => (
          <motion.div
            key={toast.id}
            layout
            initial={{ opacity: 0, y: -20, scale: 0.9 }}
            animate={{
              opacity: 1 - index * 0.15,
              y: index * 8,
              scale: 1 - index * 0.05,
              zIndex: maxVisible - index,
            }}
            exit={{ opacity: 0, x: 100 }}
            transition={{ type: "spring", stiffness: 400, damping: 25 }}
            style={{
              position: index === 0 ? "relative" : "absolute",
              top: 0,
              left: 0,
              right: 0,
            }}
            className="rounded-xl border border-[#111110]/12 bg-white p-4 text-[#111110] shadow-[0_18px_36px_-14px_rgba(17,17,16,0.18)]"
          >
            <div className="flex items-start gap-3">
              {icons[toast.type || "default"]}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#111110]">
                  {toast.title}
                </p>
                <p className="mt-0.5 text-[13px] text-[#525252]">
                  {toast.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRemove(toast.id)}
                aria-label="Dismiss notification"
                className="rounded-md p-1 text-[#737373] transition-colors hover:bg-[#f4f4f2] hover:text-[#111110]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>

      {hiddenCount > 0 && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mt-2 text-center text-xs font-medium text-[#525252]"
        >
          +{hiddenCount} more notifications
        </motion.div>
      )}
    </div>
  );
}

// Promise Toast (for async operations)
interface PromiseToastOptions<T> {
  promise: Promise<T>;
  loading: string;
  success: string | ((data: T) => string);
  error: string | ((err: Error) => string);
}

export function usePromiseToast() {
  const { addToast, removeToast } = useAnimatedToast();

  return async function promiseToast<T>({
    promise,
    loading,
    success,
    error,
  }: PromiseToastOptions<T>) {
    const id = addToast({ message: loading, type: "info", duration: 0 });

    try {
      const data = await promise;
      removeToast(id);
      addToast({
        message: typeof success === "function" ? success(data) : success,
        type: "success",
      });
      return data;
    } catch (err) {
      removeToast(id);
      addToast({
        message: typeof error === "function" ? error(err as Error) : error,
        type: "error",
      });
      throw err;
    }
  };
}
