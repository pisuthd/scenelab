import * as fs from "node:fs";
import * as path from "node:path";

export const port = Number(process.env.PORT ?? 8080);
export const workspaceDir = process.env.WORKSPACE_DIR ?? "/srv/computer/workspace";

export function providerBaseUrl(): string {
  return (process.env.PROVIDER_BASE_URL ?? "https://api.meta.ai/v1").replace(/\/+$/, "");
}

export function providerModel(): string {
  return process.env.PROVIDER_MODEL ?? "muse-ember-1.1";
}

export function keysFile(): string {
  return path.join(workspaceDir, ".narok", "keys.json");
}

export function readKeys(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(keysFile(), "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

export function writeKey(name: string, value: string): void {
  fs.mkdirSync(path.dirname(keysFile()), { recursive: true });
  const keys = readKeys();
  if (value) keys[name] = value;
  else delete keys[name];
  fs.writeFileSync(keysFile(), `${JSON.stringify(keys, null, 2)}\n`, { mode: 0o600 });
}

export function liveKey(name: string): string {
  return process.env[name] || readKeys()[name] || "";
}

export function currentUserId(): string {
  return process.env.AGENT_USER_ID ?? "local";
}

export function currentName(): string {
  return process.env.AGENT_NAME ?? "scenelab-agent";
}

export function initialized(): boolean {
  return Boolean(liveKey("PROVIDER_API_KEY"));
}

export function agentApiUrl(): string {
  return process.env.AGENT_API_URL ?? "";
}

export function agentToken(): string {
  return process.env.AGENT_TOKEN ?? "";
}

export function maskedKeys(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(readKeys())) {
    out[name] = value.length <= 8 ? "****" : `${value.slice(0, 4)}...${value.slice(-4)}`;
  }
  return out;
}
