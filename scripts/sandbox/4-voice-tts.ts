import * as fs from "node:fs";
import { adminHeaders, arg, requireUserId, serverUrl } from "./config.js";

const userId = requireUserId();
const text = arg("--text") ?? process.env.SCENELAB_TTS_TEXT ?? process.env.SCENELAB_TEXT ?? "Hello from scenelab.";
const output = arg("--out") ?? process.env.SCENELAB_OUT ?? "tts.mp3";

const response = await fetch(`${serverUrl}/api/sandboxes/${encodeURIComponent(userId)}/voice/tts`, {
  method: "POST",
      headers: { "content-type": "application/json", ...adminHeaders() },
  body: JSON.stringify({ text }),
});
if (!response.ok) throw new Error(`tts -> ${response.status}: ${(await response.text()).slice(0, 200)}`);
const audio = Buffer.from(await response.arrayBuffer());
fs.writeFileSync(output, audio);
console.log(`wrote ${output} (${audio.length} bytes)`);
