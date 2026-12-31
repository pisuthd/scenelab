import * as fs from "node:fs";
import * as path from "node:path";

const dataDir = process.env.SCENELAB_SERVER_DATA_DIR ?? path.resolve(process.cwd(), "data");
const timingsFile = path.join(dataDir, "timings.jsonl");

export interface TimingRow {
  at: string;
  kind: string;
  ms: number;
  [key: string]: unknown;
}

export function recordTiming(kind: string, ms: number, meta: Record<string, unknown> = {}): void {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const row: TimingRow = { at: new Date().toISOString(), kind, ms: Math.round(ms), ...meta };
    fs.appendFileSync(timingsFile, `${JSON.stringify(row)}\n`, "utf8");
  } catch {
    // timings are best-effort
  }
}

export function listTimings(limit = 50): TimingRow[] {
  try {
    const lines = fs
      .readFileSync(timingsFile, "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0);
    return lines
      .slice(-Math.max(1, limit))
      .map((line) => JSON.parse(line) as TimingRow)
      .reverse();
  } catch {
    return [];
  }
}
