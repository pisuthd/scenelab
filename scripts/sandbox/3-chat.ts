import { adminHeaders, api, arg, requireUserId, serverUrl } from "./config.js";

const userId = requireUserId();
const text = arg("--text") ?? process.env.SCENELAB_TEXT ?? "Hello!";
const started = await api<{ runId: string; conversationId: string }>(`/sandboxes/${encodeURIComponent(userId)}/chat`, {
  method: "POST",
  body: JSON.stringify({ text }),
});

const response = await fetch(`${serverUrl}/api/sandboxes/${encodeURIComponent(userId)}/stream/${started.runId}`, {
  headers: adminHeaders(),
});
const body = await response.text();
const events = body
  .split("\n")
  .filter((line) => line.startsWith("data:"))
  .map((line) => JSON.parse(line.slice(5)) as { kind: string; text?: string; error?: string });

for (const event of events) {
  if (event.kind === "chunk" && event.text) process.stdout.write(event.text);
  if (event.error) console.error(`\nerror: ${event.error}`);
}
console.log();
