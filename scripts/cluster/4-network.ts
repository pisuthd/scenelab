import { createNetwork } from "../../app/src/primitives.js";
import { config, saveState } from "./config.js";

const network = await createNetwork(config, "scenes");
saveState("network", { id: network.id, name: network.name });
console.log(`network ${network.name} ${network.id}`);
