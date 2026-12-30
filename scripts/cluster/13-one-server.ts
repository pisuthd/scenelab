// 13-one-server: render a one-server cluster.toml from the ScenelabOneServer CDK
// stack outputs and run `virtax-install up`.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAppConfig } from "../../app/src/config.js";
import { run } from "../../app/src/process.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

interface StackOutputs {
  [key: string]: string;
}

async function readOutputs(stack: string, file?: string): Promise<StackOutputs> {
  const candidates = [
    file,
    path.resolve(here, "..", "..", "backend-cdk", "one-server-outputs.json"),
    path.resolve(root, "one-server-outputs.json"),
  ].filter((entry): entry is string => Boolean(entry));

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const parsed = JSON.parse(fs.readFileSync(candidate, "utf8")) as Record<string, unknown>;
    const direct = parsed[stack] as Record<string, unknown> | undefined;
    if (direct) return direct as StackOutputs;
    const nested = parsed[stack] as { Outputs?: StackOutputs } | undefined;
    if (nested?.Outputs) return nested.Outputs;
    const flat = parsed as StackOutputs;
    if (flat.HostPublicIp && flat.HostPrivateIp) return flat;
  }

  const result = await run(
    "aws",
    ["cloudformation", "describe-stacks", "--stack-name", stack, "--query", "Stacks[0].Outputs", "--output", "json"],
    { quiet: true },
  );
  if (result.code !== 0) {
    throw new Error(`could not read outputs for ${stack}: ${result.stderr || result.stdout}`);
  }
  const rows = JSON.parse(result.stdout) as Array<{ OutputKey: string; OutputValue: string }>;
  return Object.fromEntries(rows.map((row) => [row.OutputKey, row.OutputValue]));
}

function requireOutput(outputs: StackOutputs, key: string): string {
  const value = outputs[key];
  if (!value) throw new Error(`missing output ${key}`);
  return value;
}

async function outsideInterface(publicIp: string, key: string, knownHosts: string): Promise<string> {
  const result = await run(
    "ssh",
    [
      "-i",
      key,
      "-o",
      "StrictHostKeyChecking=no",
      "-o",
      `UserKnownHostsFile=${knownHosts}`,
      `ubuntu@${publicIp}`,
      "ip route get 1.1.1.1",
    ],
    { quiet: true },
  );
  const match = result.stdout.match(/\bdev\s+([A-Za-z0-9_.-]+)/);
  if (result.code !== 0 || !match) {
    throw new Error(`could not detect the outside interface: ${result.stdout}${result.stderr}`);
  }
  return match[1];
}

const stack = arg("--stack") ?? "ScenelabOneServer";
const dryRun = process.argv.includes("--dry-run");
const config = loadAppConfig();

const outputs = await readOutputs(stack, arg("--outputs"));
const publicIp = requireOutput(outputs, "HostPublicIp");
const privateIp = requireOutput(outputs, "HostPrivateIp");
const keyPairName = outputs.KeyPairName ?? "";
const instanceType = outputs.InstanceType ?? process.env.SCENELAB_ONE_TYPE ?? "c7i.large";

const sshKey = config.sshPrivateKey ?? path.join(config.clusterDir, "scenelab-operator");
if (!fs.existsSync(sshKey)) throw new Error(`no ssh key at ${sshKey} (set SCENELAB_SSH_KEY)`);
const knownHosts = path.join(config.clusterDir, "ssh-known-hosts");

console.log(`host ${publicIp} (${privateIp}) type=${instanceType} key=${keyPairName || sshKey}`);
const outside = await outsideInterface(publicIp, sshKey, knownHosts);
console.log(`outside interface: ${outside}`);

const template = fs.readFileSync(path.join(here, "one-server.cluster.toml"), "utf8");
const rendered = template
  .replaceAll("{{SSH}}", `ubuntu@${publicIp}`)
  .replaceAll("{{AT}}", privateIp)
  .replaceAll("{{OUTSIDE}}", outside);

const clusterDir = path.join(root, "cluster-one");
fs.mkdirSync(clusterDir, { recursive: true });
const tomlPath = path.join(clusterDir, "cluster.toml");
fs.writeFileSync(tomlPath, rendered, "utf8");
console.log(`wrote ${tomlPath}`);

let installer = arg("--installer") ?? process.env.VIRTAX_INSTALL ?? config.installerPath;
if (installer === "virtax-install" && !process.env.VIRTAX_INSTALL && !arg("--installer")) {
  const bundled = path.join(root, "spike", "virtax-install.exe");
  if (fs.existsSync(bundled)) installer = bundled;
}
if (!installer) throw new Error("no installer: pass --installer or set VIRTAX_INSTALL");

const args = ["up", tomlPath];
if (dryRun) args.push("--dry-run");
console.log(`running ${installer} ${args.join(" ")}`);
const result = await run(installer, args, { cwd: clusterDir });
if (result.code !== 0) {
  console.error(`virtax-install exited with ${result.code}`);
  process.exit(result.code);
}

console.log(`\none-server cluster up.`);
console.log(`  VIRTAX_API=${publicIp}`);
console.log(`  api key: ${path.join(clusterDir, ".virtax-state", "api-key")}`);
console.log(`  server env: SCENELAB_INGRESS_PUBLIC_IP=${publicIp}`);
