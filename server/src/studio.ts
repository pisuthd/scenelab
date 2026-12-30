import { Router, type NextFunction, type Request, type Response } from "express";
import * as fs from "node:fs";
import * as path from "node:path";
import { StudioStore } from "../../app/src/scene/store.js";
import type { CreateElementInput, CreateSceneInput } from "../../app/src/scene/store.js";
import type { TemplateSeed } from "../../app/src/scene/types.js";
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
      return [{ ...manifest, ...(records[manifest.id] ?? {}) }];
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
export const store = new StudioStore(path.join(dataDir, "studio.json"));

function requireFields(body: Record<string, unknown>, fields: string[]): string | undefined {
  for (const field of fields) {
    if (body[field] === undefined || body[field] === null || body[field] === "") return field;
  }
  return undefined;
}

function text(value: unknown): string | undefined {
  return value === undefined ? undefined : String(value);
}

export const studioRouter = Router();

studioRouter.get("/templates", wrap(async () => listTemplates()));

studioRouter.get(
  "/projects",
  wrap(async (req) => store.listProjects(text(req.query.userId))),
);

studioRouter.post(
  "/projects",
  wrap(async (req) => {
    const body = req.body ?? {};
    const missing = requireFields(body, ["userId", "name"]);
    if (missing) throw new HttpError(400, `missing ${missing}`);
    const templateId = text(body.templateId);
    const template = templateId ? requireTemplate(templateId) : undefined;
    return store.createProject({
      userId: String(body.userId),
      name: String(body.name),
      logline: text(body.logline),
      genre: text(body.genre),
      style: text(body.style),
      templateId: template?.id,
      defaults: template?.defaults,
      seed: template?.scaffold,
    });
  }),
);

studioRouter.get(
  "/projects/:id",
  wrap(async (req) => {
    const project = store.getProject(req.params.id);
    if (!project) throw new HttpError(404, "no project");
    return project;
  }),
);

studioRouter.patch(
  "/projects/:id",
  wrap(async (req) => store.patchProject(req.params.id, req.body ?? {})),
);

studioRouter.delete(
  "/projects/:id",
  wrap(async (req) => {
    store.deleteProject(req.params.id);
    return { ok: true };
  }),
);

studioRouter.get(
  "/projects/:id/stories",
  wrap(async (req) => store.listStories(req.params.id)),
);

studioRouter.post(
  "/projects/:id/stories",
  wrap(async (req) => {
    const title = text(req.body?.title);
    if (!title) throw new HttpError(400, "missing title");
    return store.addStory(req.params.id, { title, summary: text(req.body?.summary) });
  }),
);

studioRouter.patch(
  "/stories/:id",
  wrap(async (req) => store.patchStory(req.params.id, req.body ?? {})),
);

studioRouter.delete(
  "/stories/:id",
  wrap(async (req) => {
    store.deleteStory(req.params.id);
    return { ok: true };
  }),
);

studioRouter.get(
  "/projects/:id/scenes",
  wrap(async (req) => store.listScenes(req.params.id, text(req.query.storyId))),
);

studioRouter.post(
  "/projects/:id/scenes",
  wrap(async (req) => {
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
  wrap(async (req) => store.patchScene(req.params.id, req.body ?? {})),
);

studioRouter.delete(
  "/scenes/:id",
  wrap(async (req) => {
    store.deleteScene(req.params.id);
    return { ok: true };
  }),
);

studioRouter.get(
  "/projects/:id/elements",
  wrap(async (req) => store.listElements(req.params.id)),
);

studioRouter.post(
  "/projects/:id/elements",
  wrap(async (req) => {
    const type = text(req.body?.type);
    const name = text(req.body?.name);
    if (!type || !name) throw new HttpError(400, "missing type or name");
    if (!["character", "location", "prop"].includes(type)) throw new HttpError(400, "bad element type");
    return store.addElement(req.params.id, {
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
  wrap(async (req) => store.patchElement(req.params.id, req.body ?? {})),
);

studioRouter.delete(
  "/elements/:id",
  wrap(async (req) => {
    store.deleteElement(req.params.id);
    return { ok: true };
  }),
);

studioRouter.get(
  "/scenes/:id/takes",
  wrap(async (req) => store.listTakes(req.params.id)),
);

studioRouter.post(
  "/scenes/:id/takes",
  wrap(async (req) => {
    const count = Math.max(1, Math.min(8, Number(req.body?.count ?? 1) || 1));
    return Array.from({ length: count }, () => store.addTake(req.params.id));
  }),
);

studioRouter.post(
  "/takes/:id/select",
  wrap(async (req) => store.selectTake(String(req.body?.sceneId ?? ""), req.params.id)),
);

studioRouter.get(
  "/projects/:id/cut",
  wrap(async (req) => store.getCut(req.params.id)),
);

studioRouter.post(
  "/projects/:id/cut",
  wrap(async (req) => store.buildCut(req.params.id)),
);

studioRouter.patch(
  "/cuts/:id",
  wrap(async (req) => store.patchCut(req.params.id, req.body ?? {})),
);
