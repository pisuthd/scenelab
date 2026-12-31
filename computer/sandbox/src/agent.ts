import { executeTool, toolDefinitions } from "./tools.js";
import { liveKey, providerBaseUrl, providerModel } from "./config.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
}

export interface ChatChunk {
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

/** Stream a chat, running tool calls and continuing the conversation. */
export async function* streamChat(
  messages: ChatMessage[],
  signal: AbortSignal,
  tools = providerTools(),
): AsyncGenerator<ChatChunk> {
  const thread: ChatMessage[] = [...messages];
  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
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
      const result = await executeTool(call.name, call.args);
      thread.push({ role: "tool", content: result, tool_call_id: call.id });
    }
  }
  yield { chunk: `\n\n[Stopped after ${MAX_TOOL_ROUNDS} tool rounds. The edits above are queued; ask me to continue.]` };
  yield { done: true };
}

export { toolDefinitions } from "./tools.js";
