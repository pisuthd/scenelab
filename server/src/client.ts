import type { Client } from "virtax";
import { openClient } from "../../app/src/primitives.js";
import { config } from "./config.js";

let client: Client | undefined;

export async function getClient(): Promise<Client> {
  if (!client) client = await openClient(config);
  return client;
}

export async function closeClient(): Promise<void> {
  await client?.close();
  client = undefined;
}
