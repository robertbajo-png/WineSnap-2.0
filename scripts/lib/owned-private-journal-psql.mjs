import { execFile } from "node:child_process";
import { join } from "node:path";
import { checkOwnedContainer, ownedNetwork } from "./owned-backend.mjs";
import { finishOwnedInput } from "./owned-process-input.mjs";

const engine = "npipe:////./pipe/dockerDesktopLinuxEngine";
const hex64 = /^[a-f0-9]{64}$/;
const hex32 = /^[a-f0-9]{32}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const queryLimit = 2 * 256 * 1024 + 8192;
const inspect = `{"Id":{{json .Id}},"Name":{{json .Name}},"Image":{{json .Image}},
"Config":{"Labels":{{json .Config.Labels}},"User":{{json .Config.User}}},
"State":{"Running":{{json .State.Running}}},
"HostConfig":{"ReadonlyRootfs":{{json .HostConfig.ReadonlyRootfs}},"CapDrop":{{json .HostConfig.CapDrop}},
"SecurityOpt":{{json .HostConfig.SecurityOpt}},"LogConfig":{"Type":{{json .HostConfig.LogConfig.Type}}},
"PortBindings":{{json .HostConfig.PortBindings}},"PublishAllPorts":{{json .HostConfig.PublishAllPorts}}},
"NetworkSettings":{"Networks":{{json .NetworkSettings.Networks}}},"Mounts":{{json .Mounts}}}`;

function unavailable() {
  return new Error("Pinned private journal database unavailable");
}

export function journalDatabasePin(value, isolated = false) {
  const mode = isolated ? "fixture" : "owned";
  const expected = ["mode", "backendId", "journalId", "container", "image", "network"];
  if (
    !value ||
    Object.keys(value).length !== expected.length ||
    expected.some((key) => typeof value[key] !== "string") ||
    value.mode !== mode ||
    !hex32.test(value.backendId) ||
    !uuid.test(value.journalId) ||
    !hex64.test(value.container) ||
    !/^sha256:[a-f0-9]{64}$/.test(value.image) ||
    !hex64.test(value.network) ||
    (isolated && value.backendId.slice(0, 16) !== value.backendId.slice(16))
  )
    throw unavailable();
  return Object.freeze(Object.fromEntries(expected.map((key) => [key, value[key]])));
}

export function verifyPinnedJournalDatabase(pin, value) {
  const run = pin.backendId.slice(0, 16);
  const isolated = pin.mode === "fixture";
  const network = isolated ? `winesnap-planning-check-${run}-network` : ownedNetwork;
  const networks = value?.NetworkSettings?.Networks;
  if (
    value?.Id !== pin.container ||
    value.Image !== pin.image ||
    value.State?.Running !== true ||
    value.Config?.User !== "postgres" ||
    !networks ||
    Object.keys(networks).length !== 1 ||
    networks[network]?.NetworkID !== pin.network
  )
    throw unavailable();
  if (!isolated) return checkOwnedContainer(value, "winesnap-owned-db", pin.backendId);

  const host = value.HostConfig;
  if (
    value.Name !== `/winesnap-planning-check-${run}-db` ||
    value.Config.Labels?.["winesnap.scope"] !== "planning-database-check" ||
    value.Config.Labels?.["winesnap.planning-check"] !== run ||
    value.Mounts?.length !== 0 ||
    !host?.ReadonlyRootfs ||
    host.LogConfig?.Type !== "none" ||
    !host.CapDrop?.includes("ALL") ||
    !host.SecurityOpt?.includes("no-new-privileges:true") ||
    host.PublishAllPorts ||
    Object.keys(host.PortBindings ?? {}).length
  )
    throw unavailable();
}

export function localJournalDocker() {
  if (process.platform !== "win32" || !process.env.LOCALAPPDATA) throw unavailable();
  const path = join(process.env.LOCALAPPDATA, "Programs/DockerDesktop/resources/bin/docker.exe");
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(systemroot|windir|localappdata|temp|tmp)$/i.test(key),
    ),
  );
  return (args, input, maxBuffer) =>
    new Promise((resolve, reject) => {
      const child = execFile(
        path,
        ["--host", engine, ...args],
        { encoding: "buffer", env, maxBuffer, timeout: 15000, windowsHide: true },
        (error, stdout) => (error ? reject(unavailable()) : resolve(stdout)),
      );
      finishOwnedInput(child.stdin, input);
    });
}

export function createPinnedJournalExecutor(value, { isolated = false, run } = {}) {
  const pin = journalDatabasePin(value, isolated);
  const docker = run ?? localJournalDocker();
  return async (query) => {
    if (typeof query !== "string" || !query || Buffer.byteLength(query) > queryLimit)
      throw unavailable();
    let output;
    try {
      const candidate = await docker(
        ["container", "inspect", "--format", inspect, pin.container],
        undefined,
        32 * 1024,
      );
      verifyPinnedJournalDatabase(pin, JSON.parse(candidate.toString("utf8")));
      output = await docker(
        [
          "exec",
          "--interactive",
          "--user",
          "postgres",
          pin.container,
          "/usr/bin/env",
          "-i",
          "PGCONNECT_TIMEOUT=3",
          "/usr/lib/postgresql/17/bin/psql",
          "-X",
          "-qAt",
          "--no-password",
          "-h",
          "/tmp",
          "-U",
          "postgres",
          "-d",
          "postgres",
          "-v",
          "ON_ERROR_STOP=1",
        ],
        query,
        256 * 1024 + 4096,
      );
      return new TextDecoder("utf-8", { fatal: true }).decode(output);
    } catch {
      throw unavailable();
    } finally {
      output?.fill(0);
    }
  };
}
