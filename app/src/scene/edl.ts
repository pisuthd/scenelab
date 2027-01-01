import type { CutEntry, Scene, Take } from "./types.js";

/** The keeper for a scene: an explicitly selected, completed take. */
export function keeperForScene(sceneId: string, takes: Take[]): Take | undefined {
  return takes.find((take) => take.sceneId === sceneId && take.selected && take.status === "completed");
}

/** Ordered EDL entries, one per approved scene that has a keeper. */
export function buildCutEntries(scenes: Scene[], takes: Take[]): CutEntry[] {
  return [...scenes]
    .sort((a, b) => a.order - b.order)
    .flatMap((scene) => {
      if (scene.promptStatus !== "approved") return [];
      const keeper = keeperForScene(scene.id, takes);
      if (!keeper) return [];
      return [{ sceneId: scene.id, takeId: keeper.id, in: 0, out: scene.duration }];
    });
}

export interface ConcatPlan {
  /** ffmpeg concat demuxer file contents. */
  text: string;
  inputs: string[];
  /** Entries whose take has no videoPath yet. */
  missing: string[];
}

export function buildConcat(entries: CutEntry[], takes: Take[]): ConcatPlan {
  const inputs: string[] = [];
  const missing: string[] = [];
  for (const entry of entries) {
    const take = takes.find((candidate) => candidate.id === entry.takeId);
    const file = take?.videoPath;
    if (!file) {
      missing.push(entry.takeId);
      continue;
    }
    inputs.push(file);
  }
  const text = `${inputs.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join("\n")}\n`;
  return { text, inputs, missing };
}

export interface RenderPlan {
  args: string[];
  concatPath: string;
  outputPath: string;
}

/** ffmpeg concat render command (stream copy; no re-encode, no music). */
export function renderPlan(concatPath: string, outputPath: string): RenderPlan {
  return {
    args: ["-y", "-f", "concat", "-safe", "0", "-i", concatPath, "-c", "copy", outputPath],
    concatPath,
    outputPath,
  };
}

export function totalDuration(scenes: Scene[], entries: CutEntry[]): number {
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  return entries.reduce((sum, entry) => sum + (byId.get(entry.sceneId)?.duration ?? 0), 0);
}
