import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { buildConcat, buildCutEntries, keeperForScene, renderPlan, totalDuration } from "../src/scene/edl.js";
import { buildScenePrompt, castFor, inject, slugToken, uniqueToken } from "../src/scene/prompt.js";
import { StudioStore } from "../src/scene/store.js";
import type { Element, Scene, Take } from "../src/scene/types.js";

let dir: string;
let store: StudioStore;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "scenelab-scene-"));
  store = new StudioStore(path.join(dir, "studio.json"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function element(partial: Partial<Element> & { id: string; projectId: string; name: string }): Element {
  return { type: "character", refs: [], token: slugToken(partial.name), ...partial };
}

test("slug and unique tokens", () => {
  expect(slugToken("Dancer 1")).toBe("dancer_1");
  expect(slugToken("  The Courtyard!! ")).toBe("the_courtyard");
  const rows = [element({ id: "elm_1", projectId: "prj_1", name: "Mia" })];
  expect(uniqueToken(rows, "Mia")).toBe("mia_2");
  expect(uniqueToken(rows, "Vale")).toBe("vale");
});

test("cast resolution numbers references in scene order", () => {
  const mia = element({ id: "elm_1", projectId: "prj_1", name: "Mia", look: "a teen with braids", refs: ["a.png"], token: "mia" });
  const hall = element({ id: "elm_2", projectId: "prj_1", name: "The Hall", type: "location", look: "stone hall", refs: ["b.png"], token: "hall" });
  const scene: Scene = {
    id: "scn_1", projectId: "prj_1", storyId: "sty_1", title: "t", cast: ["elm_1", "elm_2"],
    duration: 5, ratio: "16:9", prompt: "{{mia.look}} walks into {{hall.ref}}.", promptStatus: "draft", order: 0,
  };
  const { refs, map } = castFor(scene, [mia, hall], "cinematic");
  expect(refs).toEqual(["a.png", "b.png"]);
  expect(map["mia.look"]).toBe("Mia from @Image1, a teen with braids");
  expect(map["mia.ref"]).toBe("@Image1");
  expect(map["hall.ref"]).toBe("@Image2");
  expect(map.style).toBe("cinematic");

  const built = buildScenePrompt(scene, [mia, hall], "cinematic");
  expect(built.prompt).toBe("Mia from @Image1, a teen with braids walks into @Image2.");
  expect(built.references).toEqual(["a.png", "b.png"]);
});

test("inject leaves unknown tokens visible", () => {
  expect(inject("{{known}} {{missing.x}}", { known: "yes" })).toBe("yes {{missing.x}}");
});

test("cut entries follow scene order and keepers", () => {
  const scenes = [
    { id: "scn_b", order: 1, duration: 5, promptStatus: "approved" },
    { id: "scn_a", order: 0, duration: 7, promptStatus: "approved" },
  ] as Scene[];
  const takes = [
    { id: "take_1", sceneId: "scn_a", status: "completed", selected: false },
    { id: "take_2", sceneId: "scn_a", status: "completed", selected: true },
    { id: "take_3", sceneId: "scn_b", status: "failed", selected: true },
  ] as Take[];
  const entries = buildCutEntries(scenes, takes);
  expect(entries.map((entry) => entry.sceneId)).toEqual(["scn_a"]);
  expect(entries[0]).toMatchObject({ takeId: "take_2", in: 0, out: 7 });
  expect(keeperForScene("scn_b", takes)).toBeUndefined();
  expect(totalDuration(scenes, entries)).toBe(7);
});

test("draft scenes are excluded from the cut even when they have a keeper", () => {
  const scenes = [
    { id: "scn_draft", order: 0, duration: 5, promptStatus: "draft" },
    { id: "scn_ok", order: 1, duration: 4, promptStatus: "approved" },
  ] as Scene[];
  const takes = [
    { id: "take_draft", sceneId: "scn_draft", status: "completed", selected: true },
    { id: "take_ok", sceneId: "scn_ok", status: "completed", selected: true },
  ] as Take[];
  expect(buildCutEntries(scenes, takes).map((entry) => entry.sceneId)).toEqual(["scn_ok"]);
});

test("concat plan escapes paths and reports missing inputs", () => {
  const entries = [
    { sceneId: "scn_1", takeId: "take_1", in: 0, out: 5 },
    { sceneId: "scn_2", takeId: "take_2", in: 0, out: 5 },
  ];
  const takes = [{ id: "take_1", videoPath: "/tmp/it's.mp4" }] as Take[];
  const plan = buildConcat(entries, takes);
  expect(plan.inputs).toEqual(["/tmp/it's.mp4"]);
  expect(plan.missing).toEqual(["take_2"]);
  expect(plan.text).toBe("file '/tmp/it'\\''s.mp4'\n");
  expect(renderPlan("/tmp/concat.txt", "/tmp/out.mp4").args).toEqual([
    "-y", "-f", "concat", "-safe", "0", "-i", "/tmp/concat.txt", "-c", "copy", "/tmp/out.mp4",
  ]);
});

test("store seeds a project and cascades deletes", () => {
  const project = store.createProject({
    userId: "user-1",
    name: "Demo",
    templateId: "blank-film",
    seed: {
      stories: [{ title: "Story 1" }],
      elements: [{ type: "prop", name: "Product" }, { type: "prop", name: "Product" }],
    },
  });
  expect(project.id.startsWith("prj_")).toBe(true);
  expect(project.aspectRatio).toBe("16:9");
  expect(store.listStories(project.id)).toHaveLength(1);
  const elements = store.listElements(project.userId);
  expect(elements.map((row) => row.token)).toEqual(["product", "product_2"]);

  const story = store.listStories(project.id)[0];
  const scene = store.addScene(story.id, { title: "Opening", duration: 5 });
  expect(scene.order).toBe(0);
  expect(scene.promptStatus).toBe("draft");

  const first = store.addTake(scene.id);
  const second = store.addTake(scene.id);
  expect([first.takeNo, second.takeNo]).toEqual([1, 2]);
  store.patchTake(second.id, { status: "completed", videoPath: "/tmp/take2.mp4" });
  store.selectTake(scene.id, second.id);
  store.patchScene(scene.id, { promptStatus: "approved" });
  expect(store.listTakes(scene.id).map((take) => take.selected)).toEqual([false, true]);

  const cut = store.buildCut(project.id);
  expect(cut.entries).toHaveLength(1);
  expect(cut.entries[0].out).toBe(5);

  store.deleteProject(project.id);
  const snapshot = store.snapshot();
  expect(snapshot.projects).toHaveLength(0);
  expect(snapshot.stories).toHaveLength(0);
  expect(snapshot.scenes).toHaveLength(0);
  expect(snapshot.takes).toHaveLength(0);
  expect(snapshot.elements).toHaveLength(0);
  expect(snapshot.cuts).toHaveLength(0);
});
