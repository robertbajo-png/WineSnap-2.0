import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { uuid } from "../src/features/private-journal/domain";
import {
  createWindowsJournalArchive,
  windowsJournalArchiveName,
} from "../src/features/private-journal/windows-archive.server";
import { openWindowsControlWitness } from "../src/features/private-journal/windows-control-witness.server";
import {
  openWindowsJournalStore,
  type WindowsJournalStore,
} from "../src/features/private-journal/windows-store.server";

assert.equal(process.platform, "win32");
const repo = realpathSync.native(fileURLToPath(new URL("../", import.meta.url)));
assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(repo));
mkdirSync(join(repo, "dist"), { recursive: true });
const out = realpathSync.native(join(repo, "dist"));
assert.equal(out.toLowerCase(), join(repo, "dist").toLowerCase());
assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(out));
const modeSchema = z.enum(["before_commit", "after_commit", "erasure"]);
type Mode = z.infer<typeof modeSchema>;
const bindingSchema = z.strictObject({
  owner: uuid,
  installation: uuid,
  storeKey: z.string().regex(/^[a-f0-9]{64}$/),
  witnessKey: z.string().regex(/^[a-f0-9]{64}$/),
});
type Binding = z.infer<typeof bindingSchema>;
const testEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) =>
    /^(appdata|localappdata|onedrive|onedrivecommercial|onedriveconsumer|path|systemroot|temp|tmp|userprofile|windir)$/i.test(
      name,
    ),
  ),
);

function fixtureRoot(path: string) {
  assert.equal(resolve(path), realpathSync.native(path));
  assert.equal(dirname(path), out);
  assert.match(basename(path), /^dev11-continuity-fixture-[a-f0-9]{32}$/);
  return path;
}

function openPair(root: string, binding: Binding, initialize: boolean, mode?: Mode) {
  fixtureRoot(root);
  const { installation, owner } = binding;
  const directory = join(root, "store");
  const witnessDir = join(root, "witness");
  const verify = (path: string, isDirectory: boolean) => {
    assert.ok(
      path === directory || path === witnessDir || [directory, witnessDir].includes(dirname(path)),
    );
    assert.equal(realpathSync.native(path).toLowerCase(), path.toLowerCase());
    assert.equal(lstatSync(path).isDirectory(), isDirectory);
  };
  const witnessSecret = Buffer.from(binding.witnessKey, "hex");
  const storeSecret = Buffer.from(binding.storeKey, "hex");
  let witness: ReturnType<typeof openWindowsControlWitness> | undefined;
  try {
    witness = openWindowsControlWitness({
      directory: witnessDir,
      installation,
      owner,
      initialize,
      key: witnessSecret,
      verifyPath: verify,
      verifyWitnessScope(path) {
        verify(path, true);
        return true;
      },
    });
    const journalEvidence = witness;
    let prepared: string | undefined;
    const stopAtBoundary = () => {
      writeSync(1, "boundary\n");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
      throw new Error("Synthetic process unexpectedly resumed");
    };
    const store = openWindowsJournalStore({
      directory,
      installation,
      owner,
      initialize,
      key: storeSecret,
      verifyPath: verify,
      verifyStoreScope: (path) => verify(path, true),
      witness: {
        ...journalEvidence,
        prepare(previous, next) {
          journalEvidence.prepare(previous, next);
          prepared = next;
          if (mode === "before_commit") stopAtBoundary();
        },
        confirmCommitted(expected) {
          if (mode && expected === prepared) stopAtBoundary();
          return journalEvidence.confirmCommitted(expected);
        },
      },
    });
    return {
      store,
      witness: journalEvidence,
      close() {
        store.close();
        journalEvidence.close();
      },
    };
  } catch (error) {
    witness?.close();
    throw error;
  } finally {
    witnessSecret.fill(0);
    storeSecret.fill(0);
  }
}

function tick(store: WindowsJournalStore) {
  const attempt = store.beginMaintenance();
  assert.ok(attempt);
  assert.notEqual(store.pruneMaintenance(attempt), undefined);
  assert.equal(store.passMaintenance(attempt), true);
}

function result(store: WindowsJournalStore, owner: string, input: object = { action: "read" }) {
  const outcome = store.command(owner, input);
  if (outcome.status !== 200) assert.fail("Synthetic journal command did not complete");
  return outcome;
}

function loseFixtureContent(file: string) {
  const fixtureDb = new DatabaseSync(file);
  try {
    fixtureDb.exec("DELETE FROM journal WHERE slot = 'content'");
  } finally {
    fixtureDb.close();
  }
}

function seed(store: WindowsJournalStore, owner: string) {
  assert.equal(store.setHold(false), true);
  tick(store);
  const initial = result(store, owner).state;
  const enabled = result(store, owner, {
    action: "enable",
    feature: "readings",
    notice: 1,
    revision: initial.readingsChoice.revision,
  }).state;
  const saved = result(store, owner, {
    action: "addReading",
    revision: enabled.readingsChoice.revision,
    reading: {
      method: "breath",
      unit: "ppm",
      value: "744.731",
      at: new Date(Date.now() - 15000).toISOString().replace(/\.\d{3}Z$/, "Z"),
    },
  }).state;
  assert.equal(saved.readings.length, 1);
}

function stopChild(root: string, binding: Binding, mode: Mode) {
  return new Promise<void>((complete, fail) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", fileURLToPath(import.meta.url), "--interrupt-fixture", root, mode],
      { cwd: repo, env: testEnv, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
    );
    let output = "";
    let terminatedAtBoundary = false;
    const timeout = setTimeout(() => child.kill(), 30_000);
    child.stdin.on("error", () => {});
    child.stdout.setEncoding("utf8").on("data", (part: string) => {
      output += part;
      if (output === "boundary\n") terminatedAtBoundary = child.kill();
      else if (output.length > 9) child.kill();
    });
    child.once("error", () => fail(new Error("Synthetic journal process unavailable")));
    child.once("close", (code) => {
      clearTimeout(timeout);
      if (terminatedAtBoundary && code !== 0) complete();
      else fail(new Error("Synthetic journal process missed its interruption boundary"));
    });
    child.stdin.end(JSON.stringify(binding));
  });
}

async function assertHeld(store: WindowsJournalStore, owner: string) {
  assert.equal(store.setHold(false), false);
  assert.equal(await store.releaseColdHold(owner, () => true), false);
  assert.throws(() => store.command(owner, { action: "read" }), /continuity unavailable/);
  assert.throws(
    () =>
      store.command(owner, {
        action: "export",
        goalRevision: randomUUID(),
        readingsRevision: randomUUID(),
      }),
    /continuity unavailable/,
  );
  assert.equal(store.prepareArchiveRestore(owner), undefined);
  assert.equal(store.holdErasure(owner), undefined);
}

if (process.argv[2] === "--interrupt-fixture") {
  try {
    assert.equal(process.argv.length, 5);
    const root = fixtureRoot(process.argv[3]);
    const mode = modeSchema.parse(process.argv[4]);
    const binding = bindingSchema.parse(JSON.parse(readFileSync(0, "utf8")));
    const pair = openPair(root, binding, false, mode);
    assert.equal(await pair.store.releaseColdHold(binding.owner), true);
    tick(pair.store);
    if (mode === "erasure") pair.store.holdErasure(binding.owner);
    else {
      const { state } = result(pair.store, binding.owner);
      result(pair.store, binding.owner, {
        action: "disable",
        feature: "readings",
        revision: state.readingsChoice.revision,
      });
    }
    pair.close();
  } catch {
    process.exitCode = 1;
  }
} else {
  assert.equal(process.argv.length, 2);
  const report: Record<string, unknown> = { synthetic: true, installed: false };
  const roots: string[] = [];
  const ps = join(
    homedir(),
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
  );
  const vault = join(repo, "scripts", "lib", "owned-private-journal-vault.ps1");
  const native = (root: string, archiveInstallation = "") =>
    execFileSync(
      ps,
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `
        $ErrorActionPreference='Stop'
        . $env:FIXTURE_LIB
        $null=New-OwnedJournalDirectory $env:FIXTURE_ROOT
        foreach ($name in 'store','witness') { $null=New-OwnedJournalDirectory (Join-Path $env:FIXTURE_ROOT $name) }
        if ($env:FIXTURE_ARCHIVE_INSTALLATION) {
          Initialize-OwnedJournalVault (Join-Path $env:FIXTURE_ROOT 'vault') $env:FIXTURE_ARCHIVE_INSTALLATION -Native
        }
      `,
      ],
      {
        cwd: repo,
        env: {
          ...testEnv,
          FIXTURE_LIB: vault,
          FIXTURE_ROOT: root,
          FIXTURE_ARCHIVE_INSTALLATION: archiveInstallation,
        },
        timeout: 15_000,
        windowsHide: true,
        stdio: "ignore",
      },
    );
  function createFixture(withArchive = false) {
    const root = join(out, "dev11-continuity-fixture-" + randomUUID().replaceAll("-", ""));
    const binding = {
      owner: randomUUID(),
      installation: randomUUID(),
      storeKey: randomBytes(32).toString("hex"),
      witnessKey: randomBytes(32).toString("hex"),
    };
    roots.push(root);
    native(root, withArchive ? binding.installation : "");
    return { root: fixtureRoot(root), binding, file: join(root, "store", "journal-native.sqlite") };
  }
  try {
    for (const mode of modeSchema.options) {
      report.phase = mode;
      const { root, binding, file } = createFixture();
      let pair = openPair(root, binding, true);
      let prior: Buffer | undefined;
      let committed: Buffer | undefined;
      try {
        seed(pair.store, binding.owner);
        pair.close();
        prior = readFileSync(file);
        await stopChild(root, binding, mode);
        pair = openPair(root, binding, false);
        if (mode === "before_commit") {
          await assertHeld(pair.store, binding.owner);
          const attempt = pair.store.beginMaintenance();
          assert.ok(attempt);
          assert.equal(pair.store.pruneMaintenance(attempt), 0);
          assert.equal(pair.store.capture(binding.owner, attempt), null);
          assert.equal(pair.store.passMaintenance(attempt), false);
          report.preCommitInterruptionKeptOldProofBlocked = true;
        } else if (mode === "after_commit") {
          assert.throws(
            () => pair.store.command(binding.owner, { action: "read" }),
            /continuity unavailable/,
          );
          pair.close();
          committed = readFileSync(file);
          assert.deepEqual(readdirSync(dirname(file)), ["journal-native.sqlite"]);
          writeFileSync(file, prior);
          pair = openPair(root, binding, false);
          await assertHeld(pair.store, binding.owner);
          pair.close();
          assert.deepEqual(readdirSync(dirname(file)), ["journal-native.sqlite"]);
          writeFileSync(file, committed);
          pair = openPair(root, binding, false);
          assert.equal(await pair.store.releaseColdHold(randomUUID()), false);
          assert.equal(await pair.store.releaseColdHold(binding.owner), true);
          assert.equal(result(pair.store, binding.owner).maintenancePaused, true);
          tick(pair.store);
          const { state } = result(pair.store, binding.owner);
          assert.equal(state.readingsChoice.enabled, false);
          assert.deepEqual(state.readings, []);
          report.postCommitInterruptionRecoveredOnlyTheExactWithdrawal = true;
        } else {
          assert.equal(await pair.store.releaseColdHold(binding.owner), false);
          const pending = pair.store.erasureState(binding.owner);
          assert.ok(pending && !pending.purged);
          assert.equal(pair.store.purgeErasure(binding.owner, pending.id), true);
          assert.equal(pair.store.acknowledgeErasure(binding.owner, pending.id), true);
          assert.equal(pair.store.erasureState(binding.owner)?.acknowledged, true);
          assert.equal(pair.store.command(binding.owner, { action: "read" }).status, 403);
          report.interruptedAccountErasureResumedWithoutOpeningJournal = true;
        }
      } finally {
        prior?.fill(0);
        committed?.fill(0);
        pair.close();
      }
    }
    report.phase = "withdraw_without_restoring_lost_content";
    const { root, binding, file } = createFixture(true);
    const { owner, installation } = binding;
    let pair = openPair(root, binding, true);
    try {
      seed(pair.store, owner);
      const goal = result(pair.store, owner, {
        action: "enable",
        feature: "goal",
        notice: 1,
        revision: result(pair.store, owner).state.goalChoice.revision,
      });
      const savedGoal = { period: "meal", grams: "30" };
      result(pair.store, owner, {
        action: "setGoal",
        revision: goal.state.goalChoice.revision,
        goal: savedGoal,
      });
      const vaultRoot = join(root, "vault");
      const archive = createWindowsJournalArchive({
        powershell: ps,
        worker: join(repo, "scripts", "run-owned-native-journal-archive.ps1"),
        vaultRoot,
        owner,
        installation,
        currentStore: () => pair.store,
        verifyCurrentControl: (authority) => pair.witness.isCurrent(authority),
      });
      const capture = await archive.tick();
      assert.ok(capture.healthPublished && "archiveWritten" in capture && capture.archiveWritten);
      const [sealed, ...rest] = readdirSync(join(vaultRoot, "archives"));
      assert.match(sealed, windowsJournalArchiveName);
      assert.deepEqual(rest, []);
      pair.close();
      loseFixtureContent(file);

      pair = openPair(root, binding, false);
      const held = result(pair.store, owner);
      assert.equal(held.maintenancePaused, true);
      assert.equal(held.state.goal, null);
      assert.deepEqual(held.state.readings, []);
      const previous = pair.store.prepareArchiveRestore(owner);
      assert.ok(previous && pair.witness.isCurrent(previous.authority));
      const withdrawn = result(pair.store, owner, {
        action: "disable",
        feature: "readings",
        revision: held.state.readingsChoice.revision,
      });
      assert.equal(withdrawn.maintenancePaused, true);
      assert.equal(withdrawn.state.readingsChoice.enabled, false);
      assert.equal(pair.witness.isCurrent(previous.authority), false);
      const readback = new DatabaseSync(file, { readOnly: true });
      try {
        assert.equal(
          readback.prepare("SELECT 1 FROM journal WHERE slot = 'content'").get(),
          undefined,
        );
      } finally {
        readback.close();
      }
      assert.deepEqual(await archive.restore(sealed), { completed: true, goals: 1, readings: 0 });
      assert.equal(await pair.store.releaseColdHold(owner), true);
      assert.equal(result(pair.store, owner).maintenancePaused, true);
      tick(pair.store);
      const recognized = result(pair.store, owner).state;
      assert.deepEqual(recognized.goal, savedGoal);
      assert.deepEqual(recognized.readings, []);
      assert.equal(recognized.readingsChoice.enabled, false);
      report.withdrewBeforeRestoringEncryptedBackup = true;
      report.encryptedBackupRestoredOnlyStillPermittedGoal = true;

      report.phase = "start_empty_after_both_purposes_withdrawn";
      pair.close();
      loseFixtureContent(file);
      pair = openPair(root, binding, false);
      assert.equal(await pair.store.releaseColdHold(owner), false);
      const readHeld = result(pair.store, owner);
      const withdrawnGoal = result(pair.store, owner, {
        action: "disable",
        feature: "goal",
        revision: readHeld.state.goalChoice.revision,
      });
      assert.equal(withdrawnGoal.state.goalChoice.enabled, false);
      assert.equal(withdrawnGoal.state.readingsChoice.enabled, false);
      assert.equal(await pair.store.releaseColdHold(owner), true);
      assert.equal(result(pair.store, owner).maintenancePaused, true);
      tick(pair.store);
      const emptyState = result(pair.store, owner).state;
      assert.equal(emptyState.goalChoice.enabled, false);
      assert.equal(emptyState.readingsChoice.enabled, false);
      assert.equal(emptyState.goal, null);
      assert.deepEqual(emptyState.readings, []);
      report.bothWithdrawalsAllowedAnEmptyRestartWithoutBackup = true;

      for (const [feature, choice] of [
        ["goal", emptyState.goalChoice],
        ["readings", emptyState.readingsChoice],
      ] as const) {
        result(pair.store, owner, {
          action: "enable",
          feature,
          revision: choice.revision,
          notice: 1,
        });
      }
      assert.equal(pair.store.setHold(true), true);
      assert.deepEqual(await archive.restore(sealed), { completed: true, goals: 0, readings: 0 });
      assert.equal(pair.store.setHold(false), true);
      tick(pair.store);
      const newChoices = result(pair.store, owner).state;
      assert.equal(newChoices.goalChoice.enabled, true);
      assert.equal(newChoices.readingsChoice.enabled, true);
      assert.equal(newChoices.goal, null);
      assert.deepEqual(newChoices.readings, []);
      report.freshChoicesCouldNotRestoreWithdrawnBackup = true;
    } finally {
      pair.close();
    }
    report.completed = true;
  } catch (error) {
    report.completed = false;
    report.errorKind = error instanceof Error ? error.name : "unknown";
    if (error instanceof Error)
      report.checkLine = Number(
        /check-isolated-native-continuity\.ts:(\d+)/.exec(error.stack ?? "")?.[1] ?? 0,
      );
  } finally {
    try {
      for (const path of roots) {
        if (!lstatSync(path, { throwIfNoEntry: false })) continue;
        const root = fixtureRoot(path);
        for (const [part, stem] of [
          ["store", /^journal-native\.sqlite(?:-wal|-shm|-journal)?$/],
          ["witness", /^journal-witness\.sqlite(?:-wal|-shm|-journal)?$/],
          [join("vault", "archives"), windowsJournalArchiveName],
          ["vault", /^(anchor\.dpapi|operation\.lock|pending-[a-f0-9]{32}\.sealed)$/],
        ] as const) {
          const directory = join(root, part);
          if (!lstatSync(directory, { throwIfNoEntry: false })) continue;
          assert.equal(realpathSync.native(directory), directory);
          for (const name of readdirSync(directory)) {
            assert.match(name, stem);
            const file = join(directory, name);
            assert.ok(lstatSync(file).isFile());
            unlinkSync(file);
          }
          rmdirSync(directory);
        }
        rmdirSync(root);
      }
      report.cleaned = true;
    } catch {
      report.cleaned = false;
    }
    console.log(JSON.stringify(report));
    if (!report.completed || !report.cleaned) process.exitCode = 1;
  }
}
