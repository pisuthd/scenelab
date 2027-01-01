import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, ArrowLeft, Clock, Cpu, GitFork, HardDrive, RefreshCw, Server, Snowflake, Zap } from "lucide-react";
import { api, type SystemStatus } from "./api";
import { Brand } from "./Logo";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 GiB";
  const gib = bytes / 1024 ** 3;
  if (gib >= 1) return `${gib.toFixed(1)} GiB`;
  return `${Math.round(bytes / 1024 ** 2)} MiB`;
}

function formatMs(value: number | null | undefined): string {
  return value == null ? "—" : `${value} ms`;
}

function percent(value: number, total: number): string {
  if (!total) return "0%";
  return `${Math.max(0, Math.min(100, (value / total) * 100))}%`;
}

const PERF_ROWS: Array<{ key: string; label: string; hint: string }> = [
  { key: "boot", label: "Sandbox boot", hint: "Cold or warm start to ready" },
  { key: "skill", label: "Skill load", hint: "Template skills attached" },
  { key: "chat", label: "Agent reply", hint: "Chat request first response" },
  { key: "plan", label: "Film plan", hint: "Director plans scenes" },
];

const VIRTAX_FEATURES = [
  {
    title: "Warm 3–5s boots",
    body: "New studios clone a golden template disk with copy-on-write instead of booting cold.",
    icon: <Zap size={15} />,
  },
  {
    title: "CoW media disks",
    body: "References and takes persist on a per-user disk that survives stops and restarts.",
    icon: <HardDrive size={15} />,
  },
  {
    title: "Hibernate & wake",
    body: "Idle studios rest automatically and wake on demand with capacity preserved.",
    icon: <Snowflake size={15} />,
  },
  {
    title: "Checkpoints & forks",
    body: "Virtax points snapshot a running studio so you can restore or branch any project.",
    icon: <GitFork size={15} />,
  },
];

export default function StatusPage() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setStatus(await api.status());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const overallLabel =
    status?.status === "operational" ? "All systems operational" : status?.status === "outage" ? "Major outage" : "Degraded performance";

  const machines = status?.cluster.machines;
  const studios = status?.studios;
  const platform = status?.platform;

  return (
    <div className="status-page">
      <header className="status-topbar">
        <Link to="/" className="status-brand" aria-label="SceneLab home">
          <Brand />
        </Link>
        <Link to="/" className="status-back mono">
          <ArrowLeft size={14} />
          Back to home
        </Link>
      </header>

      <main className="status-main">
        <section className="status-head">
          <div>
            <p className="status-kicker mono">System status</p>
            <h1>System Status</h1>
            <p className="status-sub">
              SceneLab runs on a Virtax microVM cluster — private, on-demand studio computers on AWS{" "}
              {platform?.region ?? "ap-southeast-1"}.
            </p>
          </div>
          <div className="status-head-actions">
            <a className="status-virtax mono" href="https://virtax.dev/" target="_blank" rel="noreferrer">
              Powered by Virtax
            </a>
            {status ? (
              <span className={`status-pill status-${status.status}`}>
                <i aria-hidden="true" />
                {overallLabel}
              </span>
            ) : null}
            <button type="button" className="status-refresh" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={14} className={loading ? "status-spin" : ""} />
              {loading ? "Loading..." : "Reload"}
            </button>
          </div>
        </section>

        {error ? (
          <div className="status-banner" role="alert">
            <strong>Status unavailable</strong>
            <span>{error}</span>
          </div>
        ) : null}

        {loading && !status ? (
          <div className="status-loading">
            <RefreshCw size={20} className="status-spin" />
            <p>Loading system status...</p>
          </div>
        ) : status ? (
          <>
            <section className="status-section">
              <div className="status-section-head">
                <h2>Services</h2>
                <span className="mono">Checked {new Date(status.checkedAt).toLocaleString()}</span>
              </div>
              <div className="status-services">
                {status.services.map((service) => (
                  <div className="status-service" key={service.id}>
                    <span className={`status-dot ${service.ok ? "ok" : "bad"}`} aria-hidden="true" />
                    <div>
                      <strong>{service.label}</strong>
                      <span>{service.ok ? "Operational" : "Unavailable"}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="status-features" aria-label="How SceneLab uses Virtax">
              {VIRTAX_FEATURES.map((feature) => (
                <div className="status-feature" key={feature.title}>
                  <span className="status-feature-icon">{feature.icon}</span>
                  <div>
                    <strong>{feature.title}</strong>
                    <p>{feature.body}</p>
                  </div>
                </div>
              ))}
            </section>

            <div className="status-grid">
              <article className="status-card">
                <div className="status-card-head">
                  <span className="status-card-icon"><Server size={16} /></span>
                  <h3>Virtax microVMs</h3>
                  <span className="mono status-card-tag">{machines?.total ?? 0} total</span>
                </div>
                <div className="status-bar" aria-hidden="true">
                  <i className="running" style={{ width: percent(machines?.running ?? 0, machines?.total ?? 0) }} />
                  <i className="paused" style={{ width: percent(machines?.paused ?? 0, machines?.total ?? 0) }} />
                  <i className="hibernated" style={{ width: percent(machines?.hibernated ?? 0, machines?.total ?? 0) }} />
                  <i className="stopped" style={{ width: percent(machines?.stopped ?? 0, machines?.total ?? 0) }} />
                </div>
                <div className="status-legend">
                  <span><i className="running" /> Running <strong>{machines?.running ?? 0}</strong></span>
                  <span><i className="paused" /> Paused <strong>{machines?.paused ?? 0}</strong></span>
                  <span><i className="hibernated" /> Hibernated <strong>{machines?.hibernated ?? 0}</strong></span>
                  <span><i className="stopped" /> Stopped <strong>{machines?.stopped ?? 0}</strong></span>
                </div>
                <div className="status-meta-grid status-meta-grid-3">
                  <div><span>Workers</span><strong>{status.cluster.workers}</strong></div>
                  <div><span>vCPU running</span><strong>{status.cluster.cpus.running} / {status.cluster.cpus.total}</strong></div>
                  <div><span>Memory running</span><strong>{formatBytes(status.cluster.memoryBytes.running)} / {formatBytes(status.cluster.memoryBytes.total)}</strong></div>
                </div>
              </article>

              <article className="status-card">
                <div className="status-card-head">
                  <span className="status-card-icon"><HardDrive size={16} /></span>
                  <h3>CoW disks &amp; pool</h3>
                  <span className="mono status-card-tag">{status.cluster.disks.total} disks</span>
                </div>
                <div className="status-bar" aria-hidden="true">
                  <i className="running" style={{ width: percent(status.cluster.disks.ready, status.cluster.disks.total) }} />
                  <i className="stopped" style={{ width: percent(status.cluster.disks.total - status.cluster.disks.ready, status.cluster.disks.total) }} />
                </div>
                <div className="status-legend">
                  <span><i className="running" /> Ready <strong>{status.cluster.disks.ready}</strong></span>
                  <span><i className="stopped" /> Not ready <strong>{Math.max(0, status.cluster.disks.total - status.cluster.disks.ready)}</strong></span>
                </div>
                <div className="status-meta-grid status-meta-grid-4">
                  <div><span>Networks</span><strong>{status.cluster.networks}</strong></div>
                  <div><span>Ports</span><strong>{status.cluster.ports}</strong></div>
                  <div><span>Hosts</span><strong>{status.cluster.hosts}</strong></div>
                  <div><span>Points</span><strong>{status.cluster.points}</strong></div>
                </div>
                <p className="status-note">Copy-on-write disks, checkpoints (points) and ingress primitives.</p>
              </article>

              <article className="status-card">
                <div className="status-card-head">
                  <span className="status-card-icon"><Activity size={16} /></span>
                  <h3>Studio microVMs</h3>
                  <span className="mono status-card-tag">{studios?.total ?? 0} total</span>
                </div>
                <div className="status-bar" aria-hidden="true">
                  <i className="running" style={{ width: percent(studios?.running ?? 0, studios?.total ?? 0) }} />
                  <i className="paused" style={{ width: percent(studios?.paused ?? 0, studios?.total ?? 0) }} />
                  <i className="hibernated" style={{ width: percent(studios?.hibernated ?? 0, studios?.total ?? 0) }} />
                  <i className="stopped" style={{ width: percent(studios?.stopped ?? 0, studios?.total ?? 0) }} />
                </div>
                <div className="status-legend">
                  <span><i className="running" /> Running <strong>{studios?.running ?? 0}</strong></span>
                  <span><i className="paused" /> Suspended <strong>{studios?.paused ?? 0}</strong></span>
                  <span><i className="hibernated" /> Hibernated <strong>{studios?.hibernated ?? 0}</strong></span>
                  <span><i className="stopped" /> Stopped <strong>{studios?.stopped ?? 0}</strong></span>
                </div>
                <p className="status-note">
                  {platform
                    ? `Each studio is ${platform.sandbox.vcpu} vCPU · ${platform.sandbox.memoryMiB} MiB with a ${platform.sandbox.mediaDiskGiB} GiB CoW media disk. Idle studios rest after ${platform.idleMinutes} min.`
                    : "Studios wake on demand and hibernate when idle to keep capacity free."}
                </p>
              </article>

              <article className="status-card">
                <div className="status-card-head">
                  <span className="status-card-icon"><Clock size={16} /></span>
                  <h3>Instant-start telemetry</h3>
                  <span className="mono status-card-tag">recent runs</span>
                </div>
                <div className="status-perf">
                  {PERF_ROWS.map((row) => {
                    const metric = status.performance[row.key];
                    return (
                      <div className="status-perf-row" key={row.key}>
                        <div>
                          <strong>{row.label}</strong>
                          <span>{row.hint}</span>
                        </div>
                        <div className="status-perf-values">
                          <strong>{formatMs(metric?.latestMs)}</strong>
                          <span>avg {formatMs(metric?.avgMs)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            </div>

            {platform ? (
              <section className="status-section status-platform">
                <div className="status-section-head">
                  <h2>Platform facts</h2>
                  <span className="mono">Virtax cluster</span>
                </div>
                <div className="status-facts">
                  <div><span>Region</span><strong>{platform.region}</strong></div>
                  <div><span>Cluster</span><strong>{platform.clusterName}</strong></div>
                  <div><span>Runtime</span><strong>Nested KVM microVMs</strong></div>
                  <div><span>Workers</span><strong>{status.cluster.workers}</strong></div>
                  <div><span>Studio size</span><strong>{platform.sandbox.vcpu} vCPU · {platform.sandbox.memoryMiB} MiB</strong></div>
                  <div><span>Media disk</span><strong>{platform.sandbox.mediaDiskGiB} GiB CoW per studio</strong></div>
                  <div><span>Idle timeout</span><strong>{platform.idleMinutes} min</strong></div>
                  <div><span>Measured warm boot</span><strong>{formatMs(status.performance.boot?.avgMs)} avg</strong></div>
                </div>
              </section>
            ) : null}

            <div className="status-footnote">
              <Cpu size={14} />
              <span>Public status shows Virtax cluster aggregates only — no account, endpoint or studio data.</span>
            </div>
          </>
        ) : null}
      </main>

      <footer className="status-footer">
        <Link to="/" className="mono">SceneLab</Link>
        <a href="https://github.com/pisuthd/scenelab" target="_blank" rel="noreferrer" className="mono">GitHub</a>
      </footer>
    </div>
  );
}
