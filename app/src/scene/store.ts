import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { buildCutEntries } from "./edl.js";
import { uniqueToken } from "./prompt.js";
import { emptyDocument, type Cut, type Element, type Project, type Scene, type StudioDocument, type Story, type Take, type TemplateSeed } from "./types.js";
import type { CreateElementInput, CreateProjectInput, CreateSceneInput, SceneRepository } from "./repository.js";

export type { CreateElementInput, CreateProjectInput, CreateSceneInput } from "./repository.js";

function newId(prefix: string): string {
  return `${prefix}${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function now(): string {
  return new Date().toISOString();
}

function updateById<T extends { id: string }>(rows: T[], id: string, patch: Partial<T>): T {
  const index = rows.findIndex((row) => row.id === id);
  if (index < 0) throw new Error(`not found: ${id}`);
  rows[index] = { ...rows[index], ...patch };
  return rows[index];
}

/** JSON document store for projects, stories, scenes, takes, elements and cuts. */
export class StudioStore implements SceneRepository {
  private doc: StudioDocument;

  constructor(private readonly file: string) {
    this.doc = this.read();
  }

  private read(): StudioDocument {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8")) as Partial<StudioDocument>;
      return { ...emptyDocument(), ...parsed };
    } catch {
      return emptyDocument();
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify(this.doc, null, 2)}\n`, "utf8");
    fs.renameSync(temporary, this.file);
  }

  snapshot(): StudioDocument {
    return structuredClone(this.doc);
  }

  importDocument(document: StudioDocument): void {
    this.doc = structuredClone(document);
    this.save();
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
    this.doc.projects.push(project);

    for (const story of input.seed?.stories ?? []) {
      this.insertStory(project.id, story.title, story.summary);
    }
    const stories = this.doc.stories.filter((story) => story.projectId === project.id);
    const firstStory = stories[0];
    for (const scene of input.seed?.scenes ?? []) {
      if (!firstStory) break;
      this.insertScene(firstStory.id, scene);
    }
    for (const element of input.seed?.elements ?? []) {
      this.insertElement(project.userId, project.id, element);
    }

    this.save();
    return project;
  }

  listProjects(userId?: string): Project[] {
    const rows = [...this.doc.projects].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return userId ? rows.filter((project) => project.userId === userId) : rows;
  }

  getProject(id: string): Project | undefined {
    return this.doc.projects.find((project) => project.id === id);
  }

  patchProject(id: string, patch: Partial<Project>): Project {
    const project = updateById(this.doc.projects, id, { ...patch, updatedAt: now() });
    this.save();
    return project;
  }

  deleteProject(id: string): void {
    const storyIds = this.doc.stories.filter((story) => story.projectId === id).map((story) => story.id);
    const sceneIds = this.doc.scenes.filter((scene) => storyIds.includes(scene.storyId)).map((scene) => scene.id);
    this.doc.takes = this.doc.takes.filter((take) => !sceneIds.includes(take.sceneId));
    this.doc.scenes = this.doc.scenes.filter((scene) => !storyIds.includes(scene.storyId));
    this.doc.stories = this.doc.stories.filter((story) => story.projectId !== id);
    this.doc.elements = this.doc.elements.filter((element) => element.projectId !== id);
    this.doc.cuts = this.doc.cuts.filter((cut) => cut.projectId !== id);
    this.doc.projects = this.doc.projects.filter((project) => project.id !== id);
    this.save();
  }

  private insertStory(projectId: string, title: string, summary?: string): Story {
    const order = this.doc.stories.filter((story) => story.projectId === projectId).length;
    const story: Story = { id: newId("sty_"), projectId, title, summary, order };
    this.doc.stories.push(story);
    return story;
  }

  addStory(projectId: string, input: { title: string; summary?: string }): Story {
    const story = this.insertStory(projectId, input.title, input.summary);
    this.save();
    return story;
  }

  listStories(projectId: string): Story[] {
    return this.doc.stories
      .filter((story) => story.projectId === projectId)
      .sort((a, b) => a.order - b.order);
  }

  patchStory(id: string, patch: Partial<Story>): Story {
    const story = updateById(this.doc.stories, id, patch);
    this.save();
    return story;
  }

  deleteStory(id: string): void {
    const sceneIds = this.doc.scenes.filter((scene) => scene.storyId === id).map((scene) => scene.id);
    this.doc.takes = this.doc.takes.filter((take) => !sceneIds.includes(take.sceneId));
    this.doc.scenes = this.doc.scenes.filter((scene) => scene.storyId !== id);
    this.doc.stories = this.doc.stories.filter((story) => story.id !== id);
    this.save();
  }

  private insertScene(storyId: string, input: CreateSceneInput): Scene {
    const story = this.doc.stories.find((candidate) => candidate.id === storyId);
    if (!story) throw new Error(`not found: ${storyId}`);
    const order = this.doc.scenes.filter((scene) => scene.projectId === story.projectId).length;
    const scene: Scene = {
      id: newId("scn_"),
      projectId: story.projectId,
      storyId,
      title: input.title,
      description: input.description,
      location: input.location,
      cast: input.cast ?? [],
      duration: input.duration ?? 4,
      ratio: input.ratio ?? "16:9",
      prompt: input.prompt ?? "",
      promptStatus: "draft",
      order,
    };
    this.doc.scenes.push(scene);
    return scene;
  }

  addScene(storyId: string, input: CreateSceneInput): Scene {
    const scene = this.insertScene(storyId, input);
    this.save();
    return scene;
  }

  listScenes(projectId: string, storyId?: string): Scene[] {
    return this.doc.scenes
      .filter((scene) => scene.projectId === projectId && (!storyId || scene.storyId === storyId))
      .sort((a, b) => a.order - b.order);
  }

  patchScene(id: string, patch: Partial<Scene>): Scene {
    const scene = updateById(this.doc.scenes, id, patch);
    this.save();
    return scene;
  }

  deleteScene(id: string): void {
    this.doc.takes = this.doc.takes.filter((take) => take.sceneId !== id);
    this.doc.scenes = this.doc.scenes.filter((scene) => scene.id !== id);
    this.save();
  }

  private insertElement(userId: string, projectId: string, input: CreateElementInput): Element {
    const siblings = this.doc.elements.filter((element) => element.userId === userId);
    const element: Element = {
      id: newId("elm_"),
      userId,
      projectId,
      type: input.type,
      name: input.name,
      look: input.look,
      voice: input.voice,
      refs: input.refs ?? [],
      token: uniqueToken(siblings, input.name),
    };
    this.doc.elements.push(element);
    return element;
  }

  addElement(userId: string, projectId: string, input: CreateElementInput): Element {
    const element = this.insertElement(userId, projectId, input);
    this.save();
    return element;
  }

  listElements(userId: string): Element[] {
    return this.doc.elements.filter((element) => element.userId === userId);
  }

  patchElement(id: string, patch: Partial<Element>): Element {
    const element = updateById(this.doc.elements, id, patch);
    this.save();
    return element;
  }

  deleteElement(id: string): void {
    const element = this.doc.elements.find((candidate) => candidate.id === id);
    this.doc.elements = this.doc.elements.filter((candidate) => candidate.id !== id);
    if (element) {
      const projects = new Set(this.doc.projects.filter((project) => project.userId === element.userId).map((project) => project.id));
      for (const scene of this.doc.scenes) {
        if (projects.has(scene.projectId)) scene.cast = scene.cast.filter((castId) => castId !== id);
      }
    }
    this.save();
  }

  addTake(sceneId: string, takeNo?: number): Take {
    const scene = this.doc.scenes.find((candidate) => candidate.id === sceneId);
    if (!scene) throw new Error(`not found: ${sceneId}`);
    const next = takeNo ?? Math.max(0, ...this.doc.takes.filter((take) => take.sceneId === sceneId).map((take) => take.takeNo)) + 1;
    const take: Take = { id: newId("take_"), sceneId, takeNo: next, status: "pending", selected: false, createdAt: now() };
    this.doc.takes.push(take);
    this.save();
    return take;
  }

  listTakes(sceneId: string): Take[] {
    return this.doc.takes
      .filter((take) => take.sceneId === sceneId)
      .sort((a, b) => a.takeNo - b.takeNo);
  }

  getTake(id: string): Take | undefined {
    return this.doc.takes.find((take) => take.id === id);
  }

  patchTake(id: string, patch: Partial<Take>): Take {
    const take = updateById(this.doc.takes, id, patch);
    this.save();
    return take;
  }

  deleteTake(id: string): void {
    this.doc.takes = this.doc.takes.filter((take) => take.id !== id);
    this.save();
  }

  selectTake(sceneId: string, takeId: string): Take {
    const target = this.doc.takes.find((take) => take.id === takeId && take.sceneId === sceneId);
    if (!target) throw new Error(`not found: ${takeId}`);
    for (const take of this.doc.takes) {
      if (take.sceneId === sceneId) take.selected = take.id === takeId;
    }
    this.save();
    return target;
  }

  buildCut(projectId: string): Cut {
    const scenes = this.listScenes(projectId);
    const takes = this.doc.takes.filter((take) => scenes.some((scene) => scene.id === take.sceneId));
    const entries = buildCutEntries(scenes, takes);
    const existing = this.doc.cuts.find((cut) => cut.projectId === projectId);
    if (existing) {
      existing.entries = entries;
      existing.status = "draft";
      existing.output = undefined;
      existing.createdAt = now();
      this.save();
      return existing;
    }
    const cut: Cut = { id: newId("cut_"), projectId, entries, status: "draft", createdAt: now() };
    this.doc.cuts.push(cut);
    this.save();
    return cut;
  }

  getCut(projectId: string): Cut | undefined {
    return this.doc.cuts.find((cut) => cut.projectId === projectId);
  }

  patchCut(id: string, patch: Partial<Cut>): Cut {
    const cut = updateById(this.doc.cuts, id, patch);
    this.save();
    return cut;
  }
}
