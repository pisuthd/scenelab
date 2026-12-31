export default function FinalCta({ onStart }: { onStart: () => void }) {
  return (
    <section className="landing-section final-cta">
      <p className="section-label mono">09 / Start</p>
      <h2>Your studio is ready.</h2>
      <button type="button" className="pill-white" onClick={onStart}>
        Start with $1 free
      </button>
    </section>
  );
}
