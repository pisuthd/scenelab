export default function Credits({ onStart }: { onStart: () => void }) {
  return (
    <section id="credits" className="landing-section">
      <p className="section-label mono">07 / Credits</p>
      <div className="grid12 credits-grid">
        <div className="credits-copy">
          <h2 className="credits-title">Start with $1 free, no card needed.</h2>
          <p className="section-lede">$1 makes roughly 2–3 minutes of finished video. Top-ups coming soon.</p>
        </div>
        <div className="credits-action">
          <button type="button" className="pill-white" onClick={onStart}>
            Start with $1 free
          </button>
        </div>
      </div>
    </section>
  );
}
