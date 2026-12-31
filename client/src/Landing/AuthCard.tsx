import { useState, type FormEvent } from "react";
import { api, type SessionUser } from "../api";

export default function AuthCard({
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
    if (mode === "signup" && password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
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
    <section className="auth-card" id="login">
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
        {mode === "signup" && password.length > 0 && password.length < 8 ? (
          <p className="field-error">Password must be at least 8 characters</p>
        ) : null}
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
        <button className="auth-submit" type="submit" disabled={busy || !email.trim() || !password || (mode === "signup" && password.length < 8)}>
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
