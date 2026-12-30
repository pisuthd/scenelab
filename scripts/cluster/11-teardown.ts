import { teardown } from "../../app/src/primitives.js";
import { config } from "./config.js";

const report = await teardown(config);
console.log(`removed ${JSON.stringify(report)}`);
