import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { SqliteSceneRepository, seedFromJson } from "../src/scene/sqlite.js";
import { StudioStore } from "../src/scene/store.js";

let dir: string;
let repo: SqliteSceneRepository;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "scenelab-sqlite-"));
  repo = new SqliteSceneRepository(path.join(dir, "scenelab.db"));
});

afterEach(() => {
  repo.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("create project, elements, scenes and takes", () => {
  const project = repo.createProject({
    userId: "user-1",
    name: "Demo",
    templateId: "blank-film",
    seed: {
      stories: [{ title: "Story 1" }],
      elements: [{ type: "prop", name: "Product" }, { type: "prop", name: "Product" }],
    },
  });
  expect(project.id.startsWith("prj_")).toBe(true);
  expect(repo.listStories(project.id)).toHaveLength(1);

  const elements = repo.listElements(project.userId);
  expect(elements.map((row) => row.token)).toEqual(["product", "product_2"]);

  const story = repo.listStories(project.id)[0];
  const scene = repo.addScene(story.id, { title: "Opening", cast: [elements[0].id], duration: 5 });
  expect(scene.promptStatus).toBe("draft");

  const take = repo.addTake(scene.id);
  expect(take.takeNo).toBe(1);
  repo.patchTake(take.id, { status: "completed", videoPath: "/tmp/take.mp4" });
  repo.selectTake(scene.id, take.id);
  repo.patchScene(scene.id, { promptStatus: "approved" });
  const cut = repo.buildCut(project.id);
  expect(cut.entries).toHaveLength(1);
  expect(repo.getCut(project.id)?.entries[0].takeId).toBe(take.id);
});

test("delete project cascades to children", () => {
  const project = repo.createProject({ userId: "u", name: "x", seed: { stories: [{ title: "s" }], elements: [{ type: "prop", name: "p" }] } });
  const story = repo.listStories(project.id)[0];
  const scene = repo.addScene(story.id, { title: "s1" });
  repo.addTake(scene.id);
  repo.deleteProject(project.id);
  const snapshot = repo.snapshot();
  expect(snapshot.projects).toHaveLength(0);
  expect(snapshot.stories).toHaveLength(0);
  expect(snapshot.scenes).toHaveLength(0);
  expect(snapshot.takes).toHaveLength(0);
  expect(snapshot.elements).toHaveLength(0);
  expect(snapshot.cuts).toHaveLength(0);
});

test("importDocument round-trips a JSON document", () => {
  const jsonFile = path.join(dir, "studio.json");
  const json = new StudioStore(jsonFile);
  const project = json.createProject({
    userId: "legacy-user",
    name: "Legacy",
    seed: { stories: [{ title: "Act 1" }], elements: [{ type: "character", name: "Mia" }] },
  });
  const story = json.listStories(project.id)[0];
  const scene = json.addScene(story.id, { title: "Corridor", prompt: "{{mia.look}} walks", duration: 5 });
  const element = json.listElements(project.userId)[0];
  json.patchScene(scene.id, { cast: [element.id], promptStatus: "approved" });
  const take = json.addTake(scene.id);
  json.patchTake(take.id, { status: "completed", videoPath: "generated/take.mp4", selected: true });
  const expected = json.snapshot();

  const target = path.join(dir, "migrated.db");
  expect(seedFromJson(target, expected)).toBe(true);
  const migrated = new SqliteSceneRepository(target);
  try {
    const actual = migrated.snapshot();
    expect(actual.projects).toEqual(expected.projects);
    expect(actual.stories).toEqual(expected.stories);
    expect(actual.elements).toEqual(expected.elements);
    expect(actual.scenes).toEqual(expected.scenes);
    expect(actual.takes).toEqual(expected.takes);
  } finally {
    migrated.close();
  }

  expect(seedFromJson(target, expected)).toBe(false);
});
