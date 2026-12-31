import { MODELS } from "./data";

export default function Models() {
  return (
    <section id="models" className="landing-section">
      <h2>Models</h2>
      <p className="section-lede">The right model for each job — images define the look, video brings it to life.</p>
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
