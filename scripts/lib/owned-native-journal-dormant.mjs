import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const nativeDormantWebRevision = "a24738ec49b9453ceb4cda49a2288572a2a7a326";
export const nativeDormantPackageRevision = "83344dcf3d47b092323f8a946e16d22d1b88eb69";
export const nativeDormantManifest =
  "e8c71af61cecdcf2a193f6cc9d0785a5c29e20c5f6b7c96ba2a525e0810d5ad2";
export const nativeDormantLabel = "winesnap.native-journal-stage";
const dormantPins = new Map([
  [nativeDormantManifest, { revision: nativeDormantPackageRevision, files: 7 }],
  // The earlier reviewed pairing remains verifiable, but no new refresh selects it.
  [
    "de217f00033d168c61ec89c0db4491a989620e44c72bc293f80e30e46b8b4e72",
    { revision: "8f7cc8e0770274d1ce8ca7920d207daca1b58a8f", files: 4 },
  ],
]);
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
  assert.ok(dormantPins.has(marker), "Unreviewed native journal package marker");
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

export async function verifyStagedNativeJournal(root, marker = nativeDormantManifest) {
  const pin = dormantPins.get(marker);
  assert.ok(pin, "Unreviewed native journal package marker");
  const pwsh = join(
    homedir(),
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
  );
  const bundle = join(root, "dist", "dev11-native-host-package-" + pin.revision);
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
      pin.revision,
      "-ManifestSha256",
      marker,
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
    revision: pin.revision,
    files: pin.files,
    installed: false,
  });
}

export async function nativeDormantStartup(web, verifyPackage) {
  const marker = nativeDormantWebMarker(web);
  if (marker === undefined) return;
  try {
    await verifyPackage(marker);
    return "bundle_verified_dormant";
  } catch {
    // Missing candidate artifacts must not stop ordinary WineSnap or open the journal.
    return "bundle_unverified_dormant";
  }
}
