import http from "node:http";
import * as path from "node:path";
import express, { type ErrorRequestHandler } from "express";
import { WebSocketServer } from "ws";
import { ensureAdminAccess } from "../../app/src/cluster.js";
import { reapOrphanMachines, stopIdleSandboxes } from "./sandboxes.js";
import { enableSharedClient } from "../../app/src/primitives.js";
import { api } from "./app.js";
import { closeClient } from "./client.js";
import { config, host, port, token } from "./config.js";
import { HttpError } from "./errors.js";
import { reconcileStaleTakes } from "./studio.js";
import { addSubscriber, keepStreaming, removeSubscriber, sendHello } from "./events.js";

const app = express();
enableSharedClient();
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
app.use(express.json());

app.use((req, res, next) => {
  if (!token) return next();
  const given = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (given !== token) return res.status(401).json({ error: "unauthorized" });
  return next();
});

app.use("/api", api);

const clientDir = process.env.SCENELAB_CLIENT_DIR;
if (clientDir) {
  app.use(express.static(clientDir));
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(clientDir, "index.html"));
  });
}

app.use((req, res) => {
  res.status(404).json({ error: "not found" });
});

const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err instanceof HttpError ? err.status : 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
};
app.use(errorHandler);

const server = http.createServer(app);
const sockets = new WebSocketServer({ server, path: "/events" });

sockets.on("connection", (socket, req) => {
  if (token) {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.searchParams.get("token") !== token) {
      socket.close(4001, "unauthorized");
      return;
    }
  }
  addSubscriber(socket);
  sendHello(socket);
  socket.on("close", () => removeSubscriber(socket));
  socket.on("error", () => removeSubscriber(socket));
});

reconcileStaleTakes();

server.listen(port, host, () => {
  console.log(`scenelab server listening on http://${host}:${port}`);
});

void ensureAdminAccess(config).catch((error) => console.error("admin access:", error));
const adminRefresh = setInterval(() => {
  void ensureAdminAccess(config).catch(() => undefined);
}, 10 * 60_000);
adminRefresh.unref?.();

void reapOrphanMachines()
  .then((count) => {
    if (count > 0) console.log(`reaped ${count} orphan sandbox machine(s)`);
  })
  .catch((error) => console.warn("orphan sweep:", error));
void stopIdleSandboxes().catch(() => undefined);
const idleSweep = setInterval(() => {
  void stopIdleSandboxes().catch(() => undefined);
}, 60_000);
idleSweep.unref?.();

void keepStreaming();

async function shutdown(): Promise<void> {
  console.log("shutting down");
  sockets.close();
  server.close();
  await closeClient();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
