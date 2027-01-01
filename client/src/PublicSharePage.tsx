import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, GitFork, Loader2, MapPin, Package, Sparkles, User } from "lucide-react";
import { api, type CommunityShareDetail, type SessionUser } from "./api";
import Logo from "./Logo";

function gradientFor(seed: string): string {
  const palette = [
    "linear-gradient(135deg,#fb7185,#f97316 56%,#7c2d12)",
    "linear-gradient(135deg,#f472b6,#db2777 54%,#831843)",
    "linear-gradient(135deg,#fbbf24,#f97316 55%,#9a3412)",
    "linear-gradient(135deg,#fda4af,#e11d48 54%,#4c0519)",
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return palette[hash % palette.length];
}

export default function PublicSharePage({
  shareId,
  user,
}: {
  shareId: string;
  user: SessionUser | null;
}) {
  const navigate = useNavigate();
  const [share, setShare] = useState<CommunityShareDetail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [remixing, setRemixing] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError("");
    api
      .communityShare(shareId)
      .then(setShare)
      .catch((cause) => setError(String(cause)))
      .finally(() => setLoading(false));
  }, [shareId]);

  const remix = async () => {
    if (remixing) return;
    if (!user) {
      localStorage.setItem("scenelab_pending_remix", shareId);
      navigate(`/?remix=${encodeURIComponent(shareId)}`);
      return;
    }
    setRemixing(true);
    setError("");
    try {
      const result = await api.remix(shareId);
      navigate(`/projects/${result.projectId}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setRemixing(false);
    }
  };

  return (
    <div className="share-page">
      <header className="share-topbar">
        <button type="button" className="share-back" onClick={() => navigate(user ? "/community" : "/")}>
          <ArrowLeft size={15} /> {user ? "Community" : "Home"}
        </button>
        <span className="share-brand">
          <Logo size={26} />
          SceneLab
        </span>
        <div className="share-top-actions">
          {user ? null : (
            <button
              type="button"
              className="share-btn"
              onClick={() => {
                localStorage.setItem("scenelab_pending_remix", shareId);
                navigate(`/?remix=${encodeURIComponent(shareId)}`);
              }}
            >
              Sign in
            </button>
          )}
          <button type="button" className="share-btn share-btn-primary" onClick={() => void remix()} disabled={!share || remixing}>
            {remixing ? <Loader2 size={14} className="sv-spin" /> : <GitFork size={14} />}
            {remixing ? "Remixing…" : "Remix this project"}
          </button>
        </div>
      </header>

      {loading ? (
        <div className="share-state">
          <Loader2 size={18} className="sv-spin" /> Loading share…
        </div>
      ) : error || !share ? (
        <div className="share-state share-state-error">
          <p>{error || "Share not found"}</p>
          <button type="button" className="share-btn" onClick={() => navigate("/")}>
            Back home
          </button>
        </div>
      ) : (
        <motion.main className="share-main" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <section className="share-hero">
            <div className="share-cover" style={share.coverUrl ? undefined : { background: gradientFor(share.id) }}>
              {share.coverUrl ? <img src={share.coverUrl} alt={share.title} /> : <Sparkles size={30} />}
            </div>
            <div className="share-hero-copy">
              <p className="share-eyebrow mono">
                {share.templateId ?? "project"} · {share.sceneCount} scene{share.sceneCount === 1 ? "" : "s"} · {share.duration}s
              </p>
              <h1>{share.title}</h1>
              <p className="share-creator">Shared by @{share.creator}</p>
              {share.description ? <p className="share-desc">{share.description}</p> : null}
              <div className="share-stats">
                <span className="mono">{share.aspectRatio}</span>
                <span className="mono">{share.resolution}</span>
                <span className="mono">{share.takes} takes inside</span>
                <span className="mono">
                  <GitFork size={11} /> {share.forkCount} remix{share.forkCount === 1 ? "" : "es"}
                </span>
              </div>
              <button type="button" className="share-btn share-btn-primary share-remix-big" onClick={() => void remix()} disabled={remixing}>
                {remixing ? <Loader2 size={15} className="sv-spin" /> : <GitFork size={15} />}
                {remixing ? "Copying project…" : user ? "Remix this project" : "Sign in to remix"}
              </button>
              {error ? <p className="share-inline-error">{error}</p> : null}
            </div>
          </section>

          <section className="share-section">
            <div className="share-section-head">
              <h2>Plan</h2>
              <span className="mono share-muted">{share.scenes.length} scenes · {share.duration}s total</span>
            </div>
            <div className="share-scene-list">
              {share.scenes.map((scene) => (
                <article className="share-scene" key={scene.index}>
                  <div className="share-scene-num mono">S{scene.index}</div>
                  <div className="share-scene-body">
                    <div className="share-scene-title">
                      <strong>{scene.title}</strong>
                      <span className="mono share-muted">{scene.duration}s · {scene.ratio}</span>
                    </div>
                    {scene.description ? <p>{scene.description}</p> : null}
                    {scene.cast.length > 0 ? (
                      <div className="share-cast">
                        {scene.cast.map((item) => (
                          <span className="share-chip mono" key={item.token}>
                            {item.name}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </article>
              ))}
              {share.scenes.length === 0 ? <p className="share-muted">No scenes in this snapshot.</p> : null}
            </div>
          </section>

          <section className="share-section">
            <div className="share-section-head">
              <h2>Elements</h2>
              <span className="mono share-muted">{share.elements.length} references</span>
            </div>
            <div className="share-element-grid">
              {share.elements.map((element) => {
                const Icon = element.type === "character" ? User : element.type === "location" ? MapPin : Package;
                return (
                  <div className="share-element" key={element.id}>
                    <div className="share-element-thumb" style={element.previewUrl ? undefined : { background: gradientFor(element.id) }}>
                      {element.previewUrl ? <img src={element.previewUrl} alt={element.name} /> : <Icon size={20} />}
                    </div>
                    <div>
                      <strong>{element.name}</strong>
                      <p className="share-muted">{element.look}</p>
                    </div>
                  </div>
                );
              })}
              {share.elements.length === 0 ? <p className="share-muted">No elements in this snapshot.</p> : null}
            </div>
          </section>
        </motion.main>
      )}
    </div>
  );
}
