import { api, requireUserId } from "./config.js";

const userId = requireUserId();
const row = await api(`/sandboxes/${encodeURIComponent(userId)}`);
console.log(JSON.stringify(row, null, 2));
