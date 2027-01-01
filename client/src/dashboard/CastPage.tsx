import { useEffect, useState, type FormEvent } from "react";
import { Loader2, MapPin, Package, Pencil, Plus, Search, Sparkles, Trash2, User, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { api, assetUrl, type Element, type Project, type SessionUser } from "../api";
import DashboardShell from "./DashboardShell";
import { elementGradient } from "./visuals";

function elementRefUrl(element: Element, ref: string): string {
  return /^https?:\/\//.test(ref) ? ref : assetUrl(element.projectId, ref);
}

function TypeIcon({ type }: { type: Element["type"] }) {
  if (type === "character") return <User size={14} />;
  if (type === "location") return <MapPin size={14} />;
  return <Package size={14} />;
}

export default function CastPage({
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
      .catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setLoading(false));
  }, [userId]);

  const projectName = (id: string) => projects.find((project) => project.id === id)?.name ?? "project";

  const countOf = (type: Element["type"]) => elements.filter((element) => element.type === type).length;
  const usedIn = (element: Element) =>
    new Set(
      elements
        .filter((row) => row.name.trim().toLowerCase() === element.name.trim().toLowerCase())
        .map((row) => row.projectId),
    ).size;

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
      setError(cause instanceof Error ? cause.message : String(cause));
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
      setError(cause instanceof Error ? cause.message : String(cause));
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
    <DashboardShell active="elements" title="Cast & locations" user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <section className="dash-page-head">
        <div>
          <div className="dash-eyebrow">
            <span />
            Your reusable cast
          </div>
          <h1>Cast &amp; locations</h1>
          <p>Keep the same faces, places and props across every film.</p>
        </div>
        <button type="button" className="dash-btn dash-btn-primary" onClick={() => setModal("new")}>
          <Plus size={14} />
          New character
        </button>
      </section>

      {error ? <p className="dash-error">{error}</p> : null}

      <div className="dash-toolbar dash-toolbar-spread">
        <div className="dash-tabs" role="tablist" aria-label="Filter cast">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={filter === tab.key}
              className={filter === tab.key ? "on" : ""}
              onClick={() => setFilter(tab.key)}
            >
              {tab.label}
              <span>{tab.count}</span>
            </button>
          ))}
        </div>
        <label className="dash-search dash-search-wide">
          <Search size={15} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search cast, locations and props"
          />
        </label>
      </div>

      {loading ? (
        <div className="dash-empty">
          <Loader2 size={22} className="dash-spin" />
          <p>Loading your cast...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="dash-empty">
          <span className="dash-empty-art">
            <Users size={30} />
          </span>
          <h3>{elements.length === 0 ? "Your cast starts here" : "No matches"}</h3>
          <p>
            {elements.length === 0
              ? "Add characters, locations and props from a project and they will appear here for reuse."
              : "Try a different search or category."}
          </p>
          {elements.length === 0 ? (
            <Link to="/" className="dash-btn">
              Go to projects
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="dash-cast-grid">
          {filtered.map((element) => {
            const cover = element.refs[0];
            const refBusy = busy === `ref-${element.id}`;
            const delBusy = busy === `del-${element.id}`;
            return (
              <article className="dash-cast-card" key={element.id}>
                <div className="dash-cast-cover" style={{ background: cover ? undefined : elementGradient(element.type, element.name) }}>
                  {cover ? (
                    <img src={elementRefUrl(element, cover)} alt={element.name} />
                  ) : (
                    <TypeIcon type={element.type} />
                  )}
                  <span className="dash-cast-type">
                    <TypeIcon type={element.type} />
                    {element.type}
                  </span>
                </div>
                <div className="dash-cast-body">
                  <div className="dash-cast-title">
                    <strong>{element.name}</strong>
                    <code>{"{{"}{element.token}{"}}"}</code>
                  </div>
                  <p>{element.look || "No look description yet."}</p>
                  <span className="dash-cast-used">
                    Used in {usedIn(element)} project{usedIn(element) === 1 ? "" : "s"} · from {projectName(element.projectId)}
                  </span>
                  {element.refs.length > 1 ? (
                    <div className="dash-cast-refs">
                      {element.refs.slice(0, 4).map((ref) => (
                        <img key={ref} src={elementRefUrl(element, ref)} alt="" />
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="dash-cast-actions">
                  <button
                    type="button"
                    className="dash-btn dash-btn-small"
                    disabled={refBusy}
                    onClick={() => void generateRef(element)}
                  >
                    {refBusy ? <Loader2 size={13} className="dash-spin" /> : <Sparkles size={13} />}
                    {refBusy ? "Generating..." : element.refs.length ? "Regenerate ref" : "Generate ref"}
                  </button>
                  <button type="button" className="dash-btn dash-btn-small" onClick={() => setModal(element.id)}>
                    <Pencil size={13} />
                    Edit
                  </button>
                  {confirming === element.id ? (
                    <>
                      <button
                        type="button"
                        className="dash-btn dash-btn-small dash-btn-danger"
                        disabled={delBusy}
                        onClick={() => void remove(element)}
                      >
                        {delBusy ? "Deleting..." : "Confirm"}
                      </button>
                      <button type="button" className="dash-btn dash-btn-small" onClick={() => setConfirming(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="dash-iconbtn dash-btn-small"
                      aria-label={`Delete ${element.name}`}
                      onClick={() => setConfirming(element.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          <button type="button" className="dash-cast-new" onClick={() => setModal("new")}>
            <Plus size={20} />
            <span>New character</span>
          </button>
        </div>
      )}

      {modal ? (
        <ElementModal
          element={modal === "new" ? undefined : elements.find((row) => row.id === modal)}
          projects={projects}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            void load();
          }}
        />
      ) : null}
    </DashboardShell>
  );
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
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="dash-modal-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form className="dash-modal" onSubmit={submit}>
        <h2>{element ? "Edit element" : "New element"}</h2>
        <p>Characters, locations and props stay reusable across projects.</p>
        {!element ? (
          <label>
            Project
            <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label>
          Type
          <select value={type} onChange={(event) => setType(event.target.value as Element["type"])}>
            <option value="character">Character</option>
            <option value="location">Location</option>
            <option value="prop">Prop</option>
          </select>
        </label>
        <label>
          Name
          <input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="name" />
        </label>
        <label>
          Look
          <input value={look} onChange={(event) => setLook(event.target.value)} placeholder="look description" />
        </label>
        <label>
          Voice
          <input value={voice} onChange={(event) => setVoice(event.target.value)} placeholder="voice (optional)" />
        </label>
        {error ? <p className="dash-error">{error}</p> : null}
        <div className="dash-modal-actions">
          <button type="button" className="dash-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="dash-btn dash-btn-primary" disabled={busy || !name.trim() || (!element && !projectId)}>
            {busy ? "Saving..." : element ? "Save" : "Create"}
          </button>
        </div>
      </form>
    </div>
  );
}
