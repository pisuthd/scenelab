import { STEPS } from "./data";
import SectionHeading from "./SectionHeading";

export default function HowItWorks() {
  return (
    <section id="how" className="landing-section">
      <SectionHeading label="02 / How it works" title="Three steps. Seconds to export." />
      <div className="grid12 who-grid">
        {STEPS.map((step, index) => (
          <div className="step" key={step.title}>
            <p className="mono step-index">/ {String(index + 1).padStart(2, "0")}</p>
            <h3>{step.title}</h3>
            <p className="muted">{step.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
