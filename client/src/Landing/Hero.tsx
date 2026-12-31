import { useEffect, useState } from "react";
import { ChevronDown, Menu, X } from "lucide-react";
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
  const [moreOpen, setMoreOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const closeMenu = () => setMenuOpen(false);

  const signUp = () => {
    onModeChange("signup");
    document.getElementById("login")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  useEffect(() => {
    if (!moreOpen) return;
    const close = (event: Event) => {
      if ((event.target as HTMLElement | null)?.closest(".more-wrap")) return;
      setMoreOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".nav-burger, .nav-mobile")) return;
      setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 901px)");
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setMenuOpen(false);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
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

      <div aria-hidden="true" className="hero-veil" />

      <header className="navbar">
        <Brand />
        <nav className="nav-center">
          <a className="navlink" href="#how">
            How it works
          </a>
          <a className="navlink" href="#templates">
            Templates
          </a>
          <a className="navlink" href="#models">
            Models
          </a>
          <a className="navlink" href="#community">
            Community
          </a>
          <div className="more-wrap">
            <button
              type="button"
              className="navlink more-btn"
              aria-label="More"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((open) => !open)}
            >
              <ChevronDown size={16} className="chevron" />
            </button>
            {moreOpen ? (
              <div className="more-menu" onMouseDown={(event) => event.preventDefault()}>
                <a href="#credits">Credits</a>
                <a href="#faq">FAQ</a>
                <a href="https://github.com/pisuthd/scenelab" target="_blank" rel="noreferrer">
                  GitHub
                </a>
              </div>
            ) : null}
          </div>
        </nav>
        <div className="nav-right">
          <button
            type="button"
            className="nav-burger"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
        {menuOpen ? (
          <div className="nav-mobile">
            <a className="navlink" href="#how" onClick={closeMenu}>
              How it works
            </a>
            <a className="navlink" href="#templates" onClick={closeMenu}>
              Templates
            </a>
            <a className="navlink" href="#models" onClick={closeMenu}>
              Models
            </a>
            <a className="navlink" href="#community" onClick={closeMenu}>
              Community
            </a>
            <a className="navlink" href="#credits" onClick={closeMenu}>
              Credits
            </a>
            <a className="navlink" href="#faq" onClick={closeMenu}>
              FAQ
            </a>
            <a className="navlink" href="https://github.com/pisuthd/scenelab" target="_blank" rel="noreferrer">
              GitHub
            </a>
          </div>
        ) : null}
      </header>

      <main className="landing-main">
        <div className="hero">
          <h1>Your own AI video studio. Ready in seconds.</h1>
          <p>Every project gets its own private studio. Your footage stays there, your agent follows your direction, and you can roll back to any cut you approved.</p>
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

      <aside className="hero-cta">
        <p>$1 in credits when you sign up. Try Nano Banana 3, FLUX-3.1, HappyWan, Muse Video 3 and more.</p>
        <button type="button" className="hero-cta-btn" onClick={signUp}>
          Sign up free
        </button>
      </aside>
    </section>
  );
}
