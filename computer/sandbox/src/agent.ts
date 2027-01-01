import { executeTool, toolDefinitions } from "./tools.js";
import { liveKey, providerBaseUrl, providerModel } from "./config.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
}

export interface ChatToolProgress {
  id: string;
  name: string;
  label: string;
  summary?: string;
  ok?: boolean;
  error?: string;
  ms?: number;
}

export interface ChatChunk {
  status?: string;
  toolStart?: ChatToolProgress;
  toolResult?: ChatToolProgress;
  chunk?: string;
  done?: boolean;
  error?: string;
  toolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
}

interface ProviderTool {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

interface StreamDelta {
  content?: string | null;
  tool_calls?: Array<{
    index: number;
    id?: string;
    function?: { name?: string; arguments?: string };
  }>;
}

interface ProviderStreamJson {
  choices?: Array<{ delta?: StreamDelta }>;
}

const MAX_TOOL_ROUNDS = 8;

function providerTools(): ProviderTool[] {
  return toolDefinitions().map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

async function* streamOnce(
  messages: ChatMessage[],
  tools: ProviderTool[] | undefined,
  signal: AbortSignal,
): AsyncGenerator<ChatChunk> {
  const key = liveKey("PROVIDER_API_KEY");
  if (!key) {
    yield { error: "no provider key" };
    return;
  }

  let response: Response;
  try {
    response = await fetch(`${providerBaseUrl()}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: providerModel(), messages, stream: true, ...(tools ? { tools } : {}) }),
      signal,
    });
  } catch (error) {
    yield { error: `provider unreachable: ${error instanceof Error ? error.message : String(error)}` };
    return;
  }

  if (!response.ok || !response.body) {
    yield { error: `provider ${response.status}: ${(await response.text()).slice(0, 200)}` };
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const toolText = new Map<number, { id: string; name: string; args: string }>();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          const toolCalls = [...toolText.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([, value]) => ({ id: value.id, name: value.name, args: safeJson(value.args) }));
          if (toolCalls.length > 0) yield { toolCalls };
          yield { done: true };
          return;
        }
        try {
          const json = JSON.parse(data) as ProviderStreamJson;
          const delta = json.choices?.[0]?.delta ?? {};
          if (delta.content) yield { chunk: delta.content };
          for (const call of delta.tool_calls ?? []) {
            const current = toolText.get(call.index) ?? { id: call.id ?? `call_${call.index}`, name: "", args: "" };
            if (call.id) current.id = call.id;
            if (call.function?.name) current.name += call.function.name;
            if (call.function?.arguments) current.args += call.function.arguments;
            toolText.set(call.index, current);
          }
        } catch {
          // partial or non-JSON SSE line
        }
      }
    }
    const toolCalls = [...toolText.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, value]) => ({ id: value.id, name: value.name, args: safeJson(value.args) }));
    if (toolCalls.length > 0) yield { toolCalls };
    yield { done: true };
  } finally {
    reader.releaseLock();
  }
}

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text || "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
}

const TOOL_LABELS: Record<string, string> = {
  shell: "Running command",
  read_file: "Reading file",
  write_file: "Writing file",
  read_skill: "Reading skill",
  get_project: "Reading project",
  plan_film: "Planning scenes",
  generate_references: "Generating references",
  update_scene: "Updating scene",
  reorder_scenes: "Reordering scenes",
  delete_scene: "Deleting scene",
  generate_takes: "Generating takes",
  check_take: "Checking take",
  render_cut: "Rendering cut",
  studio: "Reading studio",
};

function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? `Running ${name.replace(/_/g, " ")}`;
}

function toolArgsSummary(args: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of ["sceneId", "sceneIds", "elementIds", "count", "action", "path", "file", "name", "title", "query", "command"]) {
    const value = args[key];
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) parts.push(`${value.length} ${key}`);
    else if (typeof value === "string") parts.push(value.length > 44 ? `${value.slice(0, 41)}…` : value);
    else if (typeof value === "number" || typeof value === "boolean") parts.push(`${key} ${value}`);
    if (parts.length >= 2) break;
  }
  return parts.join(" · ");
}

function toolResultSummary(result: string): string {
  const text = result.replace(/\s+/g, " ").trim();
  return text.length > 160 ? `${text.slice(0, 157)}…` : text;
}

/** Stream a chat, running tool calls and continuing the conversation. */
export async function* streamChat(
  messages: ChatMessage[],
  signal: AbortSignal,
  tools = providerTools(),
): AsyncGenerator<ChatChunk> {
  const thread: ChatMessage[] = [...messages];
  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    yield { status: round === 0 ? "Thinking…" : "Continuing…" };
    let answer = "";
    let calls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];
    let streamError = "";
    for await (const piece of streamOnce(thread, tools, signal)) {
      if (piece.error) {
        streamError = piece.error;
        break;
      }
      if (piece.chunk) {
        answer += piece.chunk;
        yield { chunk: piece.chunk };
      }
      if (piece.toolCalls) calls = piece.toolCalls;
      if (piece.done) break;
    }
    if (streamError) {
      yield { error: streamError };
      return;
    }
    if (calls.length === 0) {
      yield { done: true, chunk: undefined };
      return;
    }
    thread.push({
      role: "assistant",
      content: answer || null,
      tool_calls: calls.map((call) => ({
        id: call.id,
        type: "function" as const,
        function: { name: call.name, arguments: JSON.stringify(call.args) },
      })),
    });
    for (const call of calls) {
      const label = toolLabel(call.name);
      const summary = toolArgsSummary(call.args);
      yield { toolStart: { id: call.id, name: call.name, label, summary } };
      const started = Date.now();
      try {
        const result = await executeTool(call.name, call.args);
        thread.push({ role: "tool", content: result, tool_call_id: call.id });
        yield {
          toolResult: {
            id: call.id,
            name: call.name,
            label,
            ok: true,
            summary: toolResultSummary(result),
            ms: Date.now() - started,
          },
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        thread.push({ role: "tool", content: `error: ${message}`, tool_call_id: call.id });
        yield {
          toolResult: {
            id: call.id,
            name: call.name,
            label,
            ok: false,
            error: message,
            ms: Date.now() - started,
          },
        };
      }
    }
  }
  yield { chunk: `\n\n[Stopped after ${MAX_TOOL_ROUNDS} tool rounds. The edits above are queued; ask me to continue.]` };
  yield { done: true };
}

export { toolDefinitions } from "./tools.js";
