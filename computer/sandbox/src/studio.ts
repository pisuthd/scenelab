import * as fs from "node:fs";
import * as path from "node:path";
import { workspaceDir } from "./config.js";
import {
  generateImage,
  generateTake,
  renderConcat,
  saveGenerated,
  type RenderEntry,
  type VideoRequest,
} from "./media.js";

export interface StudioElement {
  id: string;
  type: string;
  name: string;
  look?: string;
  voice?: string;
  refs: string[];
  token: string;
}

export interface StudioScene {
  id: string;
  storyId: string;
  title: string;
  description?: string;
  location?: string;
  cast: string[];
  duration: number;
  ratio: string;
  prompt: string;
  promptStatus: string;
  order: number;
}

export interface StudioSnapshot {
  project: {
    id: string;
    userId?: string;
    name: string;
    logline?: string;
    genre?: string;
    style?: string;
    aspectRatio: string;
    resolution: string;
  };
  stories: Array<{ id: string; title: string; summary?: string; order: number }>;
  scenes: StudioScene[];
  elements: StudioElement[];
}

let current: StudioSnapshot | undefined;

function contextFile(): string {
  return path.join(workspaceDir, ".narok", "project.json");
}

export function setStudio(snapshot: StudioSnapshot): void {
  current = snapshot;
  fs.mkdirSync(path.dirname(contextFile()), { recursive: true });
  fs.writeFileSync(contextFile(), `${JSON.stringify(snapshot, null, 2)}\n`);
}

export function studio(): StudioSnapshot | undefined {
  if (current) return current;
  try {
    current = JSON.parse(fs.readFileSync(contextFile(), "utf8")) as StudioSnapshot;
  } catch {
    current = undefined;
  }
  return current;
}

export function skillsDir(): string {
  return path.join(workspaceDir, "skills");
}

/** Skill packs can also arrive as hot-plugged template disks under this root. */
export function mountedSkillsDir(): string {
  return "/srv/computer/skills";
}

function skillPackDirs(): string[] {
  const dirs: string[] = [];
  for (const root of [skillsDir(), mountedSkillsDir()]) {
    try {
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (entry.isDirectory()) dirs.push(path.join(root, entry.name));
      }
    } catch {
      // root not present yet
    }
  }
  return dirs;
}

export function listSkills(): string[] {
  return skillPackDirs()
    .flatMap((dir) => {
      try {
        return fs.readdirSync(dir).filter((file) => file.endsWith(".md")).map((file) => `${path.basename(dir)}/${file.replace(/\.md$/, "")}`);
      } catch {
        return [] as string[];
      }
    })
    .sort();
}

export interface SkillText {
  name: string;
  file: string;
  text: string;
}

/** Skill pack contents, read live so hot-plugged disks appear without a restart. */
export function readSkills(maxChars = 200_000): SkillText[] {
  const out: SkillText[] = [];
  for (const dir of skillPackDirs()) {
    const pack = path.basename(dir);
    try {
      for (const file of fs.readdirSync(dir).filter((entry) => entry.endsWith(".md")).sort()) {
        const text = fs.readFileSync(path.join(dir, file), "utf8").slice(0, maxChars);
        out.push({ name: `${pack}/${file.replace(/\.md$/, "")}`, file: path.join(dir, file), text });
      }
    } catch {
      // unreadable pack
    }
  }
  return out;
}

export function systemBrief(): string {
  const snapshot = studio();
  if (!snapshot) return "";
  const lines = [
    `Active project: ${snapshot.project.name}`,
    snapshot.project.logline ? `Logline: ${snapshot.project.logline}` : "",
    snapshot.project.style ? `Style: ${snapshot.project.style}` : "",
    `Format: ${snapshot.project.aspectRatio} ${snapshot.project.resolution}`,
    `Stories: ${snapshot.stories.map((story) => story.title).join(", ") || "none"}`,
    `Elements: ${snapshot.elements.map((element) => `${element.token} (${element.type})`).join(", ") || "none"}`,
    `Scenes: ${snapshot.scenes.length}`,
    `Skills: ${listSkills().join(", ") || "none"}`,
    ...readSkills(30_000).map((skill) => `Skill brief — ${skill.name}:\n${skill.text}`),
  ].filter(Boolean);
  return `\n\n${lines.join("\n")}`;
}

export interface ElementRefResult {
  path: string;
  url: string;
}

export async function createElementRef(input: {
  prompt: string;
  refs?: string[];
  size?: string;
  elementId?: string;
}): Promise<ElementRefResult> {
  const image = await generateImage({ prompt: input.prompt, refs: input.refs, size: input.size });
  const stem = `elm-${input.elementId ?? Date.now()}`;
  const relative = saveGenerated(image.data, image.format, stem);
  return { path: relative, url: `/files/${relative}` };
}

export interface TakeResultPayload {
  jobId: string;
  path: string;
  url: string;
  duration: number;
  ratio: string;
  resolution: string;
}

export async function createTake(input: {
  sceneId: string;
  takeId?: string;
  prompt: string;
  references?: string[];
  duration?: number;
  ratio?: string;
  resolution?: string;
}): Promise<TakeResultPayload> {
  const request: VideoRequest = {
    prompt: input.prompt,
    references: input.references ?? [],
    duration: input.duration,
    ratio: input.ratio,
    resolution: input.resolution,
  };
  const relative = path.posix.join("generated", "takes", `${input.sceneId}-${input.takeId ?? Date.now()}.mp4`);
  const result = await generateTake(request, path.join(workspaceDir, relative));
  return {
    jobId: result.jobId,
    path: relative,
    url: `/files/${relative}`,
    duration: request.duration ?? 4,
    ratio: request.ratio ?? "16:9",
    resolution: request.resolution ?? "720p",
  };
}

export interface RenderPayload {
  path: string;
  url: string;
}

export async function renderEntries(entries: RenderEntry[], output: string): Promise<RenderPayload> {
  const relative = output.startsWith("/files/") ? output.slice("/files/".length) : output;
  const result = await renderConcat(entries, relative);
  return { path: result.path, url: `/files/${result.path}` };
}
