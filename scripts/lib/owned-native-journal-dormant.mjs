import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const nativeDormantWebRevision = "3bd9a3571a48aa6dc5c6ed55037abeb937e4c10b";
export const nativeDormantPackageRevision = nativeDormantWebRevision;
export const nativeDormantManifest =
  "9b3e3451f108195c32457c040b824913adb7dce78313e8b04ff039ed026529d3";
export const nativeDormantLabel = "winesnap.native-journal-stage";
export const nativeDormantSourceLabel = "winesnap.native-journal-web-source";
export const nativeDormantBuildLabel = "winesnap.native-journal-build";
export const nativeDormantRehearsalLabel = "winesnap.rehearsal-native-candidate";
export const nativeDormantImageInspectFormat =
  '{"Id":{{json .Id}},"Config":{"Labels":{{json .Config.Labels}},"Env":{{json .Config.Env}}}}';
export const nativeDormantBuildLabels = Object.freeze({
  [nativeDormantLabel]: nativeDormantManifest,
  [nativeDormantSourceLabel]: nativeDormantWebRevision,
  [nativeDormantBuildLabel]: "owned",
});
const dormantPins = new Map([
  [
    nativeDormantManifest,
    { revision: nativeDormantPackageRevision, files: 7, paired: true, owned: true },
  ],
  // The earlier reviewed pairings remain verifiable, but no new refresh selects them.
  [
    "af2c907df2f8fd32bf832cb8aa34cb40b915e447b099b1190c0b0184a1dbc89b",
    { revision: "020f490ac1c4e7ce59e98c0a8fed49c9849151cd", files: 7, paired: true, owned: true },
  ],
  [
    "2211888d6ba8e0f93c13a3561f8a9862b7b386d8e48f67f0a2bb788b30c2714d",
    { revision: "147bd28e8f22356342b74dda82d75783d699098d", files: 7, paired: true, owned: true },
  ],
  [
    "8c9dbe948253c42251907d9f888040e9e16b2c0a2e2e7fc5941c42ffa8e11303",
    { revision: "69a73dc9175d1e2362fc2366d63459f8c434c141", files: 7, paired: true, owned: true },
  ],
  [
    "e5f551e7ed255987f5505d8d8e02c7ec0b1956bb40a31290b80f276c2a2ca2eb",
    { revision: "2793a3db8c0909e02e8c72aceb97c466fbf2ae11", files: 7, paired: true },
  ],
  [
    "e8c71af61cecdcf2a193f6cc9d0785a5c29e20c5f6b7c96ba2a525e0810d5ad2",
    { revision: "83344dcf3d47b092323f8a946e16d22d1b88eb69", files: 7 },
  ],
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
  AND to_regprocedure('public.windows_journal_session_access(uuid)') IS NULL
  AND to_regprocedure('winesnap_local.native_journal_binding(uuid)') IS NULL
  AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal
    AND tgname IN ('native_journal_hold_before_request','native_journal_purge_before_auth_erasure'));
ROLLBACK;`;

export function requireNativeDormantBuildLabels(labels) {
  requireNoRehearsalLabels(labels);
  requireExactNativeDormantBuildLabels(labels, nativeDormantBuildLabels);
}

function requireNoRehearsalLabels(labels) {
  assert.ok(
    !Object.keys(labels ?? {}).some((key) => /^winesnap\.rehearsal(?:-|$)/i.test(key)),
    "Native dormant delivery refuses rehearsal images",
  );
}

export function requireExactNativeDormantBuildLabels(labels, expected) {
  assert.ok(
    expected[nativeDormantLabel] &&
      expected[nativeDormantSourceLabel] &&
      Object.entries(expected).every(([key, value]) => labels?.[key] === value),
    "Native dormant build labels do not match the reviewed pair",
  );
}

export function exactNativeDormantWebMarker(web, expected) {
  const labels = web?.Config?.Labels;
  assert.equal(labels?.[nativeDormantLabel], expected[nativeDormantLabel]);
  assert.equal(
    labels?.[nativeDormantSourceLabel],
    expected[nativeDormantSourceLabel],
    "Native dormant web source does not match the reviewed pair",
  );
  requireExactNativeDormantBuildLabels(labels, expected);
  assertNativeDormantRuntime(web);
  return labels[nativeDormantLabel];
}

export function nativeDormantWebMarker(web) {
  const labels = web?.Config?.Labels;
  const marker = labels?.[nativeDormantLabel];
  const source = labels?.[nativeDormantSourceLabel];
  if (marker === undefined) {
    assert.equal(source, undefined, "Native dormant web source has no package marker");
    assert.equal(
      labels?.[nativeDormantBuildLabel],
      undefined,
      "Native dormant build has no package marker",
    );
    return;
  }
  requireNoRehearsalLabels(labels);
  const pin = dormantPins.get(marker);
  assert.ok(pin, "Unreviewed native journal package marker");
  assert.equal(
    source,
    pin.paired ? pin.revision : undefined,
    "Native dormant web source does not match the reviewed pair",
  );
  assert.equal(
    labels[nativeDormantBuildLabel],
    pin.owned ? "owned" : undefined,
    "Native dormant web build does not match the reviewed pair",
  );
  assertNativeDormantRuntime(web);
  return marker;
}

function assertNativeDormantRuntime(web) {
  const { Labels: labels, Env: env } = web.Config;
  assert.equal(labels["winesnap.private-journal"], "dev11-dormant");
  requireNativeDormantEnvironment(env);
}

export function requireNativeDormantEnvironment(env) {
  assert.ok(
    Array.isArray(env) &&
      env.every((setting) => {
        if (typeof setting !== "string") return false;
        const equals = setting.indexOf("=");
        const key = (equals < 0 ? setting : setting.slice(0, equals)).toUpperCase();
        if (/^(WINESNAP_OWNED_DEV11_|WINESNAP_NATIVE_HOST_)/.test(key)) return false;
        if (["VITE_PRIVATE_JOURNAL_ENABLED", "VITE_OWNED_NATIVE_ERASURE_ENABLED"].includes(key))
          return equals >= 0 && setting.slice(equals + 1) === "false";
        return true;
      }),
    "Dormant native journal cannot accept activation settings",
  );
}

export async function verifyStagedNativeJournal(root, marker = nativeDormantManifest) {
  const pin = dormantPins.get(marker);
  assert.ok(pin, "Unreviewed native journal package marker");
  return verifyNativeJournalBundle(root, marker, pin);
}

export async function verifyNativeJournalBundle(root, marker, pin) {
  assert.match(marker, /^[a-f0-9]{64}$/);
  assert.match(pin.revision, /^[a-f0-9]{40}$/);
  assert.ok([4, 7].includes(pin.files));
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
  return verifyNativeDormantStartupPackage(marker, verifyPackage);
}

export async function verifyNativeDormantStartupPackage(marker, verifyPackage) {
  try {
    await verifyPackage(marker);
    return "bundle_verified_dormant";
  } catch {
    // Missing candidate artifacts must not stop ordinary WineSnap or open the journal.
    return "bundle_unverified_dormant";
  }
}
