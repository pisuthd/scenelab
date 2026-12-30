import * as path from "node:path";
import { run } from "../../app/src/process.js";
import { image } from "./config.js";

const directory = path.resolve(process.cwd(), "..", "computer", "sandbox");
const build = await run("docker", ["build", "-t", image, directory]);
if (build.code !== 0) process.exit(build.code);

if (process.argv.includes("--push")) {
  const push = await run("docker", ["push", image]);
  if (push.code !== 0) process.exit(push.code);
  console.log(`pushed ${image}`);
} else {
  console.log(`built ${image} (add --push to push)`);
}
