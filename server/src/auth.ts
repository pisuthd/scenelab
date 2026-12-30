import { Router, type Request, type Response } from "express";
import * as crypto from "node:crypto";
import { openDatabase, databaseFile } from "./db.js";

const db = openDatabase(databaseFile());

const SESSION_DAYS = 30;
const OTP_SECONDS = 300;
export const SESSION_COOKIE = "scenelab_session";

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  email_verified_at: string | null;
  credit_cents: number;
  created_at: string;
}

function now(): string {
  return new Date().toISOString();
}

function hash(code: string): string {
  return crypto.createHash("sha256").update(code).digest("hex");
}

function randomToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function findUserByEmail(email: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase()) as UserRow | undefined;
}

export function findUser(id: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
}

/** Create the user (with the $1 welcome credit) or return the existing one. */
export function findOrCreateUser(email: string, name?: string): UserRow {
  const normalized = email.toLowerCase();
  const existing = findUserByEmail(normalized);
  if (existing) return existing;
  const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const timestamp = now();
  const run = db.transaction(() => {
    db.prepare("INSERT INTO users (id, email, name, credit_cents, created_at) VALUES (?, ?, ?, 100, ?)").run(
      id,
      normalized,
      name ?? null,
      timestamp,
    );
    db.prepare("INSERT INTO credit_ledger (id, user_id, delta_cents, reason, created_at) VALUES (?, ?, 100, 'welcome', ?)").run(
      `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      id,
      timestamp,
    );
  });
  run();
  return findUser(id)!;
}

export function credits(userId: string): number {
  const row = db.prepare("SELECT credit_cents FROM users WHERE id = ?").get(userId) as { credit_cents: number } | undefined;
  return row?.credit_cents ?? 0;
}

/** Atomically spend cents; returns false when the balance is too low. */
export function charge(userId: string, cents: number, reason: string): boolean {
  const result = db.transaction(() => {
    const user = findUser(userId);
    if (!user || user.credit_cents < cents) return false;
    db.prepare("UPDATE users SET credit_cents = credit_cents - ? WHERE id = ?").run(cents, userId);
    db.prepare("INSERT INTO credit_ledger (id, user_id, delta_cents, reason, created_at) VALUES (?, ?, ?, ?, ?)").run(
      `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      userId,
      -cents,
      reason,
      now(),
    );
    return true;
  })();
  return result;
}

/** Return cents (e.g. after a failed render). */
export function refund(userId: string, cents: number, reason: string): void {
  db.transaction(() => {
    db.prepare("UPDATE users SET credit_cents = credit_cents + ? WHERE id = ?").run(cents, userId);
    db.prepare("INSERT INTO credit_ledger (id, user_id, delta_cents, reason, created_at) VALUES (?, ?, ?, ?, ?)").run(
      `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      userId,
      cents,
      reason,
      now(),
    );
  })();
}

export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM ?? "SceneLab <onboarding@resend.dev>";
  if (!apiKey) {
    console.log(`[scenelab] RESEND_API_KEY not set. ${subject} for ${to}: ${text}`);
    return;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, text }),
  });
  if (!response.ok) {
    throw new Error(`email delivery failed (${response.status}): ${(await response.text()).slice(0, 200)}`);
  }
}

function createSession(userId: string): string {
  const token = randomToken();
  const timestamp = now();
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(token, userId, expires, timestamp);
  return token;
}

export function userForToken(token: string | undefined): UserRow | undefined {
  if (!token) return undefined;
  const session = db.prepare("SELECT * FROM sessions WHERE token = ?").get(token) as { user_id: string; expires_at: string } | undefined;
  if (!session || session.expires_at < now()) return undefined;
  return findUser(session.user_id);
}

function sessionToken(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === SESSION_COOKIE) return value;
  }
  return undefined;
}

export function currentUser(req: Request): UserRow | undefined {
  return userForToken(sessionToken(req));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const authRouter = Router();

authRouter.post("/send-code", (req: Request, res: Response) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  if (!EMAIL.test(email)) return res.status(400).json({ error: "invalid email" });

  const latest = db.prepare("SELECT created_at FROM otp_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1").get(email) as
    | { created_at: string }
    | undefined;
  if (latest && Date.now() - Date.parse(latest.created_at) < 30_000) {
    return res.status(429).json({ error: "wait 30s before requesting another code" });
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  db.prepare("INSERT INTO otp_codes (email, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?)").run(
    email,
    hash(code),
    new Date(Date.now() + OTP_SECONDS * 1000).toISOString(),
    now(),
  );
  void sendEmail(email, "Your SceneLab code", `Your code is ${code}. It expires in 5 minutes.`).catch((error) => {
    console.error("[scenelab] email:", error instanceof Error ? error.message : String(error));
  });
  return res.json({ ok: true, devCode: process.env.RESEND_API_KEY ? undefined : code });
});

authRouter.post("/verify", (req: Request, res: Response) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const code = String(req.body?.code ?? "").trim();
  if (!EMAIL.test(email) || !/^\d{6}$/.test(code)) return res.status(400).json({ error: "invalid email or code" });

  const row = db
    .prepare("SELECT * FROM otp_codes WHERE email = ? AND consumed = 0 ORDER BY created_at DESC LIMIT 1")
    .get(email) as { code_hash: string; expires_at: string } | undefined;
  if (!row || row.code_hash !== hash(code) || row.expires_at < now()) {
    return res.status(401).json({ error: "invalid or expired code" });
  }
  db.prepare("UPDATE otp_codes SET consumed = 1 WHERE email = ? AND code_hash = ?").run(email, row.code_hash);

  const user = findOrCreateUser(email);
  const token = createSession(user.id);
  res.setHeader("set-cookie", `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`);
  return res.json({ ok: true, user: { id: user.id, email: user.email, creditCents: user.credit_cents } });
});

authRouter.post("/logout", (req: Request, res: Response) => {
  const token = sessionToken(req);
  if (token) db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
  res.setHeader("set-cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  return res.json({ ok: true });
});

authRouter.get("/me", (req: Request, res: Response) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: "not signed in" });
  return res.json({ id: user.id, email: user.email, name: user.name, creditCents: user.credit_cents });
});
