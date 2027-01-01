import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type CommunityShareCard } from "../api";
import { COMMUNITY_FRAMES } from "./data";
import SectionHeading from "./SectionHeading";

export default function Community() {
  const [shares, setShares] = useState<CommunityShareCard[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .community({ limit: 6 })
      .then(setShares)
      .catch(() => setFailed(true));
  }, []);

  return (
    <section id="community" className="landing-section">
      <SectionHeading
        label="06 / Community"
        title="Made in SceneLab."
        lede="From the community. Remix a shared project and make it yours."
      />
      {shares.length === 0 ? (
        <p className="section-lede community-empty">
          {failed ? "Community projects are unavailable right now." : "No shared projects yet. Share one from your studio and it will show up here."}
        </p>
      ) : (
        <div className="community-grid">
          {shares.map((share, index) => (
            <figure className="community-item" key={share.id}>
              <Link
                to={`/share/${share.id}`}
                className="community-frame community-link"
                style={{
                  aspectRatio: "4 / 3",
                  background: share.coverUrl ? undefined : COMMUNITY_FRAMES[index % COMMUNITY_FRAMES.length].gradient,
                }}
              >
                {share.coverUrl ? (
                  <img src={share.coverUrl} alt={share.title} loading="lazy" />
                ) : (
                  <div className="shine" />
                )}
              </Link>
              <figcaption>
                <span className="mono community-handle">@{share.creator}</span>
                <Link to={`/share/${share.id}`} className="mono accent-link">
                  Remix this
                </Link>
              </figcaption>
              <div className="community-meta">
                <strong>{share.title}</strong>
                <span className="muted">
                  {share.templateId ?? "project"} · {share.sceneCount} scenes · {share.duration}s · {share.forkCount} remixes
                </span>
              </div>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
