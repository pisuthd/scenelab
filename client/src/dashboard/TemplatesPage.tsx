import { useEffect, useState } from "react";
import { ArrowRight, Layers, Loader2, Search, Sparkles } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api, type SessionUser, type Template } from "../api";
import DashboardShell from "./DashboardShell";
import { sortTemplates, templateGradient } from "./visuals";

export default function TemplatesPage({
  user,
  onLogout,
  onSaveName,
}: {
  user: SessionUser;
  onLogout: () => void;
  onSaveName: (name: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    void api
      .templates()
      .then((rows) => {
        if (alive) setTemplates(sortTemplates(rows));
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
  }, []);

  const value = query.trim().toLowerCase();
  const filtered = templates.filter((template) =>
    [template.name, template.description, ...template.skills].join(" ").toLowerCase().includes(value),
  );

  return (
    <DashboardShell active="templates" title="Templates" user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <section className="dash-page-head">
        <div>
          <div className="dash-eyebrow">
            <span />
            Start with a structure
          </div>
          <h1>Templates</h1>
          <p>Each template brings its own directing skills. Pick one, then describe your film.</p>
        </div>
        <label className="dash-search dash-search-wide">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search templates" />
        </label>
      </section>

      {error ? <p className="dash-error">{error}</p> : null}

      {loading ? (
        <div className="dash-empty">
          <Loader2 size={22} className="dash-spin" />
          <p>Loading templates...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="dash-empty">
          <span className="dash-empty-art">
            <Layers size={30} />
          </span>
          <h3>No templates found</h3>
          <p>Try a different search, or start with a blank film.</p>
        </div>
      ) : (
        <div className="dash-template-grid">
          {filtered.map((template, index) => (
            <article className="dash-template-card" key={template.id}>
              <div className="dash-template-cover" style={{ background: templateGradient(template.id, `${template.id}-${index}`) }}>
                <span className="dash-template-glyph" aria-hidden="true">
                  {template.name.charAt(0)}
                </span>
                <span className="dash-template-index mono">{String(index + 1).padStart(2, "0")}</span>
                <span className="dash-template-badge">
                  <Sparkles size={12} />
                  {template.defaults.duration}s
                </span>
              </div>
              <div className="dash-template-body">
                <h2>{template.name}</h2>
                <p>{template.description}</p>
                <div className="dash-template-meta">
                  <span>{template.defaults.aspectRatio}</span>
                  <span>{template.defaults.resolution}</span>
                  <span>{template.skills.length} skills</span>
                </div>
                <div className="dash-chips">
                  {template.skills.slice(0, 4).map((skill) => (
                    <span className="dash-chip" key={skill}>
                      {skill}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  className="dash-btn dash-btn-primary dash-template-use"
                  onClick={() => navigate(`/?template=${encodeURIComponent(template.id)}&create=1`)}
                >
                  Use this template
                  <ArrowRight size={14} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}
