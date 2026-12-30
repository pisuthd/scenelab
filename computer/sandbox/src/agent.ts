import { liveKey, providerBaseUrl, providerModel } from "./config.js";
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatChunk {
  chunk?: string;
  done?: boolean;
  error?: string;
}

interface ProviderStreamJson {
  choices?: Array<{ delta?: { content?: string } }>;
}

export async function* streamChat(
  messages: ChatMessage[],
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
      body: JSON.stringify({ model: providerModel(), messages, stream: true }),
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
          yield { done: true };
          return;
        }
        try {
          const json = JSON.parse(data) as ProviderStreamJson;
          const delta = json.choices?.[0]?.delta?.content ?? "";
          if (delta) yield { chunk: delta };
        } catch {
          // partial or non-JSON SSE line
        }
      }
    }
    yield { done: true };
  } finally {
    reader.releaseLock();
  }
}
