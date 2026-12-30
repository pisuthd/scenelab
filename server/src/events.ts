import type { ClusterEvent } from "virtax";
import { WebSocket } from "ws";
import { getClient } from "./client.js";

const subscribers = new Set<WebSocket>();

export function addSubscriber(socket: WebSocket): void {
  subscribers.add(socket);
}

export function removeSubscriber(socket: WebSocket): void {
  subscribers.delete(socket);
}

function send(socket: WebSocket, payload: unknown): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

export function broadcast(event: ClusterEvent): void {
  for (const socket of subscribers) send(socket, event);
}

export function sendHello(socket: WebSocket): void {
  send(socket, {
    what: "connected",
    at: Date.now(),
    time: new Date().toISOString(),
    subscribers: subscribers.size,
  });
}

export async function streamEvents(): Promise<void> {
  const client = await getClient();
  for await (const event of client.events.watch()) broadcast(event);
}

export async function keepStreaming(): Promise<void> {
  for (;;) {
    try {
      await streamEvents();
    } catch (error) {
      console.error("event stream error:", error);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
