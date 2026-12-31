import { STEPS } from "./data";
import SectionHeading from "./SectionHeading";

export default function HowItWorks() {
  return (
    <section id="how-it-works" className="landing-section">
      <SectionHeading title="From template to final cut" lede="You approve before anything is generated." />
      <div className="section-grid">
        {STEPS.map((step) => (
          <div className="info-card step-card" key={step.title}>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
            {step.mock === "chat" ? (
              <div className="mini-chat">
                <span className="bubble user">A 15-second ad for a cold brew</span>
                <span className="bubble agent">I planned 3 scenes.</span>
              </div>
            ) : null}
            {step.mock === "thumbs" ? (
              <div className="mini-thumbs">
                {["#fcd34d,#f43f5e,#1e1b4b", "#7dd3fc,#4f46e5,#0f172a", "#f0abfc,#7e22ce,#000"].map(
                  (gradient, index) => (
                    <span key={index} style={{ background: `linear-gradient(135deg,${gradient})` }} />
                  ),
                )}
              </div>
            ) : null}
            {step.mock === "timeline" ? (
              <div className="mini-timeline">
                <i style={{ flex: 3 }} />
                <i style={{ flex: 4 }} />
                <i style={{ flex: 2 }} />
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}
