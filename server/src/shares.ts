import * as fs from "node:fs";
import * as path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import * as p from "../../app/src/primitives.js";
import type { Element, Project, Scene, Story, Take } from "../../app/src/scene/types.js";
import { currentUser } from "./auth.js";
import { config } from "./config.js";
import { HttpError } from "./errors.js";
import * as sb from "./sandboxes.js";
import {
  bumpShareView,
  createShare,
  creatorHandle,
  getActiveShareByProject,
  getShare,
  getShareWithCreator,
  listPublicShares,
  newShareId,
  recordRemix,
  updateShareRow,
  type ShareRow,
  type ShareRowWithCreator,
} from "./shareDb.js";
import { ownedProject, sessionUserId, store } from "./studio.js";

type Handler = (req: Request, res: Response) => Promise<unknown>;

const wrap =
  (handler: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res)
      .then((value) => {
        if (res.headersSent) return;
        if (value === undefined) res.status(204).end();
        else res.json(value);
      })
      .catch(next);
  };

const dataDir = process.env.SCENELAB_SERVER_DATA_DIR ?? path.resolve(process.cwd(), "data");

function sharesDir(shareId: string): string {
  return path.join(dataDir, "shares", shareId);
}

function mediaDir(): string {
  return path.join(dataDir, "shares");
}

function safeRelative(input: string): string {
  const normalized = input.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new HttpError(400, `invalid media path: ${input}`);
  }
  const parts = normalized.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new HttpError(400, `invalid media path: ${input}`);
  }
  if (parts[0] === ".narok" || normalized.startsWith(".narok")) {
    throw new HttpError(400, `private path cannot be shared: ${input}`);
  }
  return parts.join("/");
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

async function waitForMount(machineId: string, mount: string): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const result = await p.execMachine(config, machineId, ["sh", "-lc", `mountpoint -q ${shellQuote(mount)}`]);
    if (result.code === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new HttpError(502, `disk did not mount at ${mount}`);
}

interface SnapshotElement {
  id: string;
  type: Element["type"];
  name: string;
  look?: string;
  voice?: string;
  token: string;
  refs: string[];
}

interface SnapshotScene {
  id: string;
  storyId: string;
  title: string;
  description?: string;
  location?: string;
  cast: string[];
  duration: number;
  ratio: string;
  prompt: string;
  promptStatus: Scene["promptStatus"];
  order: number;
}

interface SnapshotTake {
  id: string;
  sceneId: string;
  takeNo: number;
  status: Take["status"];
  videoPath: string;
  selected: boolean;
}

interface ShareSnapshot {
  version: 1;
  project: {
    name: string;
    logline?: string;
    genre?: string;
    style?: string;
    aspectRatio: string;
    resolution: string;
    templateId?: string;
  };
  stories: Array<{ id: string; title: string; summary?: string; order: number }>;
  scenes: SnapshotScene[];
  elements: SnapshotElement[];
  takes: SnapshotTake[];
  cut?: { output?: string };
  media: string[];
}

interface PreviewFile {
  elementId: string;
  file: string;
}

function buildSnapshot(project: Project): ShareSnapshot {
  const doc = store.snapshot();
  const stories = doc.stories.filter((row) => row.projectId === project.id).sort((a, b) => a.order - b.order);
  const scenes = doc.scenes.filter((row) => row.projectId === project.id).sort((a, b) => a.order - b.order);
  const sceneIds = new Set(scenes.map((row) => row.id));
  const usedElementIds = new Set<string>();
  const usedTokens = new Set<string>();
  for (const scene of scenes) {
    for (const id of scene.cast) usedElementIds.add(id);
    const text = `${scene.prompt} ${scene.location ?? ""}`;
    for (const match of text.matchAll(/\{\{\s*([A-Za-z0-9_]+)\.look\s*\}\}/g)) usedTokens.add(match[1]);
    if (scene.location && /^[A-Za-z0-9_]+$/.test(scene.location)) usedTokens.add(scene.location);
  }
  const elements: SnapshotElement[] = doc.elements
    .filter((row) => row.userId === project.userId && (usedElementIds.has(row.id) || usedTokens.has(row.token)))
    .map((row) => ({
      id: row.id,
      type: row.type,
      name: row.name,
      look: row.look,
      voice: row.voice,
      token: row.token,
      refs: row.refs.filter((ref) => !/^https?:\/\//.test(ref)).map(safeRelative),
    }));

  const takes: SnapshotTake[] = [];
  for (const scene of scenes) {
    const candidates = doc.takes.filter(
      (row) => row.sceneId === scene.id && row.status === "completed" && row.videoPath,
    );
    const chosen = candidates.find((row) => row.selected) ?? candidates[candidates.length - 1];
    if (chosen?.videoPath) {
      takes.push({
        id: chosen.id,
        sceneId: chosen.sceneId,
        takeNo: chosen.takeNo,
        status: chosen.status,
        videoPath: safeRelative(chosen.videoPath),
        selected: Boolean(chosen.selected),
      });
    }
  }

  const cut = doc.cuts.find((row) => row.projectId === project.id);
  const media = new Set<string>();
  for (const element of elements) for (const ref of element.refs) media.add(ref);
  for (const take of takes) media.add(take.videoPath);
  if (cut?.output) {
    try {
      media.add(safeRelative(cut.output));
    } catch {
      // ignore rendered path that is not a workspace-relative file
    }
  }

  return {
    version: 1,
    project: {
      name: project.name,
      logline: project.logline,
      genre: project.genre,
      style: project.style,
      aspectRatio: project.aspectRatio,
      resolution: project.resolution,
      templateId: project.templateId,
    },
    stories: stories.map((row) => ({ id: row.id, title: row.title, summary: row.summary, order: row.order })),
    scenes: scenes.map((row) => ({
      id: row.id,
      storyId: row.storyId,
      title: row.title,
      description: row.description,
      location: row.location,
      cast: row.cast,
      duration: row.duration,
      ratio: row.ratio,
      prompt: row.prompt,
      promptStatus: row.promptStatus,
      order: row.order,
    })),
    elements,
    takes,
    cut: cut?.output ? { output: cut.output } : undefined,
    media: [...media],
  };
}

function pruneSnapshot(snapshot: ShareSnapshot, missing: Set<string>): void {
  if (missing.size === 0) return;
  snapshot.elements = snapshot.elements.map((element) => ({
    ...element,
    refs: element.refs.filter((ref) => !missing.has(ref)),
  }));
  snapshot.takes = snapshot.takes.filter((take) => !missing.has(take.videoPath));
  if (snapshot.cut?.output && missing.has(snapshot.cut.output)) snapshot.cut = undefined;
  snapshot.media = snapshot.media.filter((item) => !missing.has(item));
}

function snapshotStats(raw: string): { sceneCount: number; duration: number; elementCount: number } {
  try {
    const snap = JSON.parse(raw) as ShareSnapshot;
    return {
      sceneCount: snap.scenes?.length ?? 0,
      duration: (snap.scenes ?? []).reduce((sum, scene) => sum + (Number(scene.duration) || 0), 0),
      elementCount: snap.elements?.length ?? 0,
    };
  } catch {
    return { sceneCount: 0, duration: 0, elementCount: 0 };
  }
}

function shareSummary(row: ShareRowWithCreator) {
  const stats = snapshotStats(row.snapshot);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    templateId: row.template_id,
    creator: creatorHandle(row),
    coverUrl: row.cover_path ? `/api/community/${row.id}/cover` : null,
    sceneCount: stats.sceneCount,
    elementCount: stats.elementCount,
    duration: stats.duration,
    forkCount: row.fork_count,
    visibility: row.visibility,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function ownShareSummary(row: ShareRow) {
  const stats = snapshotStats(row.snapshot);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    visibility: row.visibility,
    url: `/share/${row.id}`,
    forkCount: row.fork_count,
    sceneCount: stats.sceneCount,
    duration: stats.duration,
    snapshotVersion: row.snapshot_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function contentExt(file: string): string {
  const ext = path.extname(file).toLowerCase();
  return ext || ".jpg";
}

function sendFile(res: Response, file: string): void {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const type =
    ext === ".png"
      ? "image/png"
      : ext === ".webp"
        ? "image/webp"
        : ext === ".gif"
          ? "image/gif"
          : "image/jpeg";
  const data = fs.readFileSync(file);
  res.writeHead(200, { "content-type": type, "content-length": data.length, "cache-control": "public, max-age=60" });
  res.end(data);
}

async function fetchOwnerFile(endpoint: string, ownerId: string, relative: string): Promise<Buffer | undefined> {
  const url = `${endpoint}/files/${relative.split("/").map(encodeURIComponent).join("/")}`;
  const response = await fetch(url, { headers: sb.agentHeaders(ownerId) });
  if (!response.ok) return undefined;
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > 4 * 1024 * 1024) return undefined;
  return buffer;
}

async function extractVideoCover(
  machineId: string,
  relative: string,
  shareId: string,
  destFile: string,
): Promise<boolean> {
  const temp = `/tmp/share-cover-${shareId}-${Date.now()}.jpg`;
  const command = `ffmpeg -y -ss 0.5 -i ${shellQuote(`/srv/computer/workspace/${relative}`)} -frames:v 1 -vf 'scale=640:-2' ${shellQuote(temp)} >/dev/null 2>&1 && base64 -w0 ${shellQuote(temp)}`;
  try {
    const result = await p.execMachine(config, machineId, ["sh", "-lc", command]);
    const base64 = (result.output ?? "").replace(/\s+/g, "");
    if (result.code !== 0 || base64.length < 100) return false;
    fs.mkdirSync(path.dirname(destFile), { recursive: true });
    fs.writeFileSync(destFile, Buffer.from(base64, "base64"));
    return true;
  } catch {
    return false;
  }
}

async function writePreviews(
  project: Project,
  snapshot: ShareSnapshot,
  shareId: string,
  version: number,
): Promise<{ previews: PreviewFile[]; coverPath?: string }> {
  const dir = sharesDir(shareId);
  fs.mkdirSync(dir, { recursive: true });
  let endpoint: string | undefined;
  const endpointFor = async () => {
    endpoint = endpoint ?? (await sb.ensureEndpoint(project.userId));
    return endpoint;
  };
  const previews: PreviewFile[] = [];
  let coverPath: string | undefined;
  for (const element of snapshot.elements) {
    const ref = element.refs[0];
    if (!ref) continue;
    if (!/\.(png|jpe?g|webp|gif)$/i.test(ref)) continue;
    const buffer = await fetchOwnerFile(await endpointFor(), project.userId, ref);
    if (!buffer) continue;
    const file = `v${version}-${element.id.replace(/[^A-Za-z0-9_-]/g, "")}${contentExt(ref)}`;
    fs.writeFileSync(path.join(dir, file), buffer);
    previews.push({ elementId: element.id, file });
    if (!coverPath) {
      const coverFile = `cover-v${version}${contentExt(ref)}`;
      fs.copyFileSync(path.join(dir, file), path.join(dir, coverFile));
      coverPath = coverFile;
    }
  }
  if (!coverPath) {
    const videoPath = snapshot.cut?.output ?? snapshot.takes[0]?.videoPath;
    if (videoPath) {
      const row = await sb.bootSandbox(project.userId);
      const coverFile = `cover-v${version}.jpg`;
      const ok = await extractVideoCover(row.machineId, videoPath, shareId, path.join(dir, coverFile));
      if (ok) coverPath = coverFile;
    }
  }
  return { previews, coverPath };
}

function cleanupOldPreviewFiles(shareId: string, previous: ShareRow | undefined): void {
  if (!previous) return;
  const dir = sharesDir(shareId);
  const keep = new Set<string>();
  try {
    const list = JSON.parse(previous.previews) as PreviewFile[];
    for (const item of list) keep.add(item.file);
  } catch {
    // ignore malformed previews list
  }
  // New files are written before old rows are replaced, so we only remove files not referenced by the new row.
  const current = getShare(shareId);
  if (current) {
    try {
      const list = JSON.parse(current.previews) as PreviewFile[];
      for (const item of list) keep.delete(item.file);
      for (const item of list) keep.add(item.file);
    } catch {
      // ignore
    }
    if (current.cover_path) keep.add(current.cover_path);
  }
  if (!fs.existsSync(dir)) return;
  for (const file of fs.readdirSync(dir)) {
    if (file.startsWith("previews/") || file.includes("/")) continue;
    if (!keep.has(file)) fs.rmSync(path.join(dir, file), { force: true });
  }
}

async function copySnapshotToShareDisk(
  project: Project,
  snapshot: ShareSnapshot,
  shareId: string,
): Promise<{ mediaDiskId?: string; missing: Set<string> }> {
  const missing = new Set<string>();
  if (snapshot.media.length === 0) return { missing };
  const row = await sb.bootSandbox(project.userId);
  const machineId = row.machineId;
  const disk = await p.createDisk(config, `share-${shareId}`, Number(process.env.SCENELAB_SHARE_DISK_GIB ?? 1));
  const mount = `/mnt/share-${shareId}`;
  const deviceName = "share-src";
  let plugged = false;
  try {
    await p.execMachine(config, machineId, ["mkdir", "-p", mount]);
    await p.plugDisk(config, machineId, { name: deviceName, disk: disk.id, mountAt: mount });
    plugged = true;
    await waitForMount(machineId, mount);
    await p.execMachine(config, machineId, ["mkdir", "-p", `${mount}/files`]);
    for (const rel of snapshot.media) {
      const safe = safeRelative(rel);
      const destDir = path.posix.dirname(safe);
      const result = await p.execMachine(config, machineId, [
        "sh",
        "-lc",
        `if [ -f ${shellQuote(`/srv/computer/workspace/${safe}`)} ]; then mkdir -p ${shellQuote(`${mount}/files/${destDir}`)} && cp -p ${shellQuote(`/srv/computer/workspace/${safe}`)} ${shellQuote(`${mount}/files/${safe}`)}; else echo ${shellQuote(`MISSING:${safe}`)}; fi`,
      ]);
      if (result.code !== 0) {
        throw new HttpError(502, `share media copy failed: ${(result.errors || result.output || "").slice(0, 300)}`);
      }
      for (const match of (result.output ?? "").matchAll(/MISSING:([^\s]+)/g)) {
        missing.add(match[1]);
      }
    }
    // The disk, not the pre-copy snapshot, is authoritative. Compare the
    // files actually present before saving the share.
    const listed = await p.execMachine(config, machineId, [
      "sh",
      "-lc",
      `find ${shellQuote(`${mount}/files`)} -type f -printf '%P\\n' 2>/dev/null`,
    ]);
    if (listed.code !== 0) {
      throw new HttpError(502, `share media verification failed: ${(listed.errors || listed.output || "").slice(0, 300)}`);
    }
    const present = new Set(
      (listed.output ?? "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    );
    for (const rel of snapshot.media) {
      if (!present.has(safeRelative(rel))) missing.add(rel);
    }
    return { mediaDiskId: disk.id, missing };
  } catch (error) {
    await p.removeDisk(config, disk.id).catch(() => undefined);
    throw error;
  } finally {
    if (plugged) await p.unplugDisk(config, machineId, deviceName).catch(() => undefined);
  }
}

async function publishShare(project: Project, body: Record<string, unknown>, existing?: ShareRow) {
  const shareId = existing?.id ?? newShareId();
  const title = String(body.title ?? existing?.title ?? project.name).trim() || project.name;
  const description =
    body.description !== undefined ? String(body.description).trim() || null : (existing?.description ?? project.logline ?? null);
  const visibility = body.visibility === "unlisted" ? "unlisted" : body.visibility === "public" ? "public" : (existing?.visibility ?? "public");
  const snapshot = buildSnapshot(project);
  const version = (existing?.snapshot_version ?? 0) + 1;

  const previews = await writePreviews(project, snapshot, shareId, version);
  const copy = await copySnapshotToShareDisk(project, snapshot, shareId);
  pruneSnapshot(snapshot, copy.missing);

  const patch = {
    title,
    description,
    templateId: project.templateId,
    visibility,
    coverPath: previews.coverPath ?? null,
    previews: previews.previews,
    mediaDiskId: copy.mediaDiskId ?? null,
    snapshot,
  };

  let share: ShareRow;
  if (existing) {
    share = updateShareRow(existing.id, { ...patch, bumpVersion: true });
    if (existing.media_disk_id && existing.media_disk_id !== patch.mediaDiskId) {
      await p.removeDisk(config, existing.media_disk_id).catch(() => undefined);
    }
    cleanupOldPreviewFiles(existing.id, existing);
  } else {
    share = createShare({
      id: shareId,
      projectId: project.id,
      ownerId: project.userId,
      title: patch.title,
      description: patch.description ?? undefined,
      templateId: patch.templateId,
      visibility: patch.visibility,
      coverPath: patch.coverPath ?? undefined,
      previews: patch.previews,
      mediaDiskId: patch.mediaDiskId ?? undefined,
      snapshot: patch.snapshot,
    });
  }
  return ownShareSummary(share);
}

function requireShareOwner(req: Request, share: ShareRow): void {
  const user = currentUser(req);
  if (!user || user.id !== share.owner_id) throw new HttpError(404, "no share");
}

function rewriteTokenText(text: string | undefined, tokenMap: Map<string, string>): string | undefined {
  if (text === undefined) return undefined;
  return text.replace(/\{\{\s*([A-Za-z0-9_]+)\.look\s*\}\}/g, (match, token: string) => {
    const next = tokenMap.get(token);
    return next ? `{{${next}.look}}` : match;
  });
}

async function remixShare(share: ShareRow, userId: string): Promise<{ projectId: string; shareId: string }> {
  const snapshot = JSON.parse(share.snapshot) as ShareSnapshot;
  const mediaSet = new Set(snapshot.media ?? []);
  const prefix = `remixed/${share.id}/`;
  const rewritePath = (rel: string): string => (mediaSet.has(rel) ? `${prefix}${safeRelative(rel)}` : rel);
  const base = `/srv/computer/workspace/${prefix}`;

  if (share.media_disk_id && mediaSet.size > 0) {
    const row = await sb.bootSandbox(userId);
    const machineId = row.machineId;
    const tempDisk = await p.copyDiskRetry(
      config,
      share.media_disk_id,
      `remix-${share.id.slice(-8)}-${userId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 12)}-${Date.now()}`,
    );
    const mount = `/mnt/remix-${share.id}`;
    const deviceName = "remix-src";
    let plugged = false;
    try {
      await p.execMachine(config, machineId, ["mkdir", "-p", mount]);
      await p.plugDisk(config, machineId, { name: deviceName, disk: tempDisk, mountAt: mount });
      plugged = true;
      await waitForMount(machineId, mount);
      const lines = ["set -e"];
      const missing = new Set<string>();
      for (const rel of mediaSet) {
        const safe = safeRelative(rel);
        const destDir = path.posix.dirname(`${prefix}${safe}`);
        lines.push(
          `if [ -f ${shellQuote(`${mount}/files/${safe}`)} ]; then mkdir -p ${shellQuote(`/srv/computer/workspace/${destDir}`)} && cp -p ${shellQuote(`${mount}/files/${safe}`)} ${shellQuote(`${base}${safe}`)}; else echo ${shellQuote(`MISSING:${safe}`)}; fi`,
        );
      }
      lines.push("chown -R 1000:1000 /srv/computer/workspace/remixed 2>/dev/null || true");
      const result = await p.execMachine(config, machineId, ["sh", "-lc", lines.join("\n")]);
      for (const match of (result.output ?? "").matchAll(/MISSING:([^\s]+)/g)) {
        missing.add(match[1]);
      }
      if (result.code !== 0) {
        throw new HttpError(502, `remix media copy failed: ${(result.errors || result.output || "").slice(0, 300)}`);
      }
      if (missing.size > 0) {
        console.warn(`remix ${share.id}: skipping missing media ${[...missing].join(", ")}`);
        pruneSnapshot(snapshot, missing);
      }
    } catch (error) {
      if (plugged) await p.unplugDisk(config, machineId, deviceName).catch(() => undefined);
      await p.removeDisk(config, tempDisk).catch(() => undefined);
      await p.execMachine(config, machineId, ["rm", "-rf", base]).catch(() => undefined);
      throw error;
    } finally {
      if (plugged) await p.unplugDisk(config, machineId, deviceName).catch(() => undefined);
      await p.removeDisk(config, tempDisk).catch(() => undefined);
    }
  }

  let project: Project | undefined;
  try {
    project = store.createProject({
      userId,
      name: `${snapshot.project.name} (remix)`,
      logline: snapshot.project.logline,
      genre: snapshot.project.genre,
      style: snapshot.project.style,
      templateId: snapshot.project.templateId,
      defaults: { aspectRatio: snapshot.project.aspectRatio, resolution: snapshot.project.resolution },
    });

    const elementMap = new Map<string, Element>();
    const tokenMap = new Map<string, string>();
    for (const element of snapshot.elements ?? []) {
      const refs = (element.refs ?? []).map(rewritePath);
      const created = store.addElement(userId, project.id, {
        type: element.type,
        name: element.name,
        look: element.look,
        voice: element.voice,
        refs,
      });
      elementMap.set(element.id, created);
      tokenMap.set(element.token, created.token);
    }

    const storyMap = new Map<string, string>();
    for (const story of snapshot.stories ?? []) {
      const created = store.addStory(project.id, { title: story.title, summary: story.summary });
      storyMap.set(story.id, created.id);
    }

    const sceneMap = new Map<string, string>();
    for (const scene of snapshot.scenes ?? []) {
      let storyId = storyMap.get(scene.storyId);
      if (!storyId) {
        if (storyMap.size === 0) {
          const created = store.addStory(project.id, { title: "Story 1" });
          storyMap.set("__default__", created.id);
          storyId = created.id;
        } else {
          storyId = store.listStories(project.id)[0]?.id;
        }
      }
      if (!storyId) continue;
      const cast = (scene.cast ?? []).map((id) => elementMap.get(id)?.id).filter((id): id is string => Boolean(id));
      const location = scene.location !== undefined ? rewriteTokenText(scene.location, tokenMap) : undefined;
      const created = store.addScene(storyId, {
        title: scene.title,
        description: rewriteTokenText(scene.description, tokenMap),
        location,
        cast,
        duration: scene.duration,
        ratio: scene.ratio,
        prompt: rewriteTokenText(scene.prompt, tokenMap) ?? "",
      });
      store.patchScene(created.id, { order: scene.order, promptStatus: scene.promptStatus });
      sceneMap.set(scene.id, created.id);
    }

    for (const take of snapshot.takes ?? []) {
      const sceneId = sceneMap.get(take.sceneId);
      if (!sceneId) continue;
      const videoPath = mediaSet.has(take.videoPath) ? `${prefix}${safeRelative(take.videoPath)}` : undefined;
      const created = store.addTake(sceneId);
      store.patchTake(created.id, {
        takeNo: take.takeNo,
        status: videoPath ? "completed" : "failed",
        videoPath,
        videoUrl: videoPath ? `/api/projects/${project.id}/assets/${videoPath.split("/").map(encodeURIComponent).join("/")}` : undefined,
        error: videoPath ? undefined : "media missing from share",
      });
      if (take.selected && videoPath) store.selectTake(sceneId, created.id);
    }

    const cut = store.buildCut(project.id);
    if (snapshot.cut?.output && mediaSet.has(snapshot.cut.output)) {
      store.patchCut(cut.id, { status: "rendered", output: `${prefix}${safeRelative(snapshot.cut.output)}` });
    }

    await sb.syncProjectSkills(project).catch(() => undefined);
    recordRemix(share.id, userId, project.id);
    return { projectId: project.id, shareId: share.id };
  } catch (error) {
    if (project) {
      try {
        store.deleteProject(project.id);
      } catch {
        // ignore cleanup errors
      }
    }
    const row = await sb.statusSandbox(userId).catch(() => undefined);
    if (row?.machineId) await p.execMachine(config, row.machineId, ["rm", "-rf", base]).catch(() => undefined);
    throw error;
  }
}

export const communityRouter = Router();

/* ---------- Public community endpoints ---------- */

communityRouter.get(
  "/community",
  wrap(async (req) => {
    const rows = listPublicShares({
      template: typeof req.query.template === "string" ? req.query.template : undefined,
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      sort: typeof req.query.sort === "string" ? req.query.sort : undefined,
      limit: Number(req.query.limit ?? 48) || 48,
    });
    return rows.map(shareSummary);
  }),
);

communityRouter.get(
  "/community/:id",
  wrap(async (req) => {
    const row = getShareWithCreator(req.params.id);
    if (!row || row.status !== "active") throw new HttpError(404, "share not found");
    bumpShareView(row.id);
    const snapshot = JSON.parse(row.snapshot) as ShareSnapshot;
    let previews: PreviewFile[] = [];
    try {
      previews = JSON.parse(row.previews) as PreviewFile[];
    } catch {
      previews = [];
    }
    const previewByElement = new Map(previews.map((item) => [item.elementId, item.file]));
    const elementsById = new Map((snapshot.elements ?? []).map((element) => [element.id, element]));
    return {
      ...shareSummary(row),
      aspectRatio: snapshot.project.aspectRatio,
      resolution: snapshot.project.resolution,
      logline: snapshot.project.logline ?? null,
      stories: snapshot.stories ?? [],
      scenes: (snapshot.scenes ?? []).map((scene, index) => ({
        index: index + 1,
        title: scene.title,
        description: scene.description ?? "",
        duration: scene.duration,
        ratio: scene.ratio,
        promptStatus: scene.promptStatus,
        cast: (scene.cast ?? [])
          .map((id) => elementsById.get(id))
          .filter((element): element is SnapshotElement => Boolean(element))
          .map((element) => ({ name: element.name, token: element.token })),
      })),
      elements: (snapshot.elements ?? []).map((element) => ({
        id: element.id,
        type: element.type,
        name: element.name,
        look: element.look ?? "",
        token: element.token,
        previewUrl: previewByElement.has(element.id)
          ? `/api/community/${row.id}/previews/${encodeURIComponent(previewByElement.get(element.id) ?? "")}`
          : null,
      })),
      takes: (snapshot.takes ?? []).length,
    };
  }),
);

communityRouter.get(
  "/community/:id/cover",
  wrap(async (req, res) => {
    const row = getShare(req.params.id);
    if (!row || row.status !== "active" || !row.cover_path) throw new HttpError(404, "no cover");
    const dir = sharesDir(row.id);
    const file = path.resolve(dir, row.cover_path);
    if (!file.startsWith(path.resolve(dir) + path.sep)) throw new HttpError(404, "no cover");
    sendFile(res, file);
    return undefined;
  }),
);

communityRouter.get(
  "/community/:id/previews/:name",
  wrap(async (req, res) => {
    const row = getShare(req.params.id);
    if (!row || row.status !== "active") throw new HttpError(404, "no preview");
    const name = path.basename(String(req.params.name));
    const dir = sharesDir(row.id);
    const file = path.resolve(dir, name);
    if (!file.startsWith(path.resolve(dir) + path.sep)) throw new HttpError(404, "no preview");
    sendFile(res, file);
    return undefined;
  }),
);

communityRouter.post(
  "/community/:id/remix",
  wrap(async (req) => {
    const user = currentUser(req);
    if (!user) throw new HttpError(401, "sign in to remix");
    const row = getShare(req.params.id);
    if (!row || row.status !== "active") throw new HttpError(404, "share not found");
    return remixShare(row, user.id);
  }),
);

/* ---------- Owner share management ---------- */

communityRouter.get(
  "/projects/:id/share",
  wrap(async (req) => {
    const project = ownedProject(req, req.params.id);
    const row = getActiveShareByProject(project.id);
    return row ? ownShareSummary(row) : null;
  }),
);

communityRouter.post(
  "/projects/:id/share",
  wrap(async (req) => {
    const project = ownedProject(req, req.params.id);
    const existing = getActiveShareByProject(project.id);
    const body = (req.body ?? {}) as Record<string, unknown>;
    return publishShare(project, body, existing);
  }),
);

communityRouter.patch(
  "/shares/:id",
  wrap(async (req) => {
    const row = getShare(req.params.id);
    if (!row) throw new HttpError(404, "no share");
    requireShareOwner(req, row);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const updated = updateShareRow(row.id, {
      title: body.title !== undefined ? String(body.title).trim() || row.title : undefined,
      description: body.description !== undefined ? String(body.description).trim() || null : undefined,
      visibility: body.visibility === "unlisted" ? "unlisted" : body.visibility === "public" ? "public" : undefined,
    });
    return ownShareSummary(updated);
  }),
);

communityRouter.delete(
  "/shares/:id",
  wrap(async (req) => {
    const row = getShare(req.params.id);
    if (!row) throw new HttpError(404, "no share");
    requireShareOwner(req, row);
    if (row.media_disk_id) await p.removeDisk(config, row.media_disk_id).catch(() => undefined);
    fs.rmSync(sharesDir(row.id), { recursive: true, force: true });
    updateShareRow(row.id, { status: "removed", mediaDiskId: null, coverPath: null, previews: [] });
    return { ok: true };
  }),
);

export function cleanupOrphanShareDirs(): void {
  const dir = mediaDir();
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    const row = getShare(entry);
    if (!row) fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
  }
}
