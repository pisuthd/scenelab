import { Router, type NextFunction, type Request, type Response } from "express";
import { buildScenePrompt } from "../../app/src/scene/prompt.js";
import type { Project } from "../../app/src/scene/types.js";
import type { StudioSnapshot } from "../../computer/sandbox/src/studio.js";
import * as sb from "./sandboxes.js";
import { charge, findUser, refund } from "./auth.js";
import { HttpError } from "./errors.js";
import { store } from "./studio.js";

const PRICES = { elementRef: 10, take: 100, render: 0 } as const;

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

function requireProject(id: string): Project {
  const project = store.getProject(id);
  if (!project) throw new HttpError(404, "no project");
  return project;
}

function snapshot(project: Project): StudioSnapshot {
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
    scenes: store.listScenes(project.id),
    elements: store.listElements(project.id),
  };
}

async function endpointFor(project: Project): Promise<string> {
  const row = await sb.bootSandbox(project.userId);
  if (!row.endpoint) throw new HttpError(503, "sandbox unavailable");
  return row.endpoint;
}

async function syncContext(endpoint: string, project: Project): Promise<void> {
  const response = await fetch(`${endpoint}/studio/context`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(snapshot(project)),
  });
  if (!response.ok) throw new HttpError(502, `sync failed ${response.status}`);
}

async function postJson(endpoint: string, path: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(`${endpoint}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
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
    throw new HttpError(502, `sandbox ${path} failed ${response.status}: ${String(payload.error ?? text.slice(0, 200))}`);
  }
  return payload;
}

export const studioMediaRouter = Router();

studioMediaRouter.post(
  "/projects/:id/sync",
  wrap(async (req) => {
    const project = requireProject(req.params.id);
    const endpoint = await endpointFor(project);
    await syncContext(endpoint, project);
    return { ok: true, endpoint };
  }),
);

studioMediaRouter.post(
  "/projects/:id/chat",
  wrap(async (req) => {
    const project = requireProject(req.params.id);
    const text = String(req.body?.text ?? "").trim();
    if (!text) throw new HttpError(400, "missing text");
    const endpoint = await endpointFor(project);
    await syncContext(endpoint, project);
    return sb.chat(project.userId, text);
  }),
);

studioMediaRouter.get("/projects/:id/stream/:runId", async (req, res) => {
  try {
    const project = requireProject(req.params.id);
    const endpoint = await endpointFor(project);
    const upstream = await fetch(`${endpoint}/stream/${req.params.runId}`);
    if (!upstream.ok || !upstream.body) {
      res.writeHead(upstream.status);
      return res.end();
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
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
    const project = requireProject(req.params.id);
    const element = store.listElements(project.id).find((row) => row.id === req.params.elementId);
    if (!element) throw new HttpError(404, "no element");
    const prompt = String(req.body?.prompt ?? element.look ?? "").trim();
    if (!prompt) throw new HttpError(400, "missing prompt");
    requireCredit(project.userId, PRICES.elementRef, "element reference");

    const endpoint = await endpointFor(project);
    await syncContext(endpoint, project);
    const result = await postJson(endpoint, "/studio/element-ref", {
      prompt,
      refs: element.refs,
      elementId: element.id,
    });
    const relative = String(result.path ?? "");
    store.patchElement(element.id, { refs: [...element.refs, relative] });
    return { ...result, element: store.listElements(project.id).find((row) => row.id === element.id) };
  }),
);

studioMediaRouter.post(
  "/scenes/:sceneId/takes/:takeId/generate",
  wrap(async (req) => {
    const take = store.getTake(req.params.takeId);
    if (!take) throw new HttpError(404, "no take");
    const project = requireProject(sceneProjectId(take.sceneId));
    const scene = store.listScenes(project.id).find((row) => row.id === req.params.sceneId);
    if (!scene || scene.id !== take.sceneId) throw new HttpError(404, "no scene");

    const elements = store.listElements(project.id);
    requireCredit(project.userId, PRICES.take, "take");
    const built = buildScenePrompt(scene, elements, project.style);
    const endpoint = await endpointFor(project);
    await syncContext(endpoint, project);
    store.patchTake(take.id, { status: "running" });
    try {
      const result = await postJson(endpoint, "/studio/take", {
        sceneId: scene.id,
        takeId: take.id,
        prompt: built.prompt,
        references: built.references,
        duration: scene.duration,
        ratio: scene.ratio,
        resolution: project.resolution,
      });
      return store.patchTake(take.id, {
        status: "completed",
        jobId: result.jobId ? String(result.jobId) : undefined,
        videoPath: result.path ? String(result.path) : undefined,
        videoUrl: result.url ? `${endpoint}${String(result.url)}` : undefined,
      });
    } catch (error) {
      store.patchTake(take.id, {
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      });
      const user = findUser(project.userId);
      if (user) refund(user.id, PRICES.take, "take failed");
      throw error;
    }
  }),
);

studioMediaRouter.post(
  "/projects/:id/render",
  wrap(async (req) => {
    const project = requireProject(req.params.id);
    let cut = store.getCut(project.id);
    if (!cut || cut.entries.length === 0) cut = store.buildCut(project.id);
    if (cut.entries.length === 0) throw new HttpError(400, "no selected takes to render");

    const takes = store.snapshot().takes;
    const entries = cut.entries.flatMap((entry) => {
      const take = takes.find((row) => row.id === entry.takeId);
      if (!take?.videoPath) return [];
      return [{ path: take.videoPath, in: entry.in, out: entry.out }];
    });
    if (entries.length === 0) throw new HttpError(400, "selected takes have no media yet");

    const output = `generated/cuts/${project.id}.mp4`;
    const endpoint = await endpointFor(project);
    await syncContext(endpoint, project);
    const result = await postJson(endpoint, "/studio/render", { entries, output });
    const relative = String(result.path ?? output);
    const updated = store.patchCut(cut.id, { status: "rendered", output: relative });
    return {
      ...updated,
      url: `/api/projects/${project.id}/assets/${relative}`,
      missing: entries.length !== cut.entries.length,
    };
  }),
);

studioMediaRouter.get(
  "/projects/:id/assets/*",
  wrap(async (req, res) => {
    const project = requireProject(req.params.id);
    const relative = String(req.params[0] ?? "");
    const endpoint = await endpointFor(project);
    const upstream = await fetch(`${endpoint}/files/${relative.split("/").map(encodeURIComponent).join("/")}`);
    if (!upstream.ok || !upstream.body) {
      res.writeHead(upstream.status);
      return res.end();
    }
    res.writeHead(upstream.status, {
      "content-type": upstream.headers.get("content-type") ?? "application/octet-stream",
    });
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

function sceneProjectId(sceneId: string): string {
  for (const scene of store.snapshot().scenes) {
    if (scene.id === sceneId) return scene.projectId;
  }
  return "";
}
