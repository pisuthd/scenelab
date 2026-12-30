# scenelab

**virtax holiday hackathon entry** — one CDK deploy brings up a [virtax](https://virtax.dev)
cluster on AWS, with numbered scripts, a REST/WebSocket server, and a per-user sandbox computer
for chat and voice.

Status: **infrastructure complete, app in progress.** The sandbox (chat + ElevenLabs voice) works
end to end; the video/scene workload is next. The live cluster was deployed and validated, then
**destroyed to save cost** — redeploy with the quickstart below.
Submission deadline: **2 Jan 2027, 23:59 CET**.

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
  serving HTTP + SSE + WS chat, ElevenLabs TTS and Meta ASR. The server boots one per `user_id`,
  and suspends/resumes/terminates it.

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
app/           virtax SDK domain library + tests (fake control plane)
server/        REST + WebSocket API over app/
scripts/       numbered cluster scripts (cluster/0-12) and sandbox scripts (sandbox/0-9)
computer/      OCI images: sandbox/ (chat + voice), scene/ (later)
docs/          architecture and demo script (to write)
```

## 5. Highlights

- **Nested KVM on `c7i.xlarge`** — virtax's AWS docs only test bare metal; this build proves nested
  KVM works and launches workers from a `CfnLaunchTemplate` with `CpuOptions.NestedVirtualization`.
- **Golden template disk + CoW clone** — the sandbox image is converted once; each boot clones it,
  cutting boot from ~60 s to **~4–5 s**.
- **Shared gRPC client** in the server (one connection instead of one per call, ~1.5 s saved each).
- **REST + WebSocket** server streaming virtax `Cluster/Events` to browsers.
- **Per-user sandbox** with **~2 s** suspend/resume (memory-preserving hibernate/wake).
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
```

`vx node list` should show `ctl-0`, `worker-0`, `worker-1`, `ingress-0` as `serving` / `alive`.

## 9. Test and verify

- **Unit tests (no cluster):** `npm test` — runs `app/` against `virtax/testing`’s fake control
  plane (fork, hibernate/wake, move, host, port).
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

## 11. Configuration and security

- `backend-cdk/.env`: `CDK_DEFAULT_REGION`, `SCENELAB_ADMIN_BLOCKS`, `SCENELAB_SSH_PUBLIC_KEY`,
  instance types, `SCENELAB_NESTED=true`.
- Provider/ElevenLabs keys are **never committed**; set them in the environment before starting
  the server (`PROVIDER_BASE_URL`, `PROVIDER_MODEL`, `PROVIDER_API_KEY`, `ELEVENLABS_API_KEY`).
- GHCR pull token: `SCENELAB_GHCR_TOKEN` or `cluster/ghcr-token.txt` (gitignored).
- The server holds the virtax API key and provider keys; the browser only talks to the server.
- `cluster:12` / the server keep the operator’s current public IP in the nodes security group.

## 12. Cost and teardown

```bash
npm run destroy -w backend-cdk          # terminates instances, deletes VPC/SG/EIP
aws s3 rb s3://<pool-bucket> --force    # optional: the pool bucket is retained by default
```

## 13. Hackathon brief

- **Dates:** register and submit before **2 Jan 2027, 23:59 CET**.
- **Prizes:** $10,000 / $3,000 / $2,000; teams of 1–4.
- **Requirements:** a Linux x86-64/arm64 server with KVM and kernel 6.17+ (the AWS cluster here
  provides it); no license needed.
- **Hand-in:** public repo + README (what it does, how to run, what is new) + a **≤3-minute
  video** showing it run, via `virtax.dev/hackathon/submit`.
- **Judging:** engineering only — what the entry does with virtax, how hard the problem is, how
  well it is built. Presentation and business idea barely matter.
- **Registration:** join `#virtax-hackathon` on the boxd Discord and star `boxd-sh/virtax`.

## 14. Hand-in checklist

- [x] Public repo with this README.
- [ ] `docs/demo-script.md` for the ≤3-minute screen recording.
- [ ] Recording: deploy → `vx node list` → `cluster:4-10` → server overview/events → sandbox boot +
      chat + TTS/STT.
- [ ] State what is new (provisioner + scripts + server + sandbox) — done in §1/§5.
- [ ] Register the team and submit before **2 Jan 2027, 23:59 CET**.

## 15. Risks

| Risk | Mitigation |
|---|---|
| Nested KVM is not a setup virtax tests | Proven in the M0 spike; a one-line `nestedVirtualization: false` falls back to metal. |
| Kernel 6.17+ | Default to the Ubuntu 26.04 AMI (kernel 7.0); `cluster:1` preflight fails clearly. |
| Operator IP changes | `cluster:12` adds the current IP; the server refreshes it every 10 minutes. |
| Image pull denied | Use a PAT with `read:packages` + `write:packages`; store it in Docker’s helper or `cluster/ghcr-token.txt`. |
| S3-pool hibernate/wake cost | 512 MiB sandboxes; suspend/resume ~2 s measured. |
| EC2 quota | Request `c7i.xlarge` / `m7i.large`; the 1-worker shape halves worker cost. |
| 3-day deadline | Core infra is testable without AWS (`npm test`, `synth`); the fake control plane covers primitives. |

## 16. Troubleshooting

| Symptom | Fix |
|---|---|
| `no control node answers` / SSH timeouts | Your public IP changed — run `npm run cluster:12 -w scripts`. |
| `cdk deploy` fails on quota | Request `c7i.xlarge` / `m7i.large`, or use the 1-worker shape. |
| Worker refused: kernel too old | Use the Ubuntu 26.04 AMI (kernel 7.0); the construct defaults to it. |
| Image pull denied | Re-run `docker login ghcr.io` with a PAT that has `read:packages` + `write:packages`. |
| Boot slow | The first boot builds the template disk (~60 s); later boots clone it (~5 s). |
| `remove` refused on a running machine | Stop it first (`vx machine stop … --wait`), then remove with `--disks all`. |

## 17. References

- Hackathon: <https://virtax.dev/hackathon/> · docs: <https://docs.virtax.dev/>
- virtax repo: <https://github.com/boxd-sh/virtax> · Terraform AWS example:
  `boxd-sh/terraform-provider-virtaxinstall/examples/aws`
- Nested virtualization: EC2 `CpuOptions.NestedVirtualization`; CloudFormation
  `AWS::EC2::LaunchTemplate` → `LaunchTemplateData.CpuOptions.NestedVirtualization`.
- TS SDK fake control plane: `virtax/testing` (`control()`, `cluster.files()`).

## 18. Next

- `docs/`: architecture + demo script.
- Client UI (Vite + React) for scenes/sandboxes.
- M3 video scene workload: golden template, per-scene forks, branch A/B, rollback.
- README app section once the app ships.
