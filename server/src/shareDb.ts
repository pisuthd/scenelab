import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { databaseFile } from "./db.js";

export interface ShareRow {
  id: string;
  project_id: string;
  owner_id: string;
  title: string;
  description: string | null;
  template_id: string | null;
  visibility: "public" | "unlisted";
  status: "active" | "removed";
  cover_path: string | null;
  previews: string;
  media_disk_id: string | null;
  snapshot: string;
  snapshot_version: number;
  fork_count: number;
  view_count: number;
  created_at: string;
  updated_at: string;
}

export interface ShareRowWithCreator extends ShareRow {
  creator_name: string | null;
  creator_email: string | null;
}

const db = new Database(databaseFile());
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS project_shares (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  template_id TEXT,
  visibility TEXT NOT NULL DEFAULT 'public',
  status TEXT NOT NULL DEFAULT 'active',
  cover_path TEXT,
  previews TEXT NOT NULL DEFAULT '[]',
  media_disk_id TEXT,
  snapshot TEXT NOT NULL,
  snapshot_version INTEGER NOT NULL DEFAULT 1,
  fork_count INTEGER NOT NULL DEFAULT 0,
  view_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_remixes (
  id TEXT PRIMARY KEY,
  share_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shares_project ON project_shares(project_id);
CREATE INDEX IF NOT EXISTS idx_shares_visibility ON project_shares(visibility, status);
CREATE INDEX IF NOT EXISTS idx_remixes_user ON project_remixes(user_id);
CREATE INDEX IF NOT EXISTS idx_remixes_share ON project_remixes(share_id);
`);

const now = () => new Date().toISOString();

export function newShareId(): string {
  return `shr_${randomBytes(8).toString("hex")}`;
}

export function createShare(input: {
  id: string;
  projectId: string;
  ownerId: string;
  title: string;
  description?: string;
  templateId?: string;
  visibility: "public" | "unlisted";
  coverPath?: string;
  previews: unknown;
  mediaDiskId?: string;
  snapshot: unknown;
}): ShareRow {
  const timestamp = now();
  db.prepare(
    `INSERT INTO project_shares
      (id, project_id, owner_id, title, description, template_id, visibility, status, cover_path, previews, media_disk_id, snapshot, snapshot_version, fork_count, view_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 1, 0, 0, ?, ?)`,
  ).run(
    input.id,
    input.projectId,
    input.ownerId,
    input.title,
    input.description ?? null,
    input.templateId ?? null,
    input.visibility,
    input.coverPath ?? null,
    JSON.stringify(input.previews ?? []),
    input.mediaDiskId ?? null,
    JSON.stringify(input.snapshot),
    timestamp,
    timestamp,
  );
  return getShare(input.id)!;
}

export function getShare(id: string): ShareRow | undefined {
  return db.prepare("SELECT * FROM project_shares WHERE id = ?").get(id) as ShareRow | undefined;
}

export function getActiveShareByProject(projectId: string): ShareRow | undefined {
  return db
    .prepare("SELECT * FROM project_shares WHERE project_id = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 1")
    .get(projectId) as ShareRow | undefined;
}

export function updateShareRow(
  id: string,
  patch: {
    title?: string;
    description?: string | null;
    visibility?: "public" | "unlisted";
    coverPath?: string | null;
    previews?: unknown;
    mediaDiskId?: string | null;
    snapshot?: unknown;
    bumpVersion?: boolean;
    status?: "active" | "removed";
  },
): ShareRow {
  const existing = getShare(id);
  if (!existing) throw new Error(`share not found: ${id}`);
  const next = {
    title: patch.title ?? existing.title,
    description: patch.description !== undefined ? patch.description : existing.description,
    visibility: patch.visibility ?? existing.visibility,
    status: patch.status ?? existing.status,
    cover_path: patch.coverPath !== undefined ? patch.coverPath : existing.cover_path,
    previews: patch.previews !== undefined ? JSON.stringify(patch.previews) : existing.previews,
    media_disk_id: patch.mediaDiskId !== undefined ? patch.mediaDiskId : existing.media_disk_id,
    snapshot: patch.snapshot !== undefined ? JSON.stringify(patch.snapshot) : existing.snapshot,
    snapshot_version: existing.snapshot_version + (patch.bumpVersion ? 1 : 0),
    updated_at: now(),
  };
  db.prepare(
    `UPDATE project_shares SET title = ?, description = ?, visibility = ?, status = ?, cover_path = ?, previews = ?, media_disk_id = ?, snapshot = ?, snapshot_version = ?, updated_at = ? WHERE id = ?`,
  ).run(
    next.title,
    next.description,
    next.visibility,
    next.status,
    next.cover_path,
    next.previews,
    next.media_disk_id,
    next.snapshot,
    next.snapshot_version,
    next.updated_at,
    id,
  );
  return getShare(id)!;
}

export function listPublicShares(filters: { template?: string; q?: string; sort?: string; limit?: number } = {}): ShareRowWithCreator[] {
  const rows = db
    .prepare(
      `SELECT s.*, u.name AS creator_name, u.email AS creator_email
       FROM project_shares s
       LEFT JOIN users u ON u.id = s.owner_id
       WHERE s.status = 'active' AND s.visibility = 'public'
       ORDER BY s.updated_at DESC`,
    )
    .all() as ShareRowWithCreator[];
  const query = (filters.q ?? "").trim().toLowerCase();
  let filtered = rows;
  if (filters.template) filtered = filtered.filter((row) => row.template_id === filters.template);
  if (query) {
    filtered = filtered.filter((row) =>
      `${row.title} ${row.description ?? ""} ${row.creator_name ?? ""} ${row.creator_email ?? ""}`.toLowerCase().includes(query),
    );
  }
  if (filters.sort === "remixes") filtered = [...filtered].sort((a, b) => b.fork_count - a.fork_count);
  else if (filters.sort === "oldest") filtered = [...filtered].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return filtered.slice(0, Math.max(1, Math.min(100, filters.limit ?? 48)));
}

export function getShareWithCreator(id: string): ShareRowWithCreator | undefined {
  return db
    .prepare(
      `SELECT s.*, u.name AS creator_name, u.email AS creator_email
       FROM project_shares s
       LEFT JOIN users u ON u.id = s.owner_id
       WHERE s.id = ?`,
    )
    .get(id) as ShareRowWithCreator | undefined;
}

export function bumpShareView(id: string): void {
  db.prepare("UPDATE project_shares SET view_count = view_count + 1 WHERE id = ?").run(id);
}

export function recordRemix(shareId: string, userId: string, projectId: string): void {
  const run = db.transaction(() => {
    db.prepare("INSERT INTO project_remixes (id, share_id, user_id, project_id, created_at) VALUES (?, ?, ?, ?, ?)").run(
      `rmx_${randomBytes(8).toString("hex")}`,
      shareId,
      userId,
      projectId,
      now(),
    );
    db.prepare("UPDATE project_shares SET fork_count = fork_count + 1 WHERE id = ?").run(shareId);
  });
  run();
}

export interface ProjectRemixInfo {
  shareId: string;
  title: string;
  creator: string;
}

function displayCreator(name: string | null, email: string | null): string {
  if (name && name.trim()) return name.trim();
  if (email) return email.split("@")[0] || "creator";
  return "creator";
}

export function remixInfoForUser(userId: string): Record<string, ProjectRemixInfo> {
  const rows = db
    .prepare(
      `SELECT r.project_id, r.share_id, s.title, u.name AS creator_name, u.email AS creator_email
       FROM project_remixes r
       JOIN project_shares s ON s.id = r.share_id
       LEFT JOIN users u ON u.id = s.owner_id
       WHERE r.user_id = ?`,
    )
    .all(userId) as Array<{
    project_id: string;
    share_id: string;
    title: string;
    creator_name: string | null;
    creator_email: string | null;
  }>;
  const out: Record<string, ProjectRemixInfo> = {};
  for (const row of rows) {
    out[row.project_id] = {
      shareId: row.share_id,
      title: row.title,
      creator: displayCreator(row.creator_name, row.creator_email),
    };
  }
  return out;
}

export function creatorHandle(row: { creator_name?: string | null; creator_email?: string | null; owner_id?: string }): string {
  return displayCreator(row.creator_name ?? null, row.creator_email ?? null);
}
