# scenelab

**virtax holiday hackathon entry** — one CDK deploy brings up a [virtax](https://virtax.dev)
cluster on AWS, with numbered scripts, a REST/WebSocket server, a per-user sandbox computer, and
a scene studio that turns prompts and takes into a finished short film.

Status: **infrastructure + studio app complete.** The sandbox (chat, ElevenLabs voice, Muse
image/video, ffmpeg render), the template gallery/UI, and the JSON project store work end to end
and were validated live. The cluster is **destroyed to save cost** — redeploy with the quickstart
below. Submission deadline: **2 Jan 2027, 23:59 CET**.

---

## 1. What it does

- **Provisioner** (`backend-cdk`): VPC, S3 pool, IAM role, nested-KVM workers on `c7i.xlarge`
  (CloudFormation launch template with `CpuOptions.NestedVirtualization`), an `m7i.large` control
  node, a `c7i.large` ingress with an Elastic IP, and a rendered `cluster.toml`.
- **Numbered scripts** (`scripts/`): prerequisites, preflight, install, connect, then
  network/disk/machine/fork/hibernate/move/host/teardown, and sandbox operations. Each is a thin
  wrapper over the `app/` library and writes `.last-*.json`.
- **Server** (`server/`): REST + WebSocket API over the virtax SDK — machines, disks, points,
  networks, hosts, ports, and live `Cluster/Events`.
- **Sandbox computer** (`computer/sandbox/`): a minimal OCI image (Node + ffmpeg, zero baked keys)
  serving HTTP + SSE + WS chat, ElevenLabs TTS, Meta ASR, and Muse Image/Video media tools. The
  server boots one per `user_id`, and suspends/resumes/terminates it.
- **Scene studio** (`app/src/scene`, `server/src/studio*`, `client/`): projects → stories → scenes
  → takes, element/cast tokens, prompt approval, EDL + ffmpeg concat, and a gallery-first UI.
- **Templates** (`templates/`): five ported production skill packs; `scene:0` bakes a template into
  a virtax **point** so projects start warm and pre-skilled.

## 2. Background: what virtax is

virtax is a source-available, performance-focused virtualization platform for microVMs: a
Rust/KVM hypervisor plus the platform around it (control plane, storage, network, ingress), with
one gRPC Control API, the `vx` CLI and TypeScript/Rust/Python SDKs.

| Primitive | What it is | What you do with it |
|---|---|---|
| **Machine** | A KVM VM on virtax's VMM. Starts from an OCI image (`oci`) or boots its own OS (`efi`). Its disks live in shared storage, so it is not tied to a worker. | create, start, stop, pause, resume, hibernate, wake, move, resize, plug devices, capture |
| **Disk** | Standalone block storage that outlives machines. Copy-on-write: a copy costs no time/space until written. | create (empty / image / URL), copy, grow, pin, remove |
| **Network** | A private network; eBPF enforces isolation and egress, no bridges or VLANs. | create, remove; a machine joins with a net device |
| **Point** | A snapshot **with memory** (memory, processors, devices, disks at one instant). | capture from a machine; start any number of machines from it; pin it |

**Fork** = capture a point → copy its boot disk → start a machine from the point; the copy continues
with the same processes, on any worker. Templates, rollbacks, hibernation and live migration are all
built from these steps.

A cluster has **control nodes** (Raft state + API), **workers** (one VMM per machine, storage,
network), **ingress nodes** (public addresses, hosts, ports, SSH gateways) and a shared **pool**
(NVMe-oF or an S3/GCS bucket) for disks and point memory.

## 3. Architecture

```mermaid
flowchart LR
  Operator[Operator laptop] -->|npm run deploy| CDK[backend-cdk]
  CDK -->|CloudFormation| AWS[AWS ap-southeast-1]
  AWS --> Control[control m7i.large]
  AWS --> W0[worker-0 c7i.xlarge · nested KVM]
  AWS --> W1[worker-1 c7i.xlarge · nested KVM]
  AWS --> Ingress[ingress c7i.large + EIP]
  Control --> Pool[(S3 pool)]
  W0 --> Pool
  W1 --> Pool
  Operator -->|vx / SDK| Control
  Operator -->|REST + WS| Server[server/]
  Server --> Control
  Server -->|boot · chat · voice| Sandbox[sandbox VM]
  Sandbox -->|provider API| Internet[Meta / ElevenLabs]
```

### Sandbox boot path (copy-on-write)

```mermaid
flowchart TD
  Image[ghcr.io/pisuthd/scenelab-sandbox] -->|first boot| Template[template disk]
  Template -->|instant CoW clone| Boot[per-user boot clone]
  Boot --> Machine[sandbox machine · 512 MiB]
  Machine -->|POST /configure userId + secrets| Agent[agent HTTP + SSE + WS]
  Agent <-->|chat / TTS / STT| Server
```

### Lifecycle

```mermaid
stateDiagram-v2
  [*] --> running: boot
  running --> hibernated: suspend (memory kept)
  hibernated --> running: resume
  running --> stopped: stop
  stopped --> [*]: remove
```

## 4. Repository layout

```
backend-cdk/   CDK provisioner (IaC only)
app/           virtax SDK domain library + scene model/store/EDL + tests
server/        REST + WebSocket API over app/, studio CRUD, sandbox proxy
scripts/       numbered cluster (cluster/0-12), sandbox (sandbox/0-9), scene (scene/0)
computer/      OCI images: sandbox/ (chat + voice + Muse media + ffmpeg)
client/        Vite + React studio UI (gallery-first)
templates/     five production templates (skills + manifest.json)
docs/          demo script (to write)
```

## 5. Highlights

- **Nested KVM on `c7i.xlarge`** — virtax's AWS docs only test bare metal; this build proves nested
  KVM works and launches workers from a `CfnLaunchTemplate` with `CpuOptions.NestedVirtualization`.
- **Golden template disk + CoW clone** — the sandbox image is converted once; each boot clones it,
  cutting boot from ~60 s to **~4–5 s**.
- **Shared gRPC client** in the server (one connection instead of one per call, ~1.5 s saved each).
- **REST + WebSocket** server streaming virtax `Cluster/Events` to browsers.
- **Per-user sandbox** with **~2 s** suspend/resume (memory-preserving hibernate/wake).
- **Templates as virtax points** — a prepared sandbox (skills baked in) is captured once; projects
  fork it instead of building a fresh environment.
- **Prompt → take → cut pipeline** — cast tokens (`{{token.look}}`, `@ImageN`), prompt approval,
  cheapest Muse defaults (4 s, 720p), keeper selection, ffmpeg concat.
- **Gallery-first UI** (`client/`): templates, elements/refs, scene prompts/cast, takes, render,
  chat over SSE, and a live Sandbox panel (phase, machine, virtax overview, suspend/resume).
- **Everything as code**: CDK + numbered, idempotent scripts; no console steps.

## 6. Price (ap-southeast-1, on-demand, 30 Dec 2026)

Linux, shared tenancy, on-demand. Verify in the AWS console before deploying.

| Item | Type | Hourly | Monthly (730 h) |
|---|---|---:|---:|
| Control | `m7i.large` | $0.1260 | $91.98 |
| Worker ×2 | `c7i.xlarge` | $0.2058 each | $300.47 |
| Ingress | `c7i.large` + EIP | $0.1029 | $75.12 |
| EBS gp3 | 170 GB (30+60+60+20) | — | ~$16.7 |
| Public IPv4 | 4 addresses | $0.02/h | ~$14.6 |
| S3 pool | pay-per-use (~1 GB here) | — | ~$0.03 |
| **Total** | | **~$0.55/h** | **~$499/mo** |

A 72-hour run is roughly **$50**. Cheapest demo shape (1 control + 1 worker + ingress) is about
**$330/mo (~$33/72 h)**. Destroy the stack after the demo; the S3 bucket can be deleted too.

## 7. Prerequisites

- Node ≥ 20, npm, AWS credentials with permission to create VPC/EC2/IAM/S3, and `aws` + `docker`
  on `PATH`.
- A GitHub PAT with `write:packages` / `read:packages` for the sandbox image (stored in Docker’s
  credential helper, or in `cluster/ghcr-token.txt`).
- No Linux host needed — the cluster runs entirely on AWS.

## 8. Quickstart

```bash
npm install

# 1. deploy the cluster (backend-cdk/.env: region, admin CIDRs, SSH public key)
npm run synth -w backend-cdk
npm run deploy -w backend-cdk

# 2. connect and install virtax
npm run cluster:0 -w scripts      # prerequisites
npm run cluster:1 -w scripts      # preflight nodes
npm run cluster:2 -w scripts      # virtax-install up
npm run cluster:3 -w scripts      # vx node list

# 3. keep the operator IP allowed (home IPs change)
npm run cluster:12 -w scripts

# 4. studio: bake a template point, run the server and UI
npm run scene:0 -w scripts -- --template blank-film
npm run server
npm run client:dev
```

`vx node list` should show `ctl-0`, `worker-0`, `worker-1`, `ingress-0` as `serving` / `alive`.

### Redeploy checklist (API address / URLs change)

Every fresh deploy produces a new control API address, API key, node IPs and ingress IP. Before
starting the server after a redeploy:

1. **Source the fresh credentials:** `cluster/env.ps1` is regenerated by `cluster:3`
   (`VIRTAX_API`, `VIRTAX_API_KEY`).
2. **Reset old cluster state:** move `cluster/.virtax-state` aside (an old API key is rejected by
   the new control plane). If a control node was reused, reset its `/var/lib/virtax` and
   `/etc/virtax` first.
3. **Fetch the new `cluster.toml`:** `cluster:2` downloads it from the new pool bucket — delete a
   stale local copy first.
4. **Server env** (never committed): `SCENELAB_SANDBOX_IMAGE`, `SCENELAB_INGRESS_PUBLIC_IP` (or
   rely on `cluster.toml`), `SCENELAB_GHCR_TOKEN` / `cluster/ghcr-token.txt`,
   `SCENELAB_SECRET_STORE` (see step 4b), `PROVIDER_BASE_URL`, `PROVIDER_MODEL`; optional
   `SCENELAB_SERVER_DATA_DIR`, `HOST`, `PORT`.
   4b. **Provider secrets:** put the provider keys in a virtax secret store once —
   `npm run secrets:1 -w scripts` reads the local `.env` files and creates/updates the store
   (`MODEL_API_KEY`, `PROVIDER_API_KEY`, `ELEVENLABS_API_KEY`). Point the server at it with
   `SCENELAB_SECRET_STORE=<store-id>`; sandboxes get the values injected as env vars and the
   server no longer holds them.
5. **Clear stale sandbox state:** delete `server/data/sandbox-template.json` and
   `server/data/sandboxes.json` (disk/machine ids from the old cluster no longer exist). Keep
   `server/data/studio.json` to preserve projects.
6. **Client URL is fixed:** UI `http://localhost:5173`; the `/api` proxy targets
   `http://127.0.0.1:8787` in `client/vite.config.ts` — change it if `PORT` changes.
7. **Rebuild/push the sandbox image** if sandbox code changed:
   `npm run sandbox:0 -w scripts -- --push`.
8. **Run `cluster:12`** if your home IP changed; the server also refreshes it every 10 minutes.

### Cheaper always-on shape (one server)

After submission, `ScenelabOneServer` runs control + worker + ingress on a single EC2
(`c7i.large` default; `SCENELAB_ONE_TYPE=c7i.xlarge` for headroom):

```bash
npm run one:deploy -w backend-cdk          # VPC, EIP, SG, one nested-KVM host
npm run cluster:13 -w scripts -- --dry-run  # render cluster.toml and check
npm run cluster:13 -w scripts              # virtax-install up
npm run one:destroy -w backend-cdk         # tear down
```

`cluster:13` reads the stack outputs, detects the host's outside interface over SSH, renders a
one-server `cluster.toml` into `cluster-one/` (gitignored) and installs. Point the server at the
EIP (`VIRTAX_API=<EIP>`, `SCENELAB_INGRESS_PUBLIC_IP=<EIP>`). About **$0.103/h (~$75/mo)** vs
~$0.55/h for the 4-node stack. Trade-offs: one worker (no live move), one pool file, and stop or
hibernate machines before a worker upgrade or host reboot.

## 9. Test and verify

- **Unit tests (no cluster):** `npm test` — runs `app/` against `virtax/testing`’s fake control
  plane (fork, hibernate/wake, move, host, port).
- **Studio tests/build (no cluster):** `npm test -w app`, `npm test -w computer/sandbox`
  (Muse payloads/polling), `npm run build -w client`.
- **Template check (no AWS):** `npm run synth -w backend-cdk` emits a valid CloudFormation
  template and `cluster.toml`.
- **Live primitives:** `npm run cluster:4 -w scripts` … `cluster:11 -w scripts`
  (network, disk/copy, machine, point/fork, hibernate/wake, move, host, teardown).
- **Server:** `npm run server`, then:

  ```bash
  curl localhost:8787/api/health
  curl localhost:8787/api/overview
  curl -N localhost:8787/events            # WebSocket /events for live cluster events
  ```

## 10. Sandbox computer (chat + voice)

The server boots one sandbox per `user_id` from a golden template disk (instant copy-on-write
clone), then configures it with secrets and exposes chat/voice through REST.

```bash
npm run server

SCENELAB_USER_ID=test-user npm run sandbox:1 -w scripts    # boot (~5 s)
SCENELAB_USER_ID=test-user npm run sandbox:2 -w scripts    # status
SCENELAB_USER_ID=test-user npm run sandbox:3 -w scripts    # chat
SCENELAB_USER_ID=test-user npm run sandbox:4 -w scripts    # TTS -> tts.mp3
SCENELAB_USER_ID=test-user npm run sandbox:5 -w scripts    # STT (set SCENELAB_AUDIO=file.wav)
SCENELAB_USER_ID=test-user npm run sandbox:6 -w scripts    # suspend (~2 s)
SCENELAB_USER_ID=test-user npm run sandbox:7 -w scripts    # resume (~2 s)
SCENELAB_USER_ID=test-user npm run sandbox:8 -w scripts    # terminate
```

Measured: **boot ~4–5 s**, **suspend ~2 s**, **resume ~2 s**; chat works; TTS produced a 24 KB
`tts.mp3`; Meta ASR returned `“Hello from Scene Lab.”`.

Build/push the image (needs `docker login ghcr.io`):

```bash
npm run sandbox:0 -w scripts -- --push
```

## 11. Scene studio (M3)

Content model: `Project → Story → Scene → Take`, plus `Element` (character/location/prop with
look/voice/ref images) and `Cut`. One JSON document (`server/data/studio.json`) holds the tree.

### Templates

`templates/<id>/manifest.json` + `skills/*.md` (ported from narok-ai): Script-to-Video, Product
Promo Video, HappyWan Fashion Ad, HappyWan K-Pop Choreographer, Blank Film.

```bash
npm run scene:0 -w scripts -- --template blank-film
```

prepares a VM from the sandbox image, installs the template skills, captures a virtax **point**
(`tpl-<id>`), records it in `server/data/templates.json`, then stops the VM. The gallery reads the
manifests; a project created from a template gets its defaults and scaffold.

### Media pipeline

- `computer/sandbox/src/media.ts` — Muse Image 2.0 (`/v1/images/generations|edits`, key
  `PROVIDER_API_KEY`) and Muse Video 2 (`/v1/videos`, key `MODEL_API_KEY`; submit → poll →
  `/content`), workspace saves, ffmpeg concat. Defaults are the cheapest inference settings:
  `duration: 4`, `resolution: 720p`, sequential jobs.
- Sandbox HTTP: `/studio/context`, `/studio/element-ref`, `/studio/take`, `/studio/render`,
  `/files/*`, `/skills`.
- `server/src/studioMedia.ts` — syncs project context, triggers generation, persists
  sandbox-relative paths, and proxies assets (`GET /api/projects/:id/assets/*`) plus chat/SSE
  (`POST /api/projects/:id/chat`, `GET /api/projects/:id/stream/:runId`).

### Server API (studio)

`GET /api/templates`; `POST /api/projects {userId,name,templateId}`; nested CRUD for
stories/scenes/elements/takes/cuts; `POST /api/scenes/:id/takes/:takeId/generate`;
`POST /api/takes/:id/select`; `POST /api/projects/:id/cut|render`.

### UI

```bash
npm run server
npm run client:dev              # http://localhost:5173 (proxies /api to :8787)
```

Login (loose `user_id`) → template gallery → canvas: add elements, generate refs, auto-plan scenes,
approve prompts, generate takes, pick keepers, render the cut, chat with the project context, and
watch/boot/suspend the sandbox.

**Validated live (30 Dec 2026):** sandbox boot, element image (1.8 MB), 5 s take in **37 s**
(job `video_…`), keeper → concat cut (5.4 MB) streamed through the proxy; suspend → `hibernated`,
resume → `running`.

## 12. Configuration and security

- **Redeploying a fresh stack** (new API address / URLs): follow the checklist in §8 before
  starting the server.

- `backend-cdk/.env`: `CDK_DEFAULT_REGION`, `SCENELAB_ADMIN_BLOCKS`, `SCENELAB_SSH_PUBLIC_KEY`,
  instance types, `SCENELAB_NESTED=true`.
- Provider/ElevenLabs keys are **never committed**. Store them once in a virtax secret store
  (`npm run secrets:1 -w scripts`, values read from the local `.env` files) and set
  `SCENELAB_SECRET_STORE=<store-id>`; sandbox machines receive them as environment variables at
  start and the server never holds or forwards them. `PROVIDER_BASE_URL` / `PROVIDER_MODEL` stay
  plain server env vars.
- GHCR pull token: `SCENELAB_GHCR_TOKEN` or `cluster/ghcr-token.txt` (gitignored).
- **Sign-in / email:** `RESEND_API_KEY` + `EMAIL_FROM` (a verified Resend sender). Without a key the
  6-digit code is logged instead of emailed. Sessions use an httpOnly cookie; new users start with
  **$1 credit** (`users.credit_cents = 100`), shown in the UI and charged at provider rates:
  **$0.01 per image** and **$0.08 per video second** (a 4 s take = $0.32).
- **Database:** SQLite at `SCENELAB_DB` (default `server/data/scenelab.db`); the legacy JSON document
  remains only as an app test fixture.
- The server holds the virtax API key and provider keys; the browser only talks to the server.
- **Sessions:** httpOnly `scenelab_session` cookie; passwords hashed with scrypt (SHA-256-hashed
  one-time codes expire in 5 minutes, with a 30 s resend throttle). Sign in with a password or an
  email code. Studio routes require a session (project/scene/take/element/cut queries are scoped
  and ownership-checked). Sandbox routes enforce the session user when signed in; local scripts
  keep the legacy `userId` path.
- Codes and keys are never returned to the browser or logged (the OTP is only logged when
  `RESEND_API_KEY` is unset, in development).
- `cluster:12` / the server keep the operator’s current public IP in the nodes security group.

## 13. Cost and teardown

Tear the virtax resources down first, then the AWS stack:

```bash
npm run cluster:11 -w scripts          # machines, disks, points, hosts, ports, networks
npm run destroy -w backend-cdk -- --yes # terminates instances, deletes VPC/SG/EIP
npm run one:destroy -w backend-cdk      # or: destroy the one-server stack
aws s3 rb s3://<pool-bucket> --force  # optional: the pool bucket is retained by default
```

## 14. Hackathon brief

- **Dates:** register and submit before **2 Jan 2027, 23:59 CET**.
- **Prizes:** $10,000 / $3,000 / $2,000; teams of 1–4.
- **Requirements:** a Linux x86-64/arm64 server with KVM and kernel 6.17+ (the AWS cluster here
  provides it); no license needed.
- **Hand-in:** public repo + README (what it does, how to run, what is new) + a **≤3-minute
  video** showing it run, via `virtax.dev/hackathon/submit`.
- **Judging:** engineering only — what the entry does with virtax, how hard the problem is, how
  well it is built. Presentation and business idea barely matter.
- **Registration:** join `#virtax-hackathon` on the boxd Discord and star `boxd-sh/virtax`.

## 15. Hand-in checklist

- [x] Public repo with this README.
- [ ] `docs/demo-script.md` for the ≤3-minute screen recording.
- [ ] Recording: deploy → `vx node list` → `cluster:4-10` → server overview/events → sandbox boot +
      chat + TTS/STT → template gallery → element ref → take → render.
- [x] State what is new (provisioner + scripts + server + sandbox + scene studio).
- [ ] Register the team and submit before **2 Jan 2027, 23:59 CET**.

## 16. Risks

| Risk | Mitigation |
|---|---|
| Nested KVM is not a setup virtax tests | Proven in the M0 spike; a one-line `nestedVirtualization: false` falls back to metal. |
| Kernel 6.17+ | Default to the Ubuntu 26.04 AMI (kernel 7.0); `cluster:1` preflight fails clearly. |
| Operator IP changes | `cluster:12` adds the current IP; the server refreshes it every 10 minutes. |
| Image pull denied | Use a PAT with `read:packages` + `write:packages`; store it in Docker’s helper or `cluster/ghcr-token.txt`. |
| S3-pool hibernate/wake cost | 512 MiB sandboxes; suspend/resume ~2 s measured. |
| EC2 quota | Request `c7i.xlarge` / `m7i.large`; the 1-worker shape halves worker cost. |
| 3-day deadline | Core infra is testable without AWS (`npm test`, `synth`); the fake control plane covers primitives. |

## 17. Troubleshooting

| Symptom | Fix |
|---|---|
| `no control node answers` / SSH timeouts | Your public IP changed — run `npm run cluster:12 -w scripts`. |
| `cdk deploy` fails on quota | Request `c7i.xlarge` / `m7i.large`, or use the 1-worker shape. |
| Worker refused: kernel too old | Use the Ubuntu 26.04 AMI (kernel 7.0); the construct defaults to it. |
| Image pull denied | Re-run `docker login ghcr.io` with a PAT that has `read:packages` + `write:packages`. |
| Boot slow | The first boot builds the template disk (~60 s); later boots clone it (~5 s). |
| `remove` refused on a running machine | Stop it first (`vx machine stop … --wait`), then remove with `--disks all`. |

## 18. References

- Hackathon: <https://virtax.dev/hackathon/> · docs: <https://docs.virtax.dev/>
- virtax repo: <https://github.com/boxd-sh/virtax> · Terraform AWS example:
  `boxd-sh/terraform-provider-virtaxinstall/examples/aws`
- Nested virtualization: EC2 `CpuOptions.NestedVirtualization`; CloudFormation
  `AWS::EC2::LaunchTemplate` → `LaunchTemplateData.CpuOptions.NestedVirtualization`.
- TS SDK fake control plane: `virtax/testing` (`control()`, `cluster.files()`).

## 19. Next

- `docs/demo-script.md` and the ≤3-minute recording (M3e).
- `scripts/video/` harness (plan §17): one command for a ~10 s, 2-scene clip.
- Template points: boot projects from a captured `tpl-<id>` point (currently projects boot from
  the shared sandbox image; the point capture path exists and is recorded).
- Optional: agent tools/help; ffmpeg-skill integration for a “pro edit” template (deferred).
