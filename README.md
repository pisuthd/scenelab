# scenelab — personal AI video studio on virtax

One line: each user gets their own microVM studio that loads a video skill in seconds, generates
scene takes from approved prompts, and keeps every reference image and video on a disk that
survives sandbox reboots.

[≤3-minute demo video — recording in progress] · [live demo — one-server stack]

Built for the [virtax holiday hackathon](https://virtax.dev/hackathon/). Submission deadline:
**2 Jan 2027, 23:59 CET**.

---

## What it does

- **Template gallery → project.** Five production skill packs (script-to-video, product promo,
  fashion ad, K-pop choreographer, blank film) with manifests and defaults.
- **Elements and references.** Characters/locations/props with look + voice, shared across all of
  your projects; one click generates a reference image (`@` mentions it in the prompt and adds it
  to the scene cast).
- **Approve → take → keeper → cut.** Prompt approval gates paid generation; cast tokens resolve to
  reference images (`{{token.look}}`, `@ImageN`); takes are picked and concatenated with ffmpeg.
- **A real computer per user.** Chat with the project context over SSE, TTS/STT, and manage the
  sandbox from the **Sandbox** page (or the project panel): phase, machine, endpoint, media disk,
  skill pack, boot/suspend/resume. The agent has full authority in its sandbox: `shell`,
  `read_file`, `write_file`, plus `studio` tools (read/create elements and scenes), and ships the
  **ffmpeg-skill** pack for real edits (cuts, captions, loudness, 9:16 reframes). Idle sandboxes
  hibernate automatically and wake on the next request. **Checkpoint** captures a full sandbox
  point (memory + disks) and **Restore checkpoint** forks the sandbox back to it — an "undo
  agent" safety net.

## How it uses Virtax

```mermaid
flowchart LR
  User[Browser] -->|REST + SSE| Server[server/]
  Server -->|SDK| Control[virtax control]
  Control --> Worker[worker node · KVM]
  Worker --> Sandbox[sandbox VM · 1 vCPU · 512 MiB]
  Worker --> Pool[(pool · CoW disks)]
  Sandbox -->|provider APIs| Net[Meta · ElevenLabs]
  Server -->|secrets| Control
```

| Feature | Virtax primitive | Why |
|---|---|---|
| Per-user studio computer | `machine` (`oci`) | One isolated VM per user; no shared state. |
| Warm start (~3–5 s) | disk **copy-on-write** from a golden template disk | Image → template disk once; every later boot clones it and attaches the per-user media disk. |
| Hibernate / wake | `hibernate` / `wake` (memory kept) | Idle studios suspend in ~2 s and resume where they left off. |
| Media that survives reboots | persistent per-user **disk** (`refs-<user>`, CoW) | Refs and takes live outside the boot clone; terminate + boot keeps them. |
| Template skill packs | `scene:0` **skill disk** + hot-plug | Each template's skills are built once into a disk, recorded in `templates.json`, then copied and plugged into the studio on demand — no rebuild. |
| Agent edits media in-VM | `machine.exec` + shell tools | `ffmpeg-skill` runs inside the sandbox (FFmpeg 7 static); outputs stay on the user's media disk. |
| Provider keys stay out of VMs | **secret store** (`--env-secret` style refs) | Keys are write-only, injected at start; the server never holds or forwards them. |
| Fork / rollback / variants | `point` + `fork` primitives | `checkpointProject` captures a running studio; `restoreProject` forks the point and reattaches copied disks. |
| Live cluster view | `Cluster/Events` stream | The server proxies virtax events over WebSocket. |

**Hard parts solved**

- **Nested KVM on `c7i.large`** — virtax's AWS docs test bare metal; this build provisions nested
  virtualization through a CloudFormation launch template.
- **Copy-on-write boot path** — image → template disk → per-user clone, with the media disk attached
  as a second block device.
- **Guest agent lifecycle** — the sandbox is a plain HTTP/SSE agent; the server syncs project context,
  streams chat, and proxies `/files` so the browser never talks to the VM directly.
- **Money and keys outside the VM** — credits are a server-side ledger; generation is charged
  before it starts, refunded on failure, and provider keys are injected from a virtax secret store.
- **No double payment / no orphans** — failed takes before generation are deleted; failures after
  generation are marked failed and refunded.

## Benchmarks

Measured on the one-server stack (`c7i.large`, 2 vCPU / 4 GiB, nested KVM; ap-southeast-1,
31 Dec 2026). Rerun with `npm run cluster:0 -w scripts` … `cluster:10 -w scripts`, or the sandbox
scripts `sandbox:1/2/6/7`.

| Metric | Value |
|---|---|
| Cold boot (build template disk) | ~60 s |
| Warm sandbox boot | ~3–5 s |
| Suspend / resume | ~2 s / ~2 s |
| Element reference image | ~1.6 MB, ~seconds |
| 4 s take (720p) | ~26 s |
| Rendered 4 s cut (ffmpeg concat) | ~4.4 MB |
| Sandbox size | 1 vCPU · 512 MiB |
| Media disk | 1 GiB per user (CoW) |
| One-server cost | ~$0.103/h (~$75/mo) |
| 4-node cost | ~$0.55/h (~$499/mo) |
| Credits | $0.01 / image · $0.08 / video second |

Fork/variant timing is not measured yet — omitted rather than guessed.

## Failure test

- **Generation fails (provider error, out of credits).** Before generation starts the take row is
  deleted (no orphan); after it starts the take is marked `failed` and the exact charge is refunded.
  Verified live.
- **Sandbox is terminated mid-work.** Metadata lives in SQLite; media lives on the per-user disk, so
  a terminate + boot keeps refs and takes playable. Verified live (image + 4.4 MB video survived).
- **Control API unreachable.** The server refreshes the operator's IP into the nodes security group;
  if the API is down, studio routes fail closed (no generation, no charge).
- **Worker/host reboot.** Machines are not tied to a worker (disks live in the pool); stop or
  hibernate machines before a worker upgrade.

## Quick start

Prereqs: Node ≥ 20, npm, AWS credentials (VPC/EC2/IAM/S3), `aws` + `docker`, a GitHub PAT with
`read:packages` + `write:packages`. Provider keys (`MODEL_API_KEY`, `PROVIDER_API_KEY`,
`ELEVENLABS_API_KEY`, `PROVIDER_BASE_URL`, `PROVIDER_MODEL`) in local `.env` files.

```bash
npm install

# one-server stack (cheapest, recommended): VPC + EIP + nested-KVM host
npm run one:deploy -w backend-cdk -- --yes
npm run cluster:13 -w scripts            # render cluster.toml + virtax-install up
npm run secrets:1 -w scripts             # provider keys -> virtax secret store

# studio
npm run server                           # API on :8787 (set SCENELAB_SECRET_STORE=<id>)
npm run client:dev                       # UI on :5173
```

Then: sign in → pick a template → add an element → generate ref → auto-plan → approve → generate
take → keeper → render. Manage the sandbox from the **Sandbox** page; idle sandboxes hibernate
after `SCENELAB_IDLE_MINUTES` (default 15) and wake on demand. `npm run sandbox:10 -w scripts`
cleans leaked template/skill/refs disks.

4-node alternative: `npm run deploy -w backend-cdk`, then `cluster:0` … `cluster:3`, `cluster:12`,
`scene:0 -- --template blank-film`. See `README.md.bak` for the full ops runbook (redeploy
checklist, one-server trade-offs, teardown, troubleshooting).

A single `npm run demo` orchestrator is planned.

## What's new in this hackathon

Everything in this repository was built during the hackathon:

- `backend-cdk/` — CDK provisioner (VPC, pool bucket, IAM, nested-KVM workers, ingress + EIP,
  one-server variant).
- `scripts/` — numbered, idempotent cluster/sandbox/scene/secrets scripts over the `app/` library.
- `app/` — virtax SDK domain library (machines, disks, points/forks, hibernate/wake, move, hosts,
  ports, secrets) + the scene model/store/EDL with tests against virtax's fake control plane.
- `server/` — REST + WebSocket API, studio CRUD with per-user ownership, sandbox lifecycle,
  credits ledger, secret injection, media proxy.
- `computer/sandbox/` — the OCI sandbox agent (chat, TTS/STT, Muse image/video, ffmpeg).
- `client/` — landing page + gallery/canvas studio UI.
- `templates/` — five skill packs with manifests.

## Limitations and roadmap

- Generation goes through external provider APIs (Meta Muse, ElevenLabs); the VM itself has no GPU.
- Only Muse Video 2 is wired today; other models are not implemented.
- No live cross-user asset library, no scene-variant UI, no per-project spend cap yet (see
  `plan.md` §24).
- Template skill packs are hot-plugged into the running sandbox from per-template CoW disks
  (`scene:0`); the base image is shared, so first boot stays warm and cheap.
- No license file yet; confirm which template skill text is OK to publish before going public.

## Team · License

Solo entry. License: to be added (see limitations).
