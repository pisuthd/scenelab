import * as fs from "node:fs";
import { adminHeaders, arg, requireUserId, serverUrl } from "./config.js";

const userId = requireUserId();
const audioFile = arg("--audio") ?? process.env.SCENELAB_AUDIO;
if (!audioFile) throw new Error("pass --audio <file.wav>");

const response = await fetch(`${serverUrl}/api/sandboxes/${encodeURIComponent(userId)}/voice/transcribe`, {
  method: "POST",
      headers: { "content-type": "audio/wav", ...adminHeaders() },
  body: fs.readFileSync(audioFile),
});
if (!response.ok) throw new Error(`transcribe -> ${response.status}: ${(await response.text()).slice(0, 200)}`);
console.log(await response.text());
