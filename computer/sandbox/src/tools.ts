import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { workspaceDir } from "./config.js";
import { queueStudioOp, studioView, type PendingOpKind, type StudioReadAction } from "./studio.js";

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
      name: "studio",
      description:
        "Read or change this user's studio data (applied on the next sync). Actions: project.get, project.update, elements.list, elements.create, elements.update, scenes.list, scenes.create, scenes.update.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["project.get", "project.update", "elements.list", "elements.create", "elements.update", "scenes.list", "scenes.create", "scenes.update"] },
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

async function callStudio(action: string, payload: unknown): Promise<string> {
  const body = (payload ?? {}) as Record<string, unknown>;
  const reads: StudioReadAction[] = ["project.get", "elements.list", "scenes.list"];
  if (reads.includes(action as StudioReadAction)) {
    return JSON.stringify(studioView(action as StudioReadAction));
  }
  const writes: PendingOpKind[] = ["project.update", "elements.create", "elements.update", "scenes.create", "scenes.update"];
  if (writes.includes(action as PendingOpKind)) {
    queueStudioOp(action as PendingOpKind, body);
    return `queued ${action} (applied on next sync)`;
  }
  return `unknown studio action ${action}`;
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
    case "studio": {
      const action = String(args.action ?? "");
      if (!action) return "missing action";
      return callStudio(action, args.payload ?? {});
    }
    default:
      return `unknown tool ${name}`;
  }
}
