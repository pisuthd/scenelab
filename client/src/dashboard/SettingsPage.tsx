import { useEffect, useState } from "react";
import { CreditCard, Loader2, Pause, Play, Power, RefreshCw, Server } from "lucide-react";
import { api, type Overview, type SandboxRow, type SessionUser } from "../api";
import DashboardShell from "./DashboardShell";

export default function SettingsPage({
  user,
  onLogout,
  onSaveName,
}: {
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
}) {
  const [row, setRow] = useState<SandboxRow | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = async () => {
    const [sandbox, all] = await Promise.all([
      api.sandbox(user.id),
      api.overview().catch(() => null),
    ]);
    setRow(sandbox);
    setOverview(all);
  };

  useEffect(() => {
    void load().catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)));
  }, [user.id]);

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

  const phase = row?.phase ?? "idle";
  const canBoot = !row || phase === "terminated" || phase === "stopped";

  return (
    <DashboardShell active="settings" title="Settings" user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <section className="dash-page-head">
        <div>
          <div className="dash-eyebrow">
            <span />
            Workspace preferences
          </div>
          <h1>Settings</h1>
          <p>Your account, free credits and private studio.</p>
        </div>
      </section>

      {error ? <p className="dash-error">{error}</p> : null}

      <div className="dash-settings-grid">
        <section className="dash-settings-card">
          <div className="dash-settings-icon">
            <CreditCard size={18} />
          </div>
          <h2>Account</h2>
          <p>{user.name?.trim() || user.email.split("@")[0]}</p>
          <span>{user.email}</span>
          <div className="dash-setting-line">
            <span>Free credits</span>
            <strong>${(user.creditCents / 100).toFixed(2)}</strong>
          </div>
          <div className="dash-progress">
            <i style={{ width: `${Math.max(4, Math.min(100, (user.creditCents / 100) * 100))}%` }} />
          </div>
          <p className="dash-card-note">Top-ups are coming soon.</p>
        </section>

        <section className="dash-settings-card">
          <div className="dash-settings-icon">
            <Server size={18} />
          </div>
          <div className="dash-settings-head">
            <h2>Private studio</h2>
            <span className={`dash-status dash-status-${phase}`}>
              <i />
              {phase}
            </span>
          </div>
          {!row ? (
            <p>No studio yet. It boots automatically when you create your first film.</p>
          ) : (
            <dl className="dash-sandbox-list">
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
          {overview ? (
            <p className="dash-card-note">
              Cluster: {overview.machines.length} machines · {overview.disks.length} disks · {overview.ports.length} ports
            </p>
          ) : null}
        </section>
      </div>
    </DashboardShell>
  );
}
