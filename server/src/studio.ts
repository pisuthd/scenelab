import { Router, type NextFunction, type Request, type Response } from "express";
import * as fs from "node:fs";
import * as path from "node:path";
import type { CreateElementInput, CreateSceneInput } from "../../app/src/scene/repository.js";
import type { Cut, Element, Project, Scene, Story, StudioDocument, Take, TemplateSeed } from "../../app/src/scene/types.js";
import { openRepository } from "./db.js";
import { currentUser } from "./auth.js";
import { syncProjectSkills, checkpointProject, restoreProject, projectCheckpoint } from "./sandboxes.js";
import { remixInfoForUser } from "./shareDb.js";
import { HttpError } from "./errors.js";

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

interface TemplateManifest {
  id: string;
  name: string;
  description: string;
  starterBrief?: string;
  skills: string[];
  defaults: { aspectRatio: string; resolution: string; duration: number };
  scaffold: TemplateSeed;
}

function templatesDir(): string {
  return process.env.SCENELAB_TEMPLATES_DIR ?? path.resolve(process.cwd(), "..", "templates");
}

function templateRecords(): Record<string, Record<string, unknown>> {
  try {
    const rows = JSON.parse(fs.readFileSync(path.join(dataDir, "templates.json"), "utf8")) as Array<Record<string, unknown>>;
    return Object.fromEntries(rows.map((row) => [String(row.id), row]));
  } catch {
    return {};
  }
}

export function listTemplates(): Array<TemplateManifest & Record<string, unknown>> {
  const root = templatesDir();
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return [];
  }
  const records = templateRecords();
  return entries.flatMap((entry) => {
    const file = path.join(root, entry, "manifest.json");
    try {
      const manifest = JSON.parse(fs.readFileSync(file, "utf8")) as TemplateManifest;
      if (!manifest.id) return [];
      return [{ ...(records[manifest.id] ?? {}), ...manifest }];
    } catch {
      return [];
    }
  });
}

function requireTemplate(templateId: string): TemplateManifest {
  const found = listTemplates().find((template) => template.id === templateId);
  if (!found) throw new HttpError(404, `unknown template: ${templateId}`);
  return found;
}

const dataDir = process.env.SCENELAB_SERVER_DATA_DIR ?? path.resolve(process.cwd(), "data");
export const store = openRepository();

export const TAKE_STALE_MINUTES = 20;
const TAKE_STALE_MS = TAKE_STALE_MINUTES * 60_000;

/** Mark stuck pending/running takes older than the timeout as failed so they can be retried or removed. */
export function reconcileStaleTakes(sceneId?: string): void {
  const cutoff = Date.now() - TAKE_STALE_MS;
  for (const take of store.snapshot().takes) {
    if (sceneId && take.sceneId !== sceneId) continue;
    if (take.status !== "pending" && take.status !== "running") continue;
    const created = Date.parse(take.createdAt);
    if (!Number.isFinite(created) || created > cutoff) continue;
    store.patchTake(take.id, { status: "failed", error: `Timed out after ${TAKE_STALE_MINUTES} minutes` });
  }
}

interface ProjectDocument {
  project: Project;
  stories: Story[];
  scenes: Scene[];
  takes: Take[];
  cuts: Cut[];
  /** Elements are shared per user (and live on the user's media disk), so they roll back too. */
  elements: Element[];
}

function snapshotProjectDocument(projectId: string): ProjectDocument | undefined {
  const doc = store.snapshot();
  const project = doc.projects.find((row) => row.id === projectId);
  if (!project) return undefined;
  const scenes = doc.scenes.filter((row) => row.projectId === projectId);
  const sceneIds = new Set(scenes.map((row) => row.id));
  return {
    project,
    stories: doc.stories.filter((row) => row.projectId === projectId),
    scenes,
    takes: doc.takes.filter((row) => sceneIds.has(row.sceneId)),
    cuts: doc.cuts.filter((row) => row.projectId === projectId),
    elements: doc.elements.filter((row) => row.userId === project.userId),
  };
}

function restoreProjectDocument(projectId: string): boolean {
  const saved = projectCheckpoint(projectId)?.document as ProjectDocument | undefined;
  if (!saved) return false;
  const doc = store.snapshot();
  const currentSceneIds = new Set(doc.scenes.filter((row) => row.projectId === projectId).map((row) => row.id));
  const userId = saved.project.userId;
  const merged: StudioDocument = {
    ...doc,
    projects: [...doc.projects.filter((row) => row.id !== projectId), saved.project],
    stories: [...doc.stories.filter((row) => row.projectId !== projectId), ...saved.stories],
    scenes: [...doc.scenes.filter((row) => row.projectId !== projectId), ...saved.scenes],
    takes: [...doc.takes.filter((row) => !currentSceneIds.has(row.sceneId)), ...saved.takes],
    cuts: [...doc.cuts.filter((row) => row.projectId !== projectId), ...saved.cuts],
    elements: [...doc.elements.filter((row) => row.userId !== userId), ...saved.elements],
  };
  store.importDocument(merged);
  return true;
}

function requireFields(body: Record<string, unknown>, fields: string[]): string | undefined {
  for (const field of fields) {
    if (body[field] === undefined || body[field] === null || body[field] === "") return field;
  }
  return undefined;
}

export function sessionUserId(req: Request): string {
  const user = currentUser(req);
  if (!user) throw new HttpError(401, "sign in");
  return user.id;
}

export function ownedProject(req: Request, id: string): Project {
  const user = currentUser(req);
  const project = store.getProject(id);
  if (!user || !project || project.userId !== user.id) throw new HttpError(404, "no project");
  return project;
}

export function ownedScene(req: Request, id: string): Scene {
  const user = currentUser(req);
  const scene = store.snapshot().scenes.find((row) => row.id === id);
  if (!user || !scene || !isProjectOwner(user.id, scene.projectId)) throw new HttpError(404, "no scene");
  return scene;
}

export function ownedElement(req: Request, id: string): Element {
  const user = currentUser(req);
  const element = store.snapshot().elements.find((row) => row.id === id);
  if (!user || !element || element.userId !== user.id) throw new HttpError(404, "no element");
  return element;
}

export function ownedCut(req: Request, id: string): Cut {
  const user = currentUser(req);
  const cut = store.snapshot().cuts.find((row) => row.id === id);
  if (!user || !cut || !isProjectOwner(user.id, cut.projectId)) throw new HttpError(404, "no cut");
  return cut;
}

export function ownedTake(req: Request, id: string): Take {
  const user = currentUser(req);
  const take = store.getTake(id);
  if (!user || !take) throw new HttpError(404, "no take");
  ownedScene(req, take.sceneId);
  return take;
}

export function ownedStory(req: Request, id: string): Story {
  const user = currentUser(req);
  const story = store.snapshot().stories.find((row) => row.id === id);
  if (!user || !story || !isProjectOwner(user.id, story.projectId)) throw new HttpError(404, "no story");
  return story;
}

function isProjectOwner(userId: string, projectId: string): boolean {
  const project = store.getProject(projectId);
  return Boolean(project && project.userId === userId);
}

function text(value: unknown): string | undefined {
  return value === undefined ? undefined : String(value);
}

export const studioRouter = Router();

studioRouter.get("/templates", wrap(async () => listTemplates()));

studioRouter.get(
  "/projects",
  wrap(async (req) => {
    const userId = sessionUserId(req);
    const remixes = remixInfoForUser(userId);
    const covers = new Map<string, string>();
    for (const element of store.snapshot().elements) {
      if (!element.projectId || covers.has(element.projectId)) continue;
      const ref = element.refs?.find((value) => Boolean(value?.trim()));
      if (ref) covers.set(element.projectId, ref);
    }
    return store.listProjects(userId).map((project) => ({
      ...project,
      remixOf: remixes[project.id],
      coverRef: covers.get(project.id),
    }));
  }),
);

studioRouter.post(
  "/projects",
  wrap(async (req) => {
    const body = req.body ?? {};
    const missing = requireFields(body, ["name"]);
    if (missing) throw new HttpError(400, `missing ${missing}`);
    const templateId = text(body.templateId);
    const template = templateId ? requireTemplate(templateId) : undefined;
    const aspectRatio = text(body.aspectRatio);
    return store.createProject({
      userId: sessionUserId(req),
      name: String(body.name),
      logline: text(body.logline),
      genre: text(body.genre),
      style: text(body.style),
      templateId: template?.id,
      defaults: template
        ? { ...template.defaults, ...(aspectRatio ? { aspectRatio } : {}) }
        : aspectRatio
          ? { aspectRatio, resolution: "720p", duration: 4 }
          : undefined,
      seed: template?.scaffold,
    });
  }),
);

studioRouter.get(
  "/projects/:id",
  wrap(async (req) => ownedProject(req, req.params.id)),
);

studioRouter.patch(
  "/projects/:id",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    const body = req.body ?? {};
    const patch: Partial<Project> = {};
    if ("name" in body) {
      const name = text(body.name);
      if (!name || name.length > 80) throw new HttpError(400, "name must be 1-80 characters");
      patch.name = name;
    }
    if ("logline" in body) patch.logline = text(body.logline);
    if ("genre" in body) patch.genre = text(body.genre);
    if ("style" in body) patch.style = text(body.style);
    if ("aspectRatio" in body) {
      const aspectRatio = text(body.aspectRatio);
      if (!aspectRatio) throw new HttpError(400, "missing aspectRatio");
      patch.aspectRatio = aspectRatio;
    }
    if ("resolution" in body) {
      const resolution = text(body.resolution);
      if (!resolution) throw new HttpError(400, "missing resolution");
      patch.resolution = resolution;
    }
    if ("templateId" in body) {
      const templateId = text(body.templateId);
      if (templateId) requireTemplate(templateId);
      patch.templateId = templateId;
    }
    return store.patchProject(req.params.id, patch);
  }),
);

studioRouter.delete(
  "/projects/:id",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    store.deleteProject(req.params.id);
    return { ok: true };
  }),
);

studioRouter.get(
  "/projects/:id/stories",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    return store.listStories(req.params.id);
  }),
);

studioRouter.post(
  "/projects/:id/stories",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    const title = text(req.body?.title);
    if (!title) throw new HttpError(400, "missing title");
    return store.addStory(req.params.id, { title, summary: text(req.body?.summary) });
  }),
);

studioRouter.patch(
  "/stories/:id",
  wrap(async (req) => {
    ownedStory(req, req.params.id);
    return store.patchStory(req.params.id, req.body ?? {});
  }),
);

studioRouter.delete(
  "/stories/:id",
  wrap(async (req) => {
    ownedStory(req, req.params.id);
    store.deleteStory(req.params.id);
    return { ok: true };
  }),
);

studioRouter.get(
  "/projects/:id/scenes",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    return store.listScenes(req.params.id, text(req.query.storyId));
  }),
);

studioRouter.post(
  "/projects/:id/scenes",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    const storyId = text(req.body?.storyId);
    const title = text(req.body?.title);
    if (!storyId || !title) throw new HttpError(400, "missing storyId or title");
    return store.addScene(storyId, {
      title,
      description: text(req.body?.description),
      location: text(req.body?.location),
      cast: Array.isArray(req.body?.cast) ? req.body.cast.map(String) : undefined,
      duration: req.body?.duration === undefined ? undefined : Number(req.body.duration),
      ratio: text(req.body?.ratio),
      prompt: text(req.body?.prompt),
    } satisfies CreateSceneInput);
  }),
);

studioRouter.patch(
  "/scenes/:id",
  wrap(async (req) => {
    ownedScene(req, req.params.id);
    return store.patchScene(req.params.id, req.body ?? {});
  }),
);

studioRouter.delete(
  "/scenes/:id",
  wrap(async (req) => {
    const scene = ownedScene(req, req.params.id);
    store.deleteScene(scene.id);
    store
      .listScenes(scene.projectId)
      .sort((a, b) => a.order - b.order)
      .forEach((row, index) => store.patchScene(row.id, { order: index }));
    return { ok: true };
  }),
);

studioRouter.get(
  "/projects/:id/elements",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    return store.listElements(sessionUserId(req));
  }),
);

studioRouter.post(
  "/projects/:id/skills",
  wrap(async (req) => {
    const project = ownedProject(req, req.params.id);
    const disk = await syncProjectSkills(project).catch((error) => `error: ${String(error)}`);
    return { ok: true, skillsDisk: disk };
  }),
);

studioRouter.get(
  "/projects/:id/checkpoint",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    return projectCheckpoint(req.params.id) ?? null;
  }),
);

studioRouter.post(
  "/projects/:id/checkpoint",
  wrap(async (req) => {
    const project = ownedProject(req, req.params.id);
    return checkpointProject(project.id, project.userId, snapshotProjectDocument(project.id));
  }),
);

studioRouter.post(
  "/projects/:id/restore",
  wrap(async (req) => {
    const project = ownedProject(req, req.params.id);
    const row = await restoreProject(project.id, project.userId);
    const documentRestored = restoreProjectDocument(project.id);
    return { ...row, documentRestored };
  }),
);

studioRouter.get(
  "/elements",
  wrap(async (req) => store.listElements(sessionUserId(req))),
);

studioRouter.post(
  "/projects/:id/elements",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    const type = text(req.body?.type);
    const name = text(req.body?.name);
    if (!type || !name) throw new HttpError(400, "missing type or name");
    if (!["character", "location", "prop"].includes(type)) throw new HttpError(400, "bad element type");
    return store.addElement(sessionUserId(req), req.params.id, {
      type: type as CreateElementInput["type"],
      name,
      look: text(req.body?.look),
      voice: text(req.body?.voice),
      refs: Array.isArray(req.body?.refs) ? req.body.refs.map(String) : undefined,
    } satisfies CreateElementInput);
  }),
);

studioRouter.patch(
  "/elements/:id",
  wrap(async (req) => {
    ownedElement(req, req.params.id);
    return store.patchElement(req.params.id, req.body ?? {});
  }),
);

studioRouter.delete(
  "/elements/:id",
  wrap(async (req) => {
    ownedElement(req, req.params.id);
    store.deleteElement(req.params.id);
    return { ok: true };
  }),
);

studioRouter.get(
  "/scenes/:id/takes",
  wrap(async (req) => {
    ownedScene(req, req.params.id);
    reconcileStaleTakes(req.params.id);
    return store.listTakes(req.params.id);
  }),
);

studioRouter.delete(
  "/scenes/:sceneId/takes/:takeId",
  wrap(async (req) => {
    const scene = ownedScene(req, req.params.sceneId);
    const take = ownedTake(req, req.params.takeId);
    if (take.sceneId !== scene.id) throw new HttpError(404, "no take");
    reconcileStaleTakes(scene.id);
    const fresh = store.snapshot().takes.find((row) => row.id === take.id);
    if (!fresh) return { ok: true };
    if (fresh.status === "running" || fresh.status === "pending") {
      throw new HttpError(409, "take is still generating");
    }
    store.deleteTake(take.id);
    return { ok: true };
  }),
);

studioRouter.post(
  "/scenes/:id/takes",
  wrap(async (req) => {
    ownedScene(req, req.params.id);
    const count = Math.max(1, Math.min(8, Number(req.body?.count ?? 1) || 1));
    return Array.from({ length: count }, () => store.addTake(req.params.id));
  }),
);

studioRouter.post(
  "/takes/:id/select",
  wrap(async (req) => {
    const take = ownedTake(req, req.params.id);
    return store.selectTake(take.sceneId, take.id);
  }),
);

studioRouter.get(
  "/projects/:id/cut",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    return store.getCut(req.params.id);
  }),
);

studioRouter.post(
  "/projects/:id/cut",
  wrap(async (req) => {
    ownedProject(req, req.params.id);
    return store.buildCut(req.params.id);
  }),
);

studioRouter.patch(
  "/cuts/:id",
  wrap(async (req) => {
    ownedCut(req, req.params.id);
    return store.patchCut(req.params.id, req.body ?? {});
  }),
);
