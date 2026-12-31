import { TEMPLATE_CARDS } from "./data";

export default function Templates({ onStart }: { onStart: () => void }) {
  return (
    <section id="templates" className="landing-section">
      <p className="section-label mono">03 / Templates</p>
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
      <div className="template-grid">
        {TEMPLATE_CARDS.map((card) => (
          <div className="template-tile" key={card.name}>
            <div className="template-thumb" style={{ background: card.gradient }}>
              <div className="shine" />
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
