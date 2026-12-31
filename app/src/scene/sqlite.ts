import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { buildCutEntries } from "./edl.js";
import type {
  Cut,
  Element,
  Project,
  Scene,
  StudioDocument,
  Story,
  Take,
} from "./types.js";
import type {
  CreateElementInput,
  CreateProjectInput,
  CreateSceneInput,
  SceneRepository,
} from "./repository.js";

export function newId(prefix: string): string {
  return `${prefix}${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function now(): string {
  return new Date().toISOString();
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  logline TEXT,
  genre TEXT,
  style TEXT,
  aspect_ratio TEXT NOT NULL DEFAULT '16:9',
  resolution TEXT NOT NULL DEFAULT '720p',
  template_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  "order" INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS scenes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  story_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  location TEXT,
  cast TEXT NOT NULL DEFAULT '[]',
  duration INTEGER NOT NULL DEFAULT 5,
  ratio TEXT NOT NULL DEFAULT '16:9',
  prompt TEXT NOT NULL DEFAULT '',
  prompt_status TEXT NOT NULL DEFAULT 'draft',
  "order" INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS takes (
  id TEXT PRIMARY KEY,
  scene_id TEXT NOT NULL,
  take_no INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  job_id TEXT,
  video_url TEXT,
  video_path TEXT,
  error TEXT,
  selected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS elements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT '',
  project_id TEXT NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  look TEXT,
  voice TEXT,
  refs TEXT NOT NULL DEFAULT '[]',
  token TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cuts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  entries TEXT NOT NULL DEFAULT '[]',
  music TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  output TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_stories_project ON stories(project_id);
CREATE INDEX IF NOT EXISTS idx_scenes_project ON scenes(project_id);
CREATE INDEX IF NOT EXISTS idx_takes_scene ON takes(scene_id);
CREATE INDEX IF NOT EXISTS idx_elements_project ON elements(project_id);
CREATE INDEX IF NOT EXISTS idx_elements_user ON elements(user_id);
`;

interface ProjectRow {
  id: string;
  user_id: string;
  name: string;
  logline: string | null;
  genre: string | null;
  style: string | null;
  aspect_ratio: string;
  resolution: string;
  template_id: string | null;
  created_at: string;
  updated_at: string;
}

interface SceneRow {
  id: string;
  project_id: string;
  story_id: string;
  title: string;
  description: string | null;
  location: string | null;
  cast: string;
  duration: number;
  ratio: string;
  prompt: string;
  prompt_status: string;
  order: number;
}

interface TakeRow {
  id: string;
  scene_id: string;
  take_no: number;
  status: string;
  job_id: string | null;
  video_url: string | null;
  video_path: string | null;
  error: string | null;
  selected: number;
  created_at: string;
}

interface ElementRow {
  id: string;
  user_id: string;
  project_id: string;
  type: string;
  name: string;
  look: string | null;
  voice: string | null;
  refs: string;
  token: string;
}

interface CutRow {
  id: string;
  project_id: string;
  entries: string;
  music: string | null;
  status: string;
  output: string | null;
  created_at: string;
}

function text(value: string | null): string | undefined {
  return value === null ? undefined : value;
}

function projectFrom(row: ProjectRow): Project {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    logline: text(row.logline),
    genre: text(row.genre),
    style: text(row.style),
    aspectRatio: row.aspect_ratio,
    resolution: row.resolution,
    templateId: text(row.template_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function jsonArray<T>(value: unknown, fallback: T[] = []): T[] {
  let parsed: unknown = value;
  for (let attempt = 0; attempt < 2 && typeof parsed === "string"; attempt += 1) {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return fallback;
    }
  }
  return Array.isArray(parsed) ? (parsed as T[]) : fallback;
}

function sceneFrom(row: SceneRow): Scene {
  return {
    id: row.id,
    projectId: row.project_id,
    storyId: row.story_id,
    title: row.title,
    description: text(row.description),
    location: text(row.location),
    cast: jsonArray<string>(row.cast),
    duration: row.duration,
    ratio: row.ratio,
    prompt: row.prompt,
    promptStatus: row.prompt_status as Scene["promptStatus"],
    order: row.order,
  };
}

function takeFrom(row: TakeRow): Take {
  return {
    id: row.id,
    sceneId: row.scene_id,
    takeNo: row.take_no,
    status: row.status as Take["status"],
    jobId: text(row.job_id),
    videoUrl: text(row.video_url),
    videoPath: text(row.video_path),
    error: text(row.error),
    selected: Boolean(row.selected),
    createdAt: row.created_at,
  };
}

function elementFrom(row: ElementRow): Element {
  return {
    id: row.id,
    userId: row.user_id,
    projectId: row.project_id,
    type: row.type as Element["type"],
    name: row.name,
    look: text(row.look),
    voice: text(row.voice),
    refs: jsonArray<string>(row.refs),
    token: row.token,
  };
}

function cutFrom(row: CutRow): Cut {
  return {
    id: row.id,
    projectId: row.project_id,
    entries: jsonArray<Cut["entries"][number]>(row.entries),
    music: text(row.music),
    status: row.status as Cut["status"],
    output: text(row.output),
    createdAt: row.created_at,
  };
}

/** SQLite implementation of the scene repository. */
export class SqliteSceneRepository implements SceneRepository {
  private db: Database.Database;

  constructor(file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new Database(file);
    this.db.pragma("journal_mode = WAL");
    const columns = this.db.prepare("PRAGMA table_info(elements)").all() as Array<{ name: string }>;
    if (columns.length > 0 && !columns.some((column) => column.name === "user_id")) {
      this.db.exec("ALTER TABLE elements ADD COLUMN user_id TEXT NOT NULL DEFAULT ''");
      this.db.exec("UPDATE elements SET user_id = (SELECT user_id FROM projects WHERE projects.id = elements.project_id) WHERE user_id = ''");
    }
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  countProjects(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM projects").get() as { n: number }).n;
  }

  snapshot(): StudioDocument {
    return {
      projects: (this.db.prepare("SELECT * FROM projects ORDER BY created_at DESC").all() as ProjectRow[]).map(projectFrom),
      stories: this.db.prepare("SELECT * FROM stories ORDER BY project_id, \"order\"").all().map((row) => ({
        id: (row as { id: string }).id,
        projectId: (row as { project_id: string }).project_id,
        title: (row as { title: string }).title,
        summary: text((row as { summary: string | null }).summary),
        order: (row as { order: number }).order,
      })),
      scenes: (this.db.prepare("SELECT * FROM scenes ORDER BY project_id, \"order\"").all() as SceneRow[]).map(sceneFrom),
      takes: (this.db.prepare("SELECT * FROM takes ORDER BY scene_id, take_no").all() as TakeRow[]).map(takeFrom),
      elements: (this.db.prepare("SELECT * FROM elements ORDER BY user_id, name").all() as ElementRow[]).map(elementFrom),
      cuts: (this.db.prepare("SELECT * FROM cuts ORDER BY created_at").all() as CutRow[]).map(cutFrom),
    };
  }

  createProject(input: CreateProjectInput): Project {
    const timestamp = now();
    const project: Project = {
      id: newId("prj_"),
      userId: input.userId,
      name: input.name,
      logline: input.logline,
      genre: input.genre,
      style: input.style,
      aspectRatio: input.defaults?.aspectRatio ?? "16:9",
      resolution: input.defaults?.resolution ?? "720p",
      templateId: input.templateId,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const run = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO projects (id, user_id, name, logline, genre, style, aspect_ratio, resolution, template_id, created_at, updated_at)
           VALUES (@id, @user_id, @name, @logline, @genre, @style, @aspect_ratio, @resolution, @template_id, @created_at, @updated_at)`,
        )
        .run({
          id: project.id,
          user_id: project.userId,
          name: project.name,
          logline: project.logline ?? null,
          genre: project.genre ?? null,
          style: project.style ?? null,
          aspect_ratio: project.aspectRatio,
          resolution: project.resolution,
          template_id: project.templateId ?? null,
          created_at: project.createdAt,
          updated_at: project.updatedAt,
        });
      let firstStoryId: string | undefined;
      for (const story of input.seed?.stories ?? []) {
        const id = this.insertStory(project.id, story.title, story.summary);
        firstStoryId = firstStoryId ?? id;
      }
      for (const scene of input.seed?.scenes ?? []) {
        if (!firstStoryId) break;
        this.insertScene(firstStoryId, scene);
      }
      for (const element of input.seed?.elements ?? []) {
        this.insertElement(project.userId, project.id, element);
      }
    });
    run();
    return project;
  }

  private insertStory(projectId: string, title: string, summary?: string): string {
    const order = this.db.prepare("SELECT COUNT(*) AS n FROM stories WHERE project_id = ?").get(projectId) as { n: number };
    const story: Story = { id: newId("sty_"), projectId, title, summary, order: order.n };
    this.db
      .prepare("INSERT INTO stories (id, project_id, title, summary, \"order\") VALUES (?, ?, ?, ?, ?)")
      .run(story.id, projectId, title, summary ?? null, order.n);
    return story.id;
  }

  listProjects(userId?: string): Project[] {
    const rows = userId
      ? this.db.prepare("SELECT * FROM projects WHERE user_id = ? ORDER BY created_at DESC").all(userId)
      : this.db.prepare("SELECT * FROM projects ORDER BY created_at DESC").all();
    return (rows as ProjectRow[]).map(projectFrom);
  }

  getProject(id: string): Project | undefined {
    const row = this.db.prepare("SELECT * FROM projects WHERE id = ?").get(id) as ProjectRow | undefined;
    return row ? projectFrom(row) : undefined;
  }

  patchProject(id: string, patch: Partial<Project>): Project {
    const existing = this.getProject(id);
    if (!existing) throw new Error(`not found: ${id}`);
    const next = { ...existing, ...patch, updatedAt: now() };
    this.db
      .prepare(
        `UPDATE projects SET name = ?, logline = ?, genre = ?, style = ?, aspect_ratio = ?, resolution = ?, template_id = ?, updated_at = ? WHERE id = ?`,
      )
      .run(next.name, next.logline ?? null, next.genre ?? null, next.style ?? null, next.aspectRatio, next.resolution, next.templateId ?? null, next.updatedAt, id);
    return next;
  }

  deleteProject(id: string): void {
    const run = this.db.transaction(() => {
      this.db.prepare("DELETE FROM takes WHERE scene_id IN (SELECT id FROM scenes WHERE project_id = ?)").run(id);
      this.db.prepare("DELETE FROM scenes WHERE project_id = ?").run(id);
      this.db.prepare("DELETE FROM stories WHERE project_id = ?").run(id);
      this.db.prepare("DELETE FROM elements WHERE project_id = ?").run(id);
      this.db.prepare("DELETE FROM cuts WHERE project_id = ?").run(id);
      this.db.prepare("DELETE FROM projects WHERE id = ?").run(id);
    });
    run();
  }

  addStory(projectId: string, input: { title: string; summary?: string }): Story {
    const id = this.insertStory(projectId, input.title, input.summary);
    return {
      id,
      projectId,
      title: input.title,
      summary: input.summary,
      order: (this.db.prepare("SELECT \"order\" AS o FROM stories WHERE id = ?").get(id) as { o: number }).o,
    };
  }

  listStories(projectId: string): Story[] {
    return (this.db.prepare("SELECT * FROM stories WHERE project_id = ? ORDER BY \"order\"").all(projectId) as unknown as Array<{
      id: string; project_id: string; title: string; summary: string | null; order: number;
    }>).map((row) => ({ id: row.id, projectId: row.project_id, title: row.title, summary: text(row.summary), order: row.order }));
  }

  patchStory(id: string, patch: Partial<Story>): Story {
    const existing = this.db.prepare("SELECT * FROM stories WHERE id = ?").get(id) as { project_id: string; title: string; summary: string | null; order: number } | undefined;
    if (!existing) throw new Error(`not found: ${id}`);
    const next = { ...existing, ...patch };
    this.db.prepare("UPDATE stories SET title = ?, summary = ?, \"order\" = ? WHERE id = ?").run(next.title, next.summary ?? null, next.order, id);
    return { id, projectId: existing.project_id, title: next.title, summary: next.summary ?? undefined, order: next.order };
  }

  deleteStory(id: string): void {
    this.db.prepare("DELETE FROM takes WHERE scene_id IN (SELECT id FROM scenes WHERE story_id = ?)").run(id);
    this.db.prepare("DELETE FROM scenes WHERE story_id = ?").run(id);
    this.db.prepare("DELETE FROM stories WHERE id = ?").run(id);
  }

  private insertScene(storyId: string, input: CreateSceneInput): string {
    const story = this.db.prepare("SELECT project_id FROM stories WHERE id = ?").get(storyId) as { project_id: string } | undefined;
    if (!story) throw new Error(`not found: ${storyId}`);
    const count = this.db.prepare("SELECT COUNT(*) AS n FROM scenes WHERE project_id = ?").get(story.project_id) as { n: number };
    const id = newId("scn_");
    this.db
      .prepare(
        `INSERT INTO scenes (id, project_id, story_id, title, description, location, cast, duration, ratio, prompt, prompt_status, "order")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
      )
      .run(
        id,
        story.project_id,
        storyId,
        input.title,
        input.description ?? null,
        input.location ?? null,
        JSON.stringify(input.cast ?? []),
        input.duration ?? 4,
        input.ratio ?? "16:9",
        input.prompt ?? "",
        count.n,
      );
    return id;
  }

  addScene(storyId: string, input: CreateSceneInput): Scene {
    const id = this.insertScene(storyId, input);
    const row = this.db.prepare("SELECT * FROM scenes WHERE id = ?").get(id) as SceneRow;
    return sceneFrom(row);
  }

  listScenes(projectId: string, storyId?: string): Scene[] {
    const rows = storyId
      ? this.db.prepare("SELECT * FROM scenes WHERE project_id = ? AND story_id = ? ORDER BY \"order\"").all(projectId, storyId)
      : this.db.prepare("SELECT * FROM scenes WHERE project_id = ? ORDER BY \"order\"").all(projectId);
    return (rows as SceneRow[]).map(sceneFrom);
  }

  patchScene(id: string, patch: Partial<Scene>): Scene {
    const existing = this.db.prepare("SELECT * FROM scenes WHERE id = ?").get(id) as SceneRow | undefined;
    if (!existing) throw new Error(`not found: ${id}`);
    const cast = Array.isArray(patch.cast) ? patch.cast.map(String) : jsonArray<string>(existing.cast);
    const row: SceneRow = {
      ...existing,
      title: patch.title ?? existing.title,
      description: patch.description !== undefined ? patch.description : existing.description,
      location: patch.location !== undefined ? patch.location : existing.location,
      cast: JSON.stringify(cast),
      duration: patch.duration ?? existing.duration,
      ratio: patch.ratio ?? existing.ratio,
      prompt: patch.prompt ?? existing.prompt,
      prompt_status: (patch.promptStatus as SceneRow["prompt_status"] | undefined) ?? existing.prompt_status,
      order: patch.order ?? existing.order,
    };
    this.db
      .prepare(
        `UPDATE scenes SET title = ?, description = ?, location = ?, cast = ?, duration = ?, ratio = ?, prompt = ?, prompt_status = ?, "order" = ? WHERE id = ?`,
      )
      .run(row.title, row.description ?? null, row.location ?? null, row.cast, row.duration, row.ratio, row.prompt, row.prompt_status, row.order, id);
    return sceneFrom({ ...row, id });
  }

  deleteScene(id: string): void {
    this.db.prepare("DELETE FROM takes WHERE scene_id = ?").run(id);
    this.db.prepare("DELETE FROM scenes WHERE id = ?").run(id);
  }

  private insertElement(userId: string, projectId: string, input: CreateElementInput): Element {
    const siblings = (this.db.prepare("SELECT token FROM elements WHERE user_id = ?").all(userId) as Array<{ token: string }>).map((row) => row.token);
    const taken = new Set(siblings);
    const base = (input.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")) || "element";
    let token = base;
    let n = 2;
    while (taken.has(token)) token = `${base}_${n++}`;
    const element: Element = {
      id: newId("elm_"),
      userId,
      projectId,
      type: input.type,
      name: input.name,
      look: input.look,
      voice: input.voice,
      refs: input.refs ?? [],
      token,
    };
    this.db
      .prepare("INSERT INTO elements (id, user_id, project_id, type, name, look, voice, refs, token) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(element.id, userId, projectId, input.type, input.name, input.look ?? null, input.voice ?? null, JSON.stringify(element.refs), token);
    return element;
  }

  addElement(userId: string, projectId: string, input: CreateElementInput): Element {
    return this.insertElement(userId, projectId, input);
  }

  listElements(userId: string): Element[] {
    return (this.db.prepare("SELECT * FROM elements WHERE user_id = ? ORDER BY name").all(userId) as ElementRow[]).map(elementFrom);
  }

  patchElement(id: string, patch: Partial<Element>): Element {
    const existing = this.db.prepare("SELECT * FROM elements WHERE id = ?").get(id) as ElementRow | undefined;
    if (!existing) throw new Error(`not found: ${id}`);
    const refs = Array.isArray(patch.refs) ? patch.refs.map(String) : jsonArray<string>(existing.refs);
    const row: ElementRow = {
      ...existing,
      type: patch.type ?? existing.type,
      name: patch.name ?? existing.name,
      look: patch.look !== undefined ? patch.look : existing.look,
      voice: patch.voice !== undefined ? patch.voice : existing.voice,
      refs: JSON.stringify(refs),
      token: patch.token ?? existing.token,
    };
    this.db
      .prepare("UPDATE elements SET type = ?, name = ?, look = ?, voice = ?, refs = ?, token = ? WHERE id = ?")
      .run(row.type, row.name, row.look ?? null, row.voice ?? null, row.refs, row.token, id);
    return elementFrom({ ...row, id });
  }

  deleteElement(id: string): void {
    const element = this.db.prepare("SELECT user_id FROM elements WHERE id = ?").get(id) as { user_id: string } | undefined;
    this.db.prepare("DELETE FROM elements WHERE id = ?").run(id);
    if (!element) return;
    const scenes = this.db
      .prepare("SELECT id, cast FROM scenes WHERE project_id IN (SELECT id FROM projects WHERE user_id = ?)")
      .all(element.user_id) as Array<{ id: string; cast: string }>;
    const update = this.db.prepare("UPDATE scenes SET cast = ? WHERE id = ?");
    for (const scene of scenes) {
      const cast = (JSON.parse(scene.cast) as string[]).filter((entry) => entry !== id);
      update.run(JSON.stringify(cast), scene.id);
    }
  }

  addTake(sceneId: string, takeNo?: number): Take {
    const scene = this.db.prepare("SELECT id FROM scenes WHERE id = ?").get(sceneId) as { id: string } | undefined;
    if (!scene) throw new Error(`not found: ${sceneId}`);
    const max = this.db.prepare("SELECT COALESCE(MAX(take_no), 0) AS m FROM takes WHERE scene_id = ?").get(sceneId) as { m: number };
    const take: Take = {
      id: newId("take_"),
      sceneId,
      takeNo: takeNo ?? max.m + 1,
      status: "pending",
      selected: false,
      createdAt: now(),
    };
    this.db
      .prepare("INSERT INTO takes (id, scene_id, take_no, status, selected, created_at) VALUES (?, ?, ?, 'pending', 0, ?)")
      .run(take.id, sceneId, take.takeNo, take.createdAt);
    return take;
  }

  listTakes(sceneId: string): Take[] {
    return (this.db.prepare("SELECT * FROM takes WHERE scene_id = ? ORDER BY take_no").all(sceneId) as TakeRow[]).map(takeFrom);
  }

  getTake(id: string): Take | undefined {
    const row = this.db.prepare("SELECT * FROM takes WHERE id = ?").get(id) as TakeRow | undefined;
    return row ? takeFrom(row) : undefined;
  }

  patchTake(id: string, patch: Partial<Take>): Take {
    const existing = this.db.prepare("SELECT * FROM takes WHERE id = ?").get(id) as TakeRow | undefined;
    if (!existing) throw new Error(`not found: ${id}`);
    const row: TakeRow = {
      ...existing,
      take_no: patch.takeNo ?? existing.take_no,
      status: patch.status ?? existing.status,
      job_id: patch.jobId ?? existing.job_id,
      video_url: patch.videoUrl ?? existing.video_url,
      video_path: patch.videoPath ?? existing.video_path,
      error: patch.error !== undefined ? patch.error : existing.error,
      selected: (patch.selected ?? Boolean(existing.selected)) ? 1 : 0,
    };
    this.db
      .prepare(
        "UPDATE takes SET take_no = ?, status = ?, job_id = ?, video_url = ?, video_path = ?, error = ?, selected = ? WHERE id = ?",
      )
      .run(row.take_no, row.status, row.job_id ?? null, row.video_url ?? null, row.video_path ?? null, row.error ?? null, row.selected, id);
    return takeFrom({ ...row, id });
  }

  deleteTake(id: string): void {
    this.db.prepare("DELETE FROM takes WHERE id = ?").run(id);
  }

  selectTake(sceneId: string, takeId: string): Take {
    const target = this.db.prepare("SELECT * FROM takes WHERE id = ? AND scene_id = ?").get(takeId, sceneId) as TakeRow | undefined;
    if (!target) throw new Error(`not found: ${takeId}`);
    const run = this.db.transaction(() => {
      this.db.prepare("UPDATE takes SET selected = 0 WHERE scene_id = ?").run(sceneId);
      this.db.prepare("UPDATE takes SET selected = 1 WHERE id = ?").run(takeId);
    });
    run();
    return takeFrom({ ...target, selected: 1 });
  }

  buildCut(projectId: string): Cut {
    const scenes = this.listScenes(projectId);
    const takes = (this.db.prepare("SELECT * FROM takes WHERE scene_id IN (SELECT id FROM scenes WHERE project_id = ?)").all(projectId) as TakeRow[]).map(takeFrom);
    const entries = buildCutEntries(scenes, takes);
    const existing = this.db.prepare("SELECT * FROM cuts WHERE project_id = ? LIMIT 1").get(projectId) as CutRow | undefined;
    if (existing) {
      this.db.prepare("UPDATE cuts SET entries = ?, status = 'draft', output = NULL, created_at = ? WHERE id = ?").run(JSON.stringify(entries), now(), existing.id);
      return cutFrom({ ...existing, entries: JSON.stringify(entries), status: "draft", output: null, created_at: now() });
    }
    const cut: Cut = { id: newId("cut_"), projectId, entries, status: "draft", createdAt: now() };
    this.db
      .prepare("INSERT INTO cuts (id, project_id, entries, status, created_at) VALUES (?, ?, ?, 'draft', ?)")
      .run(cut.id, projectId, JSON.stringify(entries), cut.createdAt);
    return cut;
  }

  getCut(projectId: string): Cut | undefined {
    const row = this.db.prepare("SELECT * FROM cuts WHERE project_id = ? LIMIT 1").get(projectId) as CutRow | undefined;
    return row ? cutFrom(row) : undefined;
  }

  patchCut(id: string, patch: Partial<Cut>): Cut {
    const existing = this.db.prepare("SELECT * FROM cuts WHERE id = ?").get(id) as CutRow | undefined;
    if (!existing) throw new Error(`not found: ${id}`);
    const entries = Array.isArray(patch.entries) ? patch.entries : jsonArray<Cut["entries"][number]>(existing.entries);
    const row: CutRow = {
      ...existing,
      entries: JSON.stringify(entries),
      music: patch.music !== undefined ? patch.music : existing.music,
      status: patch.status ?? existing.status,
      output: patch.output !== undefined ? patch.output : existing.output,
    };
    this.db
      .prepare("UPDATE cuts SET entries = ?, music = ?, status = ?, output = ? WHERE id = ?")
      .run(row.entries, row.music ?? null, row.status, row.output ?? null, id);
    return cutFrom({ ...row, id });
  }

  /** Replace all studio rows with a JSON document (used by the migration script). */
  importDocument(document: StudioDocument): void {
    const run = this.db.transaction(() => {
      for (const table of ["takes", "scenes", "stories", "elements", "cuts", "projects"]) {
        this.db.prepare(`DELETE FROM ${table}`).run();
      }
      const insertProject = this.db.prepare(
        `INSERT OR REPLACE INTO projects (id, user_id, name, logline, genre, style, aspect_ratio, resolution, template_id, created_at, updated_at)
         VALUES (@id, @user_id, @name, @logline, @genre, @style, @aspect_ratio, @resolution, @template_id, @created_at, @updated_at)`,
      );
      const insertStory = this.db.prepare("INSERT OR REPLACE INTO stories (id, project_id, title, summary, \"order\") VALUES (@id, @project_id, @title, @summary, @order)");
      const insertScene = this.db.prepare(
        `INSERT OR REPLACE INTO scenes (id, project_id, story_id, title, description, location, cast, duration, ratio, prompt, prompt_status, "order")
         VALUES (@id, @project_id, @story_id, @title, @description, @location, @cast, @duration, @ratio, @prompt, @prompt_status, @order)`,
      );
      const insertTake = this.db.prepare(
        `INSERT OR REPLACE INTO takes (id, scene_id, take_no, status, job_id, video_url, video_path, error, selected, created_at)
         VALUES (@id, @scene_id, @take_no, @status, @job_id, @video_url, @video_path, @error, @selected, @created_at)`,
      );
      const insertElement = this.db.prepare(
        "INSERT OR REPLACE INTO elements (id, user_id, project_id, type, name, look, voice, refs, token) VALUES (@id, @user_id, @project_id, @type, @name, @look, @voice, @refs, @token)",
      );
      const insertCut = this.db.prepare(
        "INSERT OR REPLACE INTO cuts (id, project_id, entries, music, status, output, created_at) VALUES (@id, @project_id, @entries, @music, @status, @output, @created_at)",
      );
      for (const project of document.projects) {
        insertProject.run({
          id: project.id,
          user_id: project.userId,
          name: project.name,
          logline: project.logline ?? null,
          genre: project.genre ?? null,
          style: project.style ?? null,
          aspect_ratio: project.aspectRatio,
          resolution: project.resolution,
          template_id: project.templateId ?? null,
          created_at: project.createdAt,
          updated_at: project.updatedAt,
        });
      }
      for (const story of document.stories) {
        insertStory.run({ id: story.id, project_id: story.projectId, title: story.title, summary: story.summary ?? null, order: story.order });
      }
      for (const scene of document.scenes) {
        insertScene.run({
          id: scene.id,
          project_id: scene.projectId,
          story_id: scene.storyId,
          title: scene.title,
          description: scene.description ?? null,
          location: scene.location ?? null,
          cast: JSON.stringify(scene.cast),
          duration: scene.duration,
          ratio: scene.ratio,
          prompt: scene.prompt,
          prompt_status: scene.promptStatus,
          order: scene.order,
        });
      }
      for (const take of document.takes) {
        insertTake.run({
          id: take.id,
          scene_id: take.sceneId,
          take_no: take.takeNo,
          status: take.status,
          job_id: take.jobId ?? null,
          video_url: take.videoUrl ?? null,
          video_path: take.videoPath ?? null,
          error: take.error ?? null,
          selected: take.selected ? 1 : 0,
          created_at: take.createdAt,
        });
      }
      for (const element of document.elements) {
        insertElement.run({
          id: element.id,
          user_id: element.userId,
          project_id: element.projectId,
          type: element.type,
          name: element.name,
          look: element.look ?? null,
          voice: element.voice ?? null,
          refs: JSON.stringify(element.refs),
          token: element.token,
        });
      }
      for (const cut of document.cuts) {
        insertCut.run({
          id: cut.id,
          project_id: cut.projectId,
          entries: JSON.stringify(cut.entries),
          music: cut.music ?? null,
          status: cut.status,
          output: cut.output ?? null,
          created_at: cut.createdAt,
        });
      }
    });
    run();
  }
}

/** Seed an empty database from a JSON document, leaving a non-empty DB alone. */
export function seedFromJson(file: string, document: StudioDocument): boolean {
    const repository = new SqliteSceneRepository(file);
    try {
      if (repository.countProjects() > 0) return false;
      repository.importDocument(document);
      return true;
    } finally {
      repository.close();
    }
}
