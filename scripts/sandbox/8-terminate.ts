import { api, requireUserId } from "./config.js";

const userId = requireUserId();
console.log(JSON.stringify(await api(`/sandboxes/${encodeURIComponent(userId)}/terminate`, { method: "POST" }), null, 2));
