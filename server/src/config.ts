import { loadAppConfig } from "../../app/src/config.js";

export const config = loadAppConfig();
export const host = process.env.HOST ?? "127.0.0.1";
export const port = Number(process.env.PORT ?? 8787);
export const token = process.env.SCENELAB_SERVER_TOKEN ?? "";
