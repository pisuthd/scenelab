import { useEffect, useState } from "react";
import { CreditCard, Loader2, Pause, Play, Power, RefreshCw, Server, Sparkles } from "lucide-react";
import { api, type SandboxRow, type SessionUser, type SystemStatus } from "../api";
import { updatedLabel } from "./visuals";

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function displayName(user: SessionUser): string {
  const name = user.name?.trim();
  if (name) return capitalize(name);
  const local = user.email.split("@")[0] || "creator";
  return capitalize(local);
}

export default function SettingsPage({
  user,
  onSaveName,
}: {
  user: SessionUser;
  onSaveName: (name: string) => Promise<void>;
}) {
  const [row, setRow] = useState<SandboxRow | null>(null);
  const [platform, setPlatform] = useState<SystemStatus["platform"] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState(user.name ?? "");
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState("");
  const [nameSaved, setNameSaved] = useState(false);

  const load = async () => {
    const [sandbox, status] = await Promise.all([
      api.sandbox(user.id),
      api.status().catch(() => null),
    ]);
    setRow(sandbox);
    if (status) setPlatform(status.platform);
  };

  useEffect(() => {
    void load().catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)));
  }, [user.id]);

  useEffect(() => {
    setName(user.name ?? "");
  }, [user.name]);

  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    try {
      const result = await action();
      if (result) setRow(result as SandboxRow);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy("");
    }
  };

  const saveName = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("Name cannot be empty");
      return;
    }
    setSavingName(true);
    setNameError("");
    setNameSaved(false);
    try {
      await onSaveName(trimmed);
      setNameSaved(true);
    } catch (cause) {
      setNameError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSavingName(false);
    }
  };

  const phase = row?.phase ?? "idle";
  const canBoot = !row || phase === "terminated" || phase === "stopped";
  const specs = platform?.sandbox ?? { vcpu: 1, memoryMiB: 512, mediaDiskGiB: 1 };
  const idleMinutes = platform?.idleMinutes ?? 15;
  const creditDollars = (user.creditCents / 100).toFixed(2);
  const creditPercent = Math.max(4, Math.min(100, (user.creditCents / 100) * 100));

  return (
    <>
      <section className="dash-page-head">
        <div>
          <h1>Settings</h1>
          <p>Your profile, credits and private Virtax studio.</p>
        </div>
      </section>

      {error ? <p className="dash-error">{error}</p> : null}

      <div className="dash-settings-grid">
        <section className="dash-settings-card">
          <div className="dash-settings-title-row">
            <span className="dash-settings-icon">
              <CreditCard size={18} />
            </span>
            <h2>Account</h2>
          </div>

          <div className="dash-settings-profile">
            <span className="dash-settings-avatar" aria-hidden="true">
              {displayName(user).slice(0, 1)}
            </span>
            <div className="dash-settings-name-field">
              <label htmlFor="settings-name">Display name</label>
              <div className="dash-settings-name-row">
                <input
                  id="settings-name"
                  value={name}
                  maxLength={60}
                  onChange={(event) => {
                    setName(event.target.value);
                    setNameSaved(false);
                    setNameError("");
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void saveName();
                  }}
                />
                <button
                  type="button"
                  className="dash-btn dash-btn-primary"
                  disabled={savingName || !name.trim()}
                  onClick={() => void saveName()}
                >
                  {savingName ? "Saving..." : "Save"}
                </button>
              </div>
              {nameError ? <p className="dash-error">{nameError}</p> : null}
              {nameSaved ? <p className="dash-saved">Saved</p> : null}
            </div>
          </div>

          <div className="dash-settings-rows">
            <div>
              <span>Email</span>
              <strong>{user.email}</strong>
            </div>
            <div>
              <span>User ID</span>
              <strong className="dash-mono">{user.id}</strong>
            </div>
          </div>
        </section>

        <section className="dash-settings-card">
          <div className="dash-settings-title-row">
            <span className="dash-settings-icon">
              <Sparkles size={18} />
            </span>
            <h2>Credits</h2>
          </div>

          <div className="dash-settings-credit-head">
            <div>
              <span className="dash-settings-label">Balance</span>
              <strong>${creditDollars}</strong>
            </div>
            <span className="dash-settings-chip">Welcome credit</span>
          </div>
          <div className="dash-progress dash-settings-progress" aria-label="Remaining welcome credits">
            <i style={{ width: `${creditPercent}%` }} />
          </div>
          <div className="dash-settings-credit-meta">
            <span>${creditDollars} left</span>
            <span>$1.00 welcome</span>
          </div>
          <p className="dash-settings-note">Top-ups are coming soon.</p>
        </section>

        <section className="dash-settings-card dash-settings-studio">
          <div className="dash-settings-studio-head">
            <div className="dash-settings-studio-id">
              <span className="dash-studio-orb dash-settings-orb" aria-hidden="true">
                <span className="dash-studio-orb-face">
                  <i />
                  <i />
                </span>
                <i className={`dash-studio-orb-dot dash-status-${phase}`} />
              </span>
              <div>
                <div className="dash-settings-studio-title">
                  <h2>Private studio</h2>
                  <span className="dash-settings-chip">Virtax microVM</span>
                </div>
                <p>Your own Virtax microVM — it wakes in seconds, keeps your media disk, and sleeps when idle.</p>
              </div>
            </div>
            <span className={`dash-setting-status dash-status-${phase}`}>
              <i />
              {phase}
            </span>
          </div>

          <div className="dash-settings-specs">
            <div>
              <span>Compute</span>
              <strong>{specs.vcpu} vCPU · {specs.memoryMiB} MiB</strong>
            </div>
            <div>
              <span>Media disk</span>
              <strong>{specs.mediaDiskGiB} GiB CoW</strong>
            </div>
            <div>
              <span>Last active</span>
              <strong>{row ? updatedLabel(row.lastUsedAt ?? row.updatedAt) : "—"}</strong>
            </div>
            <div>
              <span>Idle sleep</span>
              <strong>{idleMinutes} min</strong>
            </div>
          </div>

          {row ? (
            <dl className="dash-sandbox-list dash-settings-details">
              <div>
                <dt>Machine</dt>
                <dd>{row.machineId}</dd>
              </div>
              <div>
                <dt>Endpoint</dt>
                <dd>{row.endpoint ?? "-"}</dd>
              </div>
              <div>
                <dt>Media disk</dt>
                <dd>{row.refsDiskId ?? "-"}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{new Date(row.updatedAt).toLocaleString()}</dd>
              </div>
            </dl>
          ) : (
            <p className="dash-settings-empty">No studio yet. It boots automatically when you create your first film.</p>
          )}

          <div className="dash-settings-actions">
            <button
              type="button"
              className="dash-btn dash-btn-primary"
              disabled={!canBoot || busy === "boot"}
              onClick={() => void run("boot", () => api.bootSandbox(user.id))}
            >
              {busy === "boot" ? <Loader2 size={13} className="dash-spin" /> : <Play size={13} />}
              {busy === "boot" ? "Booting..." : "Boot studio"}
            </button>
            <button
              type="button"
              className="dash-btn"
              disabled={!row || phase !== "hibernated" || busy === "resume"}
              onClick={() => void run("resume", () => api.resumeSandbox(user.id))}
            >
              {busy === "resume" ? <Loader2 size={13} className="dash-spin" /> : <Play size={13} />}
              Resume
            </button>
            <button
              type="button"
              className="dash-btn"
              disabled={!row || phase !== "running" || busy === "suspend"}
              onClick={() => void run("suspend", () => api.suspendSandbox(user.id))}
            >
              {busy === "suspend" ? <Loader2 size={13} className="dash-spin" /> : <Pause size={13} />}
              Suspend
            </button>
            <button
              type="button"
              className="dash-btn dash-btn-danger"
              disabled={!row || phase === "terminated" || busy === "terminate"}
              onClick={() => {
                if (!window.confirm("Terminate this studio? Your media disk is kept for the next boot.")) return;
                void run("terminate", async () => {
                  await api.terminateSandbox(user.id);
                });
              }}
            >
              {busy === "terminate" ? <Loader2 size={13} className="dash-spin" /> : <Power size={13} />}
              Terminate
            </button>
            <button type="button" className="dash-btn" disabled={busy === "refresh"} onClick={() => void run("refresh", load)}>
              {busy === "refresh" ? <Loader2 size={13} className="dash-spin" /> : <RefreshCw size={13} />}
              Refresh
            </button>
          </div>
        </section>
      </div>
    </>
  );
}
