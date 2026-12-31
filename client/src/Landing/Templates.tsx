import { TEMPLATE_CARDS } from "./data";
import SectionHeading from "./SectionHeading";

export default function Templates() {
  return (
    <section id="templates" className="landing-section">
      <SectionHeading
        title="Start with a crew that knows the format"
        lede="Five starting points, each a project of its own."
      />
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
