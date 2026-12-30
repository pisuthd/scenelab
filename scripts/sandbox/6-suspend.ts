import { api, requireUserId } from "./config.js";

const userId = requireUserId();
console.log(JSON.stringify(await api(`/sandboxes/${encodeURIComponent(userId)}/suspend`, { method: "POST" }), null, 2));
