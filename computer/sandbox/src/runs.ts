export type RunKind = "chunk" | "status" | "tool_start" | "tool_result" | "done" | "error";

export interface ToolProgress {
  id: string;
  name: string;
  label: string;
  summary?: string;
  ok?: boolean;
  error?: string;
  ms?: number;
}

export interface RunEvent {
  at: number;
  kind: RunKind;
  text?: string;
  error?: string;
  tool?: ToolProgress;
}

export interface Run {
  id: string;
  createdAt: number;
  events: RunEvent[];
  done: boolean;
  listeners: Set<(event: RunEvent) => void>;
}

const runs = new Map<string, Run>();

export function createRun(): Run {
  const run: Run = {
    id: `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    events: [],
    done: false,
    listeners: new Set(),
  };
  runs.set(run.id, run);
  return run;
}

export function getRun(id: string): Run | undefined {
  return runs.get(id);
}

export function publish(run: Run, kind: RunKind, extra: Partial<RunEvent> = {}): void {
  const event: RunEvent = { at: Date.now(), kind, ...extra };
  run.events.push(event);
  if (kind === "done" || kind === "error") run.done = true;
  for (const listener of [...run.listeners]) {
    try {
      listener(event);
    } catch {
      // a slow listener must not break the run
    }
  }
}

export function subscribe(run: Run, listener: (event: RunEvent) => void): () => void {
  run.listeners.add(listener);
  return () => {
    run.listeners.delete(listener);
  };
}
