import { COMMUNITY_FRAMES } from "./data";
import SectionHeading from "./SectionHeading";

export default function Community() {
  return (
    <section id="community" className="landing-section">
      <SectionHeading
        label="06 / Community"
        title="Made in SceneLab."
        lede="From the community. Videos shared by creators in SceneLab."
      />
      <div className="community-grid">
        {COMMUNITY_FRAMES.map((frame) => (
          <figure className="community-item" key={frame.handle}>
            <div
              className="community-frame"
              style={{ aspectRatio: frame.aspect, background: frame.gradient }}
            >
              <div className="shine" />
            </div>
            <figcaption className="mono community-handle">{frame.handle}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
