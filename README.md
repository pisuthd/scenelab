# scenelab — personal AI video studio on virtax

One line: each user gets their own microVM studio that loads a video skill in seconds, generates
scene takes from approved prompts, and keeps every reference image and video on a disk that
survives sandbox reboots.

Demo video: record with the final submission · Live demo: run the quick start below (one-server stack) or ask for a walkthrough.

Built for the [virtax holiday hackathon](https://virtax.dev/hackathon/). Submission deadline:
**2 Jan 2027, 23:59 CET**.

---

## What it does

- **Template gallery → project.** Six production skill packs (script-to-video, product promo,
  fashion ad, K-pop choreographer, blank film, micro-drama) with manifests and defaults.
  The micro-drama pack reuses the script-to-video workflow skills plus a 15-second vertical overlay.
- **Elements and references.** Characters/locations/props with look + voice, shared across all of
  your projects; one click generates a reference image (`@` mentions it in the prompt and adds it
  to the scene cast).
- **Approve → take → keeper → cut.** Prompt approval gates paid generation; cast tokens resolve to
  reference images (`{{token.look}}`, `@ImageN`); takes are picked and the final cut is assembled in
  scene order with ffmpeg-skill and quality-checked (`ffmpeg-skill check`).
- **A real computer per user.** Chat with the project context over SSE, TTS/STT, and manage the
  sandbox from the **Sandbox** page (or the project panel): phase, machine, endpoint, media disk,
  skill pack, boot/suspend/resume/terminate. The agent has full authority in its sandbox: `shell`,
  `read_file`, `write_file`, `read_skill`, and studio tools (`plan_film`, `update_scene`,
  `reorder_scenes`, `generate_references`, `generate_takes`, `check_take`, `render_cut`,
  `get_project`), and ships the **ffmpeg-skill** pack for real edits (cuts, captions, loudness,
  9:16 reframes). Idle sandboxes cold-stop automatically and restart on the next request; on the one-server worker, opening another studio stops the previous one.
  **Checkpoint** captures a full sandbox point (memory + disks) and **Restore checkpoint**
  forks the sandbox back to it — an "undo agent" safety net (per user: all that user's media,
  elements and skill pack roll back together; other projects' scene rows stay).

## Security

- `SCENELAB_ADMIN_TOKEN` gates every operator route (machine create/exec/delete/capture,
  `/api/sandboxes`, teardown); signed-out script calls need `Authorization: Bearer <token>`.
- Every sandbox VM gets its own bearer token, injected at boot (`AGENT_TOKEN`) and enforced by
  the sandbox server on every route except `/healthz`; the studio proxies forward it.
- The host security group exposes 30000–32767 only to itself and the operator blocks in
  `backend-cdk/.env` (`SCENELAB_ADMIN_BLOCKS`) — sandbox ports are never open to the internet.
- Sandbox media lives on a per-user disk named with the full user id; boot refuses to start if
  that disk cannot attach.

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
| Idle stop / start | `stop` / `start` (disk kept) | Idle studios cold-stop and restart from the media disk; the 4 GiB worker only keeps one sandbox active. |
| Media that survives reboots | persistent per-user **disk** (`refs-<user>`, CoW) | Refs and takes live outside the boot clone; terminate + boot keeps them. |
| Template skill packs | `scene:0` **skill disk** + hot-plug | Each template's skills are built once into a disk, recorded in `templates.json`, then copied and plugged into the studio on demand — no rebuild. |
| Agent edits media in-VM | `machine.exec` + shell tools | `ffmpeg-skill` runs inside the sandbox (FFmpeg 7 static); outputs stay on the user's media disk. |
| Provider keys stay out of the repo and browser | **secret store** (`--env-secret` style refs) | Keys are injected into the VM at boot from a virtax secret store; the server never stores or forwards them to the browser, and shell/agent tools strip provider env vars. |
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
| Rendered 4 s cut (ffmpeg-skill) | ~4.4 MB |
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

# sandbox image (push to ghcr for the cluster)
npm run sandbox:0 -w scripts -- --push   # builds/pushes SCENELAB_SANDBOX_IMAGE (default ghcr.io/pisuthd/scenelab-sandbox:latest)

# one-server stack (cheapest, recommended): VPC + EIP + nested-KVM host
npm run one:deploy -w backend-cdk -- --yes
npm run cluster:13 -w scripts            # render cluster.toml + virtax-install up
npm run secrets:1 -w scripts             # provider keys -> virtax secret store

# per-template skill disks (run once per template: blank-film, script-to-video,
# product-promo-video, happywan-fashion-ad, happywan-kpop, micro-drama)
npm run scene:0 -w scripts -- --template micro-drama

# studio
export SCENELAB_SANDBOX_IMAGE=ghcr.io/pisuthd/scenelab-sandbox:latest
export SCENELAB_SECRET_STORE=<store-id>      # from secrets:1 output
export SCENELAB_ADMIN_TOKEN=<operator-token> # required for admin/scripts routes
npm run server                               # API on :8787
npm run client:dev                           # UI on :5173
```

Then: sign in → pick a template → describe the film in chat (the agent plans elements, scenes and
references in one turn) → approve prompts → generate take → keeper → render. Manage the sandbox
from the **Sandbox** page; idle sandboxes cold-stop after `SCENELAB_IDLE_MINUTES` (default 15) and
restart on demand. Opening another studio evicts the previous one on the one-server worker.
`npm run sandbox:10 -w scripts` cleans leaked template/skill/refs disks.

4-node alternative: `npm run deploy -w backend-cdk`, then `cluster:0` … `cluster:3`, `cluster:12`,
and `scene:0 -- --template <id>` for each template. The numbered scripts under `scripts/cluster/`
cover redeploy, teardown and troubleshooting.

`npm run demo` runs the AWS one-server deploy, `cluster:13` and `secrets:1` — it provisions AWS
infrastructure and needs AWS + Docker credentials; it is not a local-only demo.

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
- `templates/` — six skill packs with manifests (five original packs plus `micro-drama`, which
  reuses the `script-to-video` skills with a 15-second vertical overlay).

The original five template skill packs were ported from earlier SceneLab work; some skill text
references third-party tools or prompt conventions (for example Flova). Confirm publishing rights
before making the repository public.

## Limitations and roadmap

- Generation goes through external provider APIs (Meta Muse, ElevenLabs); the VM itself has no GPU.
- Only Muse Video 2 is wired today; other models are not implemented.
- No live cross-user asset library, no scene-variant UI, no per-project spend cap yet.
- Template skill packs are hot-plugged into the running sandbox from per-template CoW disks
  (`scene:0`); the base image is shared, so first boot stays warm and cheap.
- Checkpoints are captured per project but the VM and media disk are per user: restoring rolls back
  all of that user's media/elements to the checkpoint time, while other projects' scene rows stay.

## Team · License

Solo entry. Code is MIT licensed — see `LICENSE`. Template skill text retains its source terms.
