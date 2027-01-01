import { useEffect, useState } from "react";
import { Compass, Eye, GitFork, Loader2, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api, type CommunityShareCard, type SessionUser, type Template } from "../api";
import DashboardShell from "./DashboardShell";
import { templateGradient } from "./visuals";

export default function CommunityPage({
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
            if (alive) setError(cause instanceof Error ? cause.message : String(cause));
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
    <DashboardShell active="community" title="Community" user={user} onLogout={onLogout} onSaveName={onSaveName}>
      <section className="dash-page-head">
        <div>
          <div className="dash-eyebrow">
            <span />
            Made by the community
          </div>
          <h1>Community</h1>
          <p>Watch shared films, then remix the plan into your own private studio.</p>
        </div>
      </section>

      <div className="dash-gallery-toolbar">
        <label className="dash-search dash-search-wide">
          <Search size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search shared projects"
          />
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

      {error ? <p className="dash-error">{error}</p> : null}

      {loading ? (
        <div className="dash-empty">
          <Loader2 size={22} className="dash-spin" />
          <p>Loading shared projects...</p>
        </div>
      ) : shares.length === 0 ? (
        <div className="dash-empty">
          <span className="dash-empty-art">
            <Compass size={30} />
          </span>
          <h3>No shared films yet</h3>
          <p>Open a project and press Share to publish the first one.</p>
        </div>
      ) : (
        <div className="dash-community-grid">
          {shares.map((share) => (
            <article className="dash-community-card" key={share.id}>
              <button
                type="button"
                className="dash-community-cover"
                onClick={() => navigate(`/share/${share.id}`)}
                style={{ background: share.coverUrl ? undefined : templateGradient(share.templateId, share.id) }}
              >
                {share.coverUrl ? <img src={share.coverUrl} alt={share.title} loading="lazy" /> : <span className="dash-community-glyph" aria-hidden="true">{share.title.charAt(0)}</span>}
                <span className="dash-community-template">{share.templateId ?? "project"}</span>
              </button>
              <div className="dash-community-body">
                <div className="dash-community-title">
                  <strong>{share.title}</strong>
                  <span className="dash-mono">@{share.creator}</span>
                </div>
                <p>
                  {share.sceneCount} scenes <i /> {share.duration}s <i /> {share.forkCount} remix
                  {share.forkCount === 1 ? "" : "es"}
                </p>
                <div className="dash-community-actions">
                  <button
                    type="button"
                    className="dash-btn"
                    onClick={() => navigate(`/share/${share.id}`)}
                  >
                    <Eye size={13} />
                    View plan
                  </button>
                  <button
                    type="button"
                    className="dash-btn dash-btn-primary"
                    disabled={Boolean(remixingId)}
                    onClick={() => void remix(share)}
                  >
                    {remixingId === share.id ? (
                      <Loader2 size={13} className="dash-spin" />
                    ) : (
                      <GitFork size={13} />
                    )}
                    {remixingId === share.id ? "Remixing..." : "Remix"}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}
