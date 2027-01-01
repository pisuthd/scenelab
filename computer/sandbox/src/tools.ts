import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { workspaceDir } from "./config.js";
import {
  listSkills,
  queueStudioOp,
  readSkills,
  renderEntries,
  studio,
  studioView,
  type PendingOpKind,
  type StudioReadAction,
} from "./studio.js";

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export function toolDefinitions(): ToolDefinition[] {
  return [
    {
      name: "shell",
      description:
        "Run a shell command in the sandbox (bash). Full authority: read, write, move and delete files, run ffmpeg/ffmpeg-skill, inspect media. Relative paths resolve to the workspace.",
      parameters: {
        type: "object",
        properties: { command: { type: "string", description: "shell command to run" } },
        required: ["command"],
      },
    },
    {
      name: "read_file",
      description: "Read a text file (utf8). Relative paths resolve to the workspace.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
      },
    },
    {
      name: "write_file",
      description: "Write text content to a file, creating parent directories.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, content: { type: "string" } },
        required: ["path", "content"],
      },
    },
    {
      name: "read_skill",
      description: "Read a skill pack's SKILL.md text by name (from the skill index in the context).",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "skill name or pack name" } },
        required: ["name"],
      },
    },
    {
      name: "get_project",
      description: "Read the current project, elements with refs, ordered scenes, takes and credits.",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "plan_film",
      description:
        "Create the whole film plan in one call: elements (characters, locations, props) and ordered scenes. Applied when the reply finishes; prompts start as drafts.",
      parameters: {
        type: "object",
        properties: {
          replace: { type: "boolean", description: "Replace existing scenes in this project" },
          elements: {
            type: "array",
            items: {
              type: "object",
              properties: {
                key: { type: "string" },
                type: { type: "string", enum: ["character", "location", "prop"] },
                name: { type: "string" },
                look: { type: "string" },
                wardrobe: { type: "string" },
                voice: { type: "string" },
              },
              required: ["key", "type", "name", "look"],
            },
          },
          scenes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                order: { type: "number" },
                title: { type: "string" },
                beat: { type: "string" },
                duration: { type: "number" },
                shot: { type: "string" },
                dialogue: { type: "string" },
                locationKey: { type: "string" },
                castKeys: { type: "array", items: { type: "string" } },
                imagePrompt: { type: "string" },
                videoPrompt: { type: "string" },
                prompt: { type: "string" },
              },
              required: ["title", "duration", "prompt"],
            },
          },
        },
        required: ["elements", "scenes"],
      },
    },
    {
      name: "generate_references",
      description:
        "Generate reference images (1 credit each) for new elements. Skips elements that already have a reference unless force is true.",
      parameters: {
        type: "object",
        properties: {
          elementKeys: { type: "array", items: { type: "string" } },
          elementIds: { type: "array", items: { type: "string" } },
          force: { type: "boolean" },
        },
      },
    },
    {
      name: "update_scene",
      description:
        "Update one or more scenes in a batch. Any prompt change returns that scene to draft. The agent cannot approve prompts.",
      parameters: {
        type: "object",
        properties: {
          scenes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                title: { type: "string" },
                beat: { type: "string" },
                shot: { type: "string" },
                dialogue: { type: "string" },
                duration: { type: "number" },
                prompt: { type: "string" },
                cast: { type: "array", items: { type: "string" } },
                location: { type: "string" },
              },
              required: ["id"],
            },
          },
        },
        required: ["scenes"],
      },
    },
    {
      name: "reorder_scenes",
      description: "Reorder scenes using the full ordered list of scene IDs. Applied when the reply finishes.",
      parameters: {
        type: "object",
        properties: { sceneIds: { type: "array", items: { type: "string" } } },
        required: ["sceneIds"],
      },
    },
    {
      name: "delete_scene",
      description: "Delete one or more scenes and their takes. Other scenes keep their prompts and takes. Applied when the reply finishes.",
      parameters: {
        type: "object",
        properties: { sceneIds: { type: "array", items: { type: "string" } } },
        required: ["sceneIds"],
      },
    },
    {
      name: "generate_takes",
      description:
        "Generate video takes (8 credits per second) for approved scenes only. Refused for draft prompts; never call unless the user asks.",
      parameters: {
        type: "object",
        properties: { sceneIds: { type: "array", items: { type: "string" } } },
        required: ["sceneIds"],
      },
    },
    {
      name: "check_take",
      description: "Run ffmpeg-skill check on a take or file and report quality checks.",
      parameters: {
        type: "object",
        properties: { takeId: { type: "string" }, path: { type: "string" } },
      },
    },
    {
      name: "render_cut",
      description: "Build the final cut now in the current scene order with ffmpeg-skill and run its quality check. Fails with an actionable error when a take is missing.",
      parameters: {
        type: "object",
        properties: { captions: { type: "string" }, aspect: { type: "string" } },
      },
    },
    {
      name: "studio",
      description: "Read-only studio data. Actions: project.get, elements.list, scenes.list. Use plan_film, update_scene, reorder_scenes or delete_scene for edits.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["project.get", "elements.list", "scenes.list"] },
          payload: { type: "object" },
        },
        required: ["action"],
      },
    },
  ];
}

function scrubEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(PROVIDER_|MODEL_|ELEVENLABS_|META_)/.test(key)) delete env[key];
  }
  return env;
}

function truncate(text: string, max = 20_000): string {
  return text.length > max ? `${text.slice(0, max)}\n… truncated` : text;
}

function runProcess(command: string, args: string[], timeoutMs: number): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: workspaceDir, env: scrubEnv() });
    let output = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve({ code: 124, output: truncate(`${output}\n[timed out after ${timeoutMs / 1000}s]`) });
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: 127, output: String(error) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, output: truncate(output) });
    });
  });
}

function resolvePath(target: string): string {
  return path.isAbsolute(target) ? target : path.join(workspaceDir, target);
}

function centsDollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

async function callStudio(action: string, payload: unknown): Promise<string> {
  const body = (payload ?? {}) as Record<string, unknown>;
  const reads: StudioReadAction[] = ["project.get", "elements.list", "scenes.list"];
  if (reads.includes(action as StudioReadAction)) {
    return JSON.stringify(studioView(action as StudioReadAction));
  }
  const writes: PendingOpKind[] = ["project.update", "elements.create", "elements.update", "scenes.create", "scenes.update"];
  if (writes.includes(action as PendingOpKind)) {
    return `studio tool is read-only now; use plan_film, update_scene or reorder_scenes instead of ${action}`;
  }
  return `unknown studio action ${action}`;
}

function readSkill(name: string): string {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return "missing skill name";
  const skills = readSkills(200_000);
  const found = skills.find((skill) => skill.name.toLowerCase() === wanted) ??
    skills.find((skill) => skill.name.toLowerCase().endsWith(`/${wanted}`) || skill.name.toLowerCase().includes(wanted));
  if (!found) return `unknown skill "${name}". Available: ${listSkills().join(", ") || "none"}`;
  return truncate(found.text, 60_000);
}

export async function executeTool(name: string, args: Record<string, unknown>): Promise<string> {
  switch (name) {
    case "shell": {
      const command = String(args.command ?? "");
      if (!command.trim()) return "empty command";
      const result = await runProcess("bash", ["-lc", command], 5 * 60 * 1000);
      return `exit ${result.code}\n${result.output || "(no output)"}`;
    }
    case "read_file": {
      const full = resolvePath(String(args.path ?? ""));
      try {
        return truncate(fs.readFileSync(full, "utf8"));
      } catch (error) {
        return `read failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    case "write_file": {
      const full = resolvePath(String(args.path ?? ""));
      try {
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, String(args.content ?? ""));
        return `wrote ${full} (${String(args.content ?? "").length} chars)`;
      } catch (error) {
        return `write failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    case "read_skill": {
      return readSkill(String(args.name ?? ""));
    }
    case "get_project": {
      const snap = studio();
      if (!snap) return "no project context yet";
      return JSON.stringify({
        project: snap.project,
        stories: snap.stories,
        elements: snap.elements,
        scenes: snap.scenes,
        takes: snap.takes ?? [],
        creditCents: snap.creditCents ?? null,
      });
    }
    case "plan_film": {
      const elements = Array.isArray(args.elements) ? args.elements : [];
      const scenes = Array.isArray(args.scenes) ? args.scenes : [];
      if (scenes.length === 0) return "plan_film needs at least one scene";
      const total = scenes.reduce((sum, scene) => sum + Number((scene as Record<string, unknown>).duration ?? 4), 0);
      const payload = { replace: Boolean(args.replace), elements, scenes };
      queueStudioOp("plan.create", payload);
      const newElements = elements.length;
      return `queued plan_film: ${newElements} element(s), ${scenes.length} scene(s), ${total}s total. Applied when this reply finishes. Prompts are drafts; approve them to generate. Reference images cost ${centsDollars(newElements)} if generated.`;
    }
    case "generate_references": {
      const keys = Array.isArray(args.elementKeys) ? args.elementKeys.map(String) : [];
      const ids = Array.isArray(args.elementIds) ? args.elementIds.map(String) : [];
      const count = keys.length + ids.length;
      if (count === 0) return "generate_references needs elementKeys or elementIds";
      queueStudioOp("references.generate", { elementKeys: keys, elementIds: ids, force: Boolean(args.force) });
      return `queued generate_references for ${count} element(s); cost up to ${centsDollars(count)} (existing references are skipped).`;
    }
    case "update_scene": {
      const scenes = Array.isArray(args.scenes) ? args.scenes : [];
      if (scenes.length === 0) return "update_scene needs a scenes array";
      queueStudioOp("scenes.updateBatch", { scenes });
      return `queued update_scene for ${scenes.length} scene(s). Changed prompts return to draft.`;
    }
    case "reorder_scenes": {
      const sceneIds = Array.isArray(args.sceneIds) ? args.sceneIds.map(String) : [];
      if (sceneIds.length === 0) return "reorder_scenes needs sceneIds";
      queueStudioOp("scenes.reorder", { sceneIds });
      return `queued reorder_scenes (${sceneIds.length} scenes); applied when this reply finishes.`;
    }
    case "delete_scene": {
      const requested = Array.isArray(args.sceneIds) ? args.sceneIds.map(String) : [];
      const known = new Set((studio()?.scenes ?? []).map((scene) => scene.id));
      const sceneIds = requested.filter((id) => known.has(id));
      if (sceneIds.length === 0) return "delete_scene: no matching scenes. Read get_project for current scene IDs.";
      queueStudioOp("scenes.delete", { sceneIds });
      return `queued delete_scene for ${sceneIds.length} scene(s) and their takes; applied when this reply finishes. Other scenes are untouched.`;
    }
    case "generate_takes": {
      const ids = Array.isArray(args.sceneIds) ? args.sceneIds.map(String) : [];
      const snap = studio();
      const scenes = (snap?.scenes ?? []).filter((scene) => ids.includes(scene.id));
      if (scenes.length === 0) return "no matching scenes for generate_takes";
      const approved = scenes.filter((scene) => scene.promptStatus === "approved");
      if (approved.length === 0) return "refused: those scene prompts are drafts. The user must approve them in the UI first.";
      const cents = approved.reduce((sum, scene) => sum + 8 * Math.max(1, Math.round(scene.duration)), 0);
      queueStudioOp("takes.generate", { sceneIds: approved.map((scene) => scene.id) });
      return `queued generate_takes for ${approved.length} approved scene(s); cost ${centsDollars(cents)} (8 cents per second).`;
    }
    case "check_take": {
      const target = String(args.path ?? "");
      let file = target ? resolvePath(target) : "";
      if (!file) {
        const takeId = String(args.takeId ?? "");
        const take = (studio()?.takes ?? []).find((row) => row.id === takeId || row.videoPath === takeId);
        if (take?.videoPath) file = resolvePath(take.videoPath);
      }
      if (!file) return "check_take needs a takeId with a videoPath or a path";
      const result = await runProcess("ffmpeg-skill", ["check", file, "--json"], 2 * 60 * 1000);
      return `exit ${result.code}\n${result.output || "(no output)"}`;
    }
    case "render_cut": {
      const snap = studio();
      if (!snap) return "render_cut: no project context yet";
      const takes = snap.takes ?? [];
      const entries = [...snap.scenes]
        .sort((a, b) => a.order - b.order)
        .flatMap((scene) => {
          if (scene.promptStatus !== "approved") return [];
          const keeper = takes.find(
            (take) => take.sceneId === scene.id && take.selected && take.status === "completed" && take.videoPath,
          );
          if (!keeper?.videoPath) return [];
          return [{ path: keeper.videoPath, in: 0, out: scene.duration }];
        });
      if (entries.length === 0) {
        return "render_cut: no approved scenes with selected completed takes. Generate/select a keeper first.";
      }
      try {
        const result = await renderEntries(entries, `generated/cuts/${snap.project.id}.mp4`);
        queueStudioOp("cut.render", {
          completed: true,
          output: result.path,
          check: result.check,
          captions: args.captions ? String(args.captions) : undefined,
          aspect: args.aspect ? String(args.aspect) : undefined,
        });
        return `rendered ${entries.length} scene(s) to ${result.path}.`;
      } catch (error) {
        return `render_cut failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    case "studio": {
      const action = String(args.action ?? "");
      if (!action) return "missing action";
      return callStudio(action, args.payload ?? {});
    }
    default:
      return `unknown tool ${name}`;
  }
}
