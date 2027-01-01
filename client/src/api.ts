export interface Template {
  id: string;
  name: string;
  description: string;
  starterBrief?: string;
  skills: string[];
  defaults: { aspectRatio: string; resolution: string; duration: number };
}

export interface Project {
  id: string;
  userId: string;
  name: string;
  logline?: string;
  genre?: string;
  style?: string;
  aspectRatio: string;
  resolution: string;
  templateId?: string;
  createdAt: string;
  updatedAt: string;
  coverRef?: string;
  remixOf?: { shareId: string; title: string; creator: string };
}

export interface CommunityShareCard {
  id: string;
  title: string;
  description: string | null;
  templateId: string | null;
  creator: string;
  coverUrl: string | null;
  sceneCount: number;
  elementCount: number;
  duration: number;
  forkCount: number;
  visibility: "public" | "unlisted";
  createdAt: string;
  updatedAt: string;
}

export interface CommunityShareScene {
  index: number;
  title: string;
  description: string;
  duration: number;
  ratio: string;
  promptStatus: "draft" | "approved";
  cast: Array<{ name: string; token: string }>;
}

export interface CommunityShareElement {
  id: string;
  type: Element["type"];
  name: string;
  look: string;
  token: string;
  previewUrl: string | null;
}

export interface CommunityShareDetail extends CommunityShareCard {
  aspectRatio: string;
  resolution: string;
  logline: string | null;
  stories: Array<{ id: string; title: string; summary?: string; order: number }>;
  scenes: CommunityShareScene[];
  elements: CommunityShareElement[];
  takes: number;
}

export interface ProjectShare {
  id: string;
  title: string;
  description: string | null;
  visibility: "public" | "unlisted";
  url: string;
  forkCount: number;
  sceneCount: number;
  duration: number;
  snapshotVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface Story {
  id: string;
  projectId: string;
  title: string;
  summary?: string;
  order: number;
}

export interface Scene {
  id: string;
  projectId: string;
  storyId: string;
  title: string;
  description?: string;
  location?: string;
  cast: string[];
  duration: number;
  ratio: string;
  prompt: string;
  promptStatus: "draft" | "approved";
  order: number;
}

export interface Element {
  id: string;
  userId: string;
  projectId: string;
  type: "character" | "location" | "prop";
  name: string;
  look?: string;
  voice?: string;
  refs: string[];
  token: string;
}

export interface Take {
  id: string;
  sceneId: string;
  takeNo: number;
  status: "pending" | "running" | "completed" | "failed";
  jobId?: string;
  videoUrl?: string;
  videoPath?: string;
  error?: string;
  selected: boolean;
  createdAt: string;
}

export interface Cut {
  id: string;
  projectId: string;
  entries: Array<{ sceneId: string; takeId: string; in: number; out: number }>;
  status: "draft" | "rendered";
  output?: string;
}

export interface SandboxRow {
  userId: string;
  machineId: string;
  name: string;
  network?: string;
  portId?: string;
  endpoint?: string;
  refsDiskId?: string;
  skillsTemplate?: string;
  lastUsedAt?: string;
  phase: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  ok: boolean;
  user: SessionUser;
}

export interface SessionUser {
  id: string;
  email: string;
  name?: string | null;
  creditCents: number;
}

export interface Overview {
  machines: unknown[];
  disks: unknown[];
  points: unknown[];
  networks: unknown[];
  hosts: unknown[];
  ports: unknown[];
}

export interface SystemStatus {
  status: "operational" | "degraded" | "outage";
  checkedAt: string;
  services: Array<{ id: string; label: string; ok: boolean }>;
  cluster: {
    machines: { total: number; running: number; paused: number; hibernated: number; stopped: number };
    workers: number;
    disks: { total: number; ready: number };
    points: number;
    networks: number;
    hosts: number;
    ports: number;
    cpus: { total: number; running: number };
    memoryBytes: { total: number; running: number };
  };
  studios: { total: number; running: number; paused: number; hibernated: number; stopped: number };
  performance: Record<string, { latestMs: number | null; avgMs: number | null; samples: number }>;
  platform: {
    region: string;
    clusterName: string;
    idleMinutes: number;
    sandbox: { vcpu: number; memoryMiB: number; mediaDiskGiB: number };
  };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(text.slice(0, 300) || `${response.status}`);
  return text ? (JSON.parse(text) as T) : (undefined as T);
}

export const api = {
  templates: () => request<Template[]>("/templates"),
  projects: (userId: string) => request<Project[]>(`/projects?userId=${encodeURIComponent(userId)}`),
  createProject: (body: {
    userId: string;
    name: string;
    templateId?: string;
    logline?: string;
    aspectRatio?: string;
    genre?: string;
    style?: string;
  }) => request<Project>("/projects", { method: "POST", body: JSON.stringify(body) }),
  project: (id: string) => request<Project>(`/projects/${id}`),
  updateProject: (
    id: string,
    body: Partial<Pick<Project, "name" | "logline" | "genre" | "style" | "aspectRatio" | "resolution" | "templateId">>,
  ) => request<Project>(`/projects/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteProject: (id: string) => request<{ ok: boolean }>(`/projects/${id}`, { method: "DELETE" }),
  stories: (id: string) => request<Story[]>(`/projects/${id}/stories`),
  addStory: (id: string, title: string) =>
    request<Story>(`/projects/${id}/stories`, { method: "POST", body: JSON.stringify({ title }) }),
  scenes: (id: string) => request<Scene[]>(`/projects/${id}/scenes`),
  addScene: (id: string, body: Record<string, unknown>) =>
    request<Scene>(`/projects/${id}/scenes`, { method: "POST", body: JSON.stringify(body) }),
  patchScene: (id: string, body: Record<string, unknown>) =>
    request<Scene>(`/scenes/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteScene: (id: string) => request<{ ok: boolean }>(`/scenes/${id}`, { method: "DELETE" }),
  elements: (id: string) => request<Element[]>(`/projects/${id}/elements`),
  allElements: () => request<Element[]>("/elements"),
  patchElement: (id: string, body: Record<string, unknown>) =>
    request<Element>(`/elements/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteElement: (id: string) => request<{ ok: boolean }>(`/elements/${id}`, { method: "DELETE" }),
  syncSkills: (id: string) => request<{ ok: boolean; skillsDisk?: string }>(`/projects/${id}/skills`, { method: "POST" }),
  sync: (id: string) => request<{ ok: boolean; endpoint?: string }>(`/projects/${id}/sync`, { method: "POST" }),
  checkpoint: (id: string) => request<{ point: string; createdAt: string }>(`/projects/${id}/checkpoint`, { method: "POST" }),
  checkpointInfo: (id: string) => request<{ point: string; createdAt: string } | null>(`/projects/${id}/checkpoint`),
  restore: (id: string) => request<SandboxRow>(`/projects/${id}/restore`, { method: "POST" }),
  addElement: (id: string, body: Record<string, unknown>) =>
    request<Element>(`/projects/${id}/elements`, { method: "POST", body: JSON.stringify(body) }),
  generateRef: (projectId: string, elementId: string, model?: string) =>
    request<{ path: string; url: string }>(
      `/projects/${projectId}/elements/${elementId}/ref`,
      { method: "POST", body: JSON.stringify(model ? { model } : {}) },
    ),
  takes: (sceneId: string) => request<Take[]>(`/scenes/${sceneId}/takes`),
  addTake: (sceneId: string, count = 1) =>
    request<Take[]>(`/scenes/${sceneId}/takes`, { method: "POST", body: JSON.stringify({ count }) }),
  generateTake: (sceneId: string, takeId: string, model?: string) =>
    request<Take>(`/scenes/${sceneId}/takes/${takeId}/generate`, {
      method: "POST",
      body: JSON.stringify({ model }),
    }),
  generateNewTake: (sceneId: string, model?: string) =>
    request<Take>(`/scenes/${sceneId}/takes/generate`, {
      method: "POST",
      body: JSON.stringify({ model }),
    }),
  deleteTake: (sceneId: string, takeId: string) =>
    request<{ ok: boolean }>(`/scenes/${sceneId}/takes/${takeId}`, { method: "DELETE" }),
  selectTake: (sceneId: string, takeId: string) =>
    request<Take>(`/takes/${takeId}/select`, { method: "POST", body: JSON.stringify({ sceneId }) }),
  cut: (projectId: string) => request<Cut>(`/projects/${projectId}/cut`, { method: "POST" }),
  render: (projectId: string) =>
    request<Cut & { url: string; check?: string }>(`/projects/${projectId}/render`, { method: "POST" }),
  chat: (projectId: string, text: string, sceneId?: string) =>
    request<{ runId: string; conversationId: string }>(`/projects/${projectId}/chat`, {
      method: "POST",
      body: JSON.stringify({ text, sceneId }),
    }),
  sandbox: async (userId: string): Promise<SandboxRow | null> => {
    try {
      return await request<SandboxRow>(`/sandboxes/${encodeURIComponent(userId)}`);
    } catch {
      return null;
    }
  },
  bootSandbox: (userId: string) =>
    request<SandboxRow>("/sandboxes/boot", { method: "POST", body: JSON.stringify({ userId }) }),
  suspendSandbox: (userId: string) =>
    request<SandboxRow>(`/sandboxes/${encodeURIComponent(userId)}/suspend`, { method: "POST" }),
  resumeSandbox: (userId: string) =>
    request<SandboxRow>(`/sandboxes/${encodeURIComponent(userId)}/resume`, { method: "POST" }),
  terminateSandbox: (userId: string) =>
    request<{ ok: boolean; userId: string }>(`/sandboxes/${encodeURIComponent(userId)}/terminate`, { method: "POST" }),
  transcribe: async (userId: string, wav: Blob): Promise<{ transcript: string }> => {
    const response = await fetch(`/api/sandboxes/${encodeURIComponent(userId)}/voice/transcribe`, {
      method: "POST",
      headers: { "content-type": "audio/wav" },
      body: wav,
    });
    const text = await response.text();
    if (!response.ok) throw new Error(text.slice(0, 200) || `${response.status}`);
    return JSON.parse(text) as { transcript: string };
  },
  community: (params: { q?: string; template?: string; sort?: string; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.q) query.set("q", params.q);
    if (params.template) query.set("template", params.template);
    if (params.sort) query.set("sort", params.sort);
    if (params.limit) query.set("limit", String(params.limit));
    const suffix = query.toString();
    return request<CommunityShareCard[]>(`/community${suffix ? `?${suffix}` : ""}`);
  },
  communityShare: (id: string) => request<CommunityShareDetail>(`/community/${encodeURIComponent(id)}`),
  remix: (id: string) =>
    request<{ projectId: string; shareId: string }>(`/community/${encodeURIComponent(id)}/remix`, { method: "POST" }),
  projectShare: (projectId: string) => request<ProjectShare | null>(`/projects/${projectId}/share`),
  publishShare: (
    projectId: string,
    body: { title?: string; description?: string; visibility?: "public" | "unlisted" },
  ) => request<ProjectShare>(`/projects/${projectId}/share`, { method: "POST", body: JSON.stringify(body) }),
  updateShare: (id: string, body: { title?: string; description?: string; visibility?: "public" | "unlisted" }) =>
    request<ProjectShare>(`/shares/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  unshare: (id: string) => request<{ ok: boolean }>(`/shares/${encodeURIComponent(id)}`, { method: "DELETE" }),
  overview: () => request<Overview>("/overview"),
  status: () => request<SystemStatus>("/status"),
  timings: () => request<Array<{ at: string; kind: string; ms: number; [key: string]: unknown }>>("/timings"),
  authMe: () => request<SessionUser>("/auth/me"),
  updateName: (name: string) =>
    request<SessionUser>("/auth/me", { method: "PATCH", body: JSON.stringify({ name }) }),
  signIn: (email: string, password: string) =>
    request<AuthResponse>("/auth/sign-in", { method: "POST", body: JSON.stringify({ email, password }) }),
  signUp: (email: string, password: string) =>
    request<AuthResponse>("/auth/sign-up", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),
};

export function assetUrl(projectId: string, relative: string): string {
  return `/api/projects/${projectId}/assets/${relative.split("/").map(encodeURIComponent).join("/")}`;
}
