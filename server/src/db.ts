import * as path from "node:path";
import Database from "better-sqlite3";
import { SqliteSceneRepository } from "../../app/src/scene/sqlite.js";
import type { SceneRepository } from "../../app/src/scene/repository.js";

export const AUTH_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  credit_cents INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL,
  password_hash TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS credit_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  delta_cents INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

export function openDatabase(file: string): Database.Database {
  const database = new Database(file);
  database.pragma("journal_mode = WAL");
  database.exec(AUTH_SCHEMA);
  return database;
}

/** SQLite repository (the JSON document remains available in app/ for tests). */
export function openRepository(): SceneRepository {
  return new SqliteSceneRepository(databaseFile());
}

export function databaseFile(): string {
  if (process.env.SCENELAB_DB) return process.env.SCENELAB_DB;
  const dir = process.env.SCENELAB_SERVER_DATA_DIR ?? path.resolve(process.cwd(), "data");
  return path.join(dir, "scenelab.db");
}
