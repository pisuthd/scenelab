import { Link } from "react-router-dom";

export default function Footer() {
  return (
    <footer className="landing-footer-wrap">
      <div className="landing-footer">
        <span className="mono">
          Powered by{" "}
          <a href="https://virtax.dev/" target="_blank" rel="noreferrer">
            Virtax
          </a>{" "}
          microVMs
        </span>
        <span className="landing-footer-links">
          <Link to="/status" className="mono">
            System Status
          </Link>
          <a href="https://github.com/pisuthd/scenelab" target="_blank" rel="noreferrer" className="mono">
            GitHub
          </a>
        </span>
      </div>
    </footer>
  );
}
