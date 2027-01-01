import { DIFFERENTIATORS } from "./data";
import SectionHeading from "./SectionHeading";

export default function Differentiators() {
  return (
    <section className="landing-section">
      <SectionHeading label="04 / Different" title="Why it feels different." />

      <div className="diff-stats">
        <article className="diff-stat diff-stat-neutral">
          <p className="mono diff-stat-label">Cost per 30s video</p>
          <p className="diff-stat-value">
            <span className="diff-accent-neutral">3.3×</span> cheaper.
          </p>
          <p className="diff-stat-body">
            A 30s video costs <strong>$3.54</strong> on SceneLab, compared with{" "}
            <strong className="diff-strike">$11.80</strong> on Higgsfield.
          </p>
          <div className="diff-chips">
            <span className="diff-chip diff-chip-neutral">SceneLab $3.54</span>
            <span className="diff-chip diff-chip-muted">Higgsfield $11.80</span>
          </div>
        </article>

        <article className="diff-stat diff-stat-neutral">
          <p className="mono diff-stat-label">Agent ready time</p>
          <p className="diff-stat-value">
            Under <span className="diff-accent-neutral">1s</span>.
          </p>
          <p className="diff-stat-body">
            Skills, CLI and tools like ffmpeg are already loaded. Flova AI takes{" "}
            <strong className="diff-strike">5+ min</strong> to load skills and prepare tools.
          </p>
          <div className="diff-chips">
            <span className="diff-chip diff-chip-neutral">SceneLab &lt;1s</span>
            <span className="diff-chip diff-chip-muted">Flova AI 5+ min</span>
          </div>
        </article>
      </div>

      <div className="diff-features">
        {DIFFERENTIATORS.map((item) => (
          <article className="diff-feature" key={item.title}>
            <p className="mono diff-feature-index">{item.label}</p>
            <h3>{item.title}</h3>
            <p>{item.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
