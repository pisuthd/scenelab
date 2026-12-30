import { useState, type FormEvent } from "react";
import { api, type SessionUser } from "./api";
import { Brand } from "./Logo";

interface Poster {
  title: string;
  gradient: string;
}

const POSTERS: Poster[] = [
  { title: "K-pop teaser", gradient: "linear-gradient(135deg,#d946ef,#7e22ce,#312e81)" },
  { title: "Product ad", gradient: "linear-gradient(135deg,#fcd34d,#f97316,#be123c)" },
  { title: "Micro-drama", gradient: "linear-gradient(135deg,#67e8f9,#2563eb,#0f172a)" },
  { title: "Comeback film", gradient: "linear-gradient(135deg,#f9a8d4,#f43f5e,#6b21a8)" },
];

function PosterCard({ poster }: { poster: Poster }) {
  return (
    <div className="poster" style={{ background: poster.gradient }}>
      <div className="shine" />
      <span>
        ▶ {poster.title}
      </span>
    </div>
  );
}

function AuthCard({
  mode,
  onModeChange,
  onLogin,
}: {
  mode: "signin" | "signup";
  onModeChange: (mode: "signin" | "signup") => void;
  onLogin: (user: SessionUser) => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (mode === "signup" && password !== confirm) {
      setError("passwords do not match");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = mode === "signin" ? await api.signIn(email.trim(), password) : await api.signUp(email.trim(), password);
      onLogin(result.user);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="auth-card">
      <h2>{mode === "signin" ? "Open your studio" : "Create your studio"}</h2>
      <form className="auth-form" onSubmit={submit}>
        <label>
          Email
          <input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            required
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {mode === "signup" ? (
          <label>
            Repeat password
            <input
              type="password"
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
          </label>
        ) : undefined}
        {error ? <p className="auth-error">{error}</p> : undefined}
        <button className="auth-submit" type="submit" disabled={busy || !email.trim() || !password}>
          {busy ? "…" : mode === "signin" ? "Sign in" : "Create account"}
        </button>
      </form>
      <button
        type="button"
        className="auth-toggle"
        onClick={() => {
          onModeChange(mode === "signin" ? "signup" : "signin");
          setError("");
          setPassword("");
          setConfirm("");
        }}
      >
        {mode === "signin" ? "New here? Create an account" : "Already have an account? Sign in"}
      </button>
    </section>
  );
}

export default function Landing({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const rowA = [...POSTERS, ...POSTERS];
  const rowB = [...POSTERS.slice().reverse(), ...POSTERS.slice().reverse()];
  return (
    <div className="landing">
      <section className="hero-section">
      <div aria-hidden="true" className="poster-field">
        <div className="marquee">
          <div className="marquee-col">
            {rowA.map((poster, index) => (
              <PosterCard key={`a-${index}`} poster={poster} />
            ))}
          </div>
          <div className="marquee-col reverse">
            {rowB.map((poster, index) => (
              <PosterCard key={`b-${index}`} poster={poster} />
            ))}
          </div>
          <div className="marquee-col">
            {rowA.map((poster, index) => (
              <PosterCard key={`c-${index}`} poster={poster} />
            ))}
          </div>
          <div className="marquee-col reverse">
            {rowB.map((poster, index) => (
              <PosterCard key={`d-${index}`} poster={poster} />
            ))}
          </div>
          <div className="marquee-col">
            {rowA.map((poster, index) => (
              <PosterCard key={`e-${index}`} poster={poster} />
            ))}
          </div>
          <div className="marquee-col reverse">
            {rowB.map((poster, index) => (
              <PosterCard key={`f-${index}`} poster={poster} />
            ))}
          </div>
          <div className="marquee-col">
            {rowA.map((poster, index) => (
              <PosterCard key={`g-${index}`} poster={poster} />
            ))}
          </div>
        </div>
      </div>

      <header className="navbar">
        <Brand />
        <nav className="nav-center">
          <a className="navlink" href="#how-it-works">
            How it works
          </a>
          <a className="navlink" href="#models">
            Supported models
          </a>
        </nav>
        <div className="nav-right">
          <a className="github-btn" href="https://github.com/pisuthd/scenelab" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
      </header>

      <main className="landing-main">
        <div className="hero">
          <h1>Make your next video with an agent</h1>
          <p>Every project has its own studio computer, where your footage stays and your agent edits.</p>
          <div className="chips">
            <span>🎤 K-pop</span>
            <span>🛍️ Product ads</span>
            <span>🎭 Micro-drama</span>
          </div>
        </div>
        <AuthCard mode={mode} onModeChange={setMode} onLogin={onLogin} />
      </main>
      </section>

      <div className="landing-body">
      <section id="how-it-works" className="landing-section">
        <h2>How it works</h2>
        <div className="pipeline">
          {["Template point", "Project sandbox", "Cast refs", "Takes", "Keeper", "Cut"].map((step, index) => (
            <span key={step}>
              {index > 0 ? <span className="arrow">→</span> : null}
              {step}
            </span>
          ))}
        </div>
        <div className="section-grid">
          <div className="info-card">
            <span className="badge">templates</span>
            <h3>1 · Pick a template</h3>
            <p>
              Script-to-Video, Product Promo, HappyWan Fashion Ad, K-Pop Choreographer or Blank Film —
              each is a pre-skilled workflow plus a scaffold.
            </p>
          </div>
          <div className="info-card">
            <span className="badge">virtax points</span>
            <h3>2 · Boot your studio computer</h3>
            <p>
              Every project forks a captured virtax point into its own microVM. The agent, tools and
              workspace stay inside; hibernate and wake are ~2 s.
            </p>
          </div>
          <div className="info-card">
            <span className="badge">muse image 2</span>
            <h3>3 · Build the cast</h3>
            <p>
              Characters, locations and props get Muse Image 2 references once, then prompts reference
              them with tokens like {"{{mia.look}}"} and @ImageN.
            </p>
          </div>
          <div className="info-card">
            <span className="badge">muse video 2</span>
            <h3>4 · Generate takes and cut</h3>
            <p>
              Approved prompts render 5 s takes at 720p (cheapest defaults). Pick a keeper per scene;
              ffmpeg concatenates the cut inside the sandbox.
            </p>
          </div>
        </div>
      </section>

      <section id="models" className="landing-section">
        <h2>Supported models</h2>
        <div className="section-grid">
          <div className="info-card">
            <span className="badge video">video</span>
            <h3>Muse Video 2</h3>
            <p>Reference images plus a prompt become a clip; submit, poll, download. Defaults: 5 s, 720p, sequential.</p>
          </div>
          <div className="info-card">
            <span className="badge image">image</span>
            <h3>Muse Image 2</h3>
            <p>Generate or edit reference images for characters, locations and props; shared across scenes.</p>
          </div>
          <div className="info-card">
            <span className="badge voice">voice</span>
            <h3>ElevenLabs + Meta ASR</h3>
            <p>The sandbox agent speaks with ElevenLabs TTS; audio comes back as transcripts via Meta ASR.</p>
          </div>
          <div className="info-card">
            <span className="badge infra">infra</span>
            <h3>virtax + ffmpeg</h3>
            <p>MicroVM sandboxes with points, hibernate/wake and live ports; stream-copy concat renders the final MP4.</p>
          </div>
        </div>
      </section>
      </div>
    </div>
  );
}
