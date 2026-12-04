import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { get } from "node:http";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { ownedScope } from "./lib/owned-backend.mjs";
import {
  nativeDormantBuildLabel,
  nativeDormantLabel,
  nativeDormantManifest,
  nativeDormantRehearsalLabel,
  nativeDormantSourceLabel,
  nativeDormantWebRevision,
  verifyStagedNativeJournal,
} from "./lib/owned-native-journal-dormant.mjs";
import { requirePantryPaused } from "./lib/owned-pantry-preflight.mjs";
import {
  journalDeliveryLabel,
  journalExportPriorWebImage,
  journalLabelKey,
} from "./lib/owned-private-journal-delivery.mjs";
import { hostVolumeEvidence } from "./lib/owned-private-journal-host-evidence.mjs";
import { ownedConnectorName } from "./lib/owned-tunnel.mjs";
import { readBoundedJson } from "./lib/release-readiness.mjs";

// Evidence from the exact isolated delivery run, independent of the installer selection.
const reviewedPair = {
  revision: "020f490ac1c4e7ce59e98c0a8fed49c9849151cd",
  manifest: "af2c907df2f8fd32bf832cb8aa34cb40b915e447b099b1190c0b0184a1dbc89b",
  image: "sha256:c5402541cd9af4ac84b5475e23f40696817458e9c8279fd4af3942d9e8b04287",
};
const destinations = ["store", "storeKey", "archiveVault", "export"];
const protection = hostVolumeEvidence.pick({ status: true, evidence: true });
const destination = z.object({
  observedScope: z.enum(["exact_directory", "existing_ancestor_only", "unresolved"]),
  privateAcl: z.enum([
    "private_inheritable_acl_observed",
    "private_acl_unverified",
    "not_provisioned",
    "unknown",
  ]),
  cloudFiles: z.enum(["inside_registered_root", "outside_registered_root", "unknown"]),
  volume: protection,
});
const hostReport = z.object({
  protocol: z.literal("winesnap-native-journal-host-preflight-v2"),
  readOnly: z.literal(true),
  journalActivationEvaluated: z.literal(false),
  tokenScope: z.enum(["administrator", "standard", "unknown"]),
  candidateDirectories: z.object(
    Object.fromEntries(destinations.map((name) => [name, destination])),
  ),
  windowsLocalDumps: z.object({ noObservedOverrides: z.boolean() }),
  windowsPaging: z.object({
    state: z.enum(["reported", "none_reported", "unknown"]),
    volumes: z.array(protection).max(16),
  }),
  windowsSystemDumps: z.object({
    configuredKind: z.enum([
      "disabled",
      "small",
      "kernel",
      "complete_or_active",
      "automatic",
      "unknown",
    ]),
    target: protection.nullish(),
    dedicatedBacking: protection.nullish(),
  }),
  windowsVolumeSnapshots: z.object({ state: z.enum(["present", "none_reported", "unknown"]) }),
  currentUserFileHistory: z.enum([
    "configuration_loaded_scope_unverified",
    "configuration_file_not_found",
    "unknown",
  ]),
  effectiveCrashCapture: z.literal("not_verified"),
  independentBackupAndSyncCoverage: z.literal("not_verified"),
});
const rehearsalLabels = {
  [nativeDormantLabel]: reviewedPair.manifest,
  [nativeDormantSourceLabel]: reviewedPair.revision,
  [nativeDormantRehearsalLabel]: "true",
  "winesnap.rehearsal": "dev11",
  "winesnap.rehearsal-source": reviewedPair.revision,
};

export function assessOwnedDev11Readiness({
  source,
  web,
  tunnelPaused,
  health,
  image,
  packageVerified,
  host,
}) {
  const windows = hostReport.safeParse(host).data ?? null;
  const technical = {
    reviewedSourceAvailableInCleanCheckout: source === true,
    exactRehearsalImageAvailable:
      image?.id === reviewedPair.image &&
      Object.entries(rehearsalLabels).every(([key, value]) => image.labels?.[key] === value),
    configuredInstallerPairMatches:
      nativeDormantWebRevision === reviewedPair.revision &&
      nativeDormantManifest === reviewedPair.manifest,
    stagedNativePackageVerified: packageVerified === true,
    exactInstalledWebDormant:
      web?.name === "/winesnap-owned-web" &&
      web.scope === ownedScope &&
      web.image === journalExportPriorWebImage &&
      web.running === true &&
      web.journal === journalDeliveryLabel &&
      web.pairLabels === "" &&
      web.activationFlags === "",
    ownedTunnelPaused: tunnelPaused === true,
    loopbackHealthOk: health === true,
  };
  const blockers = Object.keys(technical).filter((key) => !technical[key]);
  const exactDirectories = destinations.every(
    (name) => windows?.candidateDirectories[name].observedScope === "exact_directory",
  );
  const verifiedDestinations =
    exactDirectories &&
    destinations.every((name) => {
      const observed = windows.candidateDirectories[name];
      return (
        observed.privateAcl === "private_inheritable_acl_observed" &&
        observed.cloudFiles === "outside_registered_root" &&
        observed.volume.status === "protected"
      );
    });
  return {
    protocol: "winesnap-dev11-readiness-v1",
    readOnly: true,
    installationAuthorized: false,
    activationAuthorized: false,
    candidate: {
      revision: reviewedPair.revision,
      manifest: reviewedPair.manifest,
      rehearsalImage: reviewedPair.image,
      rehearsalImageIsNotInstallable: true,
      configuredInstallerRevision: nativeDormantWebRevision,
      configuredInstallerManifest: nativeDormantManifest,
    },
    technical,
    dormant: {
      technicalPreflightPassed: blockers.length === 0,
      blockers: [
        ...blockers,
        "separate_maintenance_approval_required",
        "fresh_exact_backup_and_isolated_restore_required",
      ],
    },
    realUse: {
      windows,
      blockers: [
        ...(windows ? [] : ["windows_metadata_unverified"]),
        ...(!exactDirectories
          ? ["exact_native_directories_unverified"]
          : verifiedDestinations
            ? []
            : ["destination_acl_sync_or_volume_unverified"]),
        "effective_crash_and_independent_copy_scope_unverified",
        "actual_restart_recovery_unverified",
        "reviewed_notice_rights_and_risk_decisions_required",
        "fresh_owner_binding_and_installed_acceptance_required",
        "separate_real_use_approval_required",
      ],
    },
  };
}

const exec = promisify(execFile);
const env = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      /^(appdata|localappdata|onedrive(?:consumer|commercial)?|path|pathext|systemroot|temp|tmp|userprofile|windir)$/i.test(
        name,
      ),
    ),
  ),
  GIT_OPTIONAL_LOCKS: "0",
};
const field = (name) => `{{json (index .Config.Labels "${name}")}}`;
const unexpectedFlags = ["winesnap_owned_dev11_", "winesnap_native_host_"].map(
  (prefix) =>
    `(and (ge (len $key) ${prefix.length}) (eq (slice $key 0 ${prefix.length}) "${prefix}"))`,
);
for (const key of ["vite_private_journal_enabled", "vite_owned_native_erasure_enabled"])
  unexpectedFlags.push(
    `(and (eq $key "${key}") (or (ne (len $setting) 2) (ne (index $setting 1) "false")))`,
  );
// Project only named labels and a sentinel for unexpected settings, never raw environment values.
const webFormat = `{"name":{{json .Name}},"image":{{json .Image}},"scope":${field("winesnap.scope")},
  "running":{{json .State.Running}},"journal":${field(journalLabelKey)},
  "pairLabels":"{{range $label, $_ := .Config.Labels}}{{if or (eq $label "${nativeDormantLabel}") (eq $label "${nativeDormantSourceLabel}") (eq $label "${nativeDormantBuildLabel}")}}x{{end}}{{end}}",
  "activationFlags":"{{if not .Config.Env}}x{{end}}{{range .Config.Env}}{{$setting := split . "="}}{{$key := lower (index $setting 0)}}{{if or ${unexpectedFlags.join(" ")}}}x{{end}}{{end}}"}`;
const imageFormat = `{"id":{{json .Id}},"labels":{${Object.keys(rehearsalLabels)
  .map((key) => `${JSON.stringify(key)}:${field(key)}`)
  .join(",")}}}`;

async function collect(root) {
  const pwsh = join(
    homedir(),
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
  );
  const docker = join(process.env.LOCALAPPDATA, "Programs/DockerDesktop/resources/bin/docker.exe");
  const run = async (file, args, timeout = 10000) => {
    const { stdout } = await exec(file, args, {
      cwd: root,
      env,
      windowsHide: true,
      encoding: "utf8",
      maxBuffer: 16_384,
      timeout,
    });
    return stdout.trim();
  };
  const dockerRead = (...args) =>
    run(docker, ["--host", "npipe:////./pipe/dockerDesktopLinuxEngine", ...args]);
  const checked = async (check) => {
    try {
      return await check();
    } catch {
      return null;
    }
  };
  const source = await checked(async () => {
    const gitRoot = await realpath(await run("git.exe", ["rev-parse", "--show-toplevel"]));
    if (gitRoot.toLowerCase() !== root.toLowerCase()) return false;
    await run("git.exe", ["merge-base", "--is-ancestor", reviewedPair.revision, "HEAD"]);
    return (await run("git.exe", ["status", "--porcelain=v1", "--untracked-files=normal"])) === "";
  });
  const image = await checked(async () =>
    JSON.parse(
      await dockerRead(
        "image",
        "inspect",
        "--format",
        imageFormat,
        "winesnap-planning-rehearsal:dev11-" + reviewedPair.revision.slice(0, 7),
      ),
    ),
  );
  const packageVerified = await checked(async () => {
    await verifyStagedNativeJournal(root, reviewedPair.manifest);
    return true;
  });
  const web = await checked(async () =>
    JSON.parse(
      await dockerRead("container", "inspect", "--format", webFormat, "winesnap-owned-web"),
    ),
  );
  const tunnelPaused = await checked(async () => {
    const reports = {};
    for (const name of ["ingress-control", "tunnel-control"])
      reports[name] = (
        await readBoundedJson(join(homedir(), "WineSnapOwned", `${name}-status.json`))
      ).value;
    requirePantryPaused(
      { reports },
      await dockerRead("ps", "--filter", `name=^/${ownedConnectorName}$`, "--format", "{{.Names}}"),
    );
    return true;
  });
  const health = await checked(
    () =>
      new Promise((resolve, reject) => {
        get(
          {
            hostname: "127.0.0.1",
            port: 5212,
            path: "/api/health",
            agent: false,
            signal: AbortSignal.timeout(3000),
          },
          (response) => {
            response.destroy();
            resolve(response.statusCode === 200);
          },
        ).once("error", reject);
      }),
  );
  const host = await checked(async () =>
    JSON.parse(
      await run(
        pwsh,
        [
          "-NoProfile",
          "-NonInteractive",
          "-File",
          join(root, "scripts/check-owned-native-journal-host.ps1"),
        ],
        75000,
      ),
    ),
  );
  return assessOwnedDev11Readiness({
    source,
    web,
    tunnelPaused,
    health,
    image,
    packageVerified,
    host,
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.platform !== "win32" || process.argv.length !== 2 || !process.env.LOCALAPPDATA) {
    process.stderr.write("This read-only review runs on owned Windows and accepts no arguments.\n");
    process.exitCode = 1;
  } else {
    try {
      const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
      if (/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(root)) throw new Error();
      const report = await collect(root);
      process.stdout.write(
        JSON.stringify({ checkedAt: new Date().toISOString(), ...report }, null, 2) + "\n",
      );
      process.exitCode = 2;
    } catch {
      process.stderr.write("The local review scope could not be verified. No changes were made.\n");
      process.exitCode = 1;
    }
  }
}
