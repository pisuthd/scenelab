# SceneLab: an AI film studio where every creator gets their own Virtax microVM

> Chat (or talk) with an AI director to make micro-dramas, product ads and music videos. Each creator's studio is a private Virtax microVM that boots from a copy-on-write golden disk, hot-plugs template skills in under a second, hibernates when idle, and can be snapshotted and forked so anyone can remix a whole project.

**[▶ 3-min demo video](TODO_VIDEO_URL)** · **[Live demo](https://d9gll7hulaoqe.cloudfront.net/)** · Built for the [Virtax Hackathon](https://virtax.dev/hackathon/)

![SceneLab studio](TODO_SCREENSHOT_PATH)

---

## What it does

1. **Pick a template**: Micro-drama, Product Promo or K-pop Choreographer. Each one is a skill pack that the agent can use right away.
2. **Describe your story**, e.g. *"micro-drama 15s: two sisters, a secret letter, a storm"*. The agent plans 3 scenes, creates the characters and locations with reference images, and writes a prompt for each scene.
3. **Approve, then generate.** Nothing is generated until you approve the prompts. The same character references are reused in every scene so faces stay consistent.
4. **Cut and export.** The agent edits the final cut inside your studio with `ffmpeg-skill` (captions, 9:16 framing, music, loudness).
5. **Share and remix.** Share a project, and other users can fork the whole studio and make their own version. <!-- TODO: remove this line if share/remix isn't shipped -->

---

## How it uses Virtax

Each user's studio is a Virtax `oci` machine. Everything the product does maps to a Virtax primitive:

| Feature | Virtax primitive | What we do with it |
|---|---|---|
| Per-user studio | `machine` (`oci`) on a **per-user network** | One isolated VM per creator with its own network and egress rules. Sandbox endpoints require a per-VM token. |
| Warm start | **Copy-on-write disk** from a golden template disk | The first build makes `sandbox-template`, and every studio boots from an instant clone of it. |
| Template skill packs | **Hot-plugged CoW disks** | `scene:0` builds one skill disk per template. Opening a project copies the right disk and plugs it into the *running* VM, so switching templates needs no restart. |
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

### The hard parts

- **Hot-swapping skills in a live VM.** We copy a template's skill disk, attach it while the VM is running, track the source disk ID so reopening a project doesn't replug the disk, and queue syncs per user so concurrent loads don't race.
- **Fork-safe snapshots.** A point copies memory, so before capturing we flush agent state and drop credentials and session. After a fork, we reset identity (machine ID, tokens, random state), inject the new owner's secrets, and attach a copy of the media disk.
- **Restore without losing data.** Fork first, switch the port and disk records, then remove the old VM. If anything fails, the original studio keeps running.
- **Persistence across machines.** The media disk is reattached to each new VM, and reference images are cached on the server so thumbnails still load while a studio sleeps.

---

## Evidence

> All numbers below are measured on our own setup. Methodology and raw logs are in [`bench/`](TODO_BENCH_PATH).

**Test host:** TODO (e.g. 2 vCPU / 4 GiB worker, region, Virtax version)

| Measurement | Result | Runs |
|---|---|---|
| Cold boot (first template build) | TODO s | TODO |
| Warm boot (CoW clone → agent ready) | TODO s | TODO |
| Skill disk copy + hot-plug → agent can read skill | TODO s | TODO |
| Template switch on running VM (no restart) | TODO s | TODO |
| Hibernate / wake | TODO s / TODO s | TODO |
| Point capture / fork → remix ready | TODO s / TODO s | TODO |
| Brief → full 3-scene plan (first token / done) | TODO s / TODO s | TODO |

**Comparison** (same task, measured by us, with dates):

| | SceneLab | Other tool |
|---|---|---|
| Agent ready with skills + tools | TODO <1 s | TODO (Flova, measured on DATE, [recording](TODO)) |
| Cost of a 30s video | TODO $3.54 | TODO (Higgsfield $11.80, pricing as of DATE, [source](TODO)) |

**Proof clips**
- TODO: `vx cluster events` during boot + skill hot-plug (GIF/link)
- TODO: share → fork → remix ready (GIF/link)
- TODO: terminate → boot, same media disk reattached (GIF/link)
- TODO: failure test, e.g. a restore whose fork fails keeps the original studio running

---

## Live demo

Try SceneLab at **https://d9gll7hulaoqe.cloudfront.net/**.

The React client is served through CloudFront; the Node API and Nginx run on a small app host behind it.

---

## Quick start

**Prerequisites:** Node TODO+, a running Virtax cluster and `vx` CLI ([install](https://docs.virtax.dev/setup/install)), a container registry, and provider API keys.

```bash
git clone https://github.com/pisuthd/scenelab.git && cd scenelab
npm install
cp .env.example .env          # fill in the values below (never commit real keys)

# 1. Build + push the sandbox image
npm run sandbox:0 -w scripts -- --push
export SCENELAB_SANDBOX_IMAGE=ghcr.io/<you>/scenelab-sandbox:latest

# 2. Store provider keys in the Virtax secret store
TODO: exact command (scripts/secrets/1-create-store.ts reads env vars)

# 3. Build a skill disk for each template
npm run scene:0 -w scripts -- --template script-to-video
npm run scene:0 -w scripts -- --template micro-drama   # TODO: confirm template names

# 4. Run the app
npm run dev        # TODO: confirm; server + client at http://localhost:5173
```

**Environment variables**

| Variable | Purpose |
|---|---|
| `SCENELAB_SANDBOX_IMAGE` | Sandbox image to boot |
| `SCENELAB_SERVER_TOKEN` | Admin token for generic machine routes |
| `SCENELAB_IDLE_MINUTES` | Idle time before hibernate (default 15) |
| TODO | … |

**Try it:** sign in → pick **Micro-drama** → type `micro-drama 15s: Two sisters, a secret letter, a storm` → approve → generate → render.

> ⚠️ `npm run demo` deploys AWS infrastructure (CDK). Use it only if you want the one-server cloud setup.

---

## What's new during the hackathon

Built during the hackathon (Dec 30, 2026 – Jan 2, 2027):
- Virtax integration: per-user machines, CoW golden disk, hot-plugged skill disks, persistent media disks, hibernate/wake with idle sweep, checkpoint/restore, share/remix, secret store, event stream
- Sandbox agent with in-VM tools and `ffmpeg-skill`
- Studio UI: scene strip, chat, element library, approvals
- Accounts, credits, SQLite storage

Brought in from earlier work:
- Five template skill packs were ported from earlier work (see commit `ab2f098`). TODO: confirm rights and list them

---

## Limitations & roadmap

- Video and image generation use external model APIs. Virtax GPU support is on its roadmap, not available yet.
- Models wired today: TODO (e.g. Muse Image 2, Muse Video 2). Planned: Nano Banana 3, FLUX-3.1, HappyWan, Muse Video 3, MAGI-2.
- Restore rolls back the VM. TODO: note whether project DB rows roll back too.
- Variant forks (parallel takes of one scene) are planned.

## Security notes

- Each user gets their own network, and sandbox ports are reachable only from the control server.
- Media is processed only inside the user's sandbox. Filenames, transcripts and metadata are treated as data, not instructions.
- No credentials are committed. Keys live in the Virtax secret store.

## Team

TODO: names / handles

## License

TODO (e.g. MIT)
