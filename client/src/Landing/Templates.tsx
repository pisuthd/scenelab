import { TEMPLATE_CARDS } from "./data";

export default function Templates() {
  return (
    <section id="templates" className="landing-section">
      <h2>Templates</h2>
      <p className="section-lede">Start with a crew that knows the format — five starting points, each a project of its own.</p>
      <div className="section-grid">
        {TEMPLATE_CARDS.map(([name, description]) => (
          <div className="info-card template-card" key={name}>
            <h3>{name}</h3>
            <p>{description}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
