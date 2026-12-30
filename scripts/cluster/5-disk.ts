import { copyDisk, diskFromImage, listDisks } from "../../app/src/primitives.js";
import { config, saveState } from "./config.js";

const image = process.argv.includes("--image")
  ? process.argv[process.argv.indexOf("--image") + 1]
  : "docker.io/library/busybox:1.37";

const disk = await diskFromImage(config, image, "demo-boot");
const clone = await copyDisk(config, disk.id, "demo-copy");
saveState("disks", { boot: disk.id, copy: clone.id, image });
console.log(`boot ${disk.id} ready=${disk.ready}`);
console.log(`copy ${clone.id} ready=${clone.ready}`);
console.log(`disks: ${(await listDisks(config)).map((entry) => entry.id).join(", ")}`);
