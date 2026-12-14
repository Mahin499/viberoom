"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  AudioLines,
  X,
  Sun,
  Moon,
  Monitor,
  Check,
  ChevronDown,
  Users,
  Radio,
  Play,
  Music2,
} from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import Link from "next/link";

export function Brand() {
  return (
    <Link className="brand" href="/" aria-label="VibeRoom home">
      <span className="brand-icon">
        <AudioLines size={24} strokeWidth={2.7} />
      </span>
      VibeRoom
    </Link>
  );
}
export function Footer() {
  return (
    <footer>
      <span>Created with Love ❤️ by Mahin</span>
      <AudioLines size={17} />
    </footer>
  );
}
export function LiveBars({ active = true }: { active?: boolean }) {
  return (
    <span className={"live-bars" + (active ? " active" : "")} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const id = useId();
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((opt) => (
        <button
          type="button"
          key={opt}
          aria-pressed={value === opt}
          onClick={() => onChange(opt)}
        >
          {value === opt && (
            <motion.span
              className="selection"
              layoutId={id}
              transition={{ type: "spring", stiffness: 420, damping: 34 }}
            />
          )}
          <span>{opt}</span>
        </button>
      ))}
    </div>
  );
}
export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={"toggle " + (checked ? "on" : "")}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => {
      d?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={id}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.section
        initial={{ opacity: 0, y: 14, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 360, damping: 30 }}
      >
        <header className="dialog-head">
          <h2 id={id}>{title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </header>
        {children}
      </motion.section>
    </dialog>
  );
}
export function Appearance() {
  const [open, setOpen] = useState(false),
    [value, setValue] = useState("dark");

  return (
    <>
      <button
        className="icon-button"
        aria-label="Appearance"
        title="Appearance"
        onClick={() => {
          setValue(localStorage.getItem("vr-theme") || "dark");
          setOpen(true);
        }}
      >
        <Sun size={19} />
      </button>
      {open && (
        <Dialog title="Appearance" onClose={() => setOpen(false)}>
          {(["dark", "light", "system"] as const).map((v, i) => {
            const Icon = [Moon, Sun, Monitor][i];
            return (
              <button
                className="option"
                key={v}
                onClick={() => {
                  localStorage.setItem("vr-theme", v);
                  document.documentElement.dataset.theme = v;
                  setValue(v);
                  setOpen(false);
                }}
              >
                <Icon size={18} />
                {["Dark", "Light", "System Default"][i]}
                {v === value && <Check className="push accent" size={17} />}
              </button>
            );
          })}
        </Dialog>
      )}
    </>
  );
}
export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="topbar">
        <Brand />
        <div className="header-actions">
          <Link className="demo-link" href="/demo">
            <Play size={13} fill="currentColor" />
            Explore demo
          </Link>
          <i className="vrule" />
          <Appearance />
        </div>
      </div>
    </header>
  );
}
export function RoleSwitch({
  role,
  setRole,
}: {
  role: "host" | "guest";
  setRole: (v: "host" | "guest") => void;
}) {
  const id = useId();
  return (
    <div className="role-switch" aria-label="Room role">
      {(["host", "guest"] as const).map((r, i) => {
        const Icon = i ? Users : Radio;
        return (
          <button key={r} aria-pressed={role === r} onClick={() => setRole(r)}>
            {role === r && (
              <motion.span
                className="selection"
                layoutId={id}
                transition={{ type: "spring", stiffness: 380, damping: 34 }}
              />
            )}
            <span>
              <Icon size={16} />
              {i ? "Join as guest" : "Host a room"}
            </span>
          </button>
        );
      })}
    </div>
  );
}
export function SelectButton({
  children,
  onClick,
  label,
}: {
  children: ReactNode;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="field select"
      aria-label={label}
      onClick={onClick}
    >
      {children}
      <ChevronDown size={15} />
    </button>
  );
}
export function Shell({ children }: { children: ReactNode }) {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production")
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  return (
    <MotionConfig reducedMotion="user">
      {children}
      <AnimatePresence>
        {offline && (
          <motion.div
            className="status"
            role="status"
            initial={{ y: 16 }}
            animate={{ y: 0 }}
          >
            <Music2 size={15} />
            Offline · Reconnect for live rooms
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
