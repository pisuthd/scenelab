import { useEffect, useRef, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import Landing from "./Landing";
import PublicSharePage from "./PublicSharePage";
import StatusPage from "./StatusPage";
import StudioWorkspace, { type StudioToolStep } from "./StudioWorkspace";
import StudioShell from "./studio/StudioShell";
import { DashboardLayout } from "./dashboard/DashboardShell";
import DashboardCastPage from "./dashboard/CastPage";
import DashboardCommunityPage from "./dashboard/CommunityPage";
import DashboardProjectsPage from "./dashboard/ProjectsPage";
import DashboardSettingsPage from "./dashboard/SettingsPage";
import DashboardTemplatesPage from "./dashboard/TemplatesPage";
import { api, type Cut, type Element, type Overview, type Project, type SandboxRow, type Scene, type SessionUser, type Story, type Take } from "./api";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  status?: string;
  tools?: StudioToolStep[];
}

const LIVE_REFRESH_TOOLS = new Set([
  "plan_film",
  "update_scene",
  "reorder_scenes",
  "delete_scene",
  "generate_references",
  "generate_takes",
  "render_cut",
]);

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
  if (location.pathname === "/status") {
    return <StatusPage />;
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
      <Route element={<DashboardLayout user={user} onLogout={onLogout} onSaveName={onSaveName} />}>
        <Route index element={<DashboardProjectsPage userId={userId} />} />
        <Route path="templates" element={<DashboardTemplatesPage />} />
        <Route path="elements" element={<DashboardCastPage userId={userId} />} />
        <Route path="community" element={<DashboardCommunityPage />} />
        <Route path="settings" element={<DashboardSettingsPage user={user} onSaveName={onSaveName} />} />
      </Route>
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
  const refreshTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(refreshTimerRef.current);
  }, []);

  const scheduleLiveRefresh = () => {
    window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = window.setTimeout(() => {
      void load().catch(() => undefined);
    }, 120);
  };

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
    setSelectedScene((current) => (current && sc.some((row) => row.id === current) ? current : sc[0]?.id || ""));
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
        const payload = JSON.parse(event.data) as {
          kind: string;
          text?: string;
          error?: string;
          tool?: { id: string; name: string; label: string; summary?: string; ok?: boolean; error?: string; ms?: number };
        };
        if (payload.kind === "status" && payload.text) {
          setMessages((rows) => {
            const next = [...rows];
            next[next.length - 1] = { ...next[next.length - 1], status: payload.text };
            return next;
          });
        }
        if (payload.kind === "tool_start" && payload.tool) {
          const tool = payload.tool;
          setMessages((rows) => {
            const next = [...rows];
            const last = next[next.length - 1];
            next[next.length - 1] = {
              ...last,
              status: undefined,
              tools: [
                ...(last.tools ?? []),
                { id: tool.id, name: tool.name, label: tool.label, summary: tool.summary, status: "running" },
              ],
            };
            return next;
          });
        }
        if (payload.kind === "tool_result" && payload.tool) {
          const tool = payload.tool;
          setMessages((rows) => {
            const next = [...rows];
            const last = next[next.length - 1];
            next[next.length - 1] = {
              ...last,
              tools: (last.tools ?? []).map((step) =>
                step.id === tool.id
                  ? {
                      ...step,
                      status: tool.ok ? "ok" : "error",
                      summary: tool.ok ? tool.summary ?? step.summary : step.summary,
                      error: tool.error,
                      ms: tool.ms,
                    }
                  : step,
              ),
            };
            return next;
          });
          if (tool.ok && LIVE_REFRESH_TOOLS.has(tool.name)) scheduleLiveRefresh();
        }
        if (payload.kind === "chunk" && payload.text) {
          setMessages((rows) => {
            const next = [...rows];
            const last = next[next.length - 1];
            next[next.length - 1] = { ...last, status: undefined, text: last.text + payload.text };
            return next;
          });
        }
        if (payload.kind === "error") {
          setMessages((rows) => {
            const next = [...rows];
            next[next.length - 1] = { ...next[next.length - 1], text: payload.error ?? "error", status: undefined };
            return next;
          });
          source.close();
          finish();
        }
        if (payload.kind === "done") {
          setMessages((rows) => {
            const next = [...rows];
            next[next.length - 1] = { ...next[next.length - 1], status: undefined };
            return next;
          });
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

