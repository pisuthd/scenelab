import * as fs from "node:fs";
import * as path from "node:path";
import * as http from "node:http";
import type { ServerResponse } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { streamChat } from "./agent.js";
import {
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
import { appendMessage, loadHistory, newConversationId } from "./store.js";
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

function systemPrompt(): string {
  return `You are ${currentName()}, a helpful assistant living in user ${currentUserId()}'s scenelab sandbox. Answer concisely. You have tools: shell (full command execution in the sandbox), read_file, write_file, and studio (read/create elements and scenes, read project and takes). Use them to inspect and edit media, run ffmpeg/ffmpeg-skill, and keep the project data in sync.${systemBrief()}`;
}

async function runAgent(run: Run, text: string, conversationId: string): Promise<void> {
  appendMessage(conversationId, { role: "user", content: text, at: new Date().toISOString() });
  const history = loadHistory(conversationId);
  const messages = [
    { role: "system" as const, content: systemPrompt() },
    ...history.map(({ role, content }) => ({ role, content })),
  ];

  let answer = "";
  try {
    for await (const piece of streamChat(messages, new AbortController().signal)) {
      if (piece.error) {
        publish(run, "error", { error: piece.error });
        return;
      }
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
    if (event.kind !== "chunk") {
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
    if (event.kind !== "chunk") cleanup();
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
      const conversationId = String(body.conversationId ?? newConversationId());
      const run = createRun();
      sendJson(res, 202, { runId: run.id, conversationId });
      void runAgent(run, text, conversationId);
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
