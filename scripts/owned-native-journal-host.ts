import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { existsSync, realpathSync } from "node:fs";
import { url as inspectorUrl } from "node:inspector";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { uuid } from "../src/features/private-journal/domain";
import {
  createWindowsJournalArchive,
  windowsJournalArchiveName,
} from "../src/features/private-journal/windows-archive.server";
import {
  openWindowsControlWitness,
  type WindowsControlWitness,
} from "../src/features/private-journal/windows-control-witness.server";
import {
  journalPowerShellEnvironment,
  nativeJournalLaunchRestricted,
} from "../src/features/private-journal/windows-diagnostics.server";
import { createWindowsJournalErasure } from "../src/features/private-journal/windows-erasure.server";
import {
  createWindowsAccountErasureHandler,
  createWindowsJournalRuntime,
} from "../src/features/private-journal/windows-runtime.server";
import { startWindowsJournalMaintenance } from "../src/features/private-journal/windows-scheduler.server";
import {
  openWindowsJournalStore,
  type WindowsJournalStore,
} from "../src/features/private-journal/windows-store.server";
import { openDev11Loopback } from "./lib/owned-dev11-loopback.mjs";
import { createNativeErasureCommands } from "./lib/owned-native-journal-erasure.mjs";
import { preparePrivateJournalExportWriter } from "./lib/owned-private-journal-export.mjs";

const binding = z.strictObject({
  protocol: z.literal("winesnap-native-host-fixture-v1"),
  installation: uuid,
  owner: uuid,
  authOrigin: z.string().regex(/^http:\/\/127\.0\.0\.1:[1-9]\d{4}$/),
  anonKey: z.string().regex(/^[a-zA-Z0-9._-]{20,4096}$/),
  fixtureRun: z.string().regex(/^[a-f0-9]{16}$/),
  pin: z.strictObject({
    mode: z.literal("fixture"),
    backendId: z.string().regex(/^[a-f0-9]{32}$/),
    journalId: uuid,
    container: z.string().regex(/^[a-f0-9]{64}$/),
    image: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    network: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  initialize: z.boolean(),
  intervalMs: z.number().int().min(2500).max(30_000),
  restoreFixtureArchive: z.string().regex(windowsJournalArchiveName).optional(),
});

const refuse = () => new Error("Native host fixture refused");
const fromLauncher = (key: string) => {
  const path = process.env[key] ?? "";
  if (
    !/^[a-z]:\\/i.test(path) ||
    path !== resolve(path) ||
    realpathSync.native(path).toLowerCase() !== path.toLowerCase()
  )
    throw refuse();
  return path;
};
const reply = (data: object) => process.stdout.write(JSON.stringify(data) + "\n");
const restricted = () =>
  nativeJournalLaunchRestricted({
    execArgv: process.execArgv,
    env: process.env,
    report: process.report,
    inspectorListening: inspectorUrl() !== undefined,
  });
let server: Server | undefined;
let store: WindowsJournalStore | undefined;
let witness: WindowsControlWitness | undefined;
let stopMaintenance: (() => Promise<void>) | undefined;

try {
  if (
    process.platform !== "win32" ||
    process.argv.length !== 2 ||
    process.stdin.isTTY ||
    process.stdout.isTTY ||
    !restricted()
  )
    throw refuse();
  const root = fromLauncher("WINESNAP_NATIVE_HOST_FIXTURE_ROOT");
  const witnessRoot = fromLauncher("WINESNAP_NATIVE_HOST_WITNESS_ROOT");
  const ps = fromLauncher("WINESNAP_NATIVE_HOST_POWERSHELL");
  const packageRoot = dirname(fileURLToPath(import.meta.url));
  if (
    !/^dev11-native-host-fixture-[a-f0-9]{32}$/.test(basename(root)) ||
    dirname(root).toLowerCase() !== dirname(packageRoot).toLowerCase() ||
    dirname(witnessRoot).toLowerCase() !== dirname(root).toLowerCase() ||
    basename(witnessRoot) !== basename(root).replace("-fixture-", "-witness-")
  )
    throw refuse();
  const nativeScope = createRequire(import.meta.url)(join(packageRoot, "journal-wer.node")) as {
    verifyProcessScope: () => boolean;
    verifyWitnessScope: (directory: string) => boolean;
  };
  if (
    typeof nativeScope.verifyProcessScope !== "function" ||
    typeof nativeScope.verifyWitnessScope !== "function"
  )
    throw refuse();
  let diagnosticsLost = false;
  function requirePrivateProcessScope() {
    if (diagnosticsLost) throw refuse();
    try {
      if (restricted() && nativeScope.verifyProcessScope() === true) return;
    } catch {
      // Unknown diagnostics are not safe to release from this process.
    }
    diagnosticsLost = true;
    throw refuse();
  }
  requirePrivateProcessScope();
  process.stdout.write("winesnap-native-wer-ready-v1\n");
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    const input = lines[Symbol.asyncIterator]();
    const first = await input.next();
    if (first.done || first.value.length > 8192) throw refuse();
    requirePrivateProcessScope();
    const options = binding.parse(JSON.parse(first.value));
    const { owner, installation, pin, intervalMs, restoreFixtureArchive } = options;
    const port = new URL(options.authOrigin).port;
    if (
      pin.journalId !== installation ||
      pin.backendId !== options.fixtureRun.repeat(2) ||
      Number(port) < 20_000 ||
      (restoreFixtureArchive !== undefined && options.initialize)
    )
      throw refuse();
    const commands = createNativeErasureCommands({
      pin,
      installation,
      owner,
      isolated: true,
      run: undefined,
    });
    const admission = await commands.fixtureHostAdmission();
    if (
      !admission ||
      ((options.initialize || restoreFixtureArchive !== undefined) && admission.state !== "active")
    )
      throw refuse();
    const directory = join(root, "store");
    if (options.initialize === existsSync(join(directory, "journal-native.sqlite"))) throw refuse();
    const vaultRoot = join(root, "vault");
    const keyRoot = join(root, "key");
    const exportRoot = join(root, "exports");
    const witnessDirectory = join(witnessRoot, "control");
    const witnessKeyRoot = join(witnessRoot, "key");
    const library = join(packageRoot, "lib", "owned-private-journal-vault.ps1");
    const werLibrary = join(packageRoot, "lib", "owned-native-journal-wer.ps1");
    const copyLibrary = join(packageRoot, "lib", "owned-native-journal-copy-scope.ps1");
    const archiveWorker = join(packageRoot, "run-owned-native-journal-archive.ps1");
    const environment = journalPowerShellEnvironment();
    const native = (command: string, path: string, folder: boolean) => {
      requirePrivateProcessScope();
      const output = execFileSync(
        ps,
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `$ErrorActionPreference='Stop'; . $env:WSJ_WER; Enter-NativeJournalWerScope; . $env:WSJ_LIB; . $env:WSJ_COPY; ${command}`,
        ],
        {
          env: {
            ...environment,
            WSJ_WER: werLibrary,
            WSJ_COPY: copyLibrary,
            WSJ_LIB: library,
            WSJ_PATH: path,
            WSJ_FOLDER: folder ? "yes" : "no",
            WSJ_INSTALLATION: installation,
            WSJ_OWNER: owner,
          },
          windowsHide: true,
          stdio: ["ignore", "pipe", "ignore"],
          maxBuffer: 4096,
          timeout: 15_000,
        },
      );
      try {
        requirePrivateProcessScope();
        return output;
      } catch (error) {
        output.fill(0);
        throw error;
      }
    };
    const verifyPath = (path: string, folder: boolean) => {
      if (
        folder
          ? ![directory, exportRoot, witnessDirectory].includes(path)
          : ![directory, witnessDirectory].includes(dirname(path))
      )
        throw refuse();
      native(
        "if ($env:WSJ_FOLDER -eq 'yes') { $null=Assert-OwnedNativeJournalCopyDirectory $env:WSJ_PATH } else { $null=Assert-OwnedJournalPrivate $env:WSJ_PATH $false }",
        path,
        folder,
      );
    };
    const witnessKey = native(
      [
        "if (-not [Console]::IsOutputRedirected) { exit 1 }",
        "$null=Assert-OwnedNativeJournalCopyDirectory $env:WSJ_PATH",
        "$key=Read-OwnedJournalWitnessKey $env:WSJ_PATH $env:WSJ_INSTALLATION $env:WSJ_OWNER",
        "try { [Console]::OpenStandardOutput().Write($key,0,$key.Length) }",
        "finally { [Array]::Clear($key,0,$key.Length) }",
      ].join("\n"),
      witnessKeyRoot,
      true,
    );
    try {
      native("Assert-OwnedNativeJournalWitnessScope $env:WSJ_PATH", witnessDirectory, true);
      witness = openWindowsControlWitness({
        directory: witnessDirectory,
        installation,
        owner,
        key: witnessKey,
        verifyPath,
        verifyWitnessScope(path) {
          requirePrivateProcessScope();
          return path === witnessDirectory && nativeScope.verifyWitnessScope(path) === true;
        },
        initialize: options.initialize,
      });
    } finally {
      witnessKey.fill(0);
    }
    const sealed = native(
      `
      if (-not [Console]::IsOutputRedirected) { exit 1 }
      $null=Assert-OwnedNativeJournalCopyDirectory $env:WSJ_PATH
      $null=Assert-OwnedNativeJournalCopyDirectory (Join-Path $env:WSJ_PATH 'archives')
      $key=Open-OwnedJournalVault $env:WSJ_PATH $env:WSJ_INSTALLATION
      try { [Console]::OpenStandardOutput().Write($key.Key,0,$key.Key.Length) }
      finally { Close-OwnedJournalVault $key }
    `,
      keyRoot,
      true,
    );
    try {
      store = openWindowsJournalStore({
        directory,
        owner,
        installation,
        key: sealed,
        verifyPath,
        witness,
        verifyStoreScope(path) {
          if (path !== directory) throw refuse();
          native("Assert-OwnedNativeJournalStoreScope $env:WSJ_PATH", path, true);
        },
        initialize: options.initialize,
      });
    } finally {
      sealed.fill(0);
    }
    const confirmed = await commands.fixtureHostAdmission();
    if (
      !confirmed ||
      confirmed.state !== admission.state ||
      confirmed.operation !== admission.operation ||
      !store.verifyWitnessedHold(owner) ||
      (admission.state === "erasing" && store.erasureState(owner)?.id !== admission.operation)
    )
      throw refuse();
    const activeFixtureOwner = async () =>
      (await commands.fixtureHostAdmission())?.state === "active";
    const archive = createWindowsJournalArchive({
      powershell: ps,
      worker: archiveWorker,
      vaultRoot,
      installation,
      owner,
      currentStore: () => store,
      verifyCurrentControl: async (authority) =>
        restoreFixtureArchive !== undefined &&
        (await activeFixtureOwner()) &&
        witness?.isCurrent(authority) === true,
    });
    if (restoreFixtureArchive !== undefined) {
      // One-shot fixture recovery cannot open an HTTP listener or resume journal access.
      const restored = await archive.restore(restoreFixtureArchive);
      if (!restored.completed || !(await activeFixtureOwner()) || !store.verifyWitnessedHold(owner))
        throw refuse();
      reply({ event: "fixture-restored", goals: restored.goals, readings: restored.readings });
    } else {
      const erasure = createWindowsJournalErasure({
        ...commands,
        owner,
        currentStore: () => store,
      });
      const identity = {
        fixtureBuildKey: "sb_publishable_runtime_check_not_a_real_key",
        fixtureRun: options.fixtureRun,
        authOrigin: options.authOrigin,
        anonKey: options.anonKey,
        proof: randomBytes(32).toString("hex"),
        enabled: true,
        installation,
        owner,
      };
      const writeExport = await preparePrivateJournalExportWriter(
        exportRoot,
        async (path, signal) => {
          signal.throwIfAborted();
          verifyPath(path, true);
        },
      );
      server = await openDev11Loopback({
        proof: identity.proof,
        port: 0,
        pageOrigin: "http://127.0.0.1:5291",
        writeExport,
        localHandler: createWindowsJournalRuntime({ ...identity, store }),
        eraseAccount: createWindowsAccountErasureHandler({ ...identity, owner, erasure }),
        upstream: undefined,
      });
      const address = server.address();
      if (!address || typeof address === "string") throw refuse();
      reply({ event: "ready", port: address.port });
      stopMaintenance = startWindowsJournalMaintenance({
        retryErasure: erasure.retry,
        tickArchive: archive.tick,
        intervalMs,
        retryMs: intervalMs,
        report: (result) => reply({ event: "maintenance", ...result }),
      });
      for (;;) {
        const message = await input.next();
        if (message.done) break;
        const line = message.value;
        if (line === '{"action":"stop"}') break;
        if (line === '{"action":"fixture-release"}') {
          // Never enabled by the installed app or exposed over HTTP.
          if (!(await activeFixtureOwner()) || !store.setHold(false)) throw refuse();
          reply({ event: "fixture-release" });
        } else if (line === '{"action":"fixture-resume"}') {
          if (
            options.initialize ||
            !(await activeFixtureOwner()) ||
            !store.setHold(true) ||
            !(await store.releaseColdHold(owner))
          )
            throw refuse();
          reply({ event: "fixture-resume" });
        } else throw refuse();
      }
    }
  } finally {
    lines.close();
    process.stdin.destroy();
  }
} catch {
  process.exitCode = 1;
} finally {
  try {
    store?.setHold(true);
  } catch {
    process.exitCode = 1;
  }
  if (server?.listening) {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
  await stopMaintenance?.();
  store?.close();
  witness?.close();
  if (!process.exitCode) reply({ event: "stopped" });
}
