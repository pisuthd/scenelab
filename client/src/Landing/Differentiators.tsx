import { DIFFERENTIATORS } from "./data";
import SectionHeading from "./SectionHeading";

export default function Differentiators() {
  return (
    <section className="landing-section">
      <SectionHeading label="04 / Different" title="Why it feels different." />
      <div className="diff-grid">
        {DIFFERENTIATORS.map((item, index) => (
          <div className="diff-item" key={item.title}>
            <p className="mono diff-index">{String.fromCharCode(65 + index)}</p>
            <h3>{item.title}</h3>
            <p className="muted">{item.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
