import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { api, assetUrl, type Cut, type Element, type Overview, type Project, type SandboxRow, type Scene, type SessionUser, type Story, type Take, type Template } from "./api";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .authMe()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="center"><p className="muted">Loading…</p></div>;
  if (!user) return <Login onLogin={setUser} />;

  const userId = user.id;
  return (
    <Routes>
      <Route
        path="/"
        element={
          <Gallery
            userId={userId}
            user={user}
            onLogout={() => {
              void api.logout().catch(() => undefined);
              setUser(null);
            }}
          />
        }
      />
      <Route path="/projects/:projectId" element={<CanvasRoute userId={userId} user={user} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function CanvasRoute({ userId, user }: { userId: string; user: SessionUser }) {
  const { projectId } = useParams();
  if (!projectId) return <Navigate to="/" replace />;
  return <Canvas projectId={projectId} userId={userId} user={user} />;
}

function Login({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [method, setMethod] = useState<"password" | "code">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string>("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (mode === "signup" && password !== confirm) {
      setError("passwords do not match");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const user = mode === "signin" ? await api.signIn(email.trim(), password) : await api.signUp(email.trim(), password);
      onLogin(user);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api.sendCode(email.trim());
      if (result.devCode) setDevCode(result.devCode);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      onLogin(await api.verifyCode(email.trim(), code.trim()));
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = () => {
    setMode(mode === "signin" ? "signup" : "signin");
    setError("");
    setCode("");
    setPassword("");
    setConfirm("");
  };

  const switchMethod = () => {
    setMethod(method === "password" ? "code" : "password");
    setError("");
    setCode("");
    setDevCode("");
  };

  return (
    <div className="center">
      <form className="card login" onSubmit={method === "password" ? submitPassword : code ? verify : send}>
        <h1>scenelab</h1>
        <p className="muted">
          {mode === "signin" ? "Sign in to your studio." : "Create your studio account — new accounts start with $1 of credit."}
        </p>
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" autoFocus />
        {method === "password" ? (
          <>
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="password" />
            {mode === "signup" ? (
              <input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="repeat password" />
            ) : undefined}
          </>
        ) : code ? (
          <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="6-digit code" />
        ) : undefined}
        {devCode ? <p className="muted small">dev code: {devCode}</p> : undefined}
        {error ? <p className="error">{error}</p> : undefined}
        <button
          type="submit"
          disabled={busy || !email.trim() || (method === "code" && code ? code.trim().length !== 6 : false)}
        >
          {busy
            ? "…"
            : method === "password"
              ? mode === "signin"
                ? "Sign in"
                : "Create account"
              : code
                ? "Verify"
                : "Send code"}
        </button>
        <button type="button" onClick={switchMethod}>
          {method === "password" ? "Use email code" : "Use password"}
        </button>
        <button type="button" onClick={switchMode}>
          {mode === "signin" ? "Need an account? Sign up" : "Have an account? Sign in"}
        </button>
      </form>
    </div>
  );
}

function Gallery({ userId, user, onLogout }: { userId: string; user: SessionUser; onLogout: () => void }) {
  const navigate = useNavigate();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    const [tpl, prj] = await Promise.all([api.templates(), api.projects(userId)]);
    setTemplates(tpl);
    setProjects(prj);
    if (tpl.length > 0 && !templateId) setTemplateId(tpl[0].id);
  };

  useEffect(() => {
    void load().catch((cause) => setError(String(cause)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !templateId) return;
    setBusy(true);
    setError("");
    try {
      const project = await api.createProject({ userId, name: name.trim(), templateId });
      navigate(`/projects/${project.id}`);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="topbar">
        <strong>scenelab</strong>
        <span className="muted">{user.email}</span>
        <span className="chip">${(user.creditCents / 100).toFixed(2)}</span>
        <button onClick={onLogout}>Log out</button>
      </header>

      <section className="card">
        <h2>New project</h2>
        <form className="row" onSubmit={create}>
          <input id="project-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="project name" />
          <select value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
          <button type="submit" disabled={busy || !templates.length}>
            {busy ? "Creating…" : "Create"}
          </button>
        </form>
      {error && <p className="error">{error}</p>}
      </section>

      <section>
        <h2>Templates</h2>
        <div className="grid">
          {templates.map((template) => (
            <div key={template.id} className="card template">
              <h3>{template.name}</h3>
              <p className="muted">{template.description}</p>
              <p className="muted small">
                {template.defaults.aspectRatio} · {template.defaults.resolution} · {template.defaults.duration}s
              </p>
              <div className="chips">
                {template.skills.slice(0, 4).map((skill) => (
                  <span key={skill} className="chip">
                    {skill}
                  </span>
                ))}
              </div>
              <button
                onClick={() => {
                  setTemplateId(template.id);
                  document.getElementById("project-name")?.focus();
                }}
              >
                Use this template
              </button>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2>Your projects</h2>
        {projects.length === 0 && <p className="muted">None yet.</p>}
        <div className="grid">
          {projects.map((project) => (
            <Link key={project.id} to={`/projects/${project.id}`} className="card link">
              <h3>{project.name}</h3>
              <p className="muted">
                {project.templateId ?? "blank"} · {project.aspectRatio} {project.resolution}
              </p>
            </Link>
          ))}
        </div>
      </section>
    </div>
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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState("");
  const [sending, setSending] = useState(false);

  const load = async () => {
    const [proj, st, sc, el] = await Promise.all([
      api.project(projectId),
      api.stories(projectId),
      api.scenes(projectId),
      api.elements(projectId),
    ]);
    setProject(proj);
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

  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    try {
      await action();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy("");
    }
  };

  const scene = scenes.find((row) => row.id === selectedScene);

  const sendChat = async () => {
    const text = chatText.trim();
    if (!text || sending) return;
    setSending(true);
    setMessages((rows) => [...rows, { role: "user", text }]);
    setChatText("");
    try {
      const { runId } = await api.chat(projectId, text);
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
          setSending(false);
        }
        if (payload.kind === "done") {
          source.close();
          setSending(false);
        }
      };
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSending(false);
    }
  };

  return (
    <div className="page canvas">
      <header className="topbar">
        <button onClick={() => navigate("/")}>← Projects</button>
        <strong>{project?.name ?? "…"}</strong>
        <span className="muted">
          {project?.aspectRatio} {project?.resolution}
        </span>
        <span className="chip">${(user.creditCents / 100).toFixed(2)}</span>
        <span className="spacer" />
        <button
          disabled={busy === "render"}
          onClick={() =>
            void run("render", async () => {
              const result = await api.render(projectId);
              setRenderUrl(result.url);
            })
          }
        >
          {busy === "render" ? "Rendering…" : "Render cut"}
        </button>
      </header>

      {notFound ? (
        <p className="card">
          Project not found. <Link to="/">Back to projects</Link>
        </p>
      ) : (
        error && <p className="error">{error}</p>
      )}
      {busy === "render" && <p className="muted">Rendering cut…</p>}

      {renderUrl && (
        <section className="card">
          <h2>Final cut</h2>
          <video controls src={renderUrl} className="final" />
          <a href={renderUrl}>download</a>
        </section>
      )}

      <div className="columns">
        <div className="col">
          <Elements
            projectId={projectId}
            elements={elements}
            busy={busy}
            onAdd={(type, name, look) =>
              void run("element", async () => {
                await api.addElement(projectId, { type, name, look });
              })
            }
            onGenerate={(elementId) =>
              void run(`ref-${elementId}`, async () => {
                await api.generateRef(projectId, elementId);
              })
            }
          />

          <Scenes
            projectId={projectId}
            stories={stories}
            scenes={scenes}
            elements={elements}
            selected={selectedScene}
            busy={busy}
            onSelect={setSelectedScene}
            onAdd={(storyId, title) =>
              void run("scene", async () => {
                await api.addScene(projectId, { storyId, title, duration: 5, ratio: project?.aspectRatio ?? "16:9" });
              })
            }
            onAddStory={(title) =>
              void run("story", async () => {
                await api.addStory(projectId, title);
              })
            }
            onAutoPlan={() =>
              void run("autoplan", async () => {
                let storyId = stories[0]?.id;
                if (!storyId) storyId = (await api.addStory(projectId, "Story 1")).id;
                const cast = elements.map((element) => element.id);
                await api.addScene(projectId, {
                  storyId,
                  title: "Opening",
                  description: "Set the scene and introduce the cast.",
                  cast,
                  duration: 5,
                  ratio: project?.aspectRatio ?? "16:9",
                  prompt: cast.length
                    ? `{{${elements[0].token}.look}} in the opening shot, slow dolly-in, cinematic.`
                    : "Opening shot, slow dolly-in, cinematic.",
                });
                await api.addScene(projectId, {
                  storyId,
                  title: "Closing",
                  description: "Resolve the moment and end on a strong image.",
                  cast,
                  duration: 5,
                  ratio: project?.aspectRatio ?? "16:9",
                  prompt: cast.length
                    ? `{{${elements[0].token}.look}} in the closing shot, static wide, cinematic.`
                    : "Closing shot, static wide, cinematic.",
                });
              })
            }
          />
        </div>

        <div className="col main">
          {scene && (
            <SceneCard
              key={scene.id}
              scene={scene}
              elements={elements}
              takes={takes[scene.id] ?? []}
              busy={busy}
              onPatch={(body) => void run(`patch-${scene.id}`, async () => { await api.patchScene(scene.id, body); })}
              onGenerate={() =>
                void run(`take-${scene.id}`, async () => {
                  const rows = await api.addTake(scene.id);
                  const take = rows[0];
                  if (take) await api.generateTake(scene.id, take.id);
                })
              }
              onSelect={(takeId) =>
                void run(`select-${takeId}`, async () => {
                  await api.selectTake(scene.id, takeId);
                })
              }
            />
          )}

          <section className="card">
            <h2>Chat</h2>
            <div className="chat">
              {messages.length === 0 && <p className="muted">Ask the sandbox agent about this project.</p>}
              {messages.map((message, index) => (
                <div key={index} className={`bubble ${message.role}`}>
                  {message.text || "…"}
                </div>
              ))}
            </div>
            <div className="row">
              <input
                value={chatText}
                onChange={(event) => setChatText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void sendChat();
                }}
                placeholder="Message the agent"
              />
              <button onClick={() => void sendChat()} disabled={sending}>
                {sending ? "…" : "Send"}
              </button>
            </div>
            <p className="muted small">Signed in as {user.email}. Actions: generate refs/takes in the canvas.</p>
          </section>

          <SandboxPanel
            userId={userId}
            row={sandbox}
            overview={overview}
            busy={busy}
            onAction={(key, action) => void run(key, action)}
          />
        </div>
      </div>
    </div>
  );
}

function SandboxPanel({
  userId,
  row,
  overview,
  busy,
  onAction,
}: {
  userId: string;
  row: SandboxRow | null;
  overview: Overview | null;
  busy: string;
  onAction: (key: string, action: () => Promise<SandboxRow>) => void;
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
        <button disabled={Boolean(row) || busy === "sandbox-boot"} onClick={() => onAction("sandbox-boot", () => api.bootSandbox(userId))}>
          {busy === "sandbox-boot" ? "Booting…" : "Boot"}
        </button>
        <button disabled={!row || busy === "sandbox-suspend"} onClick={() => onAction("sandbox-suspend", () => api.suspendSandbox(userId))}>
          {busy === "sandbox-suspend" ? "Suspending…" : "Suspend"}
        </button>
        <button disabled={!row || busy === "sandbox-resume"} onClick={() => onAction("sandbox-resume", () => api.resumeSandbox(userId))}>
          {busy === "sandbox-resume" ? "Resuming…" : "Resume"}
        </button>
      </div>
      {overview && (
        <p className="muted small">
          virtax: {overview.machines.length} machines · {overview.disks.length} disks · {overview.points.length} points ·{" "}
          {overview.networks.length} networks · {overview.hosts.length} hosts · {overview.ports.length} ports
        </p>
      )}
    </section>
  );
}

function Elements({
  projectId,
  elements,
  busy,
  onAdd,
  onGenerate,
}: {
  projectId: string;
  elements: Element[];
  busy: string;
  onAdd: (type: Element["type"], name: string, look: string) => void;
  onGenerate: (elementId: string) => void;
}) {
  const [type, setType] = useState<Element["type"]>("character");
  const [name, setName] = useState("");
  const [look, setLook] = useState("");

  return (
    <section className="card">
      <h2>Elements</h2>
      {elements.map((element) => (
        <div key={element.id} className="element">
          <div className="element-head">
            <strong>
              {element.name} <span className="muted">({element.token})</span>
            </strong>
            <span className="chip">{element.type}</span>
            <span className="spacer" />
            <button disabled={busy === `ref-${element.id}`} onClick={() => onGenerate(element.id)}>
              {busy === `ref-${element.id}` ? "Generating…" : element.refs.length ? "Regenerate ref" : "Generate ref"}
            </button>
          </div>
          <div className="thumbs">
            {element.refs.map((ref) => (
              <img key={ref} src={assetUrl(projectId, ref)} alt={element.name} />
            ))}
          </div>
        </div>
      ))}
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
  onSelect,
  onAdd,
  onAddStory,
  onAutoPlan,
}: {
  projectId: string;
  stories: Story[];
  scenes: Scene[];
  elements: Element[];
  selected: string;
  busy: string;
  onSelect: (id: string) => void;
  onAdd: (storyId: string, title: string) => void;
  onAddStory: (title: string) => void;
  onAutoPlan: () => void;
}) {
  const [storyTitle, setStoryTitle] = useState("");
  const [sceneTitle, setSceneTitle] = useState("");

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
        <button onClick={onAutoPlan} disabled={busy === "autoplan"}>
          {busy === "autoplan" ? "Planning…" : "Auto-plan 2 scenes"}
        </button>
      </div>
      {scenes.length === 0 && <p className="muted">No scenes yet. Add elements, then auto-plan.</p>}
      {scenes.map((scene) => (
        <button
          key={scene.id}
          className={`scene-row ${selected === scene.id ? "active" : ""}`}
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
  onPatch,
  onGenerate,
  onSelect,
}: {
  scene: Scene;
  elements: Element[];
  takes: Take[];
  busy: string;
  onPatch: (body: Record<string, unknown>) => void;
  onGenerate: () => void;
  onSelect: (takeId: string) => void;
}) {
  const castNames = scene.cast
    .map((id) => elements.find((element) => element.id === id))
    .filter((element): element is Element => Boolean(element));

  return (
    <section className="card">
      <h2>
        {scene.title}{" "}
        <span className={`chip ${scene.promptStatus}`}>{scene.promptStatus === "approved" ? "approved" : "draft"}</span>
      </h2>
      <textarea
        value={scene.prompt}
        onChange={(event) => onPatch({ prompt: event.target.value })}
        rows={3}
        placeholder="prompt with {{token.look}} tokens"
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
          {busy === `take-${scene.id}` ? "Generating take…" : "Generate take"}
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
