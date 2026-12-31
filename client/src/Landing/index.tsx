import { useCallback, useState } from "react";
import type { SessionUser } from "../api";
import Hero from "./Hero";
import HowItWorks from "./HowItWorks";
import Templates from "./Templates";
import Differentiators from "./Differentiators";
import Models from "./Models";
import Community from "./Community";
import Credits from "./Credits";
import Faq from "./Faq";
import FinalCta from "./FinalCta";
import Footer from "./Footer";

export default function Landing({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");

  const startWithSignup = useCallback(() => {
    setMode("signup");
    document.getElementById("login")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  return (
    <div className="landing">
      <Hero mode={mode} onModeChange={setMode} onLogin={onLogin} />
      <div className="landing-sections">
        <HowItWorks />
        <Templates onStart={startWithSignup} />
        <Differentiators />
        <Models />
        <Community />
        <Credits onStart={startWithSignup} />
        <Faq />
        <FinalCta onStart={startWithSignup} />
      </div>
      <Footer />
    </div>
  );
}
