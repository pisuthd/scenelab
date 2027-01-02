import * as fs from "node:fs";
import * as path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import { buildScenePrompt } from "../../app/src/scene/prompt.js";
import type { Element, Project, Scene, Take } from "../../app/src/scene/types.js";
import type { StudioSnapshot } from "../../computer/sandbox/src/studio.js";
import * as sb from "./sandboxes.js";
import { charge, credits, findUser, refund } from "./auth.js";
import { recordTiming } from "./timings.js";
import { HttpError } from "./errors.js";
import { ownedProject, ownedScene, ownedTake, store } from "./studio.js";

const PRICES = { elementImage: 1, videoPerSecond: 8, render: 0 } as const;

const refCacheDir = process.env.SCENELAB_SERVER_DATA_DIR ?? path.resolve(process.cwd(), "data");

/** Cache generated reference images on the server so thumbnails work when the VM is down. */
function refCacheFile(userId: string, relative: string): string | undefined {
  const normalized = relative.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) return undefined;
  const parts = normalized.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return undefined;
  if (!/\.(png|jpe?g|webp|gif)$/i.test(normalized)) return undefined;
  return path.join(refCacheDir, "ref-cache", userId.replace(/[^A-Za-z0-9_-]/g, "") || "user", ...parts);
}

function contentTypeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".mp4") return "video/mp4";
  return "application/octet-stream";
}

async function cacheRefBuffer(userId: string, relative: string, buffer: Buffer): Promise<void> {
  const file = refCacheFile(userId, relative);
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buffer);
  } catch {
    // cache is best-effort
  }
}

async function cacheRefFromEndpoint(userId: string, endpoint: string, relative: string): Promise<void> {
  if (!refCacheFile(userId, relative)) return;
  try {
    const url = `${endpoint}/files/${relative.split("/").map(encodeURIComponent).join("/")}`;
    const response = await fetch(url, { headers: sb.agentHeaders(userId) });
    if (!response.ok) return;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 8 * 1024 * 1024) return;
    await cacheRefBuffer(userId, relative, buffer);
  } catch {
    // cache is best-effort
  }
}

function requireCredit(userId: string, cents: number, reason: string): void {
  const user = findUser(userId);
  if (!user || cents <= 0) return;
  if (!charge(user.id, cents, reason)) throw new HttpError(402, `insufficient credit for ${reason}`);
}

type Handler = (req: Request, res: Response) => Promise<unknown>;

const wrap =
  (handler: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res)
      .then((value) => {
        if (res.headersSent) return;
        if (value === undefined) res.status(204).end();
        else res.json(value);
      })
      .catch(next);
  };

function snapshot(project: Project): StudioSnapshot {
  const scenes = store.listScenes(project.id);
  const sceneIds = new Set(scenes.map((scene) => scene.id));
  return {
    project: {
      id: project.id,
      userId: project.userId,
      name: project.name,
      logline: project.logline,
      genre: project.genre,
      style: project.style,
      aspectRatio: project.aspectRatio,
      resolution: project.resolution,
    },
    stories: store.listStories(project.id),
    scenes,
    elements: store.listElements(project.userId),
    takes: store
      .snapshot()
      .takes.filter((take) => sceneIds.has(take.sceneId))
      .map((take) => ({
        id: take.id,
        sceneId: take.sceneId,
        takeNo: take.takeNo,
        status: take.status,
        videoPath: take.videoPath,
        selected: take.selected,
      })),
    creditCents: credits(project.userId),
  };
}

async function endpointFor(project: Project): Promise<string> {
  const row = await sb.bootSandbox(project.userId);
  if (!row.endpoint) throw new HttpError(503, "sandbox unavailable");
  return sb.ensureEndpoint(project.userId);
}

async function syncContext(endpoint: string, project: Project): Promise<void> {
  const response = await fetch(`${endpoint}/studio/context`, {
    method: "POST",
    headers: { "content-type": "application/json", ...sb.agentHeaders(project.userId) },
    body: JSON.stringify(snapshot(project)),
  });
  if (!response.ok) throw new HttpError(502, `sync failed ${response.status}`);
}

async function postJson(endpoint: string, path: string, body: unknown, userId: string): Promise<Record<string, unknown>> {
  const response = await fetch(`${endpoint}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...sb.agentHeaders(userId) },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let payload: Record<string, unknown> = {};
  try {
    payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    payload = { error: text.slice(0, 300) };
  }
  if (!response.ok) {
    const detail = String(payload.error ?? text.slice(0, 200));
    const status = response.status >= 400 && response.status < 500 ? response.status : 502;
    throw new HttpError(status, response.status === 400 ? detail : `sandbox ${path} failed ${response.status}: ${detail}`);
  }
  return payload;
}

interface PendingOp {
  kind:
    | "project.update"
    | "elements.create"
    | "elements.update"
    | "scenes.create"
    | "scenes.update"
    | "scenes.updateBatch"
    | "scenes.delete"
    | "scenes.reorder"
    | "plan.create"
    | "references.generate"
    | "takes.generate"
    | "cut.render";
  payload: Record<string, unknown>;
}

function pick(source: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) if (source[key] !== undefined) out[key] = source[key];
  return out;
}

/** Apply studio mutations queued by the sandbox agent, then clear the queue. */
async function flushPending(project: Project, endpoint: string): Promise<void> {
  const response = await fetch(`${endpoint}/studio/pending`, { headers: sb.agentHeaders(project.userId) });
  if (!response.ok) return;
  const { ops } = (await response.json()) as { ops: PendingOp[] };
  const keyMap = new Map<string, { id: string; token: string; name: string }>();
  const findElementByName = (name: string) =>
    store.listElements(project.userId).find((row) => row.name.toLowerCase() === name.toLowerCase());
  const resolveKey = (key: string) => {
    const mapped = keyMap.get(key);
    if (mapped) return mapped;
    const existing = findElementByName(key);
    return existing ? { id: existing.id, token: existing.token, name: existing.name } : undefined;
  };

  for (const op of ops) {
    if (op.kind === "project.update") {
      store.patchProject(project.id, pick(op.payload, ["name", "logline", "genre", "style"]) as Partial<Project>);
    }
    if (op.kind === "elements.create") {
      const type = ["character", "location", "prop"].includes(String(op.payload.type)) ? String(op.payload.type) : "character";
      store.addElement(project.userId, project.id, {
        type: type as "character" | "location" | "prop",
        name: String(op.payload.name ?? "element"),
        look: op.payload.look ? String(op.payload.look) : undefined,
        voice: op.payload.voice ? String(op.payload.voice) : undefined,
      });
    }
    if (op.kind === "elements.update") {
      const element = store.snapshot().elements.find((row) => row.id === op.payload.id && row.userId === project.userId);
      if (element) store.patchElement(element.id, pick(op.payload, ["name", "look", "voice"]) as Record<string, unknown>);
    }
    if (op.kind === "scenes.create") {
      const stories = store.listStories(project.id);
      let storyId = op.payload.storyId ? String(op.payload.storyId) : stories[0]?.id;
      if (!storyId) storyId = store.addStory(project.id, { title: "Story 1" }).id;
      store.addScene(storyId, {
        title: String(op.payload.title ?? "Scene"),
        description: op.payload.description ? String(op.payload.description) : undefined,
        location: op.payload.location ? String(op.payload.location) : undefined,
        cast: Array.isArray(op.payload.cast) ? op.payload.cast.map(String) : undefined,
        duration: Number(op.payload.duration ?? 4),
        ratio: String(op.payload.ratio ?? "16:9"),
        prompt: String(op.payload.prompt ?? ""),
      });
    }
    if (op.kind === "scenes.update") {
      const scene = store.snapshot().scenes.find((row) => row.id === op.payload.id && row.projectId === project.id);
      if (scene) store.patchScene(scene.id, pick(op.payload, ["title", "description", "location", "prompt", "duration", "ratio", "cast"]) as Record<string, unknown>);
    }
    if (op.kind === "plan.create") {
      const planStarted = Date.now();
      const elements = Array.isArray(op.payload.elements) ? (op.payload.elements as Array<Record<string, unknown>>) : [];
      for (const raw of elements) {
        const key = String(raw.key ?? raw.name ?? "");
        const name = String(raw.name ?? raw.key ?? "element");
        const type = ["character", "location", "prop"].includes(String(raw.type)) ? String(raw.type) : "character";
        const look = [raw.look ? String(raw.look) : "", raw.wardrobe ? `wardrobe: ${String(raw.wardrobe)}` : ""]
          .filter(Boolean)
          .join("; ");
        let element = findElementByName(name);
        if (!element) {
          element = store.addElement(project.userId, project.id, {
            type: type as "character" | "location" | "prop",
            name,
            look: look || undefined,
            voice: raw.voice ? String(raw.voice) : undefined,
          });
        }
        if (key) keyMap.set(key, { id: element.id, token: element.token, name: element.name });
      }
      if (op.payload.replace) {
        for (const existing of store.listScenes(project.id)) store.deleteScene(existing.id);
      }
      let storyId = store.listStories(project.id)[0]?.id;
      if (!storyId) storyId = store.addStory(project.id, { title: "Story 1" }).id;
      const scenes = Array.isArray(op.payload.scenes) ? (op.payload.scenes as Array<Record<string, unknown>>) : [];
      for (const raw of scenes) {
        const castKeys = Array.isArray(raw.castKeys) ? raw.castKeys.map(String) : [];
        const cast = castKeys.map((key) => resolveKey(key)?.id).filter((id): id is string => Boolean(id));
        const locationRef = raw.locationKey ? resolveKey(String(raw.locationKey)) : undefined;
        const location = locationRef?.token ?? locationRef?.name ?? (raw.location ? String(raw.location) : undefined);
        const description = [raw.beat, raw.shot, raw.dialogue ? `Dialogue: ${raw.dialogue}` : ""]
          .filter(Boolean)
          .map(String)
          .join(" | ");
        const prompt = String(raw.videoPrompt ?? raw.imagePrompt ?? raw.prompt ?? "");
        store.addScene(storyId, {
          title: String(raw.title ?? "Scene"),
          description: description || undefined,
          location,
          cast,
          duration: Number(raw.duration ?? 4),
          ratio: String(raw.ratio ?? project.aspectRatio ?? "16:9"),
          prompt,
        });
      }
      recordTiming("plan", Date.now() - planStarted, { elements: elements.length, scenes: scenes.length });
    }
    if (op.kind === "scenes.updateBatch" && Array.isArray(op.payload.scenes)) {
      for (const raw of op.payload.scenes as Array<Record<string, unknown>>) {
        const scene = store.snapshot().scenes.find((row) => row.id === raw.id && row.projectId === project.id);
        if (!scene) continue;
        const patch = pick(raw, ["title", "location", "prompt", "duration", "ratio", "cast"]);
        if (raw.beat !== undefined || raw.shot !== undefined || raw.dialogue !== undefined) {
          patch.description = [raw.beat, raw.shot, raw.dialogue ? `Dialogue: ${raw.dialogue}` : ""]
            .filter(Boolean)
            .map(String)
            .join(" | ");
        }
        if (typeof patch.prompt === "string" && patch.prompt !== scene.prompt) patch.promptStatus = "draft";
        store.patchScene(scene.id, patch as Record<string, unknown>);
      }
    }
    if (op.kind === "scenes.delete" && Array.isArray(op.payload.sceneIds)) {
      for (const sceneId of op.payload.sceneIds.map(String)) {
        const scene = store.snapshot().scenes.find((row) => row.id === sceneId && row.projectId === project.id);
        if (scene) store.deleteScene(scene.id);
      }
      store
        .listScenes(project.id)
        .sort((a, b) => a.order - b.order)
        .forEach((scene, index) => store.patchScene(scene.id, { order: index }));
    }
    if (op.kind === "scenes.reorder" && Array.isArray(op.payload.sceneIds)) {
      op.payload.sceneIds.map(String).forEach((sceneId, index) => {
        const scene = store.snapshot().scenes.find((row) => row.id === sceneId && row.projectId === project.id);
        if (scene) store.patchScene(scene.id, { order: index });
      });
    }
    if (op.kind === "references.generate") {
      const keys = Array.isArray(op.payload.elementKeys) ? op.payload.elementKeys.map(String) : [];
      const ids = Array.isArray(op.payload.elementIds) ? op.payload.elementIds.map(String) : [];
      const force = Boolean(op.payload.force);
      const seen = new Set<string>();
      const wanted: Element[] = [];
      const add = (element?: Element) => {
        if (element && !seen.has(element.id)) {
          seen.add(element.id);
          wanted.push(element);
        }
      };
      for (const key of keys) {
        const ref = resolveKey(key);
        add(ref ? store.listElements(project.userId).find((row) => row.id === ref.id) : undefined);
      }
      for (const id of ids) add(store.listElements(project.userId).find((row) => row.id === id));
      for (const element of wanted) {
        if (!force && element.refs.length > 0) continue;
        let charged = false;
        try {
          requireCredit(project.userId, PRICES.elementImage, "element reference");
          charged = true;
          const result = await postJson(
            endpoint,
            "/studio/element-ref",
            { prompt: element.look ?? element.name, refs: element.refs, elementId: element.id },
            project.userId,
          );
          const relative = String(result.path ?? "");
          if (relative) {
            store.patchElement(element.id, { refs: [...element.refs, relative] });
            await cacheRefFromEndpoint(project.userId, endpoint, relative);
          }
        } catch {
          if (charged) {
            const user = findUser(project.userId);
            if (user) refund(user.id, PRICES.elementImage, "element reference failed");
          }
        }
      }
    }
    if (op.kind === "takes.generate" && Array.isArray(op.payload.sceneIds)) {
      const elements = store.listElements(project.userId);
      for (const sceneId of op.payload.sceneIds.map(String)) {
        const scene = store.snapshot().scenes.find((row) => row.id === sceneId && row.projectId === project.id);
        if (!scene || scene.promptStatus !== "approved") continue;
        const cents = PRICES.videoPerSecond * Math.max(1, scene.duration);
        const take = store.addTake(scene.id);
        let started = false;
        try {
          requireCredit(project.userId, cents, "take");
          started = true;
          const built = buildScenePrompt(scene, elements, project.style);
          store.patchTake(take.id, { status: "running" });
          const result = await postJson(
            endpoint,
            "/studio/take",
            {
              sceneId: scene.id,
              takeId: take.id,
              prompt: built.prompt,
              references: built.references,
              duration: scene.duration,
              ratio: scene.ratio,
              resolution: project.resolution,
            },
            project.userId,
          );
          store.patchTake(take.id, {
            status: "completed",
            jobId: result.jobId ? String(result.jobId) : undefined,
            videoPath: result.path ? String(result.path) : undefined,
            videoUrl: result.path
              ? `/api/projects/${project.id}/assets/${String(result.path).split("/").map(encodeURIComponent).join("/")}`
              : undefined,
          });
        } catch (error) {
          if (started) {
            store.patchTake(take.id, { status: "failed", error: error instanceof Error ? error.message : String(error) });
            const user = findUser(project.userId);
            if (user) refund(user.id, cents, "take failed");
          } else {
            store.deleteTake(take.id);
          }
        }
      }
    }
    if (op.kind === "cut.render") {
      const cut = store.buildCut(project.id);
      if (op.payload.completed) {
        store.patchCut(cut.id, {
          status: "rendered",
          output: String(op.payload.output ?? `generated/cuts/${project.id}.mp4`),
        });
        continue;
      }
      if (cut.entries.length > 0) {
        const takes = store.snapshot().takes;
        const entries = cut.entries.flatMap((entry) => {
          const take = takes.find((row) => row.id === entry.takeId);
          if (!take?.videoPath) return [];
          return [{ path: take.videoPath, in: entry.in, out: entry.out }];
        });
        if (entries.length > 0) {
          const output = `generated/cuts/${project.id}.mp4`;
          try {
            const result = await postJson(endpoint, "/studio/render", { entries, output }, project.userId);
            store.patchCut(cut.id, { status: "rendered", output: String(result.path ?? output) });
          } catch {
            // Keep the cut as draft if rendering fails; the user can retry from the UI.
          }
        }
      }
    }
  }
  if (ops.length > 0) {
    await fetch(`${endpoint}/studio/pending/clear`, { method: "POST", headers: sb.agentHeaders(project.userId) }).catch(
      () => undefined,
    );
  }
}

export const studioMediaRouter = Router();

  studioMediaRouter.post(
  "/projects/:id/sync",
  wrap(async (req) => {
    const project = ownedProject(req, req.params.id);
    // Boot first: a first-ever project must attach its template skills after the VM exists.
    const endpoint = await endpointFor(project);
    await sb.syncProjectSkills(project).catch(() => undefined);
    await flushPending(project, endpoint);
    await syncContext(endpoint, project);
    return { ok: true, endpoint };
  }),
);

studioMediaRouter.post(
  "/projects/:id/chat",
  wrap(async (req) => {
    const project = ownedProject(req, req.params.id);
    const text = String(req.body?.text ?? "").trim();
    if (!text) throw new HttpError(400, "missing text");
    const sceneId = req.body?.sceneId ? String(req.body.sceneId) : undefined;
    const endpoint = await endpointFor(project);
    await syncContext(endpoint, project);
    return sb.chat(project.userId, text, sceneId);
  }),
);

studioMediaRouter.get("/projects/:id/stream/:runId", async (req, res) => {
  try {
    const project = ownedProject(req, req.params.id);
    const endpoint = await endpointFor(project);
    const upstream = await fetch(`${endpoint}/stream/${req.params.runId}`, {
      headers: sb.agentHeaders(project.userId),
    });
    if (!upstream.ok || !upstream.body) {
      res.writeHead(upstream.status);
      return res.end();
    }
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    });
    const reader = upstream.body.getReader();
    const started = Date.now();
    let firstTokenMs: number | null = null;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        if (firstTokenMs === null && chunk.toString("utf8").includes('"kind":"chunk"')) {
          firstTokenMs = Date.now() - started;
        }
        res.write(chunk);
      }
    } finally {
      reader.releaseLock();
      recordTiming("chat", Date.now() - started, { firstTokenMs });
    }
    return res.end();
  } catch (error) {
    if (res.headersSent) return;
    const status = error instanceof HttpError ? error.status : 500;
    res.writeHead(status, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  }
});

studioMediaRouter.post(
  "/projects/:id/elements/:elementId/ref",
  wrap(async (req) => {
    const project = ownedProject(req, req.params.id);
    const element = store.listElements(project.userId).find((row) => row.id === req.params.elementId);
    if (!element) throw new HttpError(404, "no element");
    const model = String(req.body?.model ?? "").trim();
    if (model && model !== "muse-image-2") throw new HttpError(400, `unsupported image model: ${model}`);
    const prompt = String(req.body?.prompt ?? element.look ?? "").trim();
    if (!prompt) throw new HttpError(400, "missing prompt");
    requireCredit(project.userId, PRICES.elementImage, "element reference");

    const endpoint = await endpointFor(project);
    await syncContext(endpoint, project);
    const result = await postJson(
      endpoint,
      "/studio/element-ref",
      {
        prompt,
        refs: element.refs,
        elementId: element.id,
      },
      project.userId,
    );
    const relative = String(result.path ?? "");
    store.patchElement(element.id, { refs: [...element.refs, relative] });
    if (relative) await cacheRefFromEndpoint(project.userId, endpoint, relative);
    return { ...result, element: store.listElements(project.userId).find((row) => row.id === element.id) };
  }),
);

function validateVideoModel(raw: unknown): string {
  const model = String(raw ?? "").trim();
  if (!model || model === "muse-video-2") return "muse-video-2";
  throw new HttpError(400, `unsupported video model: ${model}`);
}

async function runTakeGeneration(take: Take, scene: Scene, project: Project, model: string): Promise<Take> {
  if (scene.promptStatus !== "approved") throw new HttpError(409, "approve the prompt before generating");
  const elements = store.listElements(project.userId);
  const cents = PRICES.videoPerSecond * Math.max(1, scene.duration);
  void model;
  let started = false;
  try {
    requireCredit(project.userId, cents, "take");
    started = true;
    const built = buildScenePrompt(scene, elements, project.style);
    const endpoint = await endpointFor(project);
    await syncContext(endpoint, project);
    store.patchTake(take.id, { status: "running" });
    const result = await postJson(
      endpoint,
      "/studio/take",
      {
        sceneId: scene.id,
        takeId: take.id,
        prompt: built.prompt,
        references: built.references,
        duration: scene.duration,
        ratio: scene.ratio,
        resolution: project.resolution,
      },
      project.userId,
    );
    return store.patchTake(take.id, {
      status: "completed",
      jobId: result.jobId ? String(result.jobId) : undefined,
      videoPath: result.path ? String(result.path) : undefined,
      videoUrl: result.path
        ? `/api/projects/${project.id}/assets/${String(result.path).split("/").map(encodeURIComponent).join("/")}`
        : undefined,
    });
  } catch (error) {
    if (started) {
      store.patchTake(take.id, {
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      });
      const user = findUser(project.userId);
      if (user) refund(user.id, cents, "take failed");
    } else {
      store.deleteTake(take.id);
    }
    throw error;
  }
}

studioMediaRouter.post(
  "/scenes/:sceneId/takes/generate",
  wrap(async (req) => {
    const model = validateVideoModel(req.body?.model);
    const scene = ownedScene(req, req.params.sceneId);
    const project = ownedProject(req, scene.projectId);
    if (scene.promptStatus !== "approved") throw new HttpError(409, "approve the prompt before generating");
    const take = store.addTake(scene.id);
    // Generation can outlast CloudFront's origin timeout, so return immediately
    // and let the client poll the take status.
    void runTakeGeneration(take, scene, project, model).catch((error) =>
      console.warn(`take ${take.id} failed: ${error instanceof Error ? error.message : String(error)}`),
    );
    return take;
  }),
);

studioMediaRouter.post(
  "/scenes/:sceneId/takes/:takeId/generate",
  wrap(async (req) => {
    const model = validateVideoModel(req.body?.model);
    const take = ownedTake(req, req.params.takeId);
    const scene = ownedScene(req, req.params.sceneId);
    if (scene.id !== take.sceneId) throw new HttpError(404, "no scene");
    const project = ownedProject(req, scene.projectId);
    store.patchTake(take.id, { status: "pending", error: "" });
    void runTakeGeneration(take, scene, project, model).catch((error) =>
      console.warn(`take ${take.id} failed: ${error instanceof Error ? error.message : String(error)}`),
    );
    return store.getTake(take.id) ?? take;
  }),
);

studioMediaRouter.post(
  "/projects/:id/render",
  wrap(async (req) => {
    const project = ownedProject(req, req.params.id);
    // Always rebuild the cut so scene reorders are respected.
    const cut = store.buildCut(project.id);
    if (cut.entries.length === 0) throw new HttpError(400, "no selected takes to render");

    const scenes = store.listScenes(project.id);
    const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
    const takes = store.snapshot().takes;
    const missing: string[] = [];
    const entries = cut.entries.flatMap((entry) => {
      const take = takes.find((row) => row.id === entry.takeId);
      if (!take?.videoPath) {
        const scene = sceneById.get(entry.sceneId);
        const index = scenes.findIndex((row) => row.id === entry.sceneId);
        missing.push(scene ? `Scene ${index + 1} "${scene.title}"` : entry.sceneId);
        return [];
      }
      return [{ path: take.videoPath, in: entry.in, out: entry.out }];
    });
    if (missing.length > 0) {
      throw new HttpError(
        400,
        `cannot render: missing media for ${missing.join(", ")}. Generate or select a completed take, or remove the scene.`,
      );
    }
    if (entries.length === 0) throw new HttpError(400, "selected takes have no media yet");

    const output = `generated/cuts/${project.id}.mp4`;
    const endpoint = await endpointFor(project);
    await syncContext(endpoint, project);
    const result = await postJson(endpoint, "/studio/render", { entries, output }, project.userId);
    const relative = String(result.path ?? output);
    const updated = store.patchCut(cut.id, { status: "rendered", output: relative });
    return {
      ...updated,
      url: `/api/projects/${project.id}/assets/${relative}`,
      check: result.check ?? undefined,
      missing: entries.length !== cut.entries.length,
    };
  }),
);

studioMediaRouter.get(
  "/projects/:id/assets/*",
  wrap(async (req, res) => {
    const project = ownedProject(req, req.params.id);
    const relative = String(req.params[0] ?? "");
    const cached = refCacheFile(project.userId, relative);
    if (cached && fs.existsSync(cached) && fs.statSync(cached).isFile()) {
      const data = fs.readFileSync(cached);
      res.writeHead(200, {
        "content-type": contentTypeFor(cached),
        "content-length": data.length,
        "cache-control": "private, max-age=60",
      });
      return res.end(data);
    }
    const endpoint = await endpointFor(project);
    const upstream = await fetch(`${endpoint}/files/${relative.split("/").map(encodeURIComponent).join("/")}`, {
      headers: sb.agentHeaders(project.userId),
    });
    if (!upstream.ok || !upstream.body) {
      res.writeHead(upstream.status);
      return res.end();
    }
    const upstreamType = upstream.headers.get("content-type") ?? "application/octet-stream";
    if (cached && upstreamType.startsWith("image/")) {
      const buffer = Buffer.from(await upstream.arrayBuffer());
      await cacheRefBuffer(project.userId, relative, buffer);
      res.writeHead(upstream.status, {
        "content-type": upstreamType,
        "content-length": buffer.length,
        "cache-control": "private, max-age=60",
      });
      return res.end(buffer);
    }
    res.writeHead(upstream.status, { "content-type": upstreamType });
    const reader = upstream.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    return res.end();
  }),
);
