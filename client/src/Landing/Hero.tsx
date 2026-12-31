import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Brand } from "../Logo";
import type { SessionUser } from "../api";
import { POSTERS, TEMPLATES, type Poster } from "./data";
import AuthCard from "./AuthCard";

function PosterCard({ poster }: { poster: Poster }) {
  return (
    <div className="poster" style={{ background: poster.gradient }}>
      <div className="shine" />
      <span>▶ {poster.title}</span>
    </div>
  );
}

export default function Hero({
  mode,
  onModeChange,
  onLogin,
}: {
  mode: "signin" | "signup";
  onModeChange: (mode: "signin" | "signup") => void;
  onLogin: (user: SessionUser) => void;
}) {
  const [openChip, setOpenChip] = useState<number | null>(null);
  const rowA = [...POSTERS, ...POSTERS];
  const rowB = [...POSTERS.slice().reverse(), ...POSTERS.slice().reverse()];

  return (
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
          <a className="navlink" href="#community">
            Showcase
          </a>
          <a className="navlink" href="#how-it-works">
            How it works
          </a>
          <a className="navlink" href="#templates">
            Templates
          </a>
          <a className="navlink" href="#models">
            Models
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
          <h1>Make your next faceless video with an agent</h1>
          <p>Every project has its own studio computer, where your footage stays and your agent edits on your voice.</p>
          <div className="chip-row">
            <span className="chip-prefix">Start with a template:</span>
            <div className="chips">
              {TEMPLATES.map((template, index) => (
                <div className="chip-wrap" key={template.label}>
                  <span
                    className="template-chip"
                    tabIndex={0}
                    onMouseEnter={() => setOpenChip(index)}
                    onMouseLeave={() => setOpenChip(null)}
                    onFocus={() => setOpenChip(index)}
                    onBlur={() => setOpenChip(null)}
                  >
                    {template.label}
                  </span>
                  <AnimatePresence>
                    {openChip === index ? (
                      <motion.div
                        className="tooltip"
                        initial={{ opacity: 0, y: 4, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.97 }}
                        transition={{ duration: 0.18 }}
                      >
                        <strong>{template.skill}</strong>
                        <span>{template.detail}</span>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              ))}
            </div>
          </div>
        </div>
        <AuthCard mode={mode} onModeChange={onModeChange} onLogin={onLogin} />
      </main>
    </section>
  );
}
