# SceneLab: an AI film studio where every creator gets their own Virtax microVM

> Chat (or talk) with an AI director to make micro-dramas, product ads and music videos. Each creator's studio is a private Virtax microVM that boots from a copy-on-write golden disk, hot-plugs template skills in under a second, hibernates when idle, and can be snapshotted and forked so anyone can remix a whole project.

**[▶ 3-min demo video](https://www.youtube.com/watch?v=9HfY0U7hs7I)** · **[Live demo](https://d9gll7hulaoqe.cloudfront.net/)** · **[System Status](https://d9gll7hulaoqe.cloudfront.net/status)** · Built for the [Virtax Hackathon](https://virtax.dev/hackathon/)

<img width="947" height="409" alt="Screenshot 2027-01-02 170017" src="https://github.com/user-attachments/assets/ef230f50-2e22-4c54-9d73-9325d7b0f809" />

---

## Why we built SceneLab

AI filmmaking is still expensive and hard to control. Many AI-driven studio agents — like Flova AI and Shoda Studio — lose context, break character consistency and stop short of a real edit. We saw that gap and are building SceneLab as the next generation of AI film studio: a private Virtax microVM where an AI director works with persistent media and real editing tools.

---

## What it does

1. **Pick a template.** Micro-drama, Product Promo, or K-pop Choreographer. Each is a ready-to-use skill pack that steers the agent’s writing and shot decisions (e.g., cliffhangers, camera angles, choreography beats) for that genre.
2. **Describe your story**, e.g. *"15s micro-drama: a bride finds a hidden ring in her fiancé’s coat—cut to black as she knocks on his door."* The agent plans the scenes, creates the characters and locations with reference images, and writes a prompt for each scene.
3. **Approve, then generate.** Nothing is generated until you approve the prompts. The same character references are reused in every scene so faces stay consistent.
4. **Cut and export.** The agent edits the final cut inside your studio with `ffmpeg-skill` (adds subtitles, crops to a 9:16 portrait frame for TikTok/Reels/Shorts, mixes background music, and normalizes audio levels).
5. **Share and remix.** Share a project, and other users can fork the whole studio and make their own version.

---

## How it uses Virtax

Each user's studio is a Virtax `oci` machine. Everything the product does maps to a Virtax primitive:

| Feature | Virtax primitive | What we do with it |
|---|---|---|
| Per-user studio | `machine` (`oci`) on a **per-user network** | One isolated VM per creator with its own network and egress rules. Sandbox endpoints require a per-VM token. |
| Warm start | **Copy-on-write disk** from a golden template disk | The first build makes `sandbox-template`, and every studio boots from an instant clone of it. |
| Template skill packs | **Hot-plugged CoW disks** | Instead of installing skills on every boot, we build each template's skills into a disk once, then attach a copy to your running studio in under a second. |
| Persistent media | Per-user **disk** `refs-<user>` | Characters, references and takes live outside the boot disk and survive terminate → boot. |
| Agent tools in the VM | `machine.exec` + a shell inside the guest | The agent runs `ffmpeg-skill` (static FFmpeg 7) inside the sandbox. Untrusted media never touches the control server. |
| Idle cost ≈ 0 | `hibernate` / `wake` | An idle sweep hibernates studios, and the next request wakes them with memory intact. |
| Checkpoint / restore | `point` + `fork` | Snapshot a running studio and restore it. The fork is created first, and the old VM is removed only after the new one is up. |
| Share & remix | `point` + `fork` + disk copy | Shared projects are scrubbed (keys and session removed), captured as a point, and forked into the remixer's own studio with their own secrets.  |
| Provider keys | **Secret store** references | Keys are write-only and injected when the VM starts. The control server and browser never hold them. |
| Live cluster view | `Cluster/Events` stream | The server proxies Virtax events to the client over WebSocket. |

### Architecture

```mermaid
flowchart LR
  U[Browser] -->|REST + WS| S[SceneLab server]
  S -->|gRPC / SDK| V[Virtax cluster]
  V --> M1[Studio VM · usr_a]
  V --> M2[Studio VM · usr_b]
  G[(golden template disk)] -. CoW clone .-> M1
  K[(skill disk · micro-drama)] -. hot-plug .-> M1
  R[(refs-usr_a disk)] --- M1
  M1 -->|point| P((snapshot))
  P -->|fork| M3[Remix VM · usr_c]
```

### Inside the private studio computer

SceneLab does not run the director inside the app server. Every creator gets a private Virtax `oci` microVM — a real Linux computer with its own network, bearer token, disks and process. The agent runtime lives in `computer/sandbox/` and is baked into the sandbox OCI image.

```mermaid
flowchart LR
  B[Creator browser] -->|HTTPS| CF[CloudFront]
  CF --> A[Nginx + Node API]
  A -->|Virtax API| V[Virtax control plane]
  V -->|create / start / attach disks| M[Private studio microVM]
  M --- Boot[(CoW boot disk)]
  M --- Refs[(refs disk)]
  M --- Skills[(template skills disk)]
  M --> Runtime[Node agent + tools]
  Runtime --> Media[ffmpeg-skill]
  Runtime --> Queue[pending studio ops]
  Queue -.->|sync| A
  A --> DB[(SQLite + app host)]
```

**What is inside the VM**

- **Boot disk:** a disposable copy-on-write clone of the golden sandbox image. It runs the agent and is discarded on terminate.
- **Refs disk:** a persistent per-user disk mounted at `/srv/computer/workspace`. References, takes, cuts and agent files live here and survive stop/start.
- **Skills disk:** a copy of the selected template's skill pack, hot-plugged while the VM is running so no restart is needed.
- **Runtime:** a small Node.js HTTP service with the model loop, tool execution, streaming and media handling. The VM has 1 vCPU, 512 MiB RAM and no provider keys baked into the image.
- **Security:** every VM has its own network and bearer token. Shell tools scrub provider key environment variables, and the app host never exposes the sandbox directly to the browser.

**Codebase map — `computer/sandbox/src/`**

- `server.ts` — HTTP, SSE and WebSocket endpoints (`/configure`, `/ready`, `/task`, `/stream`, `/runs`, `/studio/*`, `/files`)
- `agent.ts` — model loop, tool dispatch, streamed status and results
- `tools.ts` — tool definitions and execution
- `studio.ts` — project snapshot, skill index, pending studio operations
- `media.ts` — reference images, takes, renders and checks
- `voice.ts` — ElevenLabs TTS and Meta ASR wrappers
- `store.ts` / `runs.ts` — conversation history and run events
- `Dockerfile` — Node 22 + FFmpeg 7 + `ffmpeg-skill`

**Tools the agent can use**

- **Files and shell:** `shell`, `read_file`, `write_file`, `read_skill`
- **Project and planning:** `get_project`, `plan_film`, `update_scene`, `reorder_scenes`, `delete_scene`, `studio`
- **Media:** `generate_references`, `generate_takes`, `check_take`, `render_cut`
- **Bundled runtime:** `ffmpeg-skill` with static FFmpeg 7 for captions, crops, concat, loudness and quality checks

**How it works**

1. The app host boots the VM from the CoW template, attaches the user's refs disk and the selected skill disk, then calls `/configure` with the user ID, agent token and model settings.
2. A chat request goes to `/task`. The agent loads the project snapshot, conversation history, system prompt and skill index, then starts the model loop.
3. Each tool call is streamed as `status` / `tool_start` / `tool_result`. Studio edits are queued as pending operations; media is written to `/srv/computer/workspace`.
4. On sync, the Node API applies queued studio ops to SQLite, validates ownership and credits, and sends a fresh project context back to the VM.
5. Rendered cuts, takes and references stay on the refs disk, so stopping and starting the studio keeps the project intact. Checkpoints capture a Virtax point for restore or fork.

The app host is the coordinator. The studio computer is where the agent actually reads files, runs FFmpeg, generates media and edits the film.

---

## Setup & cost

We started with a full Virtax cluster on AWS (ap-southeast-1, Linux, shared tenancy, on-demand) to validate the primitives end to end, then moved to a single `m7i.large` one-server setup to save cost. We deploy with AWS CDK (`backend-cdk/`). Two options: a full cluster (`ScenelabStack`) and a one-server setup (`ScenelabOneServer`).

| Item | Type | Hourly | Monthly (730 h) |
|---|---|---:|---:|
| Control | `m7i.large` | $0.1260 | $91.98 |
| Worker ×2 | `c7i.xlarge` | $0.2058 each | $300.47 |
| Ingress | `c7i.large` + EIP | $0.1029 | $75.12 |
| EBS gp3 | 170 GB (30+60+60+20) | — | ~$16.7 |
| Public IPv4 | 4 addresses | $0.02/h | ~$14.6 |
| S3 pool | pay-per-use (~1 GB here) | — | ~$0.03 |
| **Total (full cluster)** | | **~$0.55/h** | **~$499/mo** |

A 72-hour run is ~**$50**. Smallest demo shape (1 control + 1 worker + ingress) is ~**$330/mo (~$33/72 h)**. After testing, we tore down the full cluster and moved to the one-server (`ScenelabOneServer`) deployment.

---

## Evidence

Live health and recent performance are published at [SceneLab System Status](https://d9gll7hulaoqe.cloudfront.net/status), covering services, cluster machines, studios and recent timing data.

| Measurement | Result | Runs |
|---|---|---|
| Cold boot (template disk already built) | ~5.2 s median; first template disk build up to ~104 s | 32 |
| Warm boot (CoW clone → agent ready) | ~74 ms median (p90 119 ms) | 909 |
| Skill disk copy + hot-plug → agent can read skill | ~447 ms median (p90 814 ms) | 71 |
| Template switch on running VM (no restart) | ~447 ms median (p90 814 ms) | 71 |
| Stop / start (replaces hibernate / wake) | ~2.7 s median (p90 12.8 s) | 15 |
| Point capture / fork → remix ready | ~3 s / ~3 s | 2 |
| Brief → full 3-scene plan (first token / done) | ~13.7 s / ~18.5 s | 1 |

**Comparison**:

| | SceneLab | Other tool |
|---|---|---|
| Agent ready with skills + tools | <1 s | Flova AI: 4+ minutes |
| Cost of a 30s video | ~$3.54 | Higgsfield: ~$11.80 |

Cost estimate assumes Muse Video 2 at $0.08/s, 30% extra takes, agent tokens and image references.

**Screenshots**
- [Virtax install](screenshots/virtax-install.png)
- [Virtax cluster nodes](screenshots/vx-node-list.png)
- [Agent tool streaming](screenshots/agent-streaming.png)
- [Share and remix](screenshots/share-remix.png)

---

## Live demo

**Open:** **https://d9gll7hulaoqe.cloudfront.net/**

**Demo account:** `demo@example.com` / `demodemo`

The React app is served through CloudFront. CloudFront forwards `/api` and live events to a small app host running Nginx and the Node API, which connects to the Virtax cluster to boot private studio microVMs.

1. Open the live demo and sign in with the demo account.
2. In **Projects**, choose a template or open an existing project.
3. Describe your story and click **Plan and create**. Wait for the scenes and characters to appear.
4. Approve the prompts, generate a take, keep the take you like, then render the cut.
5. Use **Share** and **Remix** from the project menu to publish or fork a project.
6. Visit **/status** to see live service health and recent performance data.

Video generation can take around a minute per take, so keep the project open while a take is running.

---

## Deploy and setup

**Prerequisites:** AWS credentials, Node.js 20+, Docker with GHCR access, an SSH key pair, a domain for CloudFront, and provider API keys.

### 1. Configure and deploy the Virtax one-server

```bash
git clone https://github.com/pisuthd/scenelab.git && cd scenelab
npm install
cp backend-cdk/.env.example backend-cdk/.env
# Fill in CDK_DEFAULT_REGION, SCENELAB_ADMIN_BLOCKS, SCENELAB_SSH_PUBLIC_KEY.

npm run one:deploy -w backend-cdk
npm run cluster:13 -w scripts
```

`one:deploy` creates the EC2 host and EIP. `cluster:13` writes `cluster-one/` and runs the Virtax installer. Keep the matching private key at `cluster/scenelab-operator`.

### 2. Build and push the sandbox image

```bash
npm run sandbox:0 -w scripts -- --push
export SCENELAB_SANDBOX_IMAGE=ghcr.io/<you>/scenelab-sandbox:<tag>
```

### 3. Add provider keys and template skill disks

```bash
export MODEL_API_KEY=...
export PROVIDER_API_KEY=...
export ELEVENLABS_API_KEY=...
export META_API_KEY=...
npm run secrets:1 -w scripts
# Point the server at the printed store id with SCENELAB_SECRET_STORE.

npm run scene:0 -w scripts -- --template micro-drama
npm run scene:0 -w scripts -- --template product-promo-video
```

### 4. Deploy the app host behind CloudFront

```bash
npm run app:deploy -w backend-cdk
# Outputs backend-cdk/app-outputs.json: app host EIP, instance ID, security group.
```

On the app host, copy the repo to `/opt/scenelab`, create `/etc/scenelab.env` from `deploy/env.example`, then run:

```bash
cd /opt/scenelab
npm ci
npm run build -w client
sudo bash deploy/setup-host.sh
```

Set these in `/etc/scenelab.env`: `VIRTAX_API` (private IP), `VIRTAX_API_KEY`, `SCENELAB_CLUSTER_DIR`, `SCENELAB_INGRESS_PUBLIC_IP` (private ingress IP), `SCENELAB_SECRET_STORE`, `SCENELAB_SANDBOX_IMAGE`, `SCENELAB_SERVER_DATA_DIR=/var/lib/scenelab`.

In the CloudFront console, use the app host as an **HTTP-only origin on port 80**. Forward `/api/*` and `/events` to that origin with caching disabled; use your HTTPS certificate for viewers.

### 5. Local development

```bash
# Fill server/.env with VIRTAX_API, VIRTAX_API_KEY, SCENELAB_CLUSTER_DIR,
# SCENELAB_INGRESS_PUBLIC_IP, SCENELAB_SECRET_STORE, SCENELAB_SANDBOX_IMAGE.
npm run dev   # client on :5173, API on :8787
```
---

## What's new during the hackathon

Built during the hackathon (Dec 30, 2026 – Jan 2, 2027):
- Virtax integration: per-user machines, CoW golden disk, hot-plugged skill disks, persistent media disks, hibernate/wake with idle sweep, checkpoint/restore, share/remix, secret store, event stream
- Sandbox agent with in-VM tools and `ffmpeg-skill`
- Studio UI: scene strip, chat, element library, approvals
- Accounts, credits, SQLite storage

Brought in from earlier work:
- Five template skill packs were ported from earlier work (see commit `ab2f098`): script-to-video, micro-drama, happywan-kpop, happywan-fashion-ad and product-promo-video.

---

## Limitations

- Video and image generation use external model APIs. Virtax GPU support is on its roadmap. Once available, we could upgrade a studio computer to run headless Blender for 3D modeling, previs and product renders inside the same private workspace.
- Models wired today: Muse Image 2 for references and Muse Video 2 for takes. The studio also lists Nano Banana 3, Seedream 5.5, FLUX-3.1, Seedance 2.6 Flash, HappyWan and MAGI-2 in the picker.
- Restore rolls back the VM plus the project’s scenes, takes, cuts and elements.

---

## Roadmap

We have been researching AI-assisted filmmaking for a while. The models and infrastructure have finally caught up, so after the hackathon we plan to turn SceneLab into a commercial product.

Phase 1 targets **10 concurrent sandboxes** as a production pilot: register domain at `scenelab.ink`, harden the app host and Virtax cluster with backups, monitoring and rate limits, run stress/load tests, then open paid access.

- **Launch option:** stay on the one-server setup at 10 concurrent sessions.
- **Growth option:** add Virtax workers and multi-host scheduling when concurrency exceeds 10.

**Business model:** resell access to the underlying AI image/video models and take a commission on usage. Users choose the model; SceneLab keeps a margin on every generation credit.

---

## Security notes

- Each user gets their own network, and sandbox ports are reachable only from the control server.
- Media is processed only inside the user's sandbox. Filenames, transcripts and metadata are treated as data, not instructions.
- No credentials are committed. Keys live in the Virtax secret store.

## License

MIT
