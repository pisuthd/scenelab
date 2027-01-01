import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ChevronDown,
  Compass,
  Layers,
  LayoutGrid,
  Settings,
  Users,
} from "lucide-react";
import { Link, useLocation, useOutlet } from "react-router-dom";
import { api, type SandboxRow, type SessionUser } from "../api";
import { Brand } from "../Logo";

export type DashboardSection = "projects" | "templates" | "community" | "elements" | "settings";

const NAV: Array<{ key: DashboardSection; label: string; to: string; icon: ReactNode }> = [
  { key: "projects", label: "Projects", to: "/", icon: <LayoutGrid size={17} /> },
  { key: "templates", label: "Templates", to: "/templates", icon: <Layers size={17} /> },
  { key: "community", label: "Community", to: "/community", icon: <Compass size={17} /> },
  { key: "elements", label: "Cast & locations", to: "/elements", icon: <Users size={17} /> },
  { key: "settings", label: "Settings", to: "/settings", icon: <Settings size={17} /> },
];

const ROUTE_META: Record<string, { active: DashboardSection; title: string }> = {
  "/": { active: "projects", title: "Projects" },
  "/templates": { active: "templates", title: "Templates" },
  "/community": { active: "community", title: "Community" },
  "/elements": { active: "elements", title: "Cast & locations" },
  "/settings": { active: "settings", title: "Settings" },
};

export function DashboardLayout({
  user,
  onLogout,
  onSaveName,
}: {
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
}) {
  const location = useLocation();
  const outlet = useOutlet();
  const reduceMotion = useReducedMotion();

  return (
    <DashboardShell user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: "easeOut" }}
        >
          {outlet}
        </motion.div>
      </AnimatePresence>
    </DashboardShell>
  );
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function displayName(user: SessionUser): string {
  const name = user.name?.trim();
  if (name) return capitalize(name);
  const local = user.email.split("@")[0] || "creator";
  return capitalize(local);
}

export default function DashboardShell({
  user,
  onLogout,
  onSaveName,
  children,
}: {
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
  children: ReactNode;
}) {
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const [sandbox, setSandbox] = useState<SandboxRow | null>(null);
  const pathname = location.pathname.length > 1 ? location.pathname.replace(/\/+$/, "") : "/";
  const { active, title } = ROUTE_META[pathname] ?? ROUTE_META["/"];

  useEffect(() => {
    document.title = `${title} — SceneLab`;
  }, [title]);

  useEffect(() => {
    let alive = true;
    const load = () => {
      api
        .sandbox(user.id)
        .then((row) => {
          if (alive) setSandbox(row);
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 30000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [user.id]);

  const phase = sandbox?.phase ?? "idle";
  const creditPercent = Math.max(4, Math.min(100, (user.creditCents / 100) * 100));

  return (
    <div className="dash-app">
      <aside className="dash-sidebar">
        <Link to="/" className="dash-brand" aria-label="SceneLab home">
          <Brand />
        </Link>

        <div className="dash-nav-label">Workspace</div>
        <nav className="dash-nav" aria-label="Main navigation">
          {NAV.map((item) => {
            const isActive = active === item.key;
            return (
              <Link
                key={item.key}
                to={item.to}
                className={`dash-navlink ${isActive ? "active" : ""}`}
                aria-current={isActive ? "page" : undefined}
              >
                {isActive ? (
                  <motion.span
                    layoutId="dash-nav-pill"
                    className="dash-navlink-pill"
                    transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
                    aria-hidden="true"
                  />
                ) : null}
                {item.icon}
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="dash-sidebar-foot">
          <div className="dash-card dash-credits">
            <div className="dash-card-head">
              <span>Credits</span>
            </div>
            <div className="dash-credit-line">
              <strong>${(user.creditCents / 100).toFixed(2)}</strong>
              <span>of $1.00</span>
            </div>
            <div className="dash-progress" aria-label="Remaining free credits">
              <i style={{ width: `${creditPercent}%` }} />
            </div>
            <p className="dash-card-note">Top-ups are coming soon.</p>
          </div>

          <Link to="/settings" className="dash-card dash-studio-card">
            <div className="dash-studio-main">
              <span className="dash-studio-orb" aria-hidden="true">
                <span className="dash-studio-orb-face">
                  <i />
                  <i />
                </span>
                <i className={`dash-studio-orb-dot dash-status-${phase}`} />
              </span>
              <span className="dash-studio-info">
                <strong className="dash-studio-title">Private studio</strong>
                <span className={`dash-studio-phase dash-status-${phase}`}>{phase}</span>
                <span className="dash-studio-copy">
                  {sandbox ? "Your director is ready to plan." : "No studio yet - one boots when you create."}
                </span>
              </span>
            </div>
          </Link>
        </div>
      </aside>

      <div className="dash-body">
        <header className="dash-topbar">
          <div className="dash-crumbs">
            <Link to="/">SceneLab</Link>
            <span>/</span>
            <strong>{title}</strong>
          </div>
          <Link to="/?create=1" className="dash-btn dash-btn-primary dash-new-project">
            <span aria-hidden="true">+</span>
            New project
          </Link>
          <DashboardAccount user={user} onSaveName={onSaveName} onLogout={onLogout} />
        </header>

        <main className="dash-content">{children}</main>
      </div>
    </div>
  );
}

function DashboardAccount({
  user,
  onSaveName,
  onLogout,
}: {
  user: SessionUser;
  onSaveName: (name: string) => Promise<void>;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
        setEditing(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setEditing(false);
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const startEdit = () => {
    setValue(user.name ?? "");
    setError("");
    setEditing(true);
  };

  const save = async () => {
    const name = value.trim();
    if (!name) {
      setError("Name cannot be empty");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSaveName(name);
      setEditing(false);
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dash-account-wrap" ref={wrapRef}>
      <button
        type="button"
        className="dash-avatar"
        aria-label="Account"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {displayName(user).slice(0, 1)}
      </button>
      {open ? (
        <div className="dash-account-menu">
          <div className="dash-account-id">
            <strong>{displayName(user)}</strong>
            <span>{user.email}</span>
          </div>
          {editing ? (
            <div className="dash-account-edit">
              <label>
                Display name
                <input
                  autoFocus
                  value={value}
                  maxLength={60}
                  onChange={(event) => setValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void save();
                  }}
                />
              </label>
              {error ? <p className="dash-error">{error}</p> : null}
              <div className="dash-account-actions">
                <button type="button" className="dash-btn" onClick={() => setEditing(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="dash-btn dash-btn-primary"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  {busy ? "Saving..." : "Save"}
                </button>
              </div>
            </div>
          ) : (
            <>
              <button type="button" className="dash-menu-item" onClick={startEdit}>
                Edit display name
              </button>
              <button type="button" className="dash-menu-item" onClick={onLogout}>
                Log out
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
