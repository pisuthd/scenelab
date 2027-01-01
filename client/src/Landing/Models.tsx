import { MODEL_GROUPS } from "./data";
import SectionHeading from "./SectionHeading";

export default function Models() {
  return (
    <section id="models" className="landing-section">
      <SectionHeading
        label="05 / Supported Models"
        title="The right model for each job."
        lede="Top models, ready when you are. Pick the one that fits every shot."
      />
      <div className="model-grid">
        {MODEL_GROUPS.map((group) => (
          <div className="model-panel" key={group.kind}>
            <p className="mono model-kind">{group.kind}</p>
            <ul className="model-list">
              {group.models.map((model) => (
                <li key={model.name}>
                  <span>{model.name}</span>
                  <span className="mono model-price">{model.price}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
