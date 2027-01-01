import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Compass, Layers, LayoutGrid, Server, Shapes, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Brand } from "../Logo";
import type { SessionUser } from "../api";

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function displayName(user: SessionUser): string {
  const name = user.name?.trim();
  if (name) return capitalize(name);
  const local = user.email.split("@")[0] || "creator";
  return capitalize(local);
}

export default function StudioShell({
  active,
  user,
  onLogout,
  onSaveName,
  children,
}: {
  active: "projects" | "templates" | "elements" | "community" | "trash" | "sandbox";
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
  children: ReactNode;
}) {
  return (
    <div className="studio-shell">
      <aside className="studio-sidebar">
        <div className="studio-brand">
          <Brand />
        </div>

        <nav className="studio-nav">
          <Link className={`studio-navlink ${active === "projects" ? "active" : ""}`} to="/">
            <LayoutGrid size={18} />
            Projects
          </Link>
          <Link className={`studio-navlink ${active === "templates" ? "active" : ""}`} to="/templates">
            <Layers size={18} />
            Templates
          </Link>
          <Link className={`studio-navlink ${active === "elements" ? "active" : ""}`} to="/elements">
            <Shapes size={18} />
            Elements
          </Link>
          <Link className={`studio-navlink ${active === "community" ? "active" : ""}`} to="/community">
            <Compass size={18} />
            Community
          </Link>
          <Link className={`studio-navlink ${active === "trash" ? "active" : ""}`} to="/trash">
            <Trash2 size={18} />
            Trash
          </Link>
          <Link className={`studio-navlink ${active === "sandbox" ? "active" : ""}`} to="/sandbox">
            <Server size={18} />
            Sandbox
          </Link>
        </nav>

        <div className="studio-sidebar-foot">
          <div className="studio-credit">
            <p className="studio-credit-label">Credit</p>
            <p className="studio-credit-value">${(user.creditCents / 100).toFixed(2)}</p>
            <div className="studio-credit-bar">
              <div
                className="studio-credit-fill"
                style={{ width: `${Math.max(4, Math.min(100, (user.creditCents / 2000) * 100))}%` }}
              />
            </div>
          </div>
          <AccountMenu user={user} onSaveName={onSaveName} onLogout={onLogout} />
        </div>
      </aside>

      <main className="studio-main">{children}</main>
    </div>
  );
}

function AccountMenu({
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
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="studio-account-wrap" ref={wrapRef}>
      <button type="button" className="studio-account" aria-expanded={open} onClick={() => setOpen((open) => !open)}>
        <span className="studio-avatar">{displayName(user).slice(0, 1)}</span>
        <span className="studio-account-info">
          <span className="studio-account-name">{displayName(user)}</span>
          <span className="studio-account-sub">{user.email}</span>
        </span>
        <ChevronDown size={16} className={`studio-account-chevron ${open ? "open" : ""}`} />
      </button>

      {open && (
        <div className="studio-menu">
          {editing ? (
            <div className="studio-menu-edit">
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
                  placeholder="Your name"
                />
              </label>
              {error && <p className="error small">{error}</p>}
              <div className="studio-menu-actions">
                <button type="button" className="studio-btn studio-btn-secondary" onClick={() => setEditing(false)}>
                  Cancel
                </button>
                <button type="button" className="studio-btn studio-btn-gradient" disabled={busy} onClick={() => void save()}>
                  {busy ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          ) : (
            <>
              <button type="button" className="studio-menu-item" onClick={startEdit}>
                Edit display name
              </button>
              <button type="button" className="studio-menu-item" onClick={onLogout}>
                Log out
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
