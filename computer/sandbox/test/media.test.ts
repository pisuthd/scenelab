import { beforeEach, expect, test } from "vitest";
import { generateImage, MediaError, pollVideo, renderConcat, submitVideo } from "../src/media.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

beforeEach(() => {
  process.env.PROVIDER_API_KEY = "provider-test";
  process.env.MODEL_API_KEY = "model-test";
});

test("submitVideo sends the cheapest defaults and clamps duration", async () => {
  let captured: { url: string; body: Record<string, unknown> } | undefined;
  const fetchImpl = async (input: string, init?: RequestInit): Promise<Response> => {
    captured = { url: input, body: JSON.parse(String(init?.body)) as Record<string, unknown> };
    return json({ id: "job_1", status: "pending" });
  };

  const job = await submitVideo(
    { prompt: "a dancer on stage", references: ["data:image/png;base64,AAA"], duration: 3 },
    { fetchImpl },
  );

  expect(job.id).toBe("job_1");
  expect(captured?.url).toBe("https://api.meta.ai/v1/videos");
  expect(captured?.body).toMatchObject({
    model: "muse-video-2.0",
    prompt: "a dancer on stage",
    reference_images: [{ image_url: "data:image/png;base64,AAA" }],
    duration: 4,
    ratio: "16:9",
    resolution: "720p",
  });
});

test("pollVideo waits until completed and rejects failures", async () => {
  let calls = 0;
  const fetchImpl = async (): Promise<Response> => {
    calls += 1;
    if (calls === 1) return json({ id: "job_1", status: "running", progress: 20 });
    return json({ id: "job_1", status: "completed", progress: 100 });
  };
  const sleep = async (): Promise<void> => undefined;

  const job = await pollVideo("job_1", { fetchImpl, sleep, intervalMs: 1 });
  expect(job.status).toBe("completed");
  expect(calls).toBe(2);

  const failing = async (): Promise<Response> => json({ id: "job_2", status: "failed", error: { message: "boom" } });
  await expect(pollVideo("job_2", { fetchImpl: failing, sleep, intervalMs: 1 })).rejects.toBeInstanceOf(MediaError);
});

test("generateImage generates and edits", async () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchImpl = async (input: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url: input, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    return json({ data: [{ b64_json: "AAAA" }], output_format: "png" });
  };

  const generated = await generateImage({ prompt: "product shot" }, { fetchImpl });
  expect(generated).toEqual({ data: "AAAA", format: "png" });
  expect(calls[0].url).toBe("https://api.meta.ai/v1/images/generations");
  expect(calls[0].body).toMatchObject({ model: "muse-image-2.0", prompt: "product shot", size: "1024x1024" });

  await generateImage({ prompt: "make it night", refs: ["data:image/png;base64,BBB"] }, { fetchImpl });
  expect(calls[1].url).toBe("https://api.meta.ai/v1/images/edits");
  expect(calls[1].body.images).toEqual([{ image_url: "data:image/png;base64,BBB" }]);
});

test("media calls require keys", async () => {
  delete process.env.MODEL_API_KEY;
  await expect(submitVideo({ prompt: "x" })).rejects.toThrow(/MODEL_API_KEY/);
});

test("renderConcat rejects missing media before calling ffmpeg", async () => {
  await expect(
    renderConcat([{ path: "generated/takes/definitely-missing.mp4", in: 0, out: 1 }], "generated/cuts/test.mp4"),
  ).rejects.toMatchObject({ status: 400 });
});
