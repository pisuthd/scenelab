import * as fs from "node:fs";
import * as path from "node:path";
import { workspaceDir } from "./config.js";

export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
  at: string;
}

export function newConversationId(): string {
  return `conv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function historyFile(conversationId: string): string {
  return path.join(workspaceDir, `${conversationId}.jsonl`);
}

export function loadHistory(conversationId: string): Message[] {
  try {
    return fs
      .readFileSync(historyFile(conversationId), "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Message);
  } catch {
    return [];
  }
}

export function appendMessage(conversationId: string, message: Message): void {
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.appendFileSync(historyFile(conversationId), `${JSON.stringify(message)}\n`);
}
