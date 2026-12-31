import { COMMUNITY_GRADIENTS } from "./data";

export default function Community({ onStartCreating }: { onStartCreating: () => void }) {
  return (
    <section id="community" className="landing-section">
      <h2>Community Showcase</h2>
      <p className="section-lede">What people make with SceneLab — shared videos will appear here.</p>
      <div className="community-grid">
        {COMMUNITY_GRADIENTS.map((gradient, index) => (
          <div className={`community-frame${index === 0 ? " featured" : ""}`} key={index}>
            <div className="shine" />
            <span>▶</span>
          </div>
        ))}
      </div>
      <div className="cta-band">
        <h2>Your studio is ready.</h2>
        <div className="cta-action">
          <button type="button" className="cta-gradient" onClick={onStartCreating}>
            Start with $1 free
          </button>
          <span className="cta-note">No card needed. Enough to make your first video.</span>
        </div>
      </div>
    </section>
  );
}
