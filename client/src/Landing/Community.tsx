import { COMMUNITY_FRAMES } from "./data";
import SectionHeading from "./SectionHeading";

export default function Community({ onStartCreating }: { onStartCreating: () => void }) {
  return (
    <section id="community" className="landing-section">
      <SectionHeading title="Made in SceneLab" lede="Sample frames. Your shared videos will appear here." />
      <div className="community-grid">
        {COMMUNITY_FRAMES.map((frame, index) => (
          <div
            className="community-frame"
            key={index}
            style={{ aspectRatio: frame.aspect, background: frame.gradient }}
          >
            <div className="shine" />
          </div>
        ))}
      </div>
      <div className="cta-band">
        <h2>Your studio is ready.</h2>
        <div className="cta-action">
          <button type="button" className="cta-gradient" onClick={onStartCreating}>
            Start creating
          </button>
        </div>
      </div>
    </section>
  );
}
