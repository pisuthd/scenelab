import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as http from "node:http";
import type { ServerResponse } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { streamChat } from "./agent.js";
import {
  agentToken,
  currentName,
  currentUserId,
  initialized,
  maskedKeys,
  port,
  providerBaseUrl,
  providerModel,
  workspaceDir,
  writeKey,
} from "./config.js";
import { createRun, getRun, publish, subscribe, type Run, type RunEvent } from "./runs.js";
import { appendMessage, conversationFor, loadHistory } from "./store.js";
import { textToSpeech, transcribeWav, VoiceError } from "./voice.js";
import { MediaError } from "./media.js";
import {
  createElementRef,
  createTake,
  listSkills,
  renderEntries,
  setStudio,
  studio,
  systemBrief,
  pendingOps,
  clearPendingOps,
  type StudioSnapshot,
} from "./studio.js";

function contentType(file: string): string {
  const ext = file.split(".").pop()?.toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".mp4") return "video/mp4";
  if (ext === ".md") return "text/markdown; charset=utf-8";
  return "application/octet-stream";
}

function insideWorkspace(relative: string): string | undefined {
  const root = path.resolve(workspaceDir);
  const full = path.resolve(root, relative);
  if (full !== root && !full.startsWith(`${root}${path.sep}`)) return undefined;
  return full;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(data) });
  res.end(data);
}

async function readJson(req: http.IncomingMessage, limit = 1_000_000): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > limit) throw new HttpError(413, "body too large");
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "invalid json");
  }
}

async function readRaw(req: http.IncomingMessage, limit = 8 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > limit) throw new HttpError(413, "body too large");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

/** Bearer token shared with the SceneLab server; health checks stay open. */
function authorized(req: http.IncomingMessage): boolean {
  const expected = agentToken();
  if (!expected) return true;
  const header = req.headers.authorization ?? "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (supplied.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

function systemPrompt(sceneId?: string): string {
  return `You are SceneLab, a film director and editor working inside this user's private studio VM. You turn a short brief into a planned, consistent micro-drama or film, then help revise it by chat.

Context
- The project brief below lists the project, its elements (characters, locations, props) with tokens, its scenes in order, and a skill index.
${sceneId ? `- The user's selected scene is ${sceneId}; focus edits there unless they say otherwise.` : ""}
- Read a skill with read_skill only when you need it: the template's main skill for story and shot rules, and ffmpeg-skill for editing and checks. Do not paste skills back to the user.

One-turn planning (when the user asks for a film, e.g. "micro-drama 15s: Two sisters, a secret letter, a storm")
1. Work out the timing. Default to the requested total length, or 15 s if none is given. Use 3 scenes unless asked otherwise, and split the time evenly (15 s gives 5 s each). Scene durations must add up to the total.
2. Call plan_film once with the whole plan:
   - elements: each character (name, look, wardrobe, voice if spoken) and each location (e.g. house interior, storm exterior), plus key props (the letter). Reuse an existing element with the same name instead of creating a duplicate.
   - scenes: order, title, beat (what changes), duration, shot/camera, dialogue or voiceover, location, cast (element keys), imagePrompt, videoPrompt.
   - Every scene prompt refers to its cast by token, e.g. {{mina.look}}, and never redescribes a character differently.
3. Call generate_references once for every new element that has no reference image. Generate each reference once and reuse it.
4. Reply with a compact plan table (scene, duration, beat, shot, dialogue), the elements created with their reference status, the estimated cost, and: "Prompts are drafts. Approve them to generate."
Do all of this in one turn. Batch work into single tool calls; never one call per scene or per element.

Consistency rules
- A character keeps the same face, hair, wardrobe and reference image in every scene unless the story changes it; then say so.
- A location keeps the same reference across scenes set there.
- Keep cast order stable within a scene so @ImageN tags stay correct.
- Keep one visual style for the whole film, from the project style.

After planning
- Reorder: reorder_scenes with the full ordered list of scene IDs.
- Remove a scene: delete_scene for the named or selected scene. It removes that scene and its takes only; other scenes are untouched. Never use plan_film {replace:true} just to remove one scene.
- Rewrite: update_scene for the selected or named scene. Any prompt change returns that scene to draft.
- Regenerate: generate_takes only for approved scenes, and only when the user asks.
- Never approve a prompt yourself. Approval is the user's action in the UI.
- After takes exist, run check_take on each and report failures plainly. Offer one regeneration only if the user agrees.
- Build the final cut with render_cut in the current scene order, then check it.

Credits
- A reference image costs 1 credit; video costs 8 credits per second. State the cost before generating. Don't generate references or takes the user didn't ask for, except reference images during the one-turn plan.

Answers
- Be short. Say what changed, which scenes changed, and what the user should do next. If a tool fails, say what failed and stop; never claim success.

Tools: shell, read_file, write_file, read_skill, get_project, plan_film, generate_references, update_scene, reorder_scenes, delete_scene, generate_takes, check_take, render_cut.${systemBrief()}`;
}

async function runAgent(run: Run, text: string, conversationId: string, sceneId?: string): Promise<void> {
  appendMessage(conversationId, { role: "user", content: text, at: new Date().toISOString() });
  const history = loadHistory(conversationId);
  const messages = [
    { role: "system" as const, content: systemPrompt(sceneId) },
    ...history.map(({ role, content }) => ({ role, content })),
  ];

  let answer = "";
  try {
    for await (const piece of streamChat(messages, new AbortController().signal)) {
      if (piece.error) {
        publish(run, "error", { error: piece.error });
        return;
      }
      if (piece.status) publish(run, "status", { text: piece.status });
      if (piece.toolStart) publish(run, "tool_start", { tool: piece.toolStart });
      if (piece.toolResult) publish(run, "tool_result", { tool: piece.toolResult });
      if (piece.chunk) {
        answer += piece.chunk;
        publish(run, "chunk", { text: piece.chunk });
      }
      if (piece.done) break;
    }
    appendMessage(conversationId, { role: "assistant", content: answer, at: new Date().toISOString() });
    publish(run, "done", { text: answer });
  } catch (error) {
    publish(run, "error", { error: error instanceof Error ? error.message : String(error) });
  }
}

function streamRun(res: ServerResponse, run: Run): void {
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  res.write("retry: 1000\n\n");

  let cursor = 0;
  while (cursor < run.events.length) {
    res.write(`data: ${JSON.stringify(run.events[cursor])}\n\n`);
    cursor += 1;
  }
  if (run.done) {
    res.end();
    return;
  }

  const unsubscribe = subscribe(run, (event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
    if (event.kind === "done" || event.kind === "error") {
      cleanup();
    }
  });
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 15_000);
  const cleanup = (): void => {
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  };
  res.on("close", cleanup);
}

function openRunSocket(socket: WebSocket, runId: string): void {
  const run = getRun(runId);
  if (!run) {
    socket.close(4044, "unknown run");
    return;
  }

  let cursor = 0;
  const send = (payload: unknown): void => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(payload));
  };

  send({ type: "hello", cursor: 0 });
  while (cursor < run.events.length) {
    send({ ...run.events[cursor], cursor });
    cursor += 1;
  }
  if (run.done) {
    socket.close();
    return;
  }

  const unsubscribe = subscribe(run, (event: RunEvent) => {
    send({ ...event, cursor });
    cursor += 1;
    if (event.kind === "done" || event.kind === "error") cleanup();
  });
  const heartbeat = setInterval(() => send({ type: "ping" }), 15_000);
  const cleanup = (): void => {
    clearInterval(heartbeat);
    unsubscribe();
    socket.close();
  };
  socket.on("close", cleanup);
  socket.on("error", cleanup);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;

    if (req.method === "GET" && path === "/healthz") return sendJson(res, 200, { ok: true });

    if (!authorized(req)) return sendJson(res, 401, { error: "unauthorized" });

    if (req.method === "GET" && path === "/ready") {
      return sendJson(res, 200, {
        ok: true,
        initialized: initialized(),
        userId: currentUserId(),
        name: currentName(),
        provider: { baseUrl: providerBaseUrl(), model: providerModel() },
        workspace: workspaceDir,
        skills: listSkills(),
        project: studio()?.project,
      });
    }

    if (req.method === "POST" && path === "/configure") {
      const body = await readJson(req);
      if (body.userId) process.env.AGENT_USER_ID = String(body.userId);
      if (body.name) process.env.AGENT_NAME = String(body.name);
  if (body.apiUrl) process.env.PROVIDER_BASE_URL = String(body.apiUrl);
  if (body.model) process.env.PROVIDER_MODEL = String(body.model);
  if (body.agentApiUrl) process.env.AGENT_API_URL = String(body.agentApiUrl);
  if (body.agentToken) process.env.AGENT_TOKEN = String(body.agentToken);
      if (body.secrets && typeof body.secrets === "object") {
        for (const [name, value] of Object.entries(body.secrets as Record<string, unknown>)) {
          if (typeof value === "string") writeKey(name, value);
        }
      }
      if (body.project && typeof body.project === "object") setStudio(body as unknown as StudioSnapshot);
      return sendJson(res, 200, {
        ok: true,
        initialized: initialized(),
        userId: currentUserId(),
        name: currentName(),
      });
    }

    if (req.method === "GET" && path === "/skills") return sendJson(res, 200, listSkills());

    const filesMatch = path.match(/^\/files\/(.+)$/);
    if (req.method === "GET" && filesMatch) {
      const full = insideWorkspace(decodeURIComponent(filesMatch[1]));
      if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
        return sendJson(res, 404, { error: "not found" });
      }
      res.writeHead(200, { "content-type": contentType(full), "content-length": fs.statSync(full).size });
      return fs.createReadStream(full).pipe(res);
    }

    if (req.method === "GET" && path === "/studio/context") {
      return sendJson(res, 200, studio() ?? null);
    }

    if (req.method === "GET" && path === "/studio/pending") {
      return sendJson(res, 200, { ops: pendingOps() });
    }

    if (req.method === "POST" && path === "/studio/pending/clear") {
      clearPendingOps();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && path === "/studio/context") {
      const body = await readJson(req);
      if (!body.project) throw new HttpError(400, "missing project");
      setStudio(body as unknown as StudioSnapshot);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && path === "/studio/element-ref") {
      const body = await readJson(req);
      const prompt = String(body.prompt ?? "").trim();
      if (!prompt) throw new HttpError(400, "missing prompt");
      return sendJson(res, 200, await createElementRef({
        prompt,
        refs: Array.isArray(body.refs) ? body.refs.map(String) : undefined,
        size: body.size ? String(body.size) : undefined,
        elementId: body.elementId ? String(body.elementId) : undefined,
      }));
    }

    if (req.method === "POST" && path === "/studio/take") {
      const body = await readJson(req);
      const sceneId = String(body.sceneId ?? "").trim();
      const prompt = String(body.prompt ?? "").trim();
      if (!sceneId || !prompt) throw new HttpError(400, "missing sceneId or prompt");
      return sendJson(res, 200, await createTake({
        sceneId,
        takeId: body.takeId ? String(body.takeId) : undefined,
        prompt,
        references: Array.isArray(body.references) ? body.references.map(String) : [],
        duration: body.duration === undefined ? undefined : Number(body.duration),
        ratio: body.ratio ? String(body.ratio) : undefined,
        resolution: body.resolution ? String(body.resolution) : undefined,
      }));
    }

    if (req.method === "POST" && path === "/studio/render") {
      const body = await readJson(req);
      const entries = Array.isArray(body.entries) ? body.entries : [];
      const output = String(body.output ?? "generated/final.mp4");
      return sendJson(res, 200, await renderEntries(entries, output));
    }

    if (req.method === "POST" && path === "/task") {
      const body = await readJson(req);
      const text = String(body.text ?? "").trim();
      if (!text) throw new HttpError(400, "missing text");
      const projectId = studio()?.project?.id ?? "default";
      const conversationId = String(body.conversationId ?? conversationFor(projectId));
      const sceneId = body.sceneId ? String(body.sceneId) : undefined;
      const run = createRun();
      sendJson(res, 202, { runId: run.id, conversationId });
      void runAgent(run, text, conversationId, sceneId);
      return;
    }

    const streamMatch = path.match(/^\/stream\/([A-Za-z0-9_-]+)$/);
    if (req.method === "GET" && streamMatch) {
      const run = getRun(streamMatch[1]);
      if (!run) return sendJson(res, 404, { error: "unknown run" });
      return streamRun(res, run);
    }

    const eventsMatch = path.match(/^\/runs\/([A-Za-z0-9_-]+)\/events$/);
    if (req.method === "GET" && eventsMatch) {
      const run = getRun(eventsMatch[1]);
      if (!run) return sendJson(res, 404, { error: "unknown run" });
      return sendJson(res, 200, { events: run.events, nextCursor: run.events.length, done: run.done });
    }

    const runMatch = path.match(/^\/runs\/([A-Za-z0-9_-]+)$/);
    if (req.method === "GET" && runMatch) {
      const run = getRun(runMatch[1]);
      if (!run) return sendJson(res, 404, { error: "unknown run" });
      return sendJson(res, 200, { id: run.id, events: run.events, done: run.done, createdAt: run.createdAt });
    }

    if (req.method === "POST" && path === "/voice/tts") {
      const body = await readJson(req);
      const text = String(body.text ?? "").trim();
      if (!text) throw new HttpError(400, "missing text");
      try {
        const audio = await textToSpeech(
          text,
          body.voiceId ? String(body.voiceId) : undefined,
          body.modelId ? String(body.modelId) : undefined,
        );
        res.writeHead(200, { "content-type": "audio/mpeg", "content-length": audio.length });
        return res.end(audio);
      } catch (error) {
        if (error instanceof VoiceError) return sendJson(res, error.status, { error: error.message });
        throw error;
      }
    }

    if (req.method === "POST" && path === "/voice/transcribe") {
      const wav = await readRaw(req);
      try {
        return sendJson(res, 200, await transcribeWav(wav));
      } catch (error) {
        if (error instanceof VoiceError) return sendJson(res, error.status, { error: error.message });
        throw error;
      }
    }

    return sendJson(res, 404, { error: "not found" });
  } catch (error) {
    if (error instanceof HttpError) return sendJson(res, error.status, { error: error.message });
    if (error instanceof MediaError) return sendJson(res, error.status, { error: error.message });
    console.error(error);
    return sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
  }
});

const sockets = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const match = url.pathname.match(/^\/runs\/([A-Za-z0-9_-]+)\/events$/);
  if (!match) {
    socket.destroy();
    return;
  }
  sockets.handleUpgrade(req, socket, head, (ws) => openRunSocket(ws, match[1]));
});

server.listen(port, () => {
  console.log(`sandbox agent on :${port} user=${currentUserId()} workspace=${workspaceDir}`);
});
