import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { MiB } from "virtax";
import { parseClusterToml } from "../../app/src/cluster.js";
import * as p from "../../app/src/primitives.js";
import { config } from "./config.js";
import { HttpError } from "./errors.js";
import { recordTiming } from "./timings.js";

function withDeadline<T>(promise: Promise<T>, ms = 3000, label = "virtax control API"): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function isMissingMachineError(error: unknown): boolean {
  return /not found|404|no such machine|unknown machine|machine does not exist/i.test(
    error instanceof Error ? error.message : String(error),
  );
}

function isNoRoomError(error: unknown): boolean {
  const failure = (error as { failure?: { code?: string; message?: string } } | undefined)?.failure;
  return (
    failure?.code === "no-room" ||
    /no worker has room|no-room|not enough (free )?memory/i.test(
      `${failure?.message ?? ""} ${error instanceof Error ? error.message : String(error)}`,
    )
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeUserId(userId: string): string {
  return userId.replace(/[^A-Za-z0-9_-]/g, "") || "user";
}

function machineBelongsToBoot(name: string, userId: string): boolean {
  const safe = safeUserId(userId);
  return name === `sandbox-${safe}` || name.startsWith(`sandbox-${safe}-`);
}

const userLocks = new Map<string, Promise<unknown>>();
const inFlightMachines = new Set<string>();

function withUserLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const previous = userLocks.get(userId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  userLocks.set(userId, next);
  const clear = () => {
    if (userLocks.get(userId) === next) userLocks.delete(userId);
  };
  void next.then(clear, clear);
  return next;
}

export interface SandboxRow {
  userId: string;
  machineId: string;
  name: string;
  network?: string;
  portId?: string;
  endpoint?: string;
  refsDiskId?: string;
  skillsDiskId?: string;
  skillsSourceDiskId?: string;
  skillsTemplate?: string;
  token?: string;
  lastUsedAt?: string;
  phase: string;
  createdAt: string;
  updatedAt: string;
}

const dataDir = process.env.SCENELAB_SERVER_DATA_DIR ?? path.resolve(process.cwd(), "data");
const dataFile = path.join(dataDir, "sandboxes.json");
const refsFile = path.join(dataDir, "refs-disks.json");

function loadRows(): Record<string, SandboxRow> {
  try {
    return JSON.parse(fs.readFileSync(dataFile, "utf8")) as Record<string, SandboxRow>;
  } catch {
    return {};
  }
}

function saveRows(rows: Record<string, SandboxRow>): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(dataFile, `${JSON.stringify(rows, null, 2)}\n`, "utf8");
}

/** Auth header for sandbox-to-agent calls; every VM has its own bearer token. */
export function agentHeaders(userId: string): Record<string, string> {
  const token = loadRows()[userId]?.token;
  return token ? { authorization: `Bearer ${token}` } : {};
}

function loadRefs(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(refsFile, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

function saveRefs(refs: Record<string, string>): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(refsFile, `${JSON.stringify(refs, null, 2)}\n`, "utf8");
}

/** The per-user media disk that holds generated refs and takes across sandbox reboots. */
async function ensureRefsDisk(userId: string): Promise<string | undefined> {
  const wanted = loadRefs()[userId];
  const disks = await p.listDisks(config);
  const safe = userId.replace(/[^A-Za-z0-9_-]/g, "") || "user";
  const name = `refs-${safe}`;
  const existing = disks.find((disk) => disk.id === wanted || disk.name === name);
  if (existing) {
    const refs = loadRefs();
    refs[userId] = existing.id;
    saveRefs(refs);
    return existing.id;
  }
  const sizeGiB = Number(process.env.SCENELAB_REFS_DISK_GIB ?? 1);
  const created = await p.createDisk(config, name, sizeGiB);
  const refs = loadRefs();
  refs[userId] = created.id;
  saveRefs(refs);
  return created.id;
}

interface TemplateRecord extends Record<string, unknown> {
  id: string;
  skillsDisk?: string;
}

function templateRegistry(): TemplateRecord[] {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, "templates.json"), "utf8")) as TemplateRecord[];
  } catch {
    return [];
  }
}

function saveRow(row: SandboxRow): void {
  const rows = loadRows();
  rows[row.userId] = row;
  saveRows(rows);
}

/** Remove leftover sandbox machines not owned by any active row, leaving their disks intact. */
export async function reapOrphanMachines(): Promise<number> {
  const active = new Set(Object.values(loadRows()).map((row) => row.machineId));
  const busy = [...userLocks.keys()];
  let removed = 0;
  for (const machine of await p.listMachines(config)) {
    const name = machine.name ?? "";
    if (!name.startsWith("sandbox-") || active.has(machine.id) || inFlightMachines.has(machine.id)) continue;
    if (busy.some((userId) => machineBelongsToBoot(name, userId))) continue;
    try {
      if (machine.phase === "running" || machine.phase === "paused") await p.stopMachine(config, machine.id);
      await p.removeMachine(config, machine.id);
      removed += 1;
      console.warn(`removed orphan sandbox machine ${machine.id} (${name})`);
    } catch (error) {
      console.warn(`could not remove orphan sandbox ${machine.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return removed;
}

async function stopOneRunning(keepUserId: string): Promise<boolean> {
  const candidates = Object.values(loadRows())
    .filter((row) => row.userId !== keepUserId && row.phase === "running")
    .sort((a, b) => Date.parse(a.lastUsedAt ?? a.updatedAt) - Date.parse(b.lastUsedAt ?? b.updatedAt));
  for (const row of candidates) {
    const ok = await p.stopMachine(config, row.machineId).then(() => true).catch(() => false);
    if (ok) {
      await storePhase(row, "stopped");
      return true;
    }
  }
  return false;
}

/** This one-server worker only fits one active sandbox; cold-stop everyone else. */
async function stopOtherRunning(keepUserId: string): Promise<number> {
  let stopped = 0;
  while (await stopOneRunning(keepUserId)) stopped += 1;
  return stopped;
}

async function createSandboxMachine(userId: string, options: Parameters<typeof p.createMachine>[1]) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await p.createMachine(config, options);
    } catch (error) {
      if (!isNoRoomError(error) || attempt >= 3) throw error;
      await reapOrphanMachines().catch(() => 0);
      await stopOneRunning(userId).catch(() => false);
      await sleep(1500 * (attempt + 1));
    }
  }
}

async function assertRefsMounted(machineId: string): Promise<void> {
  const result = await p.execMachine(config, machineId, [
    "sh",
    "-lc",
    "mount | grep -F ' on /srv/computer/workspace ' >/dev/null && test -w /srv/computer/workspace",
  ]);
  if (result.code !== 0) {
    throw new Error(`refs disk is not mounted at /srv/computer/workspace (exit ${result.code})`);
  }
}

async function waitForMachineGone(machineId: string, timeoutMs = 30_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await withDeadline(p.getMachine(config, machineId), 2500);
    } catch (error) {
      if (isMissingMachineError(error)) return true;
    }
    await sleep(500);
  }
  return false;
}

/**
 * Hot-plug the template's skill disk into the running sandbox: copy the pack disk
 * (copy-on-write), unplug the previous template, plug the new one. No restart.
 */
async function syncSkillPack(row: SandboxRow, templateId: string | undefined): Promise<string | undefined> {
  const entry = templateId ? templateRegistry().find((record) => record.id === templateId) : undefined;
  const wanted = entry?.skillsDisk ? String(entry.skillsDisk) : undefined;
  // Compare against the source template disk; row.skillsDiskId is the per-user copy.
  if (row.skillsTemplate === templateId && row.skillsDiskId && row.skillsSourceDiskId === wanted) return row.skillsDiskId;

  if (row.skillsDiskId) {
    const previous = row.skillsTemplate;
    const previousDisk = row.skillsDiskId;
    await p.unplugDisk(config, row.machineId, "skills").catch(() => undefined);
    await p.removeDisk(config, previousDisk).catch(() => undefined);
    if (previous) {
      await p.execMachine(config, row.machineId, ["rm", "-rf", `/srv/computer/skills/${previous}`]).catch(() => undefined);
    }
    row.skillsDiskId = undefined;
    row.skillsSourceDiskId = undefined;
    row.skillsTemplate = undefined;
  }
  if (!wanted || !templateId) {
    saveRow(row);
    return undefined;
  }
  const skillStarted = Date.now();
  const userSafe = row.userId.replace(/[^A-Za-z0-9_-]/g, "") || "user";
  const copyId = await p.copyDiskRetry(
    config,
    wanted,
    `skills-${templateId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20)}-${userSafe}`,
  );
  await p.execMachine(config, row.machineId, ["mkdir", "-p", `/srv/computer/skills/${templateId}`]).catch(() => undefined);
  await p.plugDisk(config, row.machineId, { name: "skills", disk: copyId, mountAt: `/srv/computer/skills/${templateId}` });
  // Drop stale copies for this exact user (full id suffix), never the live copy.
  const nameSuffix = `-${userSafe}`;
  for (const disk of await p.listDisks(config)) {
    const name = disk.name ?? "";
    if (disk.id !== copyId && name.startsWith("skills-") && name.endsWith(nameSuffix)) {
      await p.removeDisk(config, disk.id).catch(() => undefined);
    }
  }
  row.skillsDiskId = copyId;
  row.skillsSourceDiskId = wanted;
  row.skillsTemplate = templateId;
  saveRow(row);
  recordTiming("skill", Date.now() - skillStarted, { templateId });
  return copyId;
}

const skillSyncs = new Map<string, Promise<string | undefined>>();

/** Make sure a project's template skill pack is plugged into its user's sandbox, one sync at a time. */
export async function syncProjectSkills(project: { id: string; userId: string; templateId?: string }): Promise<string | undefined> {
  if (!loadRows()[project.userId]?.machineId) return undefined;
  const previous = skillSyncs.get(project.userId) ?? Promise.resolve(undefined);
  const task = previous.catch(() => undefined).then(() => {
    const row = loadRows()[project.userId];
    if (!row?.machineId) return undefined;
    return syncSkillPack(row, project.templateId);
  });
  skillSyncs.set(project.userId, task);
  try {
    return await task;
  } finally {
    if (skillSyncs.get(project.userId) === task) skillSyncs.delete(project.userId);
  }
}

interface Checkpoint {
  point: string;
  machineId: string;
  endpoint?: string;
  createdAt: string;
  /** Project-scoped SQLite rows captured alongside the VM point. */
  document?: unknown;
}

function checkpointsFile(): string {
  return path.join(dataDir, "checkpoints.json");
}

function loadCheckpoints(): Record<string, Checkpoint> {
  try {
    return JSON.parse(fs.readFileSync(checkpointsFile(), "utf8")) as Record<string, Checkpoint>;
  } catch {
    return {};
  }
}

function saveCheckpoints(rows: Record<string, Checkpoint>): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(checkpointsFile(), `${JSON.stringify(rows, null, 2)}\n`, "utf8");
}

/** Capture a full sandbox snapshot (memory + disks) for a project — "just in case" undo. */
export async function checkpointProject(projectId: string, userId: string, document?: unknown): Promise<Checkpoint> {
  const row = loadRows()[userId];
  if (!row?.machineId) throw new Error("no sandbox for user");
  const safe = projectId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 12) || "project";
  const point = await p.capturePoint(config, row.machineId, `chk-${safe}-${Date.now()}`);
  const checkpoint: Checkpoint = {
    point: point.id,
    machineId: row.machineId,
    endpoint: row.endpoint,
    createdAt: new Date().toISOString(),
    document,
  };
  const rows = loadCheckpoints();
  const previous = rows[projectId];
  rows[projectId] = checkpoint;
  saveCheckpoints(rows);
  if (previous && previous.point !== point.id) await p.removePoint(config, previous.point).catch(() => undefined);
  return checkpoint;
}

/** Networks are per user so one studio cannot talk to another's VM. */
async function ensureNetwork(userId: string): Promise<string | undefined> {
  const safe = userId.replace(/[^A-Za-z0-9_-]/g, "") || "user";
  const name = `sandbox-${safe}`;
  const networks = await p.listNetworks(config);
  const found = networks.find((network) => network.name === name);
  if (found) return found.id;
  const created = await p.createNetwork(config, name);
  return created.id;
}

/** Restore the sandbox from a captured point: fork first, switch records, keep the old VM on failure. */
export async function restoreProject(projectId: string, userId: string): Promise<SandboxRow> {
  const checkpoint = loadCheckpoints()[projectId];
  if (!checkpoint) throw new Error("no checkpoint for project");
  const row = loadRows()[userId];
  if (!row?.machineId) throw new Error("no sandbox for user");

  const old = await p.getMachine(config, row.machineId).catch(() => undefined);
  const point = await p.getPoint(config, checkpoint.point).catch(() => undefined);
  if (!point) throw new Error("checkpoint point not found");
  const disks = point.disks ?? {};
  // Point disks are frozen: copy each one and attach the copies.
  const devices: Array<{ name: string; disk: string; mountAt?: string }> = [];
  let network: string | undefined;
  for (const device of old?.devices ?? []) {
    if (device.kind === "net") network = device.network;
  }
  const safeRestore = userId.replace(/[^A-Za-z0-9_-]/g, "") || "user";
  const stamp = Date.now();
  for (const [name, disk] of Object.entries(disks)) {
    if (name === "boot") continue;
    const copy = await p.copyDiskRetry(config, disk, `restore-${name}-${safeRestore}-${stamp}`);
    const previous = old?.devices.find((device) => device.kind === "block" && device.name === name);
    devices.push({ name, disk: copy, mountAt: previous?.kind === "block" ? previous.mountAt : undefined });
  }

  const safe = userId.replace(/[^A-Za-z0-9_-]/g, "") || "user";
  let machine: Awaited<ReturnType<typeof p.forkFromPoint>>;
  try {
    machine = await p.forkFromPoint(config, checkpoint.point, { name: `sandbox-${safe}-r${stamp}`, network, disks: devices });
  } catch (error) {
    try {
      machine = await p.forkFromPoint(config, checkpoint.point, {
        name: `sandbox-${safe}-r${stamp}-b`,
        network,
        disks: devices.map(({ name, disk }) => ({ name, disk })),
      });
    } catch (second) {
      // Old studio is still running; drop only the copies made for this attempt.
      for (const device of devices) await p.removeDisk(config, device.disk).catch(() => undefined);
      throw second;
    }
  }

  const host = ingressHost();
  if (!host) throw new Error("no ingress host: set SCENELAB_INGRESS_PUBLIC_IP or run from cluster.toml");
  const port = await p.allocatePort(
    config,
    process.env.SCENELAB_SANDBOX_RANGE ?? "ports",
    { machine: machine.id, net: "eth0", port: 8080 },
    `sandbox-${safe}-r${stamp}`,
  );
  const endpoint = `http://${host}:${port.port}`;

  // New VM is live; only now retire the old one and its port/media disks.
  if (old) {
    await p.stopMachine(config, row.machineId).catch(() => undefined);
    await p.removeMachine(config, row.machineId, "boot").catch(() => undefined);
  }
  if (row.portId) await p.releasePort(config, row.portId).catch(() => undefined);

  const refsDevice = devices.find((device) => device.name === "refs");
  const skillsDevice = devices.find((device) => device.name === "skills");
  const previousRefs = row.refsDiskId;
  const previousSkills = row.skillsDiskId;
  const rows = loadRows();
  const updated: SandboxRow = {
    ...row,
    machineId: machine.id,
    portId: port.id,
    endpoint,
    refsDiskId: refsDevice?.disk ?? row.refsDiskId,
    skillsDiskId: skillsDevice?.disk ?? row.skillsDiskId,
    phase: "running",
    updatedAt: new Date().toISOString(),
  };
  rows[userId] = updated;
  saveRows(rows);
  await configure(endpoint, userId, updated.token);
  if (previousRefs && previousRefs !== updated.refsDiskId) await p.removeDisk(config, previousRefs).catch(() => undefined);
  if (previousSkills && previousSkills !== updated.skillsDiskId) await p.removeDisk(config, previousSkills).catch(() => undefined);
  return touch(updated);
}

export function projectCheckpoint(projectId: string): Checkpoint | undefined {
  return loadCheckpoints()[projectId];
}

function ingressHost(): string | undefined {
  if (process.env.SCENELAB_INGRESS_PUBLIC_IP) return process.env.SCENELAB_INGRESS_PUBLIC_IP;
  const tomlPath = path.join(config.clusterDir, "cluster.toml");
  if (!fs.existsSync(tomlPath)) return undefined;
  const ingress = parseClusterToml(fs.readFileSync(tomlPath, "utf8")).find((node) => node.role === "ingress");
  return ingress?.ssh.replace(/^[^@]+@/, "");
}

async function configure(endpoint: string, userId: string, token?: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  let lastError: unknown;
  for (;;) {
    try {
      const response = await fetch(`${endpoint}/configure`, {
        method: "POST",
        headers: { "content-type": "application/json", ...agentHeaders(userId), ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          userId,
          name: `agent-${userId}`,
          apiUrl: process.env.PROVIDER_BASE_URL,
          model: process.env.PROVIDER_MODEL,
          agentToken: token ?? loadRows()[userId]?.token,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) return;
      const error = new Error(`configure ${endpoint} failed ${response.status}: ${(await response.text()).slice(0, 200)}`);
      if (response.status < 500) throw error;
      lastError = error;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() >= deadline) throw lastError instanceof Error ? lastError : new Error(`configure ${endpoint} timed out`);
    await sleep(500);
  }
}

function requireImage(): string {
  const image = process.env.SCENELAB_SANDBOX_IMAGE;
  if (!image) throw new Error("SCENELAB_SANDBOX_IMAGE is not set");
  return image;
}

function readTokenFile(): string | undefined {
  const file = path.join(config.clusterDir, "ghcr-token.txt");
  try {
    return fs.readFileSync(file, "utf8").trim() || undefined;
  } catch {
    return undefined;
  }
}

interface TemplateRow {
  image: string;
  diskId: string;
  createdAt: string;
}

function templateFile(): string {
  return path.join(dataDir, "sandbox-template.json");
}

function readTemplate(): TemplateRow | undefined {
  try {
    return JSON.parse(fs.readFileSync(templateFile(), "utf8")) as TemplateRow;
  } catch {
    return undefined;
  }
}

function saveTemplate(row: TemplateRow): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(templateFile(), `${JSON.stringify(row, null, 2)}\n`, "utf8");
}

async function ensureTemplate(image: string): Promise<string> {
  const existing = readTemplate();
  const disks = await p.listDisks(config);
  if (existing && existing.image === image) {
    const found = disks.find((disk) => disk.id === existing.diskId);
    if (found) return existing.diskId;
    console.warn(`template disk ${existing.diskId} is gone; looking for another sandbox-template disk`);
  }
  // Reuse the golden disk only when it matches the recorded image; a stale disk must not mask a new deploy.
  const reusable =
    existing?.image === image
      ? disks.find((disk) => (disk.name ?? "") === "sandbox-template" && disk.ready !== false)
      : undefined;
  if (reusable) {
    saveTemplate({ image, diskId: reusable.id, createdAt: new Date().toISOString() });
    return reusable.id;
  }
  const disk = await p.diskFromImage(config, image, "sandbox-template", registryCredentials(image));
  saveTemplate({ image, diskId: disk.id, createdAt: new Date().toISOString() });
  // The pull leaves an unnamed disk; drop the previous build so repeated redeploys do not leak.
  if (existing?.diskId && existing.diskId !== disk.id) {
    await p.removeDisk(config, existing.diskId).catch(() => undefined);
  }
  // Drop template disks left behind by earlier builds of the same name.
  for (const item of disks) {
    if ((item.name ?? "") === "sandbox-template" && item.id !== disk.id) {
      await p.removeDisk(config, item.id).catch(() => undefined);
    }
  }
  return disk.id;
}

function registryCredentials(image: string): { username: string; password: string } | undefined {
  if (!image.startsWith("ghcr.io/")) return undefined;
  const password = process.env.SCENELAB_GHCR_TOKEN ?? readTokenFile();
  if (!password) return undefined;
  return { username: process.env.SCENELAB_GHCR_USERNAME ?? "pisuthd", password };
}

/** Bring a stopped or hibernated machine back up and re-apply its agent config. */
async function reviveRow(row: SandboxRow, phase: string): Promise<SandboxRow> {
  if (phase === "hibernated") return wakeIfHibernated(row);
  if (phase === "stopped") {
    await p.startMachine(config, row.machineId);
    if (row.endpoint) {
      await configure(row.endpoint, row.userId, row.token).catch((error) =>
        console.warn(`configure after start failed for ${row.userId}: ${String(error)}`),
      );
    }
    return storePhase(row, "running");
  }
  return row;
}

export function bootSandbox(userId: string): Promise<SandboxRow> {
  return withUserLock(userId, () => bootSandboxOnce(userId));
}

async function bootSandboxOnce(userId: string): Promise<SandboxRow> {
  const started = Date.now();
  const rows = loadRows();
  const existing = rows[userId];
  if (existing) {
    let machine: Awaited<ReturnType<typeof p.getMachine>> | undefined;
    try {
      machine = await withDeadline(p.getMachine(config, existing.machineId));
    } catch (error) {
      if (!isMissingMachineError(error)) {
        throw new HttpError(503, `sandbox control API unavailable: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (machine) {
      const row = { ...existing, phase: machine.phase, updatedAt: new Date().toISOString() };
      rows[userId] = row;
      saveRows(rows);
      if (machine.phase !== "running") await stopOtherRunning(userId);
      try {
        const awake = await reviveRow(row, machine.phase);
        recordTiming("boot", Date.now() - started, {
          warm: machine.phase === "running",
          restarted: machine.phase === "stopped",
        });
        return touch(loadRows()[userId] ?? awake);
      } catch (error) {
        // Hibernation needs extra memory to wake; cold boot from the same refs disk when it does not fit.
        if (machine.phase !== "hibernated" || !isNoRoomError(error)) throw error;
        console.warn(`hibernated sandbox ${row.machineId} cannot wake; recreating it cold`);
        await p.removeMachine(config, row.machineId, "boot").catch(() => undefined);
        if (row.portId) await p.releasePort(config, row.portId).catch(() => undefined);
        delete rows[userId];
        saveRows(rows);
      }
    }
  }
  if (existing?.portId) await p.releasePort(config, existing.portId).catch(() => undefined);

  const image = requireImage();
  const safe = safeUserId(userId);
  const network = await ensureNetwork(userId);
  const templateId = await ensureTemplate(image);
  const refsDiskId = await ensureRefsDisk(userId);
  if (!refsDiskId) throw new Error("refs disk could not be attached; refusing to boot");
  const token = randomBytes(24).toString("hex");
  const env: Record<string, string> = {
    PORT: "8080",
    WORKSPACE_DIR: "/srv/computer/workspace",
    AGENT_USER_ID: userId,
    AGENT_NAME: `agent-${safe}`,
    AGENT_TOKEN: token,
  };
  if (process.env.PROVIDER_BASE_URL) env.PROVIDER_BASE_URL = process.env.PROVIDER_BASE_URL;
  if (process.env.PROVIDER_MODEL) env.PROVIDER_MODEL = process.env.PROVIDER_MODEL;
  const secretEnv: Record<string, string> = {};
  const store = process.env.SCENELAB_SECRET_STORE;
  if (store) {
    const available = await p.listSecrets(config, store);
    for (const name of ["MODEL_API_KEY", "PROVIDER_API_KEY", "ELEVENLABS_API_KEY", "META_API_KEY"]) {
      if (available.includes(name)) secretEnv[name] = `${store}/${name}`;
    }
  }

  await stopOtherRunning(userId).catch((error) =>
    console.warn(`sandbox eviction failed: ${error instanceof Error ? error.message : String(error)}`),
  );
  await reapOrphanMachines().catch((error) =>
    console.warn(`orphan sandbox sweep failed: ${error instanceof Error ? error.message : String(error)}`),
  );
  const clone = await p.copyDisk(config, templateId, `sandbox-${safe}-boot`);
  const cloneId = clone.id;
  let machine: Awaited<ReturnType<typeof p.createMachine>> | undefined;
  let portId: string | undefined;
  try {
    machine = await createSandboxMachine(userId, {
      name: `sandbox-${safe}`,
      fromDisk: cloneId,
      cpus: 1,
      memory: MiB(512),
      network,
      env,
      secretEnv,
      disks: [{ name: "refs", disk: refsDiskId, mountAt: "/srv/computer/workspace" }],
    });
    inFlightMachines.add(machine.id);

    // Media must land on the refs disk, never the disposable boot disk.
    await assertRefsMounted(machine.id);
    await p
      .execMachine(config, machine.id, ["chown", "-R", "1000:1000", "/srv/computer/workspace"])
      .then(() => undefined)
      .catch((error) => console.warn(`chown refs disk failed: ${String(error)}`));

    const port = await p.allocatePort(
      config,
      process.env.SCENELAB_SANDBOX_RANGE ?? "ports",
      { machine: machine.id, net: "eth0", port: 8080 },
      `sandbox-${safe}`,
    );
    portId = port.id;
    const host = ingressHost();
    if (!host) throw new Error("no ingress host: set SCENELAB_INGRESS_PUBLIC_IP or run from cluster.toml");
    const endpoint = `http://${host}:${port.port}`;
    await configure(endpoint, userId, token);

    const row: SandboxRow = {
      userId,
      machineId: machine.id,
      name: machine.name ?? `sandbox-${safe}`,
      network,
      portId: port.id,
      endpoint,
      refsDiskId,
      token,
      phase: "running",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    rows[userId] = row;
    saveRows(rows);
    inFlightMachines.delete(machine.id);
    recordTiming("boot", Date.now() - started, { warm: false });
    return row;
  } catch (error) {
    if (machine) inFlightMachines.delete(machine.id);
    // A failed first boot must not leave a machine holding the refs disk.
    if (portId) await p.releasePort(config, portId).catch(() => undefined);
    if (machine) {
      await p.stopMachine(config, machine.id).catch(() => undefined);
      await p.removeMachine(config, machine.id, "boot").catch(() => undefined);
    } else {
      await p.removeDisk(config, cloneId).catch(() => undefined);
    }
    throw error;
  }
}

export async function statusSandbox(userId: string): Promise<SandboxRow | undefined> {
  const row = loadRows()[userId];
  if (!row) return undefined;
  // The stored row is enough to render the studio; never let a slow/unreachable
  // control API turn a known sandbox into "no sandbox".
  const machine = await withDeadline(p.getMachine(config, row.machineId), 2500).catch(() => undefined);
  return machine ? { ...row, phase: machine.phase } : row;
}

export async function listSandboxes(): Promise<SandboxRow[]> {
  return Object.values(loadRows());
}

async function storePhase(row: SandboxRow, phase: string): Promise<SandboxRow> {
  const rows = loadRows();
  const updated = { ...row, phase, updatedAt: new Date().toISOString() };
  rows[row.userId] = updated;
  saveRows(rows);
  return updated;
}

/** Wake a hibernated sandbox (lazy resume on request). */
async function wakeIfHibernated(row: SandboxRow): Promise<SandboxRow> {
  if (row.phase !== "hibernated") return row;
  await p.wakeMachine(config, row.machineId);
  return storePhase(row, "running");
}

/** Record that the user's sandbox was just used (for idle hibernation). */
export function touch(row: SandboxRow): SandboxRow {
  const rows = loadRows();
  const updated = { ...row, lastUsedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  rows[row.userId] = updated;
  saveRows(rows);
  return updated;
}

/** Endpoint for a user, restarting or waking the sandbox first if needed. */
export async function ensureEndpoint(userId: string): Promise<string> {
  const row = loadRows()[userId];
  if (!row?.endpoint) throw new Error("no sandbox for user");
  let machine: Awaited<ReturnType<typeof p.getMachine>> | undefined;
  try {
    machine = await withDeadline(p.getMachine(config, row.machineId));
  } catch (error) {
    if (!isMissingMachineError(error)) {
      throw new HttpError(503, `sandbox control API unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!machine) {
    const booted = await bootSandbox(userId);
    if (!booted.endpoint) throw new Error("sandbox unavailable");
    return booted.endpoint;
  }
  const awake = await reviveRow(row, machine.phase);
  touch(awake);
  return awake.endpoint!;
}

function configuredIdleMinutes(): number {
  const raw = process.env.SCENELAB_IDLE_MINUTES;
  if (raw === undefined || raw.trim() === "") return 15;
  const value = Number(raw);
  return Number.isFinite(value) ? value : 15;
}

/** Cold-stop sandboxes idle for longer than `idleMinutes` (default SCENELAB_IDLE_MINUTES, 15; <=0 disables). */
export async function stopIdleSandboxes(idleMinutes = configuredIdleMinutes()): Promise<number> {
  if (!Number.isFinite(idleMinutes) || idleMinutes <= 0) return 0;
  const limit = Date.now() - idleMinutes * 60_000;
  let count = 0;
  for (const row of Object.values(loadRows())) {
    if (row.phase !== "running") continue;
    const last = Date.parse(row.lastUsedAt ?? row.updatedAt);
    if (!Number.isFinite(last) || last >= limit) continue;
    const ok = await p.stopMachine(config, row.machineId).then(() => true).catch(() => false);
    if (ok) {
      await storePhase(row, "stopped");
      count += 1;
    }
  }
  return count;
}

export async function requireEndpoint(userId: string): Promise<string> {
  return ensureEndpoint(userId);
}

export function suspendSandbox(userId: string): Promise<SandboxRow> {
  return withUserLock(userId, () => suspendSandboxOnce(userId));
}

async function suspendSandboxOnce(userId: string): Promise<SandboxRow> {
  const row = loadRows()[userId];
  if (!row) throw new Error("no sandbox for user");
  await p.stopMachine(config, row.machineId);
  return storePhase(row, "stopped");
}

export function resumeSandbox(userId: string): Promise<SandboxRow> {
  return withUserLock(userId, () => resumeSandboxOnce(userId));
}

async function resumeSandboxOnce(userId: string): Promise<SandboxRow> {
  const row = loadRows()[userId];
  if (!row) throw new Error("no sandbox for user");
  const machine = await withDeadline(p.getMachine(config, row.machineId));
  const awake = await reviveRow(row, machine.phase);
  return touch(awake);
}

export function terminateSandbox(userId: string): Promise<{ ok: true; userId: string }> {
  return withUserLock(userId, () => terminateSandboxOnce(userId));
}

async function terminateSandboxOnce(userId: string): Promise<{ ok: true; userId: string }> {
  const rows = loadRows();
  const row = rows[userId];
  if (!row) return { ok: true, userId };

  let machine: Awaited<ReturnType<typeof p.getMachine>> | undefined;
  try {
    machine = await withDeadline(p.getMachine(config, row.machineId));
  } catch (error) {
    if (!isMissingMachineError(error)) throw error;
  }
  if (machine) {
    if (machine.phase === "running" || machine.phase === "paused") await p.stopMachine(config, row.machineId);
    try {
      await p.removeMachine(config, row.machineId, "boot");
    } catch (error) {
      if (!isMissingMachineError(error)) {
        throw new HttpError(503, `could not remove sandbox machine: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (!(await waitForMachineGone(row.machineId))) {
      throw new HttpError(503, "sandbox machine is still present after removal");
    }
  }

  if (row.portId) await p.releasePort(config, row.portId).catch(() => undefined);
  if (row.skillsDiskId) await p.removeDisk(config, row.skillsDiskId).catch(() => undefined);
  delete rows[userId];
  saveRows(rows);
  return { ok: true, userId };
}

export async function chat(userId: string, text: string, sceneId?: string): Promise<{ runId: string; conversationId: string }> {
  const endpoint = await requireEndpoint(userId);
  const response = await fetch(`${endpoint}/task`, {
    method: "POST",
    headers: { "content-type": "application/json", ...agentHeaders(userId) },
    body: JSON.stringify({ text, sceneId }),
  });
  if (!response.ok) throw new Error(`task failed ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return (await response.json()) as { runId: string; conversationId: string };
}
