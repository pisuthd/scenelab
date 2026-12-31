import { MODELS } from "./data";
import SectionHeading from "./SectionHeading";

export default function Models() {
  return (
    <section id="models" className="landing-section">
      <SectionHeading
        title="The right model for each job"
        lede="Images define the look, video brings it to life."
      />
      <div className="section-grid two">
        {MODELS.map((model) => (
          <div className="info-card" key={model.name}>
            <span className={`badge ${model.kind}`}>{model.kind}</span>
            <h3>{model.name}</h3>
            <p>{model.body}</p>
            <p className="muted">{model.note}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
