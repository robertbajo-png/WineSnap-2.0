import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, rmdir, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  createPrivateJournalExportWriter,
  privateJournalExportName,
  verifyWindowsPrivateJournalExportDirectory,
} from "./owned-private-journal-export.mjs";

const exec = promisify(execFile);
const vault = fileURLToPath(new URL("./owned-private-journal-vault.ps1", import.meta.url));

function windowsFixture(command, target) {
  const pwsh = join(
    homedir(),
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
  );
  return exec(
    pwsh,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `$ErrorActionPreference='Stop'; . $env:WINESNAP_FIXTURE_LIB; ${command}`,
    ],
    {
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([name]) =>
            /^(?:path|pathext|systemroot|windir|temp|tmp|userprofile|localappdata|onedrive\w*)$/i.test(
              name,
            ),
          ),
        ),
        WINESNAP_FIXTURE_LIB: vault,
        WINESNAP_FIXTURE_PATH: target,
      },
      timeout: 30000,
      maxBuffer: 8192,
      windowsHide: true,
    },
  );
}

export async function openPrivateJournalExportFixture(parent) {
  assert.equal(process.platform, "win32");
  parent = resolve(parent);
  assert.equal((await realpath(parent)).toLowerCase(), parent.toLowerCase());
  const directory = join(parent, "export-fixture-" + randomUUID());
  const inherited = join(directory, "inherited");
  let inheritedCreated = false;
  const close = async () => {
    const found = await lstat(directory).catch((error) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (!found) return;
    assert.ok(found.isDirectory());
    assert.equal((await realpath(directory)).toLowerCase(), directory.toLowerCase());
    if (inheritedCreated) await rmdir(inherited);
    for (const name of await readdir(directory)) {
      assert.ok(privateJournalExportName.test(name));
      await unlink(join(directory, name));
    }
    await rmdir(directory);
  };
  try {
    await windowsFixture("$null=New-OwnedJournalDirectory $env:WINESNAP_FIXTURE_PATH", directory);
    await verifyWindowsPrivateJournalExportDirectory(directory, AbortSignal.timeout(20000));
    await mkdir(inherited);
    inheritedCreated = true;
    await assert.rejects(() =>
      verifyWindowsPrivateJournalExportDirectory(inherited, AbortSignal.timeout(20000)),
    );
  } catch (error) {
    await close();
    throw error;
  }
  return {
    write: createPrivateJournalExportWriter(directory, verifyWindowsPrivateJournalExportDirectory),
    async read(name) {
      assert.ok(privateJournalExportName.test(name));
      assert.deepEqual((await readdir(directory)).sort(), ["inherited", name]);
      const path = join(directory, name);
      await windowsFixture(
        "$null=Assert-OwnedJournalPrivate $env:WINESNAP_FIXTURE_PATH $false",
        path,
      );
      return JSON.parse(await readFile(path, "utf8"));
    },
    close,
  };
}
