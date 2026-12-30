import { api, requireUserId } from "./config.js";

const userId = requireUserId();
const row = await api(`/sandboxes/boot`, { method: "POST", body: JSON.stringify({ userId }) });
console.log(JSON.stringify(row, null, 2));
