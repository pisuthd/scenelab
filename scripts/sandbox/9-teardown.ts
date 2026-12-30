import { api } from "./config.js";

const sandboxes = await api<Array<{ userId: string }>>("/sandboxes");
for (const sandbox of sandboxes) {
  await api(`/sandboxes/${encodeURIComponent(sandbox.userId)}/terminate`, { method: "POST" });
  console.log(`terminated ${sandbox.userId}`);
}
console.log(`done: ${sandboxes.length} sandbox(es)`);
