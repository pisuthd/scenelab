import type { Cut, Element, Project, Scene, StudioDocument, Story, Take, TemplateSeed } from "./types.js";

export interface CreateProjectInput {
  userId: string;
  name: string;
  logline?: string;
  genre?: string;
  style?: string;
  templateId?: string;
  defaults?: { aspectRatio?: string; resolution?: string };
  seed?: TemplateSeed;
}

export interface CreateSceneInput {
  title: string;
  description?: string;
  location?: string;
  cast?: string[];
  duration?: number;
  ratio?: string;
  prompt?: string;
}

export interface CreateElementInput {
  type: Element["type"];
  name: string;
  look?: string;
  voice?: string;
  refs?: string[];
}

/** Storage contract shared by the JSON and SQLite implementations. */
export interface SceneRepository {
  snapshot(): StudioDocument;
  importDocument(document: StudioDocument): void;

  createProject(input: CreateProjectInput): Project;
  listProjects(userId?: string): Project[];
  getProject(id: string): Project | undefined;
  patchProject(id: string, patch: Partial<Project>): Project;
  deleteProject(id: string): void;

  addStory(projectId: string, input: { title: string; summary?: string }): Story;
  listStories(projectId: string): Story[];
  patchStory(id: string, patch: Partial<Story>): Story;
  deleteStory(id: string): void;

  addScene(storyId: string, input: CreateSceneInput): Scene;
  listScenes(projectId: string, storyId?: string): Scene[];
  patchScene(id: string, patch: Partial<Scene>): Scene;
  deleteScene(id: string): void;

  addElement(userId: string, projectId: string, input: CreateElementInput): Element;
  listElements(userId: string): Element[];
  patchElement(id: string, patch: Partial<Element>): Element;
  deleteElement(id: string): void;

  addTake(sceneId: string, takeNo?: number): Take;
  listTakes(sceneId: string): Take[];
  getTake(id: string): Take | undefined;
  patchTake(id: string, patch: Partial<Take>): Take;
  deleteTake(id: string): void;
  selectTake(sceneId: string, takeId: string): Take;

  buildCut(projectId: string): Cut;
  getCut(projectId: string): Cut | undefined;
  patchCut(id: string, patch: Partial<Cut>): Cut;
}
