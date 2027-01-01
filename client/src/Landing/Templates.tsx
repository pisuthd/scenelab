import { TEMPLATE_CARDS } from "./data";

export default function Templates({ onStart }: { onStart: () => void }) {
  return (
    <section id="templates" className="landing-section">
      <p className="section-label mono">03 / Cinematic Templates</p>
      <div className="section-head-row">
        <h2 className="section-title">Start from a skill, not a blank page.</h2>
        <a
          href="#login"
          className="mono accent-link"
          onClick={(event) => {
            event.preventDefault();
            onStart();
          }}
        >
          All templates →
        </a>
      </div>
      <p className="section-lede">
        Each template loads a ready-made skill, so your agent already knows the structure, shots and pacing for that kind of video.
      </p>
      <div className="template-grid">
        {TEMPLATE_CARDS.map((card) => (
          <div className="template-tile" key={card.name}>
            <div className="template-thumb" style={card.image ? undefined : { background: card.gradient }}>
              {card.image ? (
                <img src={card.image} alt="" loading="lazy" decoding="async" />
              ) : (
                <div className="shine" />
              )}
            </div>
            <h3>{card.name}</h3>
            <p className="muted">{card.body}</p>
            <a
              href="#login"
              className="mono accent-link template-cta"
              onClick={(event) => {
                event.preventDefault();
                onStart();
              }}
            >
              Use this template →
            </a>
          </div>
        ))}
      </div>
    </section>
  );
}
