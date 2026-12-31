export default function StudioShowcase() {
  return (
    <section className="studio-showcase">
      <div className="studio-window">
        <div className="studio-titlebar">
          <span className="dot" />
          <span className="dot" />
          <span className="studio-title">Cold brew ad · Studio</span>
        </div>
        <div className="studio-grid">
          <div className="studio-chat">
            <p className="bubble user">A 15-second ad for a cold brew</p>
            <p className="bubble agent">I planned 3 scenes. Review them before I generate.</p>
            <button type="button" className="cta-gradient">
              Approve scenes
            </button>
          </div>
          <div className="studio-preview">
            <div className="scene-thumbs">
              {[
                ["01 · Hook", "linear-gradient(135deg,#fcd34d,#f43f5e,#1e1b4b)"],
                ["02 · Pour", "linear-gradient(135deg,#7dd3fc,#4f46e5,#0f172a)"],
                ["03 · Call to action", "linear-gradient(135deg,#f0abfc,#7e22ce,#000)"],
              ].map(([label, gradient]) => (
                <div key={label as string}>
                  <div className="scene-thumb" style={{ background: gradient as string }}>
                    <div className="shine" />
                  </div>
                  <p>{label}</p>
                </div>
              ))}
            </div>
            <div className="timeline">
              <div className="track">
                <span>Video</span>
                <div className="bars">
                  <i style={{ flex: 3 }} />
                  <i style={{ flex: 4 }} />
                  <i style={{ flex: 2 }} />
                </div>
              </div>
              <div className="track">
                <span>Audio</span>
                <div className="bars">
                  <i style={{ flex: 2 }} />
                  <i style={{ flex: 5 }} />
                </div>
              </div>
              <div className="track">
                <span>Titles</span>
                <div className="bars">
                  <i style={{ flex: 1 }} />
                  <i style={{ flex: 2 }} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
