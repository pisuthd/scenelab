import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  Download,
  Loader2,
  Lock,
  Mic,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Pencil,
  Play,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import MentionTextarea from "./MentionTextarea";
import Logo from "./Logo";
import CastLocationsPanel from "./studio/CastLocationsPanel";
import DeleteProjectModal from "./dashboard/DeleteProjectModal";
import { sceneGradient } from "./dashboard/visuals";
import { DEFAULT_VIDEO_MODEL, VIDEO_MODELS } from "./models";
import {
  api,
  type Element,
  type Project,
  type ProjectShare,
  type SandboxRow,
  type Scene,
  type SessionUser,
  type Take,
  type Template,
} from "./api";

export interface StudioToolStep {
  id: string;
  name: string;
  label: string;
  summary?: string;
  status: "running" | "ok" | "error";
  error?: string;
  ms?: number;
}

export interface StudioMessage {
  role: "user" | "assistant";
  text: string;
  status?: string;
  tools?: StudioToolStep[];
}

export interface StudioWorkspaceProps {
  userId: string;
  user: SessionUser;
  project: Project;
  storyId?: string;
  scenes: Scene[];
  elements: Element[];
  takes: Record<string, Take[]>;
  sandbox: SandboxRow | null;
  busy: string;
  error: string;
  selectedScene: string;
  onSelectScene: (id: string) => void;
  changedScenes: Set<string>;
  messages: StudioMessage[];
  chatText: string;
  onChatTextChange: (value: string) => void;
  sending: boolean;
  listening: boolean;
  onStartMic: () => void;
  onStopMic: () => void;
  onSendChat: (text?: string, sceneId?: string | null) => void;
  run: (key: string, action: () => Promise<unknown>) => Promise<unknown>;
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function formatSeconds(value: number): string {
  const sec = Math.max(0, Math.floor(value));
  return `00:${String(sec).padStart(2, "0")}`;
}

function ratioValue(ratio?: string, fallback = "16:9"): number {
  const parts = (ratio || fallback).split(":").map(Number);
  return parts.length === 2 && parts[0] > 0 && parts[1] > 0 ? parts[0] / parts[1] : 16 / 9;
}

function parseScene(scene: Scene): { beat: string; shot: string; dialogue: string } {
  const parts = (scene.description ?? "")
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
  const dialoguePart = parts.find((part) => /^dialogue:/i.test(part));
  const dialogue = dialoguePart ? dialoguePart.replace(/^dialogue:\s*/i, "") : "";
  const rest = parts.filter((part) => part !== dialoguePart);
  const beat = rest[0] ?? "";
  const shot = rest[1] ?? "";
  return { beat, shot, dialogue };
}

const TAKE_STALE_MS = 20 * 60_000;

function isTakeStale(take: Take): boolean {
  if (take.status !== "running" && take.status !== "pending") return false;
  const created = Date.parse(take.createdAt);
  return Number.isFinite(created) && Date.now() - created > TAKE_STALE_MS;
}

function sceneVisualState(
  scene: Scene,
  sceneTakes: Take[],
  busy: string,
): { status: "draft" | "approved" | "generating" | "ready" | "failed"; keeper?: Take; generating: boolean } {
  const generating =
    busy === `take-${scene.id}` ||
    sceneTakes.some((take) => (take.status === "running" || take.status === "pending") && !isTakeStale(take));
  const keeper = sceneTakes.find((take) => take.selected && take.videoPath) ?? sceneTakes.find((take) => take.videoPath);
  const failed =
    !generating && !keeper && sceneTakes.length > 0 && sceneTakes.every((take) => take.status === "failed");
  if (generating) return { status: "generating", keeper, generating };
  if (keeper) return { status: "ready", keeper, generating };
  if (failed) return { status: "failed", keeper, generating };
  return { status: scene.promptStatus === "approved" ? "approved" : "draft", keeper, generating };
}

function StatusPill({ status }: { status: string }) {
  return (
    <span className={`sv-pill sv-st-${status}`}>
      {status === "generating" ? <Loader2 size={10} className="sv-spin" /> : <span className="sv-dot" />}
      {status}
    </span>
  );
}

function Modal({
  title,
  description,
  children,
  onClose,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <motion.div
      className="sv-modal-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <motion.div
        className="sv-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        initial={{ opacity: 0, y: 12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.97 }}
        transition={{ duration: 0.16 }}
      >
        <h2>{title}</h2>
        {description ? <div className="sv-modal-desc">{description}</div> : null}
        {children}
      </motion.div>
    </motion.div>
  );
}

async function waitForTake(sceneId: string, takeId: string, timeoutMs = 600_000): Promise<Take> {
  const started = Date.now();
  for (;;) {
    const rows = await api.takes(sceneId);
    const take = rows.find((row) => row.id === takeId);
    if (!take) throw new Error("Take disappeared while generating");
    if (take.status === "completed") return take;
    if (take.status === "failed") throw new Error(take.error || `Take ${take.takeNo} failed`);
    if (Date.now() - started > timeoutMs) throw new Error("Take generation timed out; reopen the project to check again");
    await new Promise((resolve) => window.setTimeout(resolve, 2500));
  }
}

function formatEvent(raw: string): { time: string; kind: string; detail: string } {
  const time = new Date().toLocaleTimeString("en-GB", { hour12: false });
  try {
    const payload = JSON.parse(raw) as Record<string, unknown>;
    const inner = (payload.event ?? payload.data ?? payload) as Record<string, unknown>;
    const kind = String(inner.kind ?? inner.type ?? inner.event ?? inner.action ?? payload.type ?? "event");
    const detail = String(
      inner.machineId ?? inner.machine ?? inner.name ?? inner.id ?? inner.diskName ?? inner.message ?? "",
    );
    return { time, kind, detail: detail.slice(0, 48) };
  } catch {
    return { time, kind: "event", detail: raw.slice(0, 60) };
  }
}

export default function StudioWorkspace({
  userId,
  user,
  project,
  storyId,
  scenes,
  elements,
  takes,
  sandbox,
  busy,
  error,
  selectedScene,
  onSelectScene,
  changedScenes,
  messages,
  chatText,
  onChatTextChange,
  sending,
  listening,
  onStartMic,
  onStopMic,
  onSendChat,
  run,
}: StudioWorkspaceProps) {
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [scope, setScope] = useState<"scene" | "film">("scene");
  const [centerTab, setCenterTab] = useState<"preview" | "takes">("preview");
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const [takeModel, setTakeModel] = useState(DEFAULT_VIDEO_MODEL);
  const [playing, setPlaying] = useState(false);
  const [playProgress, setPlayProgress] = useState(0);
  const [simulatedTime, setSimulatedTime] = useState(0);
  const [sequence, setSequence] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [dialog, setDialog] = useState<null | "render" | "restore" | "terminate" | "final" | "share" | "rename" | "template" | "take">(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState("");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templateDraft, setTemplateDraft] = useState("");
  const [templateError, setTemplateError] = useState("");
  const [finalCut, setFinalCut] = useState<{ url: string; check?: string } | null>(null);
  const [share, setShare] = useState<ProjectShare | null>(null);
  const [shareTitle, setShareTitle] = useState("");
  const [shareDescription, setShareDescription] = useState("");
  const [shareVisibility, setShareVisibility] = useState<"public" | "unlisted">("public");
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [timings, setTimings] = useState<Array<{ at: string; kind: string; ms: number; [key: string]: unknown }>>([]);
  const [checkpoint, setCheckpoint] = useState<{ point: string; createdAt: string } | null>(null);
  const [events, setEvents] = useState<Array<{ time: string; kind: string; detail: string }>>([]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const sequenceTimer = useRef<number | undefined>(undefined);
  const simTimer = useRef<number | undefined>(undefined);

  const scene = scenes.find((row) => row.id === selectedScene) ?? scenes[0];
  const sceneIndex = scene ? scenes.indexOf(scene) : -1;
  const sceneTakes = scene ? (takes[scene.id] ?? []) : [];
  const visual = scene ? sceneVisualState(scene, sceneTakes, busy) : undefined;
  const meta = scene ? parseScene(scene) : { beat: "", shot: "", dialogue: "" };
  const keeper = visual?.keeper;
  const selectedTake =
    sceneTakes.find((take) => take.selected && take.videoPath) ??
    keeper ??
    sceneTakes.find((take) => take.videoPath);

  const previewRatio = ratioValue(scene?.ratio || project.aspectRatio);
  const totalDuration = scenes.reduce((sum, row) => sum + row.duration, 0);
  const targetDuration = project.templateId === "micro-drama" ? 15 : null;
  const latestTiming = (kind: string) => timings.find((row) => row.kind === kind);
  const warmBoot = timings.find((row) => row.kind === "boot" && row.warm === true) ?? latestTiming("boot");

  const notify = (message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  };

  useEffect(() => {
    return () => {
      window.clearTimeout(toastTimer.current);
      window.clearInterval(sequenceTimer.current);
      window.clearInterval(simTimer.current);
    };
  }, []);

  useEffect(() => {
    messagesRef.current?.scrollTo({ top: messagesRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, sending]);

  useEffect(() => {
    setPlaying(false);
    setPlayProgress(0);
    setSimulatedTime(0);
    setCenterTab("preview");
  }, [selectedScene]);

  useEffect(() => {
    api
      .projectShare(project.id)
      .then((row) => setShare(row))
      .catch(() => undefined);
  }, [project.id, busy]);

  useEffect(() => {
    if (!studioOpen && busy !== "") return;
    let alive = true;
    api
      .timings()
      .then((rows) => {
        if (alive) setTimings(rows);
      })
      .catch(() => undefined);
    api
      .checkpointInfo(project.id)
      .then((row) => {
        if (alive) setCheckpoint(row);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [studioOpen, busy, project.id]);

  useEffect(() => {
    if (!studioOpen) return;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    let socket: WebSocket;
    try {
      socket = new WebSocket(`${proto}://${location.host}/events`);
    } catch {
      return;
    }
    socket.onmessage = (event) => {
      const raw = String(event.data);
      const machineId = sandbox?.machineId;
      if (machineId && !raw.includes(machineId)) return;
      setEvents((rows) => [formatEvent(raw), ...rows].slice(0, 20));
    };
    return () => socket.close();
  }, [studioOpen, sandbox?.machineId]);

  useEffect(() => {
    if (!playing || selectedTake?.videoUrl) {
      window.clearInterval(simTimer.current);
      return;
    }
    simTimer.current = window.setInterval(() => {
      setSimulatedTime((time) => {
        const next = time + 0.1;
        const duration = Math.max(1, scene?.duration ?? 4);
        setPlayProgress(Math.min(100, (next / duration) * 100));
        if (next >= duration) {
          setPlaying(false);
          return duration;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(simTimer.current);
  }, [playing, selectedTake?.videoUrl, scene?.duration]);

  useEffect(() => {
    if (!sequence) {
      window.clearInterval(sequenceTimer.current);
      return;
    }
    let index = 0;
    let elapsed = 0;
    if (scenes[0]) onSelectScene(scenes[0].id);
    sequenceTimer.current = window.setInterval(() => {
      const list = scenes;
      const currentScene = list[index];
      if (!currentScene) {
        setSequence(false);
        return;
      }
      elapsed += 0.1;
      if (elapsed >= currentScene.duration) {
        index += 1;
        elapsed = 0;
        if (index >= list.length) {
          setSequence(false);
          notify("Sequence finished");
          return;
        }
        onSelectScene(list[index].id);
      }
    }, 100);
    return () => window.clearInterval(sequenceTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sequence]);

  const selectedElementIds = (scene?.cast ?? []).filter((id) => elements.some((element) => element.id === id));

  const togglePlay = () => {
    if (selectedTake?.videoUrl && videoRef.current) {
      if (videoRef.current.paused) {
        void videoRef.current.play();
        setPlaying(true);
      } else {
        videoRef.current.pause();
        setPlaying(false);
      }
      return;
    }
    setPlaying((value) => !value);
  };

  const patchScene = (sceneId: string, body: Record<string, unknown>) =>
    run(`patch-${sceneId}`, () => api.patchScene(sceneId, body));

  const approve = async (target: Scene) => {
    await patchScene(target.id, { promptStatus: "approved" });
    notify(`Scene ${scenes.indexOf(target) + 1} prompt approved`);
  };

  const approveAll = async () => {
    const drafts = scenes.filter((row) => row.promptStatus !== "approved");
    if (drafts.length === 0) {
      notify("All prompts approved");
      return;
    }
    await run("approve-all", async () => {
      for (const row of drafts) await api.patchScene(row.id, { promptStatus: "approved" });
    });
    notify("All prompts approved");
  };

  const generateTake = async (target: Scene): Promise<boolean> => {
    if (visual?.generating) return false;
    if (target.promptStatus !== "approved") {
      notify("Approve the prompt before generating a take");
      return false;
    }
    const result = await run(`take-${target.id}`, async () => {
      const take = await api.generateNewTake(target.id, takeModel);
      return waitForTake(target.id, take.id);
    });
    if (result) {
      notify(`Scene ${scenes.indexOf(target) + 1} · new take ready`);
      return true;
    }
    return false;
  };

  const retryTake = async (take: Take) => {
    if (!scene) return;
    const result = await run(`take-${scene.id}`, async () => {
      const retry = await api.generateTake(scene.id, take.id, DEFAULT_VIDEO_MODEL);
      return waitForTake(scene.id, retry.id);
    });
    if (result) notify(`Take ${take.takeNo} ready`);
  };

  const removeTake = async (take: Take) => {
    if (!scene) return;
    const result = await run(`delete-take-${take.id}`, () => api.deleteTake(scene.id, take.id));
    if (result) notify(`Removed take ${take.takeNo}`);
  };

  const confirmTake = async () => {
    if (!scene) return;
    const ok = await generateTake(scene);
    if (ok) setDialog(null);
  };

  const keepTake = async (takeId: string, takeNo: number) => {
    if (!scene) return;
    const result = await run(`select-${takeId}`, () => api.selectTake(scene.id, takeId));
    if (result) notify(`Kept take ${takeNo} for scene ${sceneIndex + 1}`);
  };

  const reorder = async (sceneIds: string[]) => {
    await run("reorder", async () => {
      for (let index = 0; index < sceneIds.length; index += 1) {
        await api.patchScene(sceneIds[index], { order: index });
      }
    });
  };

  const moveScene = async (sceneId: string, targetIndex: number) => {
    const from = scenes.findIndex((row) => row.id === sceneId);
    if (from < 0 || targetIndex < 0 || targetIndex >= scenes.length || from === targetIndex) return;
    const order = scenes.map((row) => row.id);
    const [moved] = order.splice(from, 1);
    order.splice(targetIndex, 0, moved);
    await reorder(order);
  };

  const addScene = async () => {
    await run("scene", async () => {
      let story = storyId;
      if (!story) story = (await api.addStory(project.id, "Story 1")).id;
      await api.addScene(project.id, {
        storyId: story,
        title: "New scene",
        duration: 4,
        ratio: project.aspectRatio,
        prompt: "",
      });
    });
    notify("Added a new scene");
  };

  const removeScene = async (target: Scene) => {
    const label = target.title || `Scene ${scenes.indexOf(target) + 1}`;
    if (!window.confirm(`Remove "${label}" and its takes? Other scenes are kept.`)) return;
    await run(`delete-${target.id}`, () => api.deleteScene(target.id));
    notify(`Removed ${label}`);
  };

  const generateRef = async (element: Element): Promise<boolean> => {
    const result = await run(`ref-${element.id}`, () => api.generateRef(element.projectId, element.id, "muse-image-2"));
    if (result) notify(`${element.refs.length ? "Reference regenerated" : "Reference generated"} for ${element.name}`);
    return Boolean(result);
  };

  useEffect(() => {
    if (!projectMenuOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (!(event.target as HTMLElement | null)?.closest(".sv-project-menu-wrap")) setProjectMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProjectMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [projectMenuOpen]);

  const openRename = () => {
    setRenameValue(project.name);
    setRenameError("");
    setDialog("rename");
  };

  const saveRename = async () => {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError("Name cannot be empty");
      return;
    }
    const result = await run("rename", () => api.updateProject(project.id, { name: trimmed }));
    if (result) {
      setDialog(null);
      notify("Project renamed");
    } else {
      setRenameError("Could not rename the project. Please try again.");
    }
  };

  const openTemplateModal = () => {
    setTemplateDraft(project.templateId ?? "");
    setTemplateError("");
    setDialog("template");
  };

  useEffect(() => {
    if (templates.length > 0) return;
    setTemplatesLoading(true);
    api
      .templates()
      .then(setTemplates)
      .catch((cause) => setTemplateError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setTemplatesLoading(false));
  }, [templates.length]);

  const applyTemplate = async () => {
    if (!templateDraft || templateDraft === project.templateId) return;
    setTemplateError("");
    const result = await run("template", async () => {
      const updated = await api.updateProject(project.id, { templateId: templateDraft });
      await api.sync(project.id);
      return updated;
    });
    if (result) {
      setDialog(null);
      notify("Template skills swapped");
    } else {
      setTemplateError("Could not switch the template skills. Check the error and try again.");
    }
  };

  const templateLabel = (id?: string) => templates.find((template) => template.id === id)?.name ?? id ?? "";

  const addElement = async (input: { type: Element["type"]; name: string; look: string }): Promise<boolean> => {
    if (!input.name.trim()) return false;
    const result = await run("element", () =>
      api.addElement(project.id, {
        type: input.type,
        name: input.name.trim(),
        look: input.look.trim(),
      }),
    );
    if (result) notify("Element added");
    return Boolean(result);
  };

  const renderCut = async () => {
    setDialog(null);
    const result = (await run("render", () => api.render(project.id))) as
      | { url: string; check?: string }
      | undefined;
    if (result?.url) {
      setFinalCut({ url: result.url, check: result.check });
      setDialog("final");
      notify("Final cut rendered");
    }
  };

  const studioAction = async (action: "checkpoint" | "restore" | "suspend" | "resume" | "boot" | "terminate") => {
    if (action === "checkpoint") {
      setDialog(null);
      await run("checkpoint", async () => {
        await api.checkpoint(project.id);
        return api.sandbox(userId);
      });
      setCheckpoint(await api.checkpointInfo(project.id).catch(() => null));
      notify("Checkpoint saved");
      return;
    }
    if (action === "restore") {
      setDialog(null);
      await run("restore", () => api.restore(project.id));
      notify("Checkpoint restored");
      return;
    }
    if (action === "suspend") {
      await run("sandbox-suspend", () => api.suspendSandbox(userId));
      notify("Studio suspended");
      return;
    }
    if (action === "resume") {
      await run("sandbox-resume", () => api.resumeSandbox(userId));
      notify("Studio resumed");
      return;
    }
    if (action === "boot") {
      await run("sandbox-boot", () => api.bootSandbox(userId));
      notify("Studio booted");
      return;
    }
    if (action === "terminate") {
      setDialog(null);
      await run("sandbox-terminate", async () => {
        await api.terminateSandbox(userId);
        return api.sandbox(userId).catch(() => null);
      });
      notify("Studio terminated — media disk kept");
    }
  };

  const publishShare = async () => {
    if (shareBusy) return;
    setShareBusy(true);
    setShareError("");
    try {
      const result = await api.publishShare(project.id, {
        title: shareTitle.trim() || project.name,
        description: shareDescription.trim(),
        visibility: shareVisibility,
      });
      setShare(result);
      notify(share ? "Share updated" : "Share published");
    } catch (cause) {
      setShareError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setShareBusy(false);
    }
  };

  const unshare = async () => {
    if (!share || shareBusy) return;
    if (!window.confirm("Remove this share? Existing remixes stay in their owners' studios.")) return;
    setShareBusy(true);
    setShareError("");
    try {
      await api.unshare(share.id);
      setShare(null);
      notify("Share removed");
      setDialog(null);
    } catch (cause) {
      setShareError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setShareBusy(false);
    }
  };

  const copyShareLink = async () => {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${share.url}`);
      notify("Share link copied");
    } catch {
      notify(`${window.location.origin}${share.url}`);
    }
  };

  const send = (text?: string, overrideSceneId?: string | null) => {
    const value = (text ?? chatText).trim();
    if (!value || sending) return;
    const sceneId = overrideSceneId === undefined ? (scope === "scene" ? selectedScene : null) : overrideSceneId;
    onSendChat(value, sceneId);
  };

  const openTakeDialog = () => {
    setTakeModel(DEFAULT_VIDEO_MODEL);
    setDialog("take");
  };

  const quickAction = (kind: "plan" | "prompts" | "earlier" | "take") => {
    if (!scene && kind !== "plan") return;
    if (kind === "plan") {
      send("Plan the whole film as a 15-second micro-drama.", null);
      return;
    }
    if (kind === "prompts") {
      send(scope === "scene" ? `Write prompts for scene ${sceneIndex + 1}.` : "Write prompts for the whole film.");
      return;
    }
    if (kind === "earlier") {
      if (scope === "film") {
        notify("Select a scene to move it earlier");
        return;
      }
      if (sceneIndex <= 0) {
        notify("This scene is already first");
        return;
      }
      void moveScene(scene!.id, sceneIndex - 1);
      return;
    }
    if (kind === "take") openTakeDialog();
  };

  const selectedVideoModel = VIDEO_MODELS.find((model) => model.id === takeModel && model.enabled) ?? VIDEO_MODELS[0];
  const takeRateCents = Math.round(selectedVideoModel.pricePerSecond * 100);
  const takeCostCents = scene ? takeRateCents * Math.max(1, scene.duration) : 0;
  const takeInsufficient = user.creditCents < takeCostCents;
  const takeBalanceAfter = Math.max(0, user.creditCents - takeCostCents) / 100;
  const phase = sandbox?.phase ?? "terminated";
  const phaseClass = phase === "running" ? "sv-st-ready" : phase === "terminated" ? "sv-st-failed" : "sv-st-generating";
  const canBoot = !sandbox || phase === "terminated" || phase === "stopped";
  const offline = phase === "terminated" || phase === "stopped";

  return (
    <div className="sv-app">
      <header className="sv-topbar">
        <Link to="/" className="sv-brand-link" aria-label="Back to projects">
          <Logo size={28} />
          <span className="sv-brand-name">SceneLab</span>
        </Link>
        <div className="sv-crumbs">
          <Link to="/">Projects /</Link>
          <strong className="sv-crumb-title">
            <button type="button" className="sv-crumb-btn sv-crumb-name" onClick={openRename} title="Rename project">
              <span>{project.name}</span>
              <Pencil size={11} />
            </button>
            {project.templateId ? (
              <>
                <span className="sv-crumb-sep" aria-hidden="true">·</span>
                <button
                  type="button"
                  className="sv-crumb-btn sv-crumb-template"
                  onClick={openTemplateModal}
                  title="Change template"
                >
                  <span>{templateLabel(project.templateId)}</span>
                  <ChevronDown size={11} />
                </button>
              </>
            ) : null}
            <span className="sv-project-menu-wrap">
              <button
                type="button"
                className="sv-crumb-menu-btn"
                aria-label="Project actions"
                aria-expanded={projectMenuOpen}
                title="Project actions"
                onClick={() => setProjectMenuOpen((open) => !open)}
              >
                <MoreHorizontal size={14} />
              </button>
              {projectMenuOpen ? (
                <span className="sv-project-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      openRename();
                    }}
                  >
                    <Pencil size={12} /> Rename project
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="danger"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      setDeleteOpen(true);
                    }}
                  >
                    <Trash2 size={12} /> Delete project
                  </button>
                </span>
              ) : null}
            </span>
          </strong>
          {project.remixOf ? (
            <span className="sv-chip sv-remix-chip" title={`Remixed from ${project.remixOf.title}`}>
              Remix of @{project.remixOf.creator}
            </span>
          ) : null}
        </div>
        <div className="sv-topbar-right">
          <span className="sv-credits mono" title="Remaining credits">
            ${(user.creditCents / 100).toFixed(2)} credits
          </span>
          <button
            type="button"
            className={`sv-status-pill ${studioOpen ? "on" : ""}`}
            onClick={() => setStudioOpen((open) => !open)}
            aria-controls="sv-studio"
            aria-expanded={studioOpen}
            title={
              phase === "running" && warmBoot
                ? `Studio ${phase} · warm start ${formatDuration(warmBoot.ms)}`
                : `Studio ${phase}`
            }
          >
            <span className={phase === "running" ? "sv-text-ready" : "sv-text-amber"}>
              <span className="sv-dot" />
            </span>
            <span>Studio {phase}</span>
            <ChevronDown size={12} className={studioOpen ? "open" : ""} />
          </button>
          <button
            type="button"
            className="sv-btn"
            onClick={() => {
              setShareTitle(share?.title ?? project.name);
              setShareDescription(share?.description ?? project.logline ?? "");
              setShareVisibility(share?.visibility ?? "public");
              setShareError("");
              setDialog("share");
            }}
          >
            <Share2 size={14} />
            {share ? "Shared" : "Share"}
          </button>
          <button type="button" className="sv-btn sv-btn-primary" onClick={() => setDialog("render")}>
            <Download size={14} />
            Render
          </button>
        </div>
      </header>

      <main className={`sv-workspace ${collapsed ? "sv-collapsed" : ""} ${chatCollapsed ? "sv-chat-collapsed" : ""}`}>
        <CastLocationsPanel
          projectId={project.id}
          elements={elements}
          scenes={scenes}
          selectedScene={selectedScene}
          collapsed={collapsed}
          onCollapse={setCollapsed}
          busy={busy}
          creditCents={user.creditCents}
          onGenerateRef={generateRef}
          onSelectScene={onSelectScene}
          onAddElement={addElement}
        />
        <section className="sv-panel sv-center" aria-label="Scene preview">
          {scene ? (
            <>
              <div className="sv-center-head">
                <div className="sv-center-title">
                  <span className="sv-label">Scene {String(sceneIndex + 1).padStart(2, "0")}</span>
                  <span className="sv-sep">/</span>
                  <h1>{scene.title || `Scene ${sceneIndex + 1}`}</h1>
                </div>
                <div className="sv-cast-tabs sv-center-tabs" role="tablist" aria-label="Scene view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={centerTab === "preview"}
                    className={`sv-cast-tab ${centerTab === "preview" ? "on" : ""}`}
                    onClick={() => setCenterTab("preview")}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={centerTab === "takes"}
                    className={`sv-cast-tab ${centerTab === "takes" ? "on" : ""}`}
                    onClick={() => setCenterTab("takes")}
                  >
                    Takes ({sceneTakes.length})
                  </button>
                </div>
              </div>

              <div className={`sv-stage-grid ${centerTab === "takes" ? "takes-open" : ""}`}>
                <div className="sv-preview-area">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={`${scene.id}-${selectedTake?.id ?? "none"}`}
                      className={`sv-preview ${playing ? "playing" : ""}`}
                      style={{ aspectRatio: previewRatio, "--sv-ratio": previewRatio } as CSSProperties}
                      initial={{ opacity: 0, scale: 0.985 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.985 }}
                      transition={{ duration: 0.2 }}
                    >
                      {selectedTake?.videoUrl ? (
                        <video
                          ref={videoRef}
                          className="sv-preview-media"
                          src={selectedTake.videoUrl}
                          playsInline
                          onTimeUpdate={(event) => {
                            const video = event.currentTarget;
                            const duration = video.duration || scene.duration;
                            setPlayProgress(Math.min(100, (video.currentTime / duration) * 100));
                            setSimulatedTime(video.currentTime);
                          }}
                          onEnded={() => setPlaying(false)}
                          onPause={() => setPlaying(false)}
                          onPlay={() => setPlaying(true)}
                        />
                      ) : (
                        <motion.div
                          className="sv-art"
                          style={{ background: sceneGradient(scene.id, sceneIndex, project.templateId) }}
                          animate={{ scale: playing ? 1.06 : 1 }}
                          transition={{ duration: playing ? scene.duration : 0.3, ease: "linear" }}
                        >
                          <span className="sv-art-title">{scene.title || "Scene"}</span>
                          <span className="sv-art-sub mono">{meta.beat || "preview"}</span>
                        </motion.div>
                      )}
                      <div className="sv-preview-shade" />
                      <span className="sv-preview-badge mono">
                        S{sceneIndex + 1}
                        {selectedTake ? ` · Take ${selectedTake.takeNo}` : " · Preview"}
                      </span>
                      {visual?.generating ? (
                        <div className="sv-preview-busy mono">
                          <Loader2 size={16} className="sv-spin" /> Generating take…
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="sv-play"
                          onClick={togglePlay}
                          aria-label={playing ? "Pause preview" : "Play preview"}
                        >
                          {playing ? <Pause size={20} /> : <Play size={20} />}
                        </button>
                      )}
                      <div className="sv-preview-foot mono">
                        <span>
                          {formatSeconds(selectedTake?.videoUrl ? simulatedTime : simulatedTime)} /{" "}
                          {formatSeconds(scene.duration)}
                        </span>
                        <span>{scene.ratio || project.aspectRatio}</span>
                      </div>
                      <div className="sv-progress">
                        <span style={{ width: `${playProgress}%` }} />
                      </div>
                    </motion.div>
                  </AnimatePresence>
                </div>

                {centerTab === "takes" ? (
                  <aside className="sv-takes-rail" aria-label="Scene takes">
                    <div className="sv-takes-rail-head">
                      <span className="mono">Takes · {sceneTakes.length}</span>
                      <button
                        type="button"
                        className="sv-takes-add"
                        onClick={openTakeDialog}
                        disabled={Boolean(visual?.generating) || scene.promptStatus !== "approved"}
                        title={scene.promptStatus !== "approved" ? "Approve the prompt first" : `Generate take · $${(takeCostCents / 100).toFixed(2)}`}
                        aria-label="Generate take"
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                    <div className="sv-takes-rail-list sv-scroll">
                      {sceneTakes.length === 0 ? (
                        <p className="sv-muted sv-small sv-takes-empty">No takes yet. Generate one at a time.</p>
                      ) : (
                        sceneTakes.map((take) => {
                          const stale = isTakeStale(take);
                          const taking = !stale && (take.status === "running" || take.status === "pending");
                          const failed = stale || take.status === "failed";
                          return (
                            <div key={take.id} className={`sv-take-card ${take.selected ? "keeper" : ""}`}>
                              <div className="sv-take-thumb" title={failed ? take.error ?? (stale ? "Timed out" : undefined) : undefined}>
                                {take.videoUrl ? (
                                  <video muted playsInline preload="metadata" src={take.videoUrl} />
                                ) : taking ? (
                                  <span className="sv-take-spin">
                                    <Loader2 size={14} className="sv-spin" />
                                  </span>
                                ) : (
                                  <span
                                    className="sv-art"
                                    style={{ background: sceneGradient(`${scene.id}-${take.takeNo}`, take.takeNo, project.templateId) }}
                                  />
                                )}
                                <span className="sv-take-no mono">Take {take.takeNo}</span>
                              </div>
                              <div className="sv-take-info">
                                <div className="sv-take-top">
                                  <strong>Take {take.takeNo}</strong>
                                  {take.selected ? <span className="sv-take-keeper">keeper</span> : null}
                                </div>
                                <span
                                  className={`sv-take-status ${taking ? "taking" : failed ? "failed" : ""}`}
                                  title={take.error ?? undefined}
                                >
                                  {taking ? "taking video…" : stale ? "timed out" : take.status}
                                </span>
                                {!take.selected && take.videoPath ? (
                                  <button
                                    type="button"
                                    className="sv-take-keep"
                                    disabled={busy === `select-${take.id}`}
                                    onClick={() => void keepTake(take.id, take.takeNo)}
                                  >
                                    Keep
                                  </button>
                                ) : failed && !take.videoPath ? (
                                  <div className="sv-take-actions">
                                    <button
                                      type="button"
                                      className="sv-take-retry"
                                      disabled={busy === `take-${scene.id}`}
                                      onClick={() => void retryTake(take)}
                                    >
                                      Retry
                                    </button>
                                    <button
                                      type="button"
                                      className="sv-take-remove"
                                      disabled={busy === `delete-take-${take.id}`}
                                      onClick={() => void removeTake(take)}
                                    >
                                      Remove
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                    <button
                      type="button"
                      className="sv-takes-generate"
                      disabled={Boolean(visual?.generating) || scene.promptStatus !== "approved"}
                      onClick={openTakeDialog}
                    >
                      <Plus size={12} /> Generate take · ${(takeCostCents / 100).toFixed(2)}
                    </button>
                  </aside>
                ) : null}
              </div>
              <div className="sv-details">
                <div className="sv-details-copy">
                  <div className="sv-details-title">
                    <h2>{scene.title || "Untitled scene"}</h2>
                    <span className="sv-muted mono">{scene.duration}s</span>
                  </div>
                  <div className="sv-meta-row">
                    {meta.beat ? (
                      <span>
                        <span className="sv-muted">Beat</span> {meta.beat}
                      </span>
                    ) : null}
                    {meta.shot ? (
                      <span>
                        <span className="sv-muted">Shot</span> {meta.shot}
                      </span>
                    ) : null}
                    {!meta.beat && !meta.shot ? <span className="sv-muted small">No beat/shot notes yet.</span> : null}
                  </div>
                  {meta.dialogue ? <p className="sv-dialogue">{meta.dialogue}</p> : null}
                  {selectedElementIds.length > 0 ? (
                    <div className="sv-cast-row">
                      {selectedElementIds.map((id) => {
                        const element = elements.find((row) => row.id === id);
                        return element ? (
                          <span key={id} className="sv-chip">
                            {element.token}
                          </span>
                        ) : null;
                      })}
                    </div>
                  ) : null}
                  {error ? <p className="sv-error">{error}</p> : null}
                </div>
                <div className="sv-prompt-card">
                  <div className="sv-prompt-head">
                    <label className="sv-label" htmlFor={`sv-prompt-${scene.id}`}>
                      Scene prompt
                    </label>
                    <StatusPill status={scene.promptStatus === "approved" ? "approved" : "draft"} />
                  </div>
                  <div className="sv-prompt">
                    <MentionTextarea
                      value={scene.prompt}
                      onChange={(prompt) =>
                        void patchScene(scene.id, {
                          prompt,
                          ...(scene.promptStatus === "approved" ? { promptStatus: "draft" } : {}),
                        })
                      }
                      elements={elements}
                      projectId={project.id}
                      placeholder="Describe the shot, action, camera and look… use @ to reference an element"
                      rows={3}
                      onInsert={(element, prompt) => {
                        if (scene.cast.includes(element.id)) {
                          void patchScene(scene.id, { prompt });
                          return;
                        }
                        void patchScene(scene.id, { prompt, cast: [...scene.cast, element.id] });
                      }}
                    />
                  </div>
                  <div className="sv-prompt-actions">
                    <button
                      type="button"
                      className={`sv-btn ${scene.promptStatus === "draft" ? "sv-btn-primary" : ""}`}
                      disabled={scene.promptStatus === "approved" || busy === "patch-" + scene.id}
                      onClick={() => void approve(scene)}
                    >
                      <Check size={13} />
                      {scene.promptStatus === "approved" ? "Approved" : "Approve prompt"}
                    </button>
                    <button
                      type="button"
                      className={`sv-btn ${scene.promptStatus === "approved" ? "sv-btn-primary" : ""}`}
                      disabled={Boolean(visual?.generating) || scene.promptStatus !== "approved"}
                      onClick={openTakeDialog}
                      title={scene.promptStatus !== "approved" ? "Approve the prompt before generating" : undefined}
                    >
                      <Sparkles size={13} />
                      Generate take · ${(takeCostCents / 100).toFixed(2)}
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="sv-center-empty">
              <Sparkles size={22} />
              <h2>No scenes yet</h2>
              <p className="sv-muted">Describe your film in the chat and the Director will plan it here.</p>
            </div>
          )}
        </section>

        <section className="sv-panel sv-strip" aria-label="Scene sequence">
          <div className="sv-strip-head">
            <div className="sv-strip-title">
              <h2>Scenes</h2>
              <span className={`sv-strip-total mono ${targetDuration && totalDuration > targetDuration ? "sv-text-amber" : ""}`}>
                {scenes.length} scenes · {totalDuration}s{targetDuration ? ` / ${targetDuration}s` : ""}
              </span>
              <span className="sv-strip-progress" aria-hidden="true">
                <i style={{ width: `${targetDuration ? Math.min(100, (totalDuration / targetDuration) * 100) : 100}%` }} />
              </span>
              <span className="sv-muted small">Drag to reorder</span>
            </div>
            <button
              type="button"
              className="sv-btn sv-btn-small"
              onClick={() => setSequence((value) => !value)}
              disabled={scenes.length === 0}
            >
              {sequence ? <Pause size={12} /> : <Play size={12} />}
              {sequence ? "Stop sequence" : "Play sequence"}
            </button>
          </div>
          <div className="sv-strip-track sv-scroll">
            {scenes.map((row, index) => {
              const rowTakes = takes[row.id] ?? [];
              const info = sceneVisualState(row, rowTakes, busy);
              const changed = changedScenes.has(row.id);
              return (
                <motion.div
                  key={row.id}
                  layout
                  draggable
                  role="button"
                  tabIndex={0}
                  aria-pressed={row.id === selectedScene}
                  aria-label={`Scene ${index + 1}: ${row.title}`}
                  className={`sv-scene-card ${row.id === selectedScene ? "selected" : ""} ${
                    dragging === row.id ? "dragging" : ""
                  } ${dropTarget === row.id && dragging !== row.id ? "drop" : ""}`}
                  onDragStart={(event) => {
                    const drag = event as unknown as DragEvent<HTMLDivElement>;
                    setDragging(row.id);
                    drag.dataTransfer.effectAllowed = "move";
                    drag.dataTransfer.setData("text/plain", row.id);
                  }}
                  onDragOver={(event) => {
                    if (!dragging) return;
                    event.preventDefault();
                    setDropTarget(row.id);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragging && dragging !== row.id) {
                      const targetIndex = scenes.findIndex((item) => item.id === row.id);
                      void moveScene(dragging, targetIndex);
                    }
                    setDragging(null);
                    setDropTarget(null);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setDropTarget(null);
                  }}
                  onClick={() => onSelectScene(row.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelectScene(row.id);
                    }
                    if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
                      event.preventDefault();
                      void moveScene(row.id, index + (event.key === "ArrowLeft" ? -1 : 1));
                    }
                  }}
                  animate={
                    changed
                      ? {
                          backgroundColor: ["#191921", "#4a1730", "#191921"],
                          boxShadow: [
                            "0 0 0 0 rgba(236,72,153,0)",
                            "0 0 0 3px rgba(251,146,60,.9), 0 0 30px rgba(236,72,153,.65)",
                            "0 0 0 0 rgba(236,72,153,0)",
                          ],
                        }
                      : {}
                  }
                  transition={changed ? { duration: 0.9, repeat: 2 } : undefined}
                >
                  <div
                    className="sv-scene-media"
                    style={
                      {
                        "--sv-ratio": ratioValue(row.ratio, project.aspectRatio),
                      } as CSSProperties
                    }
                  >
                    <div
                      className="sv-scene-thumb"
                      style={info.keeper?.videoUrl ? undefined : { background: sceneGradient(row.id, index, project.templateId) }}
                    >
                      {info.keeper?.videoUrl ? (
                        <video muted playsInline preload="metadata" src={info.keeper.videoUrl} />
                      ) : (
                        <span className="sv-scene-thumb-art" />
                      )}
                    </div>
                    <span className="sv-scene-num mono">S{index + 1}</span>
                    <span className={`sv-scene-takes mono ${rowTakes.length > 0 ? "has" : ""}`}>
                      {rowTakes.length} take{rowTakes.length === 1 ? "" : "s"}
                    </span>
                    {info.keeper ? (
                      <span className="sv-scene-state keeper mono">keeper ✓</span>
                    ) : info.generating ? (
                      <span className="sv-scene-state generating mono"><i />generating</span>
                    ) : (
                      <span className="sv-scene-state mono">{info.status}</span>
                    )}
                  </div>
                  <div className="sv-scene-foot">
                    <span className="sv-scene-title">{row.title || `Scene ${index + 1}`}</span>
                    <span className="sv-scene-duration mono">{row.duration}s</span>
                    <button
                      type="button"
                      className="sv-scene-remove"
                      title="Remove scene"
                      aria-label={`Remove scene ${index + 1}`}
                      draggable={false}
                      onClick={(event) => {
                        event.stopPropagation();
                        void removeScene(row);
                      }}
                      onMouseDown={(event) => event.stopPropagation()}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </motion.div>
              );
            })}
            <button type="button" className="sv-add-card" onClick={() => void addScene()} title="Add scene" aria-label="Add scene">
              <span className="sv-add-plus">+</span>
              Add
            </button>
          </div>
        </section>

        <aside className={`sv-panel sv-chat ${chatCollapsed ? "sv-chat-collapsed-panel" : ""}`} aria-label="Director chat">
          {chatCollapsed ? (
            <div className="sv-chat-rail">
              <button
                type="button"
                className="sv-iconbtn"
                onClick={() => setChatCollapsed(false)}
                aria-label="Expand Director"
                title="Expand Director"
              >
                <PanelRightOpen size={15} />
              </button>
              <span className={`sv-agent-orb sv-agent-orb-sm ${sending ? "working" : ""}`} aria-hidden="true">
                <span className="sv-agent-orb-face">
                  <i />
                  <i />
                </span>
                <i className={`sv-agent-orb-dot ${sending ? "busy" : ""}`} />
              </span>
              <span className="sv-label sv-vertical">Director</span>
              {sending ? <span className="sv-chat-rail-busy" aria-hidden="true" /> : null}
            </div>
          ) : (
            <>
              <div className="sv-chat-head">
                <div className="sv-chat-head-row">
                  <div className="sv-chat-agent">
                    <span className={`sv-agent-orb ${sending ? "working" : ""}`} aria-hidden="true">
                      <span className="sv-agent-orb-face">
                        <i />
                        <i />
                      </span>
                      <i className={`sv-agent-orb-dot ${sending ? "busy" : ""}`} />
                    </span>
                    <div className="sv-chat-agent-info">
                      <div className="sv-chat-agent-title">
                        <h2>Director</h2>
                        <span className={`sv-chat-status ${sending ? "working" : ""}`}>{sending ? "Working" : "Ready"}</span>
                      </div>
                      <p>
                        {sending
                          ? (() => {
                              const last = messages[messages.length - 1];
                              const active = last?.tools?.find((step) => step.status === "running");
                              return active?.label ?? last?.status ?? "Thinking…";
                            })()
                          : `Directing ${scope === "scene" && scene ? `Scene ${sceneIndex + 1}` : "the whole film"}`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="sv-iconbtn"
                    onClick={() => setChatCollapsed(true)}
                    aria-label="Collapse Director"
                    title="Collapse Director"
                  >
                    <PanelRightClose size={15} />
                  </button>
                </div>
              </div>

              <div className="sv-messages sv-scroll" ref={messagesRef} aria-live="polite">
                {messages.length === 0 ? (
                  <div className="sv-chat-empty">
                    <span className="sv-agent-orb sv-agent-orb-lg" aria-hidden="true">
                      <span className="sv-agent-orb-face">
                        <i />
                        <i />
                      </span>
                      <i className="sv-agent-orb-dot" />
                    </span>
                    <p>Tell the Director what to change. It edits the current scene prompt by default.</p>
                    <div className="sv-chat-suggestions">
                      <button type="button" className="sv-quick" onClick={() => quickAction("plan")}>
                        Plan film
                      </button>
                      <button type="button" className="sv-quick" onClick={() => quickAction("prompts")}>
                        Write prompts
                      </button>
                      <button type="button" className="sv-quick" onClick={() => quickAction("take")}>
                        New take
                      </button>
                      <button
                        type="button"
                        className="sv-quick"
                        onClick={() => {
                          setScope("film");
                          onChatTextChange("Edit the plan: ");
                          chatInputRef.current?.focus();
                        }}
                      >
                        Edit plan
                      </button>
                      <button
                        type="button"
                        className="sv-quick"
                        onClick={() => void approveAll()}
                        disabled={scenes.length === 0 || scenes.every((row) => row.promptStatus === "approved")}
                      >
                        Approve all
                      </button>
                    </div>
                  </div>
                ) : null}
                <AnimatePresence initial={false}>
                  {messages.map((message, index) =>
                    message.role === "user" ? (
                      <motion.div
                        key={`u-${index}`}
                        className="sv-msg-user"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                      >
                        {message.text}
                      </motion.div>
                    ) : (
                      <motion.div
                        key={`a-${index}`}
                        className="sv-msg-agent"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                      >
                        <div className="sv-agent-name">
                          <span className="sv-agent-orb sv-agent-orb-sm" aria-hidden="true">
                            <span className="sv-agent-orb-face">
                              <i />
                              <i />
                            </span>
                            <i className="sv-agent-orb-dot" />
                          </span>
                          SceneLab
                        </div>
                        {message.tools && message.tools.length > 0 ? (
                          <div className="sv-tool-steps">
                            {message.tools.map((step) => (
                              <div key={step.id} className={`sv-tool-step ${step.status}`}>
                                <span className="sv-tool-step-icon">
                                  {step.status === "running" ? (
                                    <Loader2 size={11} className="sv-spin" />
                                  ) : step.status === "error" ? (
                                    <X size={11} />
                                  ) : (
                                    <Check size={11} />
                                  )}
                                </span>
                                <span className="sv-tool-step-body">
                                  <strong>{step.label}</strong>
                                  {step.error ? (
                                    <span className="sv-tool-step-error">{step.error}</span>
                                  ) : step.summary ? (
                                    <span>{step.summary}</span>
                                  ) : null}
                                </span>
                                {step.ms != null ? <span className="sv-tool-step-ms mono">{formatDuration(step.ms)}</span> : null}
                              </div>
                            ))}
                          </div>
                        ) : null}
                        {message.text ? (
                          <div className="sv-md">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.text}</ReactMarkdown>
                          </div>
                        ) : sending ? (
                          <div className="sv-working mono">
                            <Loader2 size={12} className="sv-spin" />
                            {(() => {
                              const active = message.tools?.find((step) => step.status === "running");
                              return active?.label ?? message.status ?? "Thinking…";
                            })()}
                            <span className="sv-muted"> · {scope === "scene" && scene ? `Scene ${sceneIndex + 1}` : "Whole film"}</span>
                          </div>
                        ) : null}
                      </motion.div>
                    ),
                  )}
                </AnimatePresence>
              </div>

              <div className="sv-chat-foot">
                {listening ? (
                  <div className="sv-voice-state" role="status">
                    <span className="sv-dot" /> Listening… click the mic again to finish
                  </div>
                ) : null}
                <form
                  className="sv-chat-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    send();
                  }}
                >
                  <textarea
                    ref={chatInputRef}
                    value={chatText}
                    onChange={(event) => onChatTextChange(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        send();
                      }
                    }}
                    placeholder="Describe a change or direct the next shot…"
                    aria-label="Message the director"
                  />
                  <div className="sv-chat-form-foot">
                    <div className="sv-chat-context" role="group" aria-label="Director context">
                      <div className="sv-cast-tabs sv-chat-context-tabs" role="tablist" aria-label="Context">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={scope === "scene"}
                          className={`sv-cast-tab ${scope === "scene" ? "on" : ""}`}
                          onClick={() => setScope("scene")}
                          disabled={!scene}
                        >
                          {scene ? `Scene ${sceneIndex + 1}` : "Scene"}
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={scope === "film"}
                          className={`sv-cast-tab ${scope === "film" ? "on" : ""}`}
                          onClick={() => setScope("film")}
                        >
                          Whole film
                        </button>
                      </div>
                    </div>
                    <div className="sv-chat-buttons">
                      <button
                        type="button"
                        className={`sv-iconbtn ${listening ? "sv-recording" : ""}`}
                        onClick={() => (listening ? onStopMic() : onStartMic())}
                        aria-label={listening ? "Stop voice input" : "Start voice input"}
                        aria-pressed={listening}
                      >
                        <Mic size={15} />
                      </button>
                      <button
                        type="submit"
                        className="sv-iconbtn sv-send-btn"
                        aria-label="Send message"
                        disabled={sending || !chatText.trim()}
                      >
                        {sending ? <Loader2 size={15} className="sv-spin" /> : <ArrowUp size={15} />}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </>
          )}
        </aside>
      </main>

      <AnimatePresence>
        {studioOpen ? (
          <motion.aside
            id="sv-studio"
            className="sv-studio-panel"
            aria-label="Virtax studio"
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.18 }}
          >
            <div className="sv-studio-head">
              <div>
                <h2>Your private studio</h2>
                <p className="sv-muted small">Virtax microVM</p>
              </div>
              <button type="button" className="sv-iconbtn" onClick={() => setStudioOpen(false)} aria-label="Close studio">
                <X size={16} />
              </button>
            </div>
            <div className="sv-studio-body">
              <div className="sv-studio-grid">
                <div>
                  <div className="sv-label">Machine ID</div>
                  <div className="mono sv-studio-value">{sandbox?.machineId ?? "—"}</div>
                </div>
                <div>
                  <div className="sv-label">Phase</div>
                  <span className={`sv-pill ${phaseClass}`}>
                    <span className="sv-dot" />
                    {phase}
                  </span>
                </div>
              </div>
              <div className="sv-studio-actions">
                <button
                  type="button"
                  className="sv-btn sv-btn-compact"
                  disabled={!sandbox || offline || busy === "checkpoint"}
                  onClick={() => void studioAction("checkpoint")}
                >
                  {busy === "checkpoint" ? "Saving…" : "Checkpoint"}
                </button>
                <button
                  type="button"
                  className="sv-btn sv-btn-compact"
                  disabled={!sandbox || !checkpoint || offline || busy === "restore"}
                  onClick={() => setDialog("restore")}
                >
                  {busy === "restore" ? "Restoring…" : "Restore"}
                </button>
                <button
                  type="button"
                  className="sv-btn sv-btn-compact"
                  disabled={!sandbox || offline || busy === "sandbox-suspend" || busy === "sandbox-resume"}
                  onClick={() => void studioAction(phase === "hibernated" ? "resume" : "suspend")}
                >
                  {phase === "hibernated" ? "Resume" : "Suspend"}
                </button>
                <button
                  type="button"
                  className="sv-btn sv-btn-compact sv-btn-danger"
                  disabled={!sandbox || offline || busy === "sandbox-terminate"}
                  onClick={() => setDialog("terminate")}
                >
                  {busy === "sandbox-terminate" ? "Terminating…" : "Terminate"}
                </button>
              </div>
              {canBoot ? (
                <button
                  type="button"
                  className="sv-btn sv-btn-primary"
                  disabled={busy === "sandbox-boot"}
                  onClick={() => void studioAction("boot")}
                >
                  {busy === "sandbox-boot" ? "Booting…" : phase === "stopped" ? "Restart studio" : "Boot studio"}
                </button>
              ) : null}
              <div className="sv-muted small">
                {checkpoint
                  ? `Checkpoint · ${new Date(checkpoint.createdAt).toLocaleString()}`
                  : "No checkpoint yet"}
              </div>
              <div>
                <div className="sv-studio-label-row">
                  <span className="sv-label">Timings</span>
                  <span className="sv-label">latest runs</span>
                </div>
                <div className="sv-timings">
                  {[
                    { key: "boot", label: "Boot (warm)", value: warmBoot },
                    { key: "skill", label: "Skill load", value: latestTiming("skill") },
                    { key: "plan", label: "Plan", value: latestTiming("plan") },
                  ].map((item) => (
                    <div className="sv-timing-card" key={item.key}>
                      <div className="sv-muted small">{item.label}</div>
                      <div className="mono sv-timing-value">{item.value ? formatDuration(item.value.ms) : "—"}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="sv-studio-label-row">
                  <span className="sv-label">Live events</span>
                  <span className="sv-label">{sandbox?.machineId ? "your studio" : "no studio"}</span>
                </div>
                <div className="sv-events sv-scroll">
                  {events.length === 0 ? (
                    <p className="sv-muted small sv-events-empty">Waiting for events…</p>
                  ) : (
                    events.map((event, index) => (
                      <div className="sv-event mono" key={index}>
                        <span className="sv-muted">{event.time}</span>
                        <span>{event.kind}</span>
                        <span className="sv-muted sv-event-detail">{event.detail}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <p className="sv-muted small">Media stays on your persistent disk when the studio is terminated.</p>
            </div>
          </motion.aside>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {dialog === "render" ? (
          <Modal
            title="Render final cut"
            onClose={() => setDialog(null)}
            description={
              <>
                Render {scenes.length} scene{scenes.length === 1 ? "" : "s"} in their current order ({totalDuration}s).
                {scenes.some((row) => !sceneVisualState(row, takes[row.id] ?? [], busy).keeper) ? (
                  <p className="sv-text-amber sv-modal-note">
                    {scenes.filter((row) => !sceneVisualState(row, takes[row.id] ?? [], busy).keeper).length} scene(s) have
                    no keeper take yet.
                  </p>
                ) : null}
              </>
            }
          >
            <div className="sv-modal-actions">
              <button type="button" className="sv-btn" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="sv-btn sv-btn-primary"
                disabled={busy === "render" || scenes.length === 0}
                onClick={() => void renderCut()}
              >
                {busy === "render" ? "Rendering…" : "Render cut"}
              </button>
            </div>
          </Modal>
        ) : null}
        {dialog === "restore" ? (
          <Modal
            title="Restore checkpoint?"
            onClose={() => setDialog(null)}
            description="This forks the studio back to the latest checkpoint and restores the project's scenes and prompts. Your media disk is restored to that point."
          >
            <div className="sv-modal-actions">
              <button type="button" className="sv-btn" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button type="button" className="sv-btn sv-btn-primary" onClick={() => void studioAction("restore")}>
                Restore
              </button>
            </div>
          </Modal>
        ) : null}
        {dialog === "terminate" ? (
          <Modal
            title="Terminate studio?"
            onClose={() => setDialog(null)}
            description="This stops the private studio. Your media disk is kept for the next boot."
          >
            <div className="sv-modal-actions">
              <button type="button" className="sv-btn" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button type="button" className="sv-btn sv-btn-danger" onClick={() => void studioAction("terminate")}>
                Terminate
              </button>
            </div>
          </Modal>
        ) : null}
        {dialog === "share" ? (
          <Modal
            title={share ? "Share project" : "Publish to community"}
            onClose={() => setDialog(null)}
            description={
              share
                ? "Update the snapshot or copy the link. Remixing copies the plan, elements, references and keeper takes into another studio."
                : "Publishing copies the current plan, elements, references and keeper takes into a project-scoped media snapshot. No keys or chats are included."
            }
          >
            <div className="sv-share-form">
              <label>
                <span className="sv-label">Title</span>
                <input value={shareTitle} onChange={(event) => setShareTitle(event.target.value)} maxLength={120} />
              </label>
              <label>
                <span className="sv-label">Description</span>
                <textarea
                  value={shareDescription}
                  onChange={(event) => setShareDescription(event.target.value)}
                  rows={3}
                  maxLength={400}
                  placeholder="What is this project about?"
                />
              </label>
              <label>
                <span className="sv-label">Visibility</span>
                <select
                  value={shareVisibility}
                  onChange={(event) => setShareVisibility(event.target.value as "public" | "unlisted")}
                >
                  <option value="public">Public — shown in the community gallery</option>
                  <option value="unlisted">Unlisted — anyone with the link can remix</option>
                </select>
              </label>
              {share ? (
                <div className="sv-share-link">
                  <input readOnly value={`${window.location.origin}${share.url}`} onFocus={(event) => event.currentTarget.select()} />
                  <button type="button" className="sv-btn" onClick={() => void copyShareLink()}>
                    <Copy size={13} /> Copy
                  </button>
                </div>
              ) : null}
              {share ? (
                <p className="sv-muted small">
                  {share.forkCount} remix{share.forkCount === 1 ? "" : "es"} · snapshot v{share.snapshotVersion} · embedded in
                  community gallery
                </p>
              ) : null}
              {shareError ? <p className="sv-error">{shareError}</p> : null}
              <div className="sv-modal-actions">
                {share ? (
                  <button type="button" className="sv-btn sv-btn-danger" disabled={shareBusy} onClick={() => void unshare()}>
                    Unshare
                  </button>
                ) : null}
                <span className="sv-spacer" />
                <button type="button" className="sv-btn" onClick={() => setDialog(null)}>
                  Close
                </button>
                <button
                  type="button"
                  className="sv-btn sv-btn-primary"
                  disabled={shareBusy || !shareTitle.trim()}
                  onClick={() => void publishShare()}
                >
                  {shareBusy ? "Publishing…" : share ? "Update share" : "Publish share"}
                </button>
              </div>
            </div>
          </Modal>
        ) : null}
        {dialog === "final" && finalCut ? (
          <Modal title="Final cut" onClose={() => setDialog(null)}>
            <video className="sv-final-video" src={finalCut.url} controls playsInline />
            {finalCut.check ? <pre className="sv-final-check mono">{finalCut.check}</pre> : null}
            <div className="sv-modal-actions">
              <a className="sv-btn" href={finalCut.url} download>
                <Download size={13} /> Download
              </a>
              <button type="button" className="sv-btn sv-btn-primary" onClick={() => setDialog(null)}>
                Close
              </button>
            </div>
          </Modal>
        ) : null}
        {dialog === "take" && scene ? (
          <Modal
            title="Generate take"
            description={`Generate one video take for scene ${sceneIndex + 1}. You can add more takes later and keep the best.`}
            onClose={() => setDialog(null)}
          >
            <div className="sv-variant-confirm">
              <div>
                <span>Scene</span>
                <strong>{scene.title || `Scene ${sceneIndex + 1}`}</strong>
              </div>
              <div>
                <span>Take</span>
                <strong>1 take · {scene.duration}s</strong>
              </div>
            </div>

            <div className="sv-ref-label mono">Video model</div>
            <div className="sv-ref-models" role="listbox" aria-label="Video model">
              {VIDEO_MODELS.map((model) => {
                const selected = model.id === takeModel;
                return (
                  <button
                    key={model.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    disabled={!model.enabled || busy === `take-${scene.id}`}
                    className={`sv-ref-model ${selected ? "on" : ""}`}
                    onClick={() => {
                      if (model.enabled) setTakeModel(model.id);
                    }}
                  >
                    <span className="sv-ref-model-main">
                      <strong>{model.name}</strong>
                      {!model.enabled ? <span className="sv-ref-model-tag">Soon</span> : null}
                    </span>
                    <span className="sv-ref-model-side">
                      <span className="mono">${model.pricePerSecond.toFixed(2)}/s</span>
                      {model.enabled ? selected ? <Check size={12} /> : null : <Lock size={11} />}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="sv-variant-confirm sv-take-cost">
              <div>
                <span>Rate</span>
                <strong>${selectedVideoModel.pricePerSecond.toFixed(2)}/s</strong>
              </div>
              <div>
                <span>Est. cost</span>
                <strong>${(takeCostCents / 100).toFixed(2)}</strong>
              </div>
              <div>
                <span>Balance</span>
                <strong>${(user.creditCents / 100).toFixed(2)} → ${takeBalanceAfter.toFixed(2)}</strong>
              </div>
            </div>

            <p className="sv-variant-confirm-note">
              One take is generated per confirmation, so you only pay for what you generate. Keep or retake it after reviewing.
            </p>
            {scene.promptStatus !== "approved" ? (
              <p className="sv-error">Approve the prompt before generating a take.</p>
            ) : takeInsufficient ? (
              <p className="sv-error">Not enough credits for this take.</p>
            ) : null}
            <div className="sv-modal-actions">
              <button
                type="button"
                className="sv-btn"
                onClick={() => setDialog(null)}
                disabled={busy === `take-${scene.id}`}
              >
                Cancel
              </button>
              <button
                type="button"
                className="sv-btn sv-btn-primary"
                disabled={busy === `take-${scene.id}` || takeInsufficient || scene.promptStatus !== "approved"}
                onClick={() => void confirmTake()}
              >
                {busy === `take-${scene.id}` ? (
                  <Loader2 size={13} className="sv-spin" />
                ) : (
                  <Sparkles size={13} />
                )}
                {busy === `take-${scene.id}` ? "Generating…" : `Generate take · $${(takeCostCents / 100).toFixed(2)}`}
              </button>
            </div>
          </Modal>
        ) : null}        {dialog === "rename" ? (
          <Modal title="Rename project" description="This name shows on your projects list and studio top bar." onClose={() => setDialog(null)}>
            <form
              className="sv-rename-form"
              onSubmit={(event) => {
                event.preventDefault();
                void saveRename();
              }}
            >
              <label>
                <span className="sv-label">Project name</span>
                <input
                  autoFocus
                  value={renameValue}
                  maxLength={80}
                  onChange={(event) => {
                    setRenameValue(event.target.value);
                    setRenameError("");
                  }}
                />
              </label>
              {renameError ? <p className="sv-error">{renameError}</p> : null}
              <div className="sv-modal-actions">
                <button type="button" className="sv-btn" onClick={() => setDialog(null)} disabled={busy === "rename"}>
                  Cancel
                </button>
                <button type="submit" className="sv-btn sv-btn-primary" disabled={busy === "rename" || !renameValue.trim()}>
                  {busy === "rename" ? <Loader2 size={13} className="sv-spin" /> : null}
                  {busy === "rename" ? "Saving…" : "Save name"}
                </button>
              </div>
            </form>
          </Modal>
        ) : null}
        {dialog === "template" ? (
          <Modal
            title="Change template"
            description="Swap the template skill pack on your studio. Your scenes, cast, references and takes stay as they are."
            onClose={() => setDialog(null)}
          >
            <div className="sv-template-list" role="listbox" aria-label="Template">
              {templatesLoading ? (
                <p className="sv-muted sv-small"><Loader2 size={13} className="sv-spin" /> Loading templates…</p>
              ) : templates.length === 0 ? (
                <p className="sv-muted sv-small">No templates available.</p>
              ) : (
                templates.map((template) => {
                  const selected = templateDraft === template.id;
                  return (
                    <button
                      key={template.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`sv-template-option ${selected ? "on" : ""}`}
                      onClick={() => {
                        setTemplateDraft(template.id);
                        setTemplateError("");
                      }}
                    >
                      <span className="sv-template-option-main">
                        <strong>
                          {template.name}
                          {template.id === project.templateId ? <em className="sv-template-current">current</em> : null}
                        </strong>
                        <span>{template.description}</span>
                        <span className="sv-template-meta mono">
                          {template.defaults.duration}s · {template.defaults.aspectRatio} · {template.skills.length} skills
                        </span>
                      </span>
                      <span className="sv-template-check">{selected ? <Check size={14} /> : null}</span>
                    </button>
                  );
                })
              )}
            </div>
            {templateError ? <p className="sv-error">{templateError}</p> : null}
            <p className="sv-template-note">
              Switching uses Virtax copy-on-write skill disks — no restart, media disk untouched. Project settings and content stay as-is.
            </p>
            <div className="sv-modal-actions">
              <button type="button" className="sv-btn" onClick={() => setDialog(null)} disabled={busy === "template"}>
                Cancel
              </button>
              <button
                type="button"
                className="sv-btn sv-btn-primary"
                disabled={busy === "template" || !templateDraft || templateDraft === project.templateId}
                onClick={() => void applyTemplate()}
              >
                {busy === "template" ? <Loader2 size={13} className="sv-spin" /> : null}
                {busy === "template" ? "Switching…" : "Switch template"}
              </button>
            </div>
          </Modal>
        ) : null}
      </AnimatePresence>

      {deleteOpen ? (
        <DeleteProjectModal
          project={{ id: project.id, name: project.name }}
          onClose={() => setDeleteOpen(false)}
          onDeleted={() => navigate("/", { replace: true })}
        />
      ) : null}

      <AnimatePresence>
        {toast ? (
          <motion.div
            className="sv-toast"
            role="status"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
          >
            {toast}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
