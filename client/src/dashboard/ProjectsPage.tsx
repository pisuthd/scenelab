import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clapperboard,
  Clock,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Mic,
  MoreHorizontal,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, assetUrl, type Project, type Template } from "../api";
import DeleteProjectModal from "./DeleteProjectModal";
import { projectGradient, projectTitle, sortTemplates, templateGradient, templateImage, updatedLabel } from "./visuals";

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

const DURATIONS = [15, 30, 60];
const ASPECTS = [
  { value: "9:16", label: "9:16" },
  { value: "1:1", label: "1:1" },
  { value: "16:9", label: "16:9" },
];
const EXAMPLES = [
  {
    label: "Two sisters and a secret letter",
    brief: "Two sisters find a secret letter during a storm and must decide whether to open it.",
    template: "micro-drama",
    duration: 15,
    aspect: "9:16",
  },
  {
    label: "A morning skincare ritual",
    brief: "Morning sunlight falls on a glass serum bottle with fresh leaves and water droplets.",
    template: "product-promo-video",
    duration: 15,
    aspect: "1:1",
  },
  {
    label: "A rainy city music video",
    brief: "A lonely performer sings on a neon-lit rooftop as rain washes over the city.",
    template: "happywan-kpop",
    duration: 60,
    aspect: "16:9",
  },
];

const STEPS = ["Creating project", "Preparing your private studio", "Loading template skills", "Planning scenes", "Opening studio"];
const BLANK_STEPS = ["Creating project", "Preparing your private studio", "Loading template skills", "Opening studio"];

interface ModelOption {
  id: string;
  name: string;
  badge?: string;
  price?: string;
  disabled?: boolean;
}

const MODELS: ModelOption[] = [
  { id: "muse-ember-1.1", name: "Muse Ember 1.1", badge: "Free Limited" },
  { id: "gemini-helium", name: "Gemini Helium", price: "$1.50/M", disabled: true },
  { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", price: "$2.00/M", disabled: true },
  { id: "claude-sonnet-5.6", name: "Claude Sonnet 5.6", price: "$2.00/M", disabled: true },
];

function ModelPicker() {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(MODELS[0].id);
  const wrapRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const current = MODELS.find((model) => model.id === selected) ?? MODELS[0];

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="dash-model-wrap" ref={wrapRef}>
      <button
        type="button"
        className="dash-model-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="dash-model-name">{current.name}</span>
        {current.badge ? <span className="dash-model-badge">{current.badge}</span> : null}
        <ChevronDown size={13} className={open ? "open" : ""} />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            className="dash-model-menu"
            role="listbox"
            aria-label="AI model"
            initial={reduceMotion ? false : { opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: 4, scale: 0.98 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: "easeOut" }}
          >
            {MODELS.map((model) => {
              const active = model.id === selected;
              return (
                <button
                  key={model.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  disabled={model.disabled}
                  className={`dash-model-option ${active ? "active" : ""}`}
                  onClick={() => {
                    if (model.disabled) return;
                    setSelected(model.id);
                    setOpen(false);
                  }}
                >
                  <span className="dash-model-option-main">
                    <strong>{model.name}</strong>
                    {model.badge ? <span className="dash-model-badge">{model.badge}</span> : null}
                  </span>
                  <span className="dash-model-option-side">
                    {model.price ? <span className="dash-model-price">{model.price}</span> : null}
                    {model.disabled ? <Lock size={11} /> : active ? <Check size={13} /> : null}
                  </span>
                </button>
              );
            })}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function projectNameFromBrief(brief: string): string {
  return projectTitle(brief);
}

function streamPlan(projectId: string, runId: string, onChunk?: (text: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const source = new EventSource(
      `/api/projects/${encodeURIComponent(projectId)}/stream/${encodeURIComponent(runId)}`,
    );
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      source.close();
      window.clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const timer = window.setTimeout(
      () => finish(new Error("Planning timed out. The project may still be processing; reopen it in a moment.")),
      180000,
    );
    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { kind: string; text?: string; error?: string };
        if (payload.kind === "chunk" && payload.text) onChunk?.(payload.text);
        if (payload.kind === "done") finish();
        if (payload.kind === "error") finish(new Error(payload.error || "Planning failed. The project was saved."));
      } catch {
        // Ignore malformed frames and keep listening.
      }
    };
    source.onerror = () => finish(new Error("Planning stream closed before finishing. The project was saved."));
  });
}

function projectCoverSources(project: Project): string[] {
  const sources: string[] = [];
  const ref = project.coverRef?.trim();
  if (ref) sources.push(/^https?:\/\//.test(ref) ? ref : assetUrl(project.id, ref));
  const template = templateImage(project.templateId);
  if (template) sources.push(template);
  return sources;
}

function ProjectCover({ project }: { project: Project }) {
  const sources = projectCoverSources(project);
  const [index, setIndex] = useState(0);
  const src = sources[index];
  return (
    <>
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setIndex((value) => value + 1)} />
      ) : (
        <span className="dash-cover-glyph" aria-hidden="true">
          {project.name.charAt(0).toUpperCase()}
        </span>
      )}
      <span className="dash-cover-grain" aria-hidden="true" />
    </>
  );
}

function TemplatePicker({
  templates,
  value,
  onChange,
}: {
  templates: Template[];
  value: string;
  onChange: (template: Template) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const current = templates.find((template) => template.id === value);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="dash-model-wrap dash-template-picker-wrap" ref={wrapRef}>
      <button
        type="button"
        className="dash-model-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((currentOpen) => !currentOpen)}
      >
        <span className="dash-model-name">{current?.name ?? "Choose template"}</span>
        <ChevronDown size={13} className={open ? "open" : ""} />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            className="dash-model-menu"
            role="listbox"
            aria-label="Template"
            initial={reduceMotion ? false : { opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: 4, scale: 0.98 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: "easeOut" }}
          >
            {templates.map((template) => {
              const active = template.id === value;
              return (
                <button
                  key={template.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`dash-model-option ${active ? "active" : ""}`}
                  onClick={() => {
                    onChange(template);
                    setOpen(false);
                  }}
                >
                  <span className="dash-model-option-main">
                    <strong>{template.name}</strong>
                  </span>
                  <span className="dash-model-option-side">
                    {active ? <Check size={13} /> : null}
                  </span>
                </button>
              );
            })}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export default function ProjectsPage({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [brief, setBrief] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [duration, setDuration] = useState(15);
  const [aspect, setAspect] = useState("9:16");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "draft" | "remix">("all");
  const [sort, setSort] = useState("recent");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [listening, setListening] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createStage, setCreateStage] = useState(0);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createdProjectId, setCreatedProjectId] = useState("");
  const [streamText, setStreamText] = useState("");
  const briefRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const appliedQuery = useRef(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void Promise.all([api.templates(), api.projects(userId)])
      .then(([tpl, prj]) => {
        if (!alive) return;
        setTemplates(sortTemplates(tpl));
        setProjects(prj);
      })
      .catch((cause) => {
        if (alive) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  useEffect(() => {
    if (appliedQuery.current || templates.length === 0) return;
    appliedQuery.current = true;
    const wanted = searchParams.get("template");
    if (wanted && templates.some((template) => template.id === wanted)) {
      setTemplateId(wanted);
      const template = templates.find((row) => row.id === wanted);
      if (template) {
        setDuration(template.defaults.duration);
        setAspect(template.defaults.aspectRatio);
        if (template.starterBrief) setBrief(template.starterBrief);
      }
    } else if (!templateId) {
      const first = templates[0];
      if (first) {
        setTemplateId(first.id);
        setDuration(first.defaults.duration);
        setAspect(first.defaults.aspectRatio);
      }
    }
  }, [templates, searchParams, templateId]);

  useEffect(() => {
    if (!menuId) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const shell = target?.closest(".dash-project-shell");
      if (!shell || shell.getAttribute("data-project-menu") !== menuId) setMenuId(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuId(null);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuId]);

  useEffect(() => {
    if (searchParams.get("create") !== "1" || templateId === "blank-film") return;
    window.setTimeout(() => {
      briefRef.current?.focus();
      briefRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  }, [searchParams, templateId]);

  const selectedTemplate = templates.find((template) => template.id === templateId);
  const templateName = (id?: string) => templates.find((template) => template.id === id)?.name ?? id ?? "blank";
  const durationOptions = DURATIONS.includes(duration) ? DURATIONS : [...DURATIONS, duration].sort((a, b) => a - b);
  const isBlankTemplate = templateId === "blank-film";

  const chooseTemplate = (template: Template) => {
    setTemplateId(template.id);
    setDuration(template.defaults.duration);
    setAspect(template.defaults.aspectRatio);
    if (template.starterBrief) setBrief(template.starterBrief);
    briefRef.current?.focus();
  };

  const applyExample = (example: (typeof EXAMPLES)[number]) => {
    setBrief(example.brief);
    setDuration(example.duration);
    setAspect(example.aspect);
    const match = templates.find((template) => template.id === example.template);
    if (match) setTemplateId(match.id);
    briefRef.current?.focus();
  };

  const toggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const scope = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Recognition = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
    if (!Recognition) {
      setError("Voice input is not supported in this browser.");
      return;
    }
    const recognition = new Recognition();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      if (transcript) setBrief((current) => (current ? `${current} ${transcript}` : transcript));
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
    setError("");
    setListening(true);
    recognition.start();
  };

  const runCreate = async (event?: FormEvent) => {
    event?.preventDefault();
    if ((!isBlankTemplate && !brief.trim()) || !templateId || createBusy) return;
    setCreateBusy(true);
    setCreateOpen(true);
    setCreateStage(0);
    setCreateError("");
    setCreatedProjectId("");
    setStreamText("");
    let projectId = "";
    try {
      const project = await api.createProject({
        userId,
        name: isBlankTemplate ? "Untitled film" : projectNameFromBrief(brief),
        logline: isBlankTemplate ? undefined : brief.trim(),
        templateId,
        aspectRatio: aspect,
      });
      projectId = project.id;
      setCreatedProjectId(projectId);
      setCreateStage(1);
      await api.bootSandbox(userId);
      setCreateStage(2);
      await api.sync(project.id);
      if (isBlankTemplate) {
        setCreateStage(3);
        navigate(`/projects/${project.id}`);
        return;
      }
      setCreateStage(3);
      const template = selectedTemplate?.name ? ` using the ${selectedTemplate.name} template` : "";
      const prompt = `${brief.trim()}\n\nPlan the whole film as a ${duration}-second ${aspect.replace(":", "x")} film${template}.`;
      const { runId } = await api.chat(project.id, prompt);
      await streamPlan(project.id, runId, (text) => {
        setStreamText((current) => (current + text).slice(-600));
      });
      setCreateStage(4);
      navigate(`/projects/${project.id}`);
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setCreateBusy(false);
    }
  };

  const filtered = projects
    .filter((project) => {
      const isRemix = Boolean(project.remixOf);
      if (status === "draft" && isRemix) return false;
      if (status === "remix" && !isRemix) return false;
      const value = query.trim().toLowerCase();
      if (!value) return true;
      return `${project.name} ${project.templateId ?? ""} ${project.logline ?? ""}`.toLowerCase().includes(value);
    })
    .sort((a, b) => {
      if (sort === "oldest") return a.updatedAt.localeCompare(b.updatedAt);
      if (sort === "name") return a.name.localeCompare(b.name);
      return b.updatedAt.localeCompare(a.updatedAt);
    });

  return (
    <>
      <section className="dash-hero">
        <h1>What do you want to make?</h1>
        <p className="dash-hero-sub">Describe your idea. Your director will turn it into scenes, characters and shots.</p>

        <form className={`dash-composer ${createBusy ? "busy" : ""}`} onSubmit={runCreate}>
          <div className="dash-composer-input">
            <label htmlFor="brief" className="dash-sr-only">
              Describe your film
            </label>
            <textarea
              id="brief"
              ref={briefRef}
              value={isBlankTemplate ? "" : brief}
              onChange={(event) => setBrief(event.target.value)}
              placeholder={
                isBlankTemplate
                  ? "Blank film — no prompt needed. Start from the studio."
                  : "micro-drama 15s: Two sisters, a secret letter, a storm"
              }
              rows={3}
              disabled={isBlankTemplate}
              required={!isBlankTemplate}
            />
            <button
              type="button"
              className={`dash-iconbtn ${listening ? "active" : ""}`}
              aria-label="Start voice input"
              aria-pressed={listening}
              onClick={toggleVoice}
              disabled={isBlankTemplate}
            >
              <Mic size={16} />
            </button>
          </div>
          {listening ? <p className="dash-listening">Listening... click the microphone to finish.</p> : null}

          <div className="dash-controls">
            <TemplatePicker templates={templates} value={templateId} onChange={chooseTemplate} />
            {!isBlankTemplate ? (
              <>
                <div className="dash-segment" role="group" aria-label="Duration">
                  {durationOptions.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={duration === value ? "on" : ""}
                      onClick={() => setDuration(value)}
                    >
                      {value}s
                    </button>
                  ))}
                </div>
                <div className="dash-segment" role="group" aria-label="Aspect ratio">
                  {ASPECTS.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={aspect === item.value ? "on" : ""}
                      onClick={() => setAspect(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <ModelPicker />
              </>
            ) : (
              <div className="dash-segment" role="group" aria-label="Aspect ratio">
                {ASPECTS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={aspect === item.value ? "on" : ""}
                    onClick={() => setAspect(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            <button
              type="submit"
              className="dash-btn dash-btn-primary dash-create"
              disabled={createBusy || !templateId || (!isBlankTemplate && !brief.trim())}
            >
              {createBusy ? (
                <Loader2 size={14} className="dash-spin" />
              ) : isBlankTemplate ? (
                <Plus size={14} />
              ) : (
                <Sparkles size={14} />
              )}
              {isBlankTemplate ? "Create blank project" : "Create & plan"}
              {!createBusy ? <ArrowRight size={14} /> : null}
            </button>
          </div>
        </form>

        {isBlankTemplate ? (
          <p className="dash-blank-hint">
            Blank film starts with an empty story and the Blank Film skills loaded — you direct it from the studio.
          </p>
        ) : (
          <div className="dash-examples">
            <span className="dash-example-label">Try:</span>
            {EXAMPLES.map((example) => (
              <button key={example.label} type="button" className="dash-example" onClick={() => applyExample(example)}>
                {example.label}
              </button>
            ))}
          </div>
        )}
      </section>

      {error ? <p className="dash-error">{error}</p> : null}

      <section className="dash-section">
        <div className="dash-section-head">
          <div>
            <h2>Start with a template</h2>
            <p>Each template brings its own directing skills.</p>
          </div>
          <Link to="/templates" className="dash-link">
            Browse all <ArrowRight size={13} />
          </Link>
        </div>
        <div className="dash-template-rail">
          {templates.slice(0, 5).map((template) => {
            const image = templateImage(template.id);
            return (
            <button
              key={template.id}
              type="button"
              className={`dash-template-mini ${template.id === templateId ? "selected" : ""}`}
              onClick={() => chooseTemplate(template)}
            >
              <span className="dash-template-mini-art" style={{ background: templateGradient(template.id) }}>
                {image ? (
                  <img src={image} alt="" loading="lazy" decoding="async" />
                ) : (
                  <i aria-hidden="true">{template.name.charAt(0)}</i>
                )}
              </span>
              <span className="dash-template-mini-body">
                <strong>{template.name}</strong>
                <span>{template.description}</span>
              </span>
            </button>
            );
          })}
        </div>
      </section>

      <section className="dash-section">
        <div className="dash-section-head">
          <div>
            <h2>
              Recent projects <span className="dash-count">{projects.length}</span>
            </h2>
            <p>Pick up where you left off.</p>
          </div>
          <div className="dash-project-tools">
            <label className="dash-search">
              <Search size={15} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search projects" />
            </label>
            <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort projects">
              <option value="recent">Last edited</option>
              <option value="oldest">Oldest edited</option>
              <option value="name">Name A-Z</option>
            </select>
            <div className="dash-segment dash-view-toggle" role="group" aria-label="Project view">
              <button
                type="button"
                className={view === "grid" ? "on" : ""}
                aria-label="Grid view"
                onClick={() => setView("grid")}
              >
                <LayoutGrid size={14} />
              </button>
              <button
                type="button"
                className={view === "list" ? "on" : ""}
                aria-label="List view"
                onClick={() => setView("list")}
              >
                <List size={14} />
              </button>
            </div>
          </div>
        </div>

        <div className="dash-toolbar">
          <div className="dash-tabs" role="tablist" aria-label="Filter projects">
            {[
              { key: "all", label: "All" },
              { key: "draft", label: "Drafts" },
              { key: "remix", label: "Remixes" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={status === tab.key}
                className={status === tab.key ? "on" : ""}
                onClick={() => setStatus(tab.key as typeof status)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="dash-empty">
            <Loader2 size={22} className="dash-spin" />
            <p>Loading your projects...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="dash-empty">
            <span className="dash-empty-art">
              <Clapperboard size={30} />
            </span>
            <h3>{projects.length === 0 ? "Your first film starts with an idea" : "No projects match this view"}</h3>
            <p>
              {projects.length === 0
                ? "Write a brief above or try one of the examples. SceneLab will plan your scenes and create your characters."
                : "Try a different search, filter, or create a new project."}
            </p>
            {projects.length === 0 ? (
              <button type="button" className="dash-btn dash-btn-primary" onClick={() => briefRef.current?.focus()}>
                Start from an example
              </button>
            ) : null}
          </div>
        ) : (
          <div className={`dash-projects dash-projects-${view}`}>
            {filtered.map((project) => (
              <div className="dash-project-shell" key={project.id} data-project-menu={project.id}>
                <Link to={`/projects/${project.id}`} className="dash-project">
                  <span className="dash-project-cover" style={{ background: projectGradient(project.templateId, project.id) }}>
                    <ProjectCover project={project} />
                    <span className="dash-project-template">{templateName(project.templateId)}</span>
                    <span className="dash-project-status">{project.remixOf ? "Remix" : "Draft"}</span>
                  </span>
                  <span className="dash-project-body">
                    <strong>{project.name}</strong>
                    <span className="dash-project-meta">
                      {project.aspectRatio} <i /> {updatedLabel(project.updatedAt)}
                    </span>
                    {project.remixOf ? (
                      <span className="dash-project-remix">
                        Remix of {project.remixOf.title} by @{project.remixOf.creator}
                      </span>
                    ) : null}
                  </span>
                </Link>
                <button
                  type="button"
                  className="dash-project-menu-btn"
                  aria-label={`Actions for ${project.name}`}
                  aria-expanded={menuId === project.id}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setMenuId((current) => (current === project.id ? null : project.id));
                  }}
                >
                  <MoreHorizontal size={15} />
                </button>
                {menuId === project.id ? (
                  <div className="dash-project-menu" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setMenuId(null);
                        setDeleteTarget(project);
                      }}
                    >
                      <Trash2 size={12} /> Delete project
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
            <Link to="/?create=1" className="dash-project dash-project-new">
              <span className="dash-project-cover dash-project-cover-new">
                <Plus size={24} />
              </span>
              <span className="dash-project-body">
                <strong>New project</strong>
                <span className="dash-project-meta">Start from a template</span>
              </span>
            </Link>
          </div>
        )}
      </section>

      {createOpen ? (
        <div
          className="dash-transition"
          role="dialog"
          aria-modal="true"
          aria-label={isBlankTemplate ? "Creating your blank project" : "Creating your film"}
        >
          <div className="dash-transition-card">
            <div className="dash-eyebrow">
              <span />
              Opening your studio
            </div>
            <h2>
              {createError
                ? "Your project was created"
                : isBlankTemplate
                  ? "Creating your blank project"
                  : "Creating your film"}
            </h2>
            {createError ? (
              <>
                <p className="dash-error">{createError}</p>
                <p className="dash-transition-note">
                  {isBlankTemplate
                    ? "The project is safe. You can open it from the studio."
                    : "The project is safe. You can open it and retry planning from the studio chat."}
                </p>
              </>
            ) : (
              <div className="dash-steps" aria-live="polite">
                {(isBlankTemplate ? BLANK_STEPS : STEPS).map((label, index) => (
                  <div
                    key={label}
                    className={`dash-step ${index < createStage ? "done" : ""} ${index === createStage ? "active" : ""}`}
                  >
                    <span className="dash-step-mark">
                      {index < createStage ? (
                        "✓"
                      ) : index === createStage ? (
                        <Loader2 size={14} className="dash-spin" />
                      ) : (
                        ""
                      )}
                    </span>
                    {label}
                  </div>
                ))}
              </div>
            )}
            {!createError && streamText ? <p className="dash-stream">{streamText}</p> : null}
            <div className="dash-transition-foot">
              <span className="dash-mono">
                {createBusy ? (isBlankTemplate ? "Setting up your studio" : "Planning can take a moment") : "Ready"}
              </span>
              {createError ? (
                <div className="dash-transition-actions">
                  <button
                    type="button"
                    className="dash-btn"
                    onClick={() => {
                      setCreateOpen(false);
                      setCreateError("");
                    }}
                  >
                    Back to projects
                  </button>
                  {createdProjectId ? (
                    <Link to={`/projects/${createdProjectId}`} className="dash-btn dash-btn-primary">
                      Open studio
                    </Link>
                  ) : null}
                </div>
              ) : (
                <span className="dash-transition-hint">Keep this tab open</span>
              )}
            </div>
          </div>
        </div>
      ) : null}
      {deleteTarget ? (
        <DeleteProjectModal
          project={{ id: deleteTarget.id, name: deleteTarget.name }}
          onClose={() => setDeleteTarget(null)}
          onDeleted={() => setProjects((rows) => rows.filter((row) => row.id !== deleteTarget.id))}
        />
      ) : null}
    </>
  );
}
