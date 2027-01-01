import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown, Compass, Layers, LayoutGrid, Search, Server, Shapes, Trash2 } from "lucide-react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import Landing from "./Landing";
import MentionTextarea from "./MentionTextarea";
import PublicSharePage from "./PublicSharePage";
import StudioWorkspace from "./StudioWorkspace";
import DashboardCastPage from "./dashboard/CastPage";
import DashboardCommunityPage from "./dashboard/CommunityPage";
import DashboardProjectsPage from "./dashboard/ProjectsPage";
import DashboardSettingsPage from "./dashboard/SettingsPage";
import DashboardTemplatesPage from "./dashboard/TemplatesPage";
import { Brand } from "./Logo";
import { api, assetUrl, type CommunityShareCard, type Cut, type Element, type Overview, type Project, type SandboxRow, type Scene, type SessionUser, type Story, type Take, type Template } from "./api";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

const IMAGE_CENTS = 1;
const VIDEO_CENTS_PER_SECOND = 8;
const cost = (cents: number) => `$${(cents / 100).toFixed(2)}`;

const STUDIO_GRADIENTS = [
  "linear-gradient(135deg, #d946ef 0%, #7e22ce 50%, #312e81 100%)",
  "linear-gradient(135deg, #fcd34d 0%, #f97316 50%, #be123c 100%)",
  "linear-gradient(135deg, #67e8f9 0%, #2563eb 50%, #0f172a 100%)",
  "linear-gradient(135deg, #f9a8d4 0%, #f43f5e 50%, #6b21a8 100%)",
  "linear-gradient(135deg, #6ee7b7 0%, #0d9488 50%, #0f172a 100%)",
];
const studioGradient = (index: number) => STUDIO_GRADIENTS[index % STUDIO_GRADIENTS.length];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

async function blobToWav(blob: Blob): Promise<Blob> {
  const context = new AudioContext();
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const channel = buffer.getChannelData(0);
    const sampleRate = buffer.sampleRate;
    const out = new ArrayBuffer(44 + channel.length * 2);
    const view = new DataView(out);
    const write = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
    };
    write(0, "RIFF");
    view.setUint32(4, 36 + channel.length * 2, true);
    write(8, "WAVE");
    write(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, "data");
    view.setUint32(40, channel.length * 2, true);
    for (let i = 0; i < channel.length; i += 1) {
      const sample = Math.max(-1, Math.min(1, channel[i]));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return new Blob([out], { type: "audio/wav" });
  } finally {
    await context.close().catch(() => undefined);
  }
}

function displayName(user: SessionUser): string {
  const name = user.name?.trim();
  if (name) return name;
  const local = user.email.split("@")[0] || "creator";
  return local.charAt(0).toUpperCase() + local.slice(1);
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [remixing, setRemixing] = useState(false);
  const [remixError, setRemixError] = useState("");

  useEffect(() => {
    api
      .authMe()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(location.search);
    const pending = params.get("remix") || localStorage.getItem("scenelab_pending_remix");
    if (!pending) return;
    let alive = true;
    setRemixing(true);
    setRemixError("");
    api
      .remix(pending)
      .then((result) => {
        if (!alive) return;
        localStorage.removeItem("scenelab_pending_remix");
        navigate(`/projects/${result.projectId}`, { replace: true });
      })
      .catch((cause) => {
        if (!alive) return;
        localStorage.removeItem("scenelab_pending_remix");
        setRemixError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (alive) setRemixing(false);
      });
    return () => {
      alive = false;
    };
  }, [user, location.search, navigate]);

  if (loading || remixing) {
    return <div className="center"><p className="muted">{remixing ? "Remixing project…" : "Loading…"}</p></div>;
  }
  if (remixError) {
    return (
      <div className="center">
        <div className="card">
          <p className="error">Remix failed: {remixError}</p>
          <button
            type="button"
            onClick={() => {
              setRemixError("");
              navigate("/community");
            }}
          >
            Open community
          </button>
        </div>
      </div>
    );
  }
  if (!user) {
    const shareMatch = location.pathname.match(/^\/share\/([^/]+)/);
    if (shareMatch) return <PublicSharePage shareId={decodeURIComponent(shareMatch[1])} user={null} />;
    return <Landing onLogin={setUser} />;
  }

  const userId = user.id;
  const onLogout = () => {
    void api.logout().catch(() => undefined);
    setUser(null);
  };
  const onSaveName = async (name: string) => {
    setUser(await api.updateName(name));
  };
  return (
    <Routes>
      <Route path="/" element={<DashboardProjectsPage userId={userId} user={user} onLogout={onLogout} onSaveName={onSaveName} />} />
      <Route path="/templates" element={<DashboardTemplatesPage user={user} onLogout={onLogout} onSaveName={onSaveName} />} />
      <Route path="/elements" element={<DashboardCastPage userId={userId} user={user} onLogout={onLogout} onSaveName={onSaveName} />} />
      <Route path="/community" element={<DashboardCommunityPage user={user} onLogout={onLogout} onSaveName={onSaveName} />} />
      <Route path="/settings" element={<DashboardSettingsPage user={user} onLogout={onLogout} onSaveName={onSaveName} />} />
      <Route path="/trash" element={<TrashPage user={user} onLogout={onLogout} onSaveName={onSaveName} />} />
      <Route path="/sandbox" element={<SandboxPage userId={userId} user={user} onLogout={onLogout} onSaveName={onSaveName} />} />
      <Route path="/share/:shareId" element={<PublicShareRoute user={user} />} />
      <Route path="/projects/:projectId" element={<CanvasRoute userId={userId} user={user} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function PublicShareRoute({ user }: { user: SessionUser }) {
  const { shareId } = useParams();
  if (!shareId) return <Navigate to="/community" replace />;
  return <PublicSharePage shareId={shareId} user={user} />;
}

function CanvasRoute({ userId, user }: { userId: string; user: SessionUser }) {
  const { projectId } = useParams();
  if (!projectId) return <Navigate to="/" replace />;
  return <Canvas projectId={projectId} userId={userId} user={user} />;
}

function StudioShell({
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

function CreateProjectModal({
  userId,
  templates,
  initialTemplateId,
  onClose,
  onCreated,
}: {
  userId: string;
  templates: Template[];
  initialTemplateId: string;
  onClose: () => void;
  onCreated: (projectId: string) => void;
}) {
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState(initialTemplateId || templates[0]?.id || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !templateId) return;
    setBusy(true);
    setError("");
    try {
      const project = await api.createProject({ userId, name: name.trim(), templateId });
      onCreated(project.id);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="studio-modal-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="studio-modal" role="dialog" aria-modal="true" aria-label="New project">
        <h2>New project</h2>
        <p>Pick a template and name your studio.</p>
        <form className="studio-form studio-form-stack" onSubmit={submit}>
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="project name"
          />
          <select value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
          {error && <p className="error">{error}</p>}
          <div className="studio-modal-actions">
            <button type="button" className="studio-btn studio-btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="studio-btn studio-btn-gradient" disabled={busy || !templates.length}>
              {busy ? "Creating…" : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CommunityPage({
  user,
  onLogout,
  onSaveName,
}: {
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [shares, setShares] = useState<CommunityShareCard[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [query, setQuery] = useState("");
  const [template, setTemplate] = useState("");
  const [sort, setSort] = useState("recent");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [remixingId, setRemixingId] = useState("");

  useEffect(() => {
    api.templates().then(setTemplates).catch(() => undefined);
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    const timer = window.setTimeout(
      () => {
        api
          .community({ q: query.trim() || undefined, template: template || undefined, sort, limit: 48 })
          .then((rows) => {
            if (alive) setShares(rows);
          })
          .catch((cause) => {
            if (alive) setError(String(cause));
          })
          .finally(() => {
            if (alive) setLoading(false);
          });
      },
      query ? 220 : 0,
    );
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, template, sort]);

  const remix = async (share: CommunityShareCard) => {
    if (remixingId) return;
    setRemixingId(share.id);
    setError("");
    try {
      const result = await api.remix(share.id);
      navigate(`/projects/${result.projectId}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setRemixingId("");
    }
  };

  return (
    <StudioShell active="community" user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <header className="studio-topbar">
        <div className="studio-title">
          <h1>Community</h1>
          <p>Shared projects you can remix into your own studio</p>
        </div>
      </header>

      <section className="studio-section">
        <div className="gallery-toolbar">
          <label className="studio-search">
            <Search size={15} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search shared projects" />
          </label>
          <select value={template} onChange={(event) => setTemplate(event.target.value)} aria-label="Filter by template">
            <option value="">All templates</option>
            {templates.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort shared projects">
            <option value="recent">Newest</option>
            <option value="remixes">Most remixed</option>
            <option value="oldest">Oldest</option>
          </select>
        </div>
        {error && <p className="error">{error}</p>}
        {loading ? (
          <p className="muted">Loading shared projects…</p>
        ) : shares.length === 0 ? (
          <div className="studio-placeholder">
            <span className="studio-placeholder-icon">
              <Compass size={26} />
            </span>
            <p className="muted">No shared projects yet. Open a project and press Share to publish the first one.</p>
          </div>
        ) : (
          <div className="gallery-grid">
            {shares.map((share, index) => (
              <article className="gallery-card" key={share.id}>
                <button
                  type="button"
                  className="gallery-cover"
                  onClick={() => navigate(`/share/${share.id}`)}
                  style={
                    share.coverUrl
                      ? undefined
                      : { background: STUDIO_GRADIENTS[index % STUDIO_GRADIENTS.length] }
                  }
                >
                  {share.coverUrl ? <img src={share.coverUrl} alt={share.title} loading="lazy" /> : <Compass size={26} />}
                  <span className="gallery-template mono">{share.templateId ?? "project"}</span>
                </button>
                <div className="gallery-body">
                  <div className="gallery-title">
                    <strong>{share.title}</strong>
                    <span className="mono muted">@{share.creator}</span>
                  </div>
                  <p className="muted small">
                    {share.sceneCount} scenes · {share.duration}s · {share.forkCount} remix{share.forkCount === 1 ? "" : "es"}
                  </p>
                  <div className="gallery-actions">
                    <button
                      type="button"
                      className="studio-btn studio-btn-secondary"
                      onClick={() => navigate(`/share/${share.id}`)}
                    >
                      View plan
                    </button>
                    <button
                      type="button"
                      className="studio-btn studio-btn-gradient"
                      disabled={Boolean(remixingId)}
                      onClick={() => void remix(share)}
                    >
                      {remixingId === share.id ? "Remixing…" : "Remix"}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </StudioShell>
  );
}

function ProjectsPage({
  userId,
  user,
  onLogout,
  onSaveName,
}: {
  userId: string;
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    void Promise.all([api.templates(), api.projects(userId)])
      .then(([tpl, prj]) => {
        setTemplates(tpl);
        setProjects(prj);
      })
      .catch((cause) => setError(String(cause)));
  }, [userId]);

  return (
    <StudioShell active="projects" user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <header className="studio-topbar">
        <div className="studio-title">
          <h1>Projects</h1>
          <p>Your studios at a glance</p>
        </div>
        <button type="button" className="studio-btn studio-btn-gradient" onClick={() => setCreating(true)}>
          New project
        </button>
      </header>

      {error && <p className="error">{error}</p>}

      <section className="studio-section">
        <div className="studio-section-head">
          <h2>Your projects</h2>
          <span className="studio-count">{projects.length} projects</span>
        </div>
        {projects.length === 0 && <p className="muted">None yet. Start from a template.</p>}
        <div className="studio-projects">
          {projects.map((project, index) => (
            <Link key={project.id} to={`/projects/${project.id}`} className="studio-project">
              <span className="studio-project-thumb" style={{ background: studioGradient(index) }} />
              <div className="studio-project-body">
                <h3>{project.name}</h3>
                <p className="muted small">
                  {project.templateId ?? "blank"} · {project.aspectRatio} {project.resolution}
                </p>
                {project.remixOf ? (
                  <p className="muted small remix-badge">
                    Remix of {project.remixOf.title} · @{project.remixOf.creator}
                  </p>
                ) : null}
              </div>
            </Link>
          ))}
          <button type="button" className="studio-project studio-project-new" onClick={() => setCreating(true)}>
            <span className="studio-project-thumb studio-project-plus">+</span>
            <div className="studio-project-body">
              <h3>New project</h3>
              <p className="muted small">Start from a template</p>
            </div>
          </button>
        </div>
      </section>

      {creating && (
        <CreateProjectModal
          userId={userId}
          templates={templates}
          initialTemplateId={templates[0]?.id ?? ""}
          onClose={() => setCreating(false)}
          onCreated={(projectId) => navigate(`/projects/${projectId}`)}
        />
      )}
    </StudioShell>
  );
}

function TemplatesPage({
  userId,
  user,
  onLogout,
  onSaveName,
}: {
  userId: string;
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    void api
      .templates()
      .then(setTemplates)
      .catch((cause) => setError(String(cause)));
  }, []);

  const visibleTemplates = query.trim()
    ? templates.filter((template) =>
        [template.name, template.description, ...template.skills]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
    : templates;

  return (
    <StudioShell active="templates" user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <header className="studio-topbar">
        <div className="studio-title">
          <h1>Templates</h1>
          <p>Start your next project from a proven structure</p>
        </div>
        <div className="studio-search">
          <Search size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search templates"
            aria-label="Search templates"
          />
        </div>
      </header>

      {error && <p className="error">{error}</p>}

      <section className="studio-section">
        <div className="studio-section-head">
          <h2>All templates</h2>
          <span className="studio-count">{visibleTemplates.length} templates</span>
        </div>
        <div className="studio-templates">
          {visibleTemplates.map((template, index) => (
            <article key={template.id} className="studio-template">
              <div className="studio-thumb" style={{ background: studioGradient(index) }}>
                <div className="shine" />
              </div>
              <div className="studio-template-body">
                <h3>{template.name}</h3>
                <p className="muted small">{template.description}</p>
                <p className="studio-meta">
                  {template.defaults.aspectRatio} · {template.defaults.resolution} · {template.defaults.duration}s
                </p>
                <div className="chips">
                  {template.skills.slice(0, 4).map((skill) => (
                    <span key={skill} className="chip">
                      {skill}
                    </span>
                  ))}
                </div>
                <button type="button" className="studio-btn studio-btn-ghost" onClick={() => setPending(template.id)}>
                  Use this template
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {pending && (
        <CreateProjectModal
          userId={userId}
          templates={templates}
          initialTemplateId={pending}
          onClose={() => setPending(null)}
          onCreated={(projectId) => navigate(`/projects/${projectId}`)}
        />
      )}
    </StudioShell>
  );
}

function StudioPlaceholder({ icon, description }: { icon: ReactNode; description: string }) {
  return (
    <section className="studio-section">
      <div className="studio-placeholder">
        <span className="studio-placeholder-icon">{icon}</span>
        <p className="muted">{description}</p>
        <span className="chip">Coming soon</span>
      </div>
    </section>
  );
}

function ElementsPage({
  userId,
  user,
  onLogout,
  onSaveName,
}: {
  userId: string;
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
}) {
  const [elements, setElements] = useState<Element[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | Element["type"]>("all");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = async () => {
    const [els, prj] = await Promise.all([api.allElements(), api.projects(userId)]);
    setElements(els);
    setProjects(prj);
  };

  useEffect(() => {
    setLoading(true);
    void load()
      .catch((cause) => setError(String(cause)))
      .finally(() => setLoading(false));
  }, [userId]);

  const projectName = (id: string) => projects.find((project) => project.id === id)?.name ?? "project";

  const countOf = (type: Element["type"]) => elements.filter((element) => element.type === type).length;

  const query = search.trim().toLowerCase();
  const filtered = elements.filter((element) => {
    if (filter !== "all" && element.type !== filter) return false;
    if (!query) return true;
    return `${element.name} ${element.look ?? ""} ${element.token}`.toLowerCase().includes(query);
  });

  const generateRef = async (element: Element) => {
    setBusy(`ref-${element.id}`);
    setError("");
    try {
      await api.generateRef(element.projectId, element.id);
      await load();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy("");
    }
  };

  const remove = async (element: Element) => {
    setBusy(`del-${element.id}`);
    setError("");
    try {
      await api.deleteElement(element.id);
      setElements((rows) => rows.filter((row) => row.id !== element.id));
      setConfirming(null);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy("");
    }
  };

  const tabs: Array<{ key: "all" | Element["type"]; label: string; count: number }> = [
    { key: "all", label: "All", count: elements.length },
    { key: "character", label: "Characters", count: countOf("character") },
    { key: "location", label: "Locations", count: countOf("location") },
    { key: "prop", label: "Props", count: countOf("prop") },
  ];

  return (
    <StudioShell active="elements" user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <header className="studio-topbar">
        <div className="studio-title">
          <h1>Elements</h1>
          <p>Characters, props and locations for your scenes</p>
        </div>
        <button type="button" className="studio-btn studio-btn-gradient" onClick={() => setModal("new")}>
          New element
        </button>
      </header>

      {error && <p className="error">{error}</p>}

      <section className="studio-section">
        <div className="studio-section-head">
          <h2>Your elements</h2>
          <span className="studio-count">{elements.length} elements</span>
        </div>

        <div className="studio-toolbar">
          <div className="studio-tabs" role="tablist" aria-label="Filter elements by type">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={filter === tab.key}
                className={`studio-tab ${filter === tab.key ? "active" : ""}`}
                onClick={() => setFilter(tab.key)}
              >
                {tab.label}
                <span>{tab.count}</span>
              </button>
            ))}
          </div>
          <label className="studio-search">
            <Search size={15} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search elements" />
          </label>
        </div>

        {loading ? (
          <p className="muted">Loading…</p>
        ) : filtered.length === 0 ? (
          <div className="studio-placeholder">
            <span className="studio-placeholder-icon">
              <Shapes size={28} />
            </span>
            <p className="muted">
              {elements.length === 0
                ? "No elements yet. Add characters, props and locations from any project and they'll show up here."
                : "No elements match this filter."}
            </p>
            {elements.length === 0 ? <Link to="/">Go to projects</Link> : null}
          </div>
        ) : (
          <div className="elements-grid">
            {filtered.map((element) => {
              const cover = element.refs[0];
              const gradient = studioGradient(element.name.length + element.name.charCodeAt(0));
              const refBusy = busy === `ref-${element.id}`;
              const delBusy = busy === `del-${element.id}`;
              return (
                <article className="element-card" key={element.id}>
                  <div className="element-cover" style={{ background: cover ? undefined : gradient }}>
                    {cover ? (
                      <img src={elementRefUrl(element, cover)} alt={element.name} />
                    ) : (
                      <Shapes size={26} />
                    )}
                    <span className="element-type-chip">{element.type}</span>
                  </div>
                  <div className="element-body">
                    <div className="element-head-row">
                      <h3>{element.name}</h3>
                      <code className="element-token">{`{{${element.token}}}`}</code>
                    </div>
                    {element.look ? (
                      <p className="element-look">{element.look}</p>
                    ) : (
                      <p className="muted small">No look description yet.</p>
                    )}
                    {element.voice ? <p className="muted small">Voice: {element.voice}</p> : null}
                    <Link className="element-project muted small" to={`/projects/${element.projectId}`}>
                      From {projectName(element.projectId)} →
                    </Link>
                    {element.refs.length > 0 ? (
                      <div className="element-refs">
                        {element.refs.map((ref) => (
                          <img key={ref} src={elementRefUrl(element, ref)} alt={element.name} />
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="element-actions">
                    <button
                      type="button"
                      className="studio-btn studio-btn-secondary"
                      disabled={refBusy}
                      onClick={() => void generateRef(element)}
                    >
                      {refBusy
                        ? "Generating…"
                        : `${element.refs.length ? "Regenerate ref" : "Generate ref"} · ${cost(IMAGE_CENTS)}`}
                    </button>
                    <button type="button" className="studio-btn studio-btn-secondary" onClick={() => setModal(element.id)}>
                      Edit
                    </button>
                    {confirming === element.id ? (
                      <>
                        <button
                          type="button"
                          className="studio-btn studio-btn-danger"
                          disabled={delBusy}
                          onClick={() => void remove(element)}
                        >
                          {delBusy ? "Deleting…" : "Confirm delete"}
                        </button>
                        <button type="button" className="studio-btn studio-btn-secondary" onClick={() => setConfirming(null)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button type="button" className="studio-btn studio-btn-secondary" onClick={() => setConfirming(element.id)}>
                        Delete
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {modal === "new" ? (
        <ElementModal
          projects={projects}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            void load();
          }}
        />
      ) : null}
      {modal && modal !== "new" ? (
        <ElementModal
          element={elements.find((row) => row.id === modal)}
          projects={projects}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            void load();
          }}
        />
      ) : null}
    </StudioShell>
  );
}

function elementRefUrl(element: Element, ref: string): string {
  return /^https?:\/\//.test(ref) ? ref : assetUrl(element.projectId, ref);
}

function ElementModal({
  element,
  projects,
  onClose,
  onSaved,
}: {
  element?: Element;
  projects: Project[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<Element["type"]>(element?.type ?? "character");
  const [projectId, setProjectId] = useState(element?.projectId ?? projects[0]?.id ?? "");
  const [name, setName] = useState(element?.name ?? "");
  const [look, setLook] = useState(element?.look ?? "");
  const [voice, setVoice] = useState(element?.voice ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || (!element && !projectId)) return;
    setBusy(true);
    setError("");
    try {
      const body = {
        type,
        name: name.trim(),
        look: look.trim() || undefined,
        voice: voice.trim() || undefined,
      };
      if (element) await api.patchElement(element.id, body);
      else await api.addElement(projectId, body);
      onSaved();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="studio-modal-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="studio-modal" role="dialog" aria-modal="true" aria-label={element ? "Edit element" : "New element"}>
        <h2>{element ? "Edit element" : "New element"}</h2>
        <p>
          {element
            ? "Update how this element appears in prompts."
            : "Elements are shared across all your projects."}
        </p>
        <form className="studio-form studio-form-stack" onSubmit={submit}>
          {element ? null : (
            <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              {projects.length === 0 ? <option value="">No projects yet</option> : null}
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          )}
          <select value={type} onChange={(event) => setType(event.target.value as Element["type"])}>
            <option value="character">Character</option>
            <option value="location">Location</option>
            <option value="prop">Prop</option>
          </select>
          <input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="name" />
          <input value={look} onChange={(event) => setLook(event.target.value)} placeholder="look description" />
          <input value={voice} onChange={(event) => setVoice(event.target.value)} placeholder="voice (optional)" />
          {error && <p className="error">{error}</p>}
          <div className="studio-modal-actions">
            <button type="button" className="studio-btn studio-btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="studio-btn studio-btn-gradient"
              disabled={busy || !name.trim() || (!element && !projectId)}
            >
              {busy ? "Saving…" : element ? "Save" : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function TrashPage({
  user,
  onLogout,
  onSaveName,
}: {
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
}) {
  return (
    <StudioShell active="trash" user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <header className="studio-topbar">
        <div className="studio-title">
          <h1>Trash</h1>
          <p>Deleted projects and assets</p>
        </div>
      </header>
      <StudioPlaceholder
        icon={<Trash2 size={28} />}
        description="Projects and assets you remove will land here so you can restore them before they're gone for good."
      />
    </StudioShell>
  );
}

function Canvas({ projectId, userId, user }: { projectId: string; userId: string; user: SessionUser }) {
  const navigate = useNavigate();
  const [project, setProject] = useState<Project>();
  const [stories, setStories] = useState<Story[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [elements, setElements] = useState<Element[]>([]);
  const [takes, setTakes] = useState<Record<string, Take[]>>({});
  const [cut, setCut] = useState<Cut>();
  const [sandbox, setSandbox] = useState<SandboxRow | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [selectedScene, setSelectedScene] = useState<string>("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [renderUrl, setRenderUrl] = useState("");
  const [renderCheck, setRenderCheck] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState("");
  const [sending, setSending] = useState(false);
  const [changedScenes, setChangedScenes] = useState<Set<string>>(new Set());
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  const load = async () => {
    const project = await api.project(projectId);
    // Flush pending agent operations before reading, so a freshly planned film is visible.
    await api.sync(projectId).catch(() => undefined);
    const [st, sc, el] = await Promise.all([
      api.stories(projectId),
      api.scenes(projectId),
      api.elements(projectId),
    ]);
    setProject(project);
    setStories(st);
    setScenes(sc);
    setElements(el);
    const rows: Record<string, Take[]> = {};
    for (const scene of sc) rows[scene.id] = await api.takes(scene.id);
    setTakes(rows);
    setCut(await api.cut(projectId).catch(() => undefined));
    setSandbox(await api.sandbox(userId));
    setOverview(await api.overview().catch(() => null));
    setSelectedScene((current) => current || sc[0]?.id || "");
    return sc;
  };

  useEffect(() => {
    setNotFound(false);
    void load().catch((cause) => {
      const message = String(cause);
      setError(message);
      if (message.includes("404")) setNotFound(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const run = async (key: string, action: () => Promise<unknown>): Promise<unknown> => {
    setBusy(key);
    setError("");
    try {
      const result = await action();
      await load();
      return result;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return undefined;
    } finally {
      setBusy("");
    }
  };

  const scene = scenes.find((row) => row.id === selectedScene);

  const stopMic = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  };

  const startMic = async () => {
    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (Recognition) {
      const recognition = new Recognition();
      recognition.lang = "en-US";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = Array.from({ length: event.results.length }, (_, index) => event.results[index][0].transcript)
          .join(" ")
          .trim();
        if (transcript) setChatText((current) => (current ? `${current} ${transcript}` : transcript));
      };
      recognition.onend = () => {
        recognitionRef.current = null;
        setListening(false);
      };
      recognition.onerror = () => {
        recognitionRef.current = null;
        setListening(false);
      };
      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        setListening(false);
        try {
          const wav = await blobToWav(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
          const result = await api.transcribe(userId, wav);
          if (result.transcript) setChatText((current) => (current ? `${current} ${result.transcript}` : result.transcript));
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      };
      recorder.start();
      setListening(true);
    } catch (cause) {
      setError(`Microphone unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
      setListening(false);
    }
  };

  const sendChat = async (override?: string, sceneIdOverride?: string | null) => {
    const text = (override ?? chatText).trim();
    if (!text || sending) return;
    const before = scenes;
    setSending(true);
    setMessages((rows) => [...rows, { role: "user", text }]);
    setChatText("");
    const finish = () => {
      setSending(false);
      void (async () => {
        const after = await load().catch(() => null);
        if (!after) return;
        const beforeMap = new Map(before.map((scene) => [scene.id, JSON.stringify(scene)]));
        setChangedScenes(new Set(after.filter((scene) => beforeMap.get(scene.id) !== JSON.stringify(scene)).map((scene) => scene.id)));
      })();
    };
    try {
      const targetScene = sceneIdOverride === undefined ? selectedScene || undefined : sceneIdOverride ?? undefined;
      const { runId } = await api.chat(projectId, text, targetScene);
      setMessages((rows) => [...rows, { role: "assistant", text: "" }]);
      const source = new EventSource(`/api/projects/${projectId}/stream/${runId}`);
      source.onmessage = (event) => {
        const payload = JSON.parse(event.data) as { kind: string; text?: string; error?: string };
        if (payload.kind === "chunk" && payload.text) {
          setMessages((rows) => {
            const next = [...rows];
            next[next.length - 1] = { role: "assistant", text: next[next.length - 1].text + payload.text };
            return next;
          });
        }
        if (payload.kind === "error") {
          setMessages((rows) => {
            const next = [...rows];
            next[next.length - 1] = { role: "assistant", text: payload.error ?? "error" };
            return next;
          });
          source.close();
          finish();
        }
        if (payload.kind === "done") {
          source.close();
          finish();
        }
      };
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSending(false);
    }
  };

  if (notFound) {
    return (
      <div className="center">
        <p className="card">
          Project not found. <Link to="/">Back to projects</Link>
        </p>
      </div>
    );
  }
  if (!project) return <div className="center"><p className="muted">Loading…</p></div>;
  return (
    <StudioWorkspace
      userId={userId}
      user={user}
      project={project}
      storyId={stories[0]?.id}
      scenes={scenes}
      elements={elements}
      takes={takes}
      sandbox={sandbox}
      busy={busy}
      error={error}
      selectedScene={selectedScene}
      onSelectScene={setSelectedScene}
      changedScenes={changedScenes}
      messages={messages}
      chatText={chatText}
      onChatTextChange={setChatText}
      sending={sending}
      listening={listening}
      onStartMic={() => void startMic()}
      onStopMic={stopMic}
      onSendChat={(text, sceneId) => void sendChat(text, sceneId)}
      run={run}
    />
  );
}

function SceneStrip({
  scenes,
  takes,
  selected,
  onSelect,
  onReorder,
}: {
  scenes: Scene[];
  takes: Record<string, Take[]>;
  selected: string;
  onSelect: (id: string) => void;
  onReorder: (draggedId: string, targetId: string) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  if (scenes.length === 0) return null;
  return (
    <section className="scene-strip">
      <div className="scene-strip-head">
        <span className="mono">Scenes</span>
        <span className="muted small">Drag to reorder</span>
      </div>
      <div className="scene-strip-track">
        {scenes.map((scene, index) => {
          const sceneTakes = takes[scene.id] ?? [];
          const keeper = sceneTakes.find((take) => take.selected) ?? sceneTakes.find((take) => take.videoPath);
          return (
            <div
              key={scene.id}
              draggable
              onDragStart={() => setDragging(scene.id)}
              onDragEnd={() => setDragging(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => {
                if (dragging && dragging !== scene.id) onReorder(dragging, scene.id);
                setDragging(null);
              }}
              onClick={() => onSelect(scene.id)}
              className={`scene-chip ${selected === scene.id ? "active" : ""} ${dragging === scene.id ? "dragging" : ""}`}
            >
              <div className="scene-chip-thumb">
                {keeper?.videoUrl ? <video muted src={keeper.videoUrl} /> : <span>{index + 1}</span>}
              </div>
              <div className="scene-chip-body">
                <strong>{scene.title || `Scene ${index + 1}`}</strong>
                <span className="muted small">
                  {scene.duration}s · {scene.promptStatus}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function useClusterEvents(machineId?: string): string[] {
  const [events, setEvents] = useState<string[]>([]);
  useEffect(() => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    let socket: WebSocket;
    try {
      socket = new WebSocket(`${proto}://${location.host}/events`);
    } catch {
      return;
    }
    socket.onmessage = (event) => {
      let text = String(event.data);
      try {
        text = JSON.stringify(JSON.parse(text) as Record<string, unknown>);
      } catch {
        // keep raw text
      }
      if (machineId && !text.includes(machineId)) return;
      setEvents((rows) => [text.slice(0, 240), ...rows].slice(0, 12));
    };
    return () => socket.close();
  }, [machineId]);
  return events;
}

function SandboxTelemetry({ machineId }: { machineId?: string }) {
  const [timings, setTimings] = useState<Array<{ at: string; kind: string; ms: number; [key: string]: unknown }>>([]);
  const events = useClusterEvents(machineId);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      api
        .timings()
        .then((rows) => {
          if (alive) setTimings(rows);
        })
        .catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, 20_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  return (
    <div className="sandbox-telemetry">
      <div className="timing-badges">
        {["boot", "skill", "chat", "plan"].map((kind) => {
          const row = timings.find((item) => item.kind === kind);
          if (!row) return null;
          const detail =
            kind === "chat" && row.firstTokenMs != null
              ? `${row.ms}ms · first token ${String(row.firstTokenMs)}ms`
              : `${row.ms}ms`;
          return (
            <span key={kind} className="timing-badge mono">
              {kind} {detail}
            </span>
          );
        })}
      </div>
      {machineId ? (
        <div className="events-list">
          <p className="mono events-title">Events</p>
          {events.length === 0 ? (
            <p className="muted small">Waiting for events…</p>
          ) : (
            events.map((line, index) => (
              <p key={index} className="mono event-line">
                {line}
              </p>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

function SandboxPanel({
  userId,
  projectId,
  row,
  overview,
  busy,
  onAction,
}: {
  userId: string;
  projectId: string;
  row: SandboxRow | null;
  overview: Overview | null;
  busy: string;
  onAction: (key: string, action: () => Promise<unknown>) => void;
}) {
  return (
    <section className="card">
      <h2>Sandbox</h2>
      {!row && <p className="muted">No sandbox for {userId}.</p>}
      {row && (
        <dl className="status">
          <dt>phase</dt>
          <dd>{row.phase}</dd>
          <dt>machine</dt>
          <dd>{row.machineId}</dd>
          <dt>endpoint</dt>
          <dd>{row.endpoint ?? "-"}</dd>
          <dt>network</dt>
          <dd>{row.network ?? "-"}</dd>
          <dt>updated</dt>
          <dd>{new Date(row.updatedAt).toLocaleTimeString()}</dd>
        </dl>
      )}
      <div className="row">
        <button disabled={(row != null && row.phase !== "stopped") || busy === "sandbox-boot"} onClick={() => onAction("sandbox-boot", () => api.bootSandbox(userId))}>
          {busy === "sandbox-boot" ? "Booting…" : "Boot"}
        </button>
        <button disabled={!row || busy === "sandbox-suspend"} onClick={() => onAction("sandbox-suspend", () => api.suspendSandbox(userId))}>
          {busy === "sandbox-suspend" ? "Suspending…" : "Suspend"}
        </button>
        <button disabled={!row || busy === "sandbox-resume"} onClick={() => onAction("sandbox-resume", () => api.resumeSandbox(userId))}>
          {busy === "sandbox-resume" ? "Resuming…" : "Resume"}
        </button>
        <button
          disabled={!row || busy === "checkpoint"}
          onClick={() =>
            onAction("checkpoint", async () => {
              await api.checkpoint(projectId);
              return (await api.sandbox(userId)) ?? row!;
            })
          }
        >
          {busy === "checkpoint" ? "Saving…" : "Checkpoint"}
        </button>
        <button disabled={!row || busy === "restore"} onClick={() => onAction("restore", () => api.restore(projectId))}>
          {busy === "restore" ? "Restoring…" : "Restore checkpoint"}
        </button>
        <button
          disabled={!row || busy === "sandbox-terminate"}
          onClick={() => {
            if (!window.confirm("Terminate this sandbox? Your media disk is kept for the next boot.")) return;
            void onAction("sandbox-terminate", async () => {
              await api.terminateSandbox(userId);
              return api.sandbox(userId).catch(() => null);
            });
          }}
        >
          {busy === "sandbox-terminate" ? "Terminating…" : "Terminate"}
        </button>
      </div>
      <SandboxTelemetry machineId={row?.machineId} />
      {overview && (
        <p className="muted small">
          Cluster (all users): {overview.machines.length} machines · {overview.disks.length} disks · {overview.points.length} points ·{" "}
          {overview.networks.length} networks · {overview.hosts.length} hosts · {overview.ports.length} ports
        </p>
      )}
    </section>
  );
}

function SandboxPage({
  userId,
  user,
  onLogout,
  onSaveName,
}: {
  userId: string;
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
}) {
  const [row, setRow] = useState<SandboxRow | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = async () => {
    setRow(await api.sandbox(userId));
    setOverview(await api.overview().catch(() => null));
  };

  useEffect(() => {
    void load();
  }, [userId]);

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

  return (
    <StudioShell active="sandbox" user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <div className="page">
        <section className="card">
          <h2>Your sandbox</h2>
          {!row && <p className="muted">No sandbox yet for {userId}. Boot one to start.</p>}
          {row && (
            <dl className="status">
              <dt>phase</dt>
              <dd>{row.phase}</dd>
              <dt>machine</dt>
              <dd>{row.machineId}</dd>
              <dt>endpoint</dt>
              <dd>{row.endpoint ?? "-"}</dd>
              <dt>network</dt>
              <dd>{row.network ?? "-"}</dd>
              <dt>media disk</dt>
              <dd>{row.refsDiskId ?? "-"}</dd>
              <dt>skill pack</dt>
              <dd>{row.skillsTemplate ?? "-"}</dd>
              <dt>updated</dt>
              <dd>{new Date(row.updatedAt).toLocaleTimeString()}</dd>
            </dl>
          )}
          <div className="row">
            <button disabled={(row != null && row.phase !== "stopped") || busy === "sandbox-boot"} onClick={() => void run("sandbox-boot", () => api.bootSandbox(userId))}>
              {busy === "sandbox-boot" ? "Booting…" : "Boot"}
            </button>
            <button disabled={!row || busy === "sandbox-suspend"} onClick={() => void run("sandbox-suspend", () => api.suspendSandbox(userId))}>
              {busy === "sandbox-suspend" ? "Suspending…" : "Suspend"}
            </button>
            <button disabled={!row || busy === "sandbox-resume"} onClick={() => void run("sandbox-resume", () => api.resumeSandbox(userId))}>
              {busy === "sandbox-resume" ? "Resuming…" : "Resume"}
            </button>
            <button
              disabled={!row || busy === "sandbox-terminate"}
              onClick={() => {
                if (!window.confirm("Terminate this sandbox? Your media disk is kept for the next boot.")) return;
                void run("sandbox-terminate", async () => {
                  await api.terminateSandbox(userId);
                });
              }}
            >
              {busy === "sandbox-terminate" ? "Terminating…" : "Terminate"}
            </button>
          </div>
          {error && <p className="auth-error">{error}</p>}
          <p className="muted small">
            Idle sandboxes hibernate automatically (default 15 min) and wake on the next request.
          </p>
          <SandboxTelemetry machineId={row?.machineId} />
          {overview && (
            <p className="muted small">
              Cluster (all users): {overview.machines.length} machines · {overview.disks.length} disks · {overview.points.length} points ·{" "}
              {overview.networks.length} networks · {overview.hosts.length} hosts · {overview.ports.length} ports
            </p>
          )}
        </section>
      </div>
    </StudioShell>
  );
}

function Elements({
  projectId,
  elements,
  scenes,
  busy,
  onSelect,
  onAdd,
  onGenerate,
}: {
  projectId: string;
  elements: Element[];
  scenes: Scene[];
  busy: string;
  onSelect: (sceneId: string) => void;
  onAdd: (type: Element["type"], name: string, look: string) => void;
  onGenerate: (elementId: string) => void;
}) {
  const [type, setType] = useState<Element["type"]>("character");
  const [name, setName] = useState("");
  const [look, setLook] = useState("");
  const groups: Array<{ type: Element["type"]; label: string }> = [
    { type: "character", label: "Characters" },
    { type: "location", label: "Locations" },
    { type: "prop", label: "Props" },
  ];

  return (
    <section className="card">
      <h2>Elements · shared across your projects</h2>
      {groups.map((group) => {
        const rows = elements.filter((element) => element.type === group.type);
        if (rows.length === 0) return null;
        return (
          <div className="element-group" key={group.type}>
            <p className="mono element-group-label">
              {group.label} <span>{rows.length}</span>
            </p>
            {rows.map((element) => {
              const usedIn = scenes.filter((scene) => scene.cast.includes(element.id));
              return (
                <div key={element.id} className="element">
                  <div className="element-head">
                    <strong>
                      {element.name} <span className="muted">({element.token})</span>
                    </strong>
                    <span className="chip">{element.type}</span>
                    <span className="spacer" />
                    <button disabled={busy === `ref-${element.id}`} onClick={() => onGenerate(element.id)}>
                      {busy === `ref-${element.id}` ? "Generating…" : `${element.refs.length ? "Regenerate ref" : "Generate ref"} · ${cost(IMAGE_CENTS)}`}
                    </button>
                  </div>
                  <div className="thumbs">
                    {element.refs.map((ref) => (
                      <img key={ref} src={assetUrl(projectId, ref)} alt={element.name} />
                    ))}
                  </div>
                  {usedIn.length > 0 ? (
                    <div className="element-used">
                      {usedIn.map((scene, index) => (
                        <button
                          key={scene.id}
                          type="button"
                          className="chip chip-btn"
                          onClick={() => onSelect(scene.id)}
                        >
                          {scene.title || `Scene ${scenes.indexOf(scene) + 1}`}
                          {index < usedIn.length - 1 ? "" : ""}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        );
      })}
      <div className="row">
        <select value={type} onChange={(event) => setType(event.target.value as Element["type"])}>
          <option value="character">character</option>
          <option value="location">location</option>
          <option value="prop">prop</option>
        </select>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="name" />
        <input value={look} onChange={(event) => setLook(event.target.value)} placeholder="look" />
        <button
          disabled={!name.trim()}
          onClick={() => {
            onAdd(type, name.trim(), look.trim());
            setName("");
            setLook("");
          }}
        >
          Add
        </button>
      </div>
      {busy === "element" && <p className="muted">Adding…</p>}
    </section>
  );
}

function Scenes({
  projectId,
  stories,
  scenes,
  elements,
  selected,
  busy,
  changed,
  onSelect,
  onAdd,
  onAddStory,
  onApproveAll,
}: {
  projectId: string;
  stories: Story[];
  scenes: Scene[];
  elements: Element[];
  selected: string;
  busy: string;
  changed: Set<string>;
  onSelect: (id: string) => void;
  onAdd: (storyId: string, title: string) => void;
  onAddStory: (title: string) => void;
  onApproveAll: () => void;
}) {
  const [storyTitle, setStoryTitle] = useState("");
  const [sceneTitle, setSceneTitle] = useState("");
  const drafts = scenes.filter((scene) => scene.promptStatus !== "approved");
  const draftsCost = drafts.reduce((sum, scene) => sum + VIDEO_CENTS_PER_SECOND * Math.max(1, scene.duration), 0);

  return (
    <section className="card">
      <h2>Stories & scenes</h2>
      <div className="row">
        <input value={storyTitle} onChange={(event) => setStoryTitle(event.target.value)} placeholder="story title" />
        <button
          disabled={!storyTitle.trim()}
          onClick={() => {
            onAddStory(storyTitle.trim());
            setStoryTitle("");
          }}
        >
          Add story
        </button>
      </div>
      <div className="row">
        <select value={stories[0]?.id ?? ""} onChange={() => undefined}>
          {stories.map((story) => (
            <option key={story.id} value={story.id}>
              {story.title}
            </option>
          ))}
        </select>
        <input value={sceneTitle} onChange={(event) => setSceneTitle(event.target.value)} placeholder="scene title" />
        <button
          disabled={!sceneTitle.trim() || !stories.length}
          onClick={() => {
            onAdd(stories[0].id, sceneTitle.trim());
            setSceneTitle("");
          }}
        >
          Add scene
        </button>
      </div>
      {drafts.length > 0 ? (
        <div className="row">
          <button onClick={onApproveAll} disabled={busy === "approve-all"}>
            {busy === "approve-all" ? "Approving…" : `Approve all drafts (${drafts.length}) · takes ~${cost(draftsCost)}`}
          </button>
        </div>
      ) : null}
      {scenes.length === 0 && <p className="muted">No scenes yet. Describe the film in chat and the agent will plan it.</p>}
      {scenes.map((scene) => (
        <button
          key={scene.id}
          className={`scene-row ${selected === scene.id ? "active" : ""} ${changed.has(scene.id) ? "changed" : ""}`}
          onClick={() => onSelect(scene.id)}
        >
          <strong>{scene.title}</strong>
          <span className="muted">
            {scene.promptStatus} · {scene.duration}s
          </span>
          {scene.cast.length > 0 && <span className="chip">{scene.cast.length} cast</span>}
        </button>
      ))}
    </section>
  );
}

function SceneCard({
  scene,
  elements,
  takes,
  busy,
  changed,
  onPatch,
  onGenerate,
  onSelect,
}: {
  scene: Scene;
  elements: Element[];
  takes: Take[];
  busy: string;
  changed: boolean;
  onPatch: (body: Record<string, unknown>) => void;
  onGenerate: () => void;
  onSelect: (takeId: string) => void;
}) {
  const castNames = scene.cast
    .map((id) => elements.find((element) => element.id === id))
    .filter((element): element is Element => Boolean(element));

  return (
    <section className={`card ${changed ? "changed" : ""}`}>
      <h2>
        {scene.title}{" "}
        <span className={`chip ${scene.promptStatus}`}>{scene.promptStatus === "approved" ? "approved" : "draft"}</span>
      </h2>
      <MentionTextarea
        value={scene.prompt}
        onChange={(prompt) => onPatch({ prompt })}
        elements={elements}
        projectId={scene.projectId}
        placeholder="prompt with {{token.look}} tokens — type @ to reference"
        rows={3}
        onInsert={(element, prompt) => {
          if (scene.cast.includes(element.id)) {
            void onPatch({ prompt });
            return;
          }
          void onPatch({ prompt, cast: [...scene.cast, element.id] });
        }}
      />
      <div className="row">
        <label className="muted">
          duration
          <input
            type="number"
            min={4}
            max={30}
            value={scene.duration}
            onChange={(event) => onPatch({ duration: Number(event.target.value) })}
          />
        </label>
        <label className="muted">
          ratio
          <input value={scene.ratio} onChange={(event) => onPatch({ ratio: event.target.value })} />
        </label>
        <button onClick={() => onPatch({ promptStatus: scene.promptStatus === "approved" ? "draft" : "approved" })}>
          {scene.promptStatus === "approved" ? "Unapprove" : "Approve prompt"}
        </button>
        <button onClick={onGenerate} disabled={scene.promptStatus !== "approved" || busy === `take-${scene.id}`}>
          {busy === `take-${scene.id}`
            ? "Generating take…"
            : `Generate take · ~${cost(VIDEO_CENTS_PER_SECOND * Math.max(1, scene.duration))}`}
        </button>
      </div>
      <div className="cast">
        {elements.map((element) => (
          <label key={element.id} className="chip selectable">
            <input
              type="checkbox"
              checked={scene.cast.includes(element.id)}
              onChange={() =>
                onPatch({
                  cast: scene.cast.includes(element.id)
                    ? scene.cast.filter((id) => id !== element.id)
                    : [...scene.cast, element.id],
                })
              }
            />
            {element.token}
          </label>
        ))}
        {castNames.length === 0 && <span className="muted small">no cast selected</span>}
      </div>
      <div className="takes">
        {takes.map((take) => (
          <div key={take.id} className={`take ${take.selected ? "selected" : ""}`}>
            {take.videoPath ? (
              <video controls src={take.videoUrl} />
            ) : (
              <div className="take-empty">
                {take.status}
                {take.error ? ` — ${take.error}` : ""}
              </div>
            )}
            <button onClick={() => onSelect(take.id)} disabled={take.status !== "completed" || take.selected}>
              {take.selected ? "Keeper" : `Take ${take.takeNo}`}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
