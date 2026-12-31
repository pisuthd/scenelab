export type ElementType = "character" | "location" | "prop";
export type PromptStatus = "draft" | "approved";
export type TakeStatus = "pending" | "running" | "completed" | "failed";
export type CutStatus = "draft" | "rendered";

export interface Project {
  id: string;
  userId: string;
  name: string;
  logline?: string;
  genre?: string;
  style?: string;
  aspectRatio: string;
  resolution: string;
  templateId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Story {
  id: string;
  projectId: string;
  title: string;
  summary?: string;
  order: number;
}

export interface Scene {
  id: string;
  projectId: string;
  storyId: string;
  title: string;
  description?: string;
  location?: string;
  /** Ordered element ids; reference tags follow this order. */
  cast: string[];
  duration: number;
  ratio: string;
  prompt: string;
  promptStatus: PromptStatus;
  order: number;
}

export interface Take {
  id: string;
  sceneId: string;
  takeNo: number;
  status: TakeStatus;
  jobId?: string;
  videoUrl?: string;
  videoPath?: string;
  error?: string;
  selected: boolean;
  createdAt: string;
}

export interface Element {
  id: string;
  /** Owning user; elements are shared across all of this user's projects. */
  userId: string;
  /** Project the element was created from (provenance). */
  projectId: string;
  type: ElementType;
  name: string;
  look?: string;
  voice?: string;
  /** Image reference paths or URLs, shared across scenes. */
  refs: string[];
  token: string;
}

export interface CutEntry {
  sceneId: string;
  takeId: string;
  in: number;
  out: number;
}

export interface Cut {
  id: string;
  projectId: string;
  entries: CutEntry[];
  music?: string;
  status: CutStatus;
  output?: string;
  createdAt: string;
}

export interface StudioDocument {
  projects: Project[];
  stories: Story[];
  scenes: Scene[];
  takes: Take[];
  elements: Element[];
  cuts: Cut[];
}

export interface TemplateSeed {
  stories?: Array<{ title: string; summary?: string }>;
  scenes?: Array<Partial<Scene> & { title: string }>;
  elements?: Array<Partial<Element> & { name: string; type: ElementType }>;
}

export const emptyDocument = (): StudioDocument => ({
  projects: [],
  stories: [],
  scenes: [],
  takes: [],
  elements: [],
  cuts: [],
});
