import { useState } from "react";
import Logo from "../Logo";
import type { SessionUser } from "../api";
import Hero from "./Hero";
import Community from "./Community";
import StudioShowcase from "./StudioShowcase";
import HowItWorks from "./HowItWorks";
import Templates from "./Templates";
import Models from "./Models";

export default function Landing({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");

  const startCreating = () => {
    setMode("signup");
    document.getElementById("login")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="landing">
      <Hero mode={mode} onModeChange={setMode} onLogin={onLogin} />

      <div className="landing-body">
        <Community onStartCreating={startCreating} />
        <StudioShowcase />
        <HowItWorks />
        <Templates />
        <Models />

        <footer className="landing-footer">
          <span className="brand">
            <Logo size={22} />
            <span className="brand-name">SceneLab</span>
          </span>
          <span className="muted">Built on virtax</span>
        </footer>
      </div>
    </div>
  );
}
