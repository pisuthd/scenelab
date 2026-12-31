export const serverUrl = (process.env.SCENELAB_SERVER_URL ?? "http://127.0.0.1:8787").replace(/\/+$/, "");
export const image = process.env.SCENELAB_SANDBOX_IMAGE ?? "ghcr.io/pisuthd/scenelab-sandbox:latest";

export function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

export function requireUserId(): string {
  const value = arg("--user-id") ?? process.env.SCENELAB_USER_ID;
  if (!value) throw new Error("pass --user-id <id>");
  return value;
}

export const adminHeaders = (): Record<string, string> =>
  process.env.SCENELAB_ADMIN_TOKEN ? { authorization: `Bearer ${process.env.SCENELAB_ADMIN_TOKEN}` } : {};

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${serverUrl}/api${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...adminHeaders(), ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
  return (await response.json()) as T;
}
