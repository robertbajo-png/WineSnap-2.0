import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const nativeDormantWebRevision = "7ec34768f4ef9c7accdcc0a9f021126df90dd3ae";
export const nativeDormantPackageRevision = "8f7cc8e0770274d1ce8ca7920d207daca1b58a8f";
export const nativeDormantManifest =
  "de217f00033d168c61ec89c0db4491a989620e44c72bc293f80e30e46b8b4e72";
export const nativeDormantLabel = "winesnap.native-journal-stage";
const exec = promisify(execFile);

// Metadata only. This refresh cannot install or remove any native erasure fence.
export const nativeJournalUnboundQuery = `
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '5s';
SELECT to_regnamespace('winesnap_native_erasure') IS NULL
  AND to_regprocedure('public.windows_journal_account_active()') IS NULL
  AND to_regprocedure('public.windows_journal_access(uuid)') IS NULL
  AND to_regprocedure('winesnap_local.native_journal_binding(uuid)') IS NULL
  AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal
    AND tgname IN ('native_journal_hold_before_request','native_journal_purge_before_auth_erasure'));
ROLLBACK;`;

export function nativeDormantWebMarker(web) {
  const marker = web?.Config?.Labels?.[nativeDormantLabel];
  if (marker === undefined) return;
  assert.equal(marker, nativeDormantManifest, "Unreviewed native journal package marker");
  assert.equal(web.Config.Labels["winesnap.private-journal"], "dev11-dormant");
  assert.ok(Array.isArray(web.Config.Env));
  assert.ok(
    web.Config.Env.every((setting) => {
      const equals = setting.indexOf("=");
      const key = setting.slice(0, equals).toUpperCase();
      if (/^(WINESNAP_OWNED_DEV11_|WINESNAP_NATIVE_HOST_)/.test(key)) return false;
      if (["VITE_PRIVATE_JOURNAL_ENABLED", "VITE_OWNED_NATIVE_ERASURE_ENABLED"].includes(key))
        return setting.slice(equals + 1) === "false";
      return true;
    }),
    "Dormant native journal cannot accept activation settings",
  );
  return marker;
}

export async function verifyStagedNativeJournal(root) {
  const pwsh = join(
    homedir(),
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
  );
  const bundle = join(root, "dist", "dev11-native-host-package-" + nativeDormantPackageRevision);
  const { stdout } = await exec(
    pwsh,
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      join(root, "scripts", "run-owned-native-journal-host.ps1"),
      "-Bundle",
      bundle,
      "-Revision",
      nativeDormantPackageRevision,
      "-ManifestSha256",
      nativeDormantManifest,
    ],
    {
      cwd: root,
      env: Object.fromEntries(
        Object.entries(process.env).filter(([key]) =>
          /^(appdata|localappdata|onedrive|onedriveconsumer|onedrivecommercial|systemroot|temp|tmp|userprofile|windir)$/i.test(
            key,
          ),
        ),
      ),
      windowsHide: true,
      timeout: 15_000,
      maxBuffer: 4096,
    },
  );
  assert.deepEqual(JSON.parse(stdout), {
    verified: true,
    revision: nativeDormantPackageRevision,
    files: 4,
    installed: false,
  });
}

export async function nativeDormantStartup(web, verifyPackage) {
  if (!nativeDormantWebMarker(web)) return;
  try {
    await verifyPackage();
    return "bundle_verified_dormant";
  } catch {
    // Missing candidate artifacts must not stop ordinary WineSnap or open the journal.
    return "bundle_unverified_dormant";
  }
}
