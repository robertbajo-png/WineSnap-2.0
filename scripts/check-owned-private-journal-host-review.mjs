import { execFile } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { hostVolumeEvidence as volume } from "./lib/owned-private-journal-host-evidence.mjs";

const candidateStates = z
  .array(
    z.enum([
      "candidate_not_present",
      "image_not_resolved",
      "host_attachment_not_reported",
      "no_unique_host_disk",
      "provider_unavailable",
      "descriptor_reported",
      "descriptor_unavailable",
    ]),
  )
  .max(8);
const candidateGroup = z.discriminatedUnion("evidence", [
  z.object({
    evidence: z.enum(["ambiguous_match", "unverified", "no_descriptor_match"]),
    candidateStates,
  }),
  z.object({
    evidence: z.literal("unique_candidate_descriptor_match"),
    candidateStates,
    matchedFileVolume: volume.optional(),
  }),
]);
const backingReport = z.discriminatedUnion("evidence", [
  z.object({
    readOnly: z.literal(true),
    activationEvaluated: z.literal(false),
    evidence: z.literal("unavailable"),
    phase: z.enum(["guest_before", "windows_candidates", "guest_after"]).optional(),
  }),
  z.object({
    readOnly: z.literal(true),
    activationEvaluated: z.literal(false),
    evidence: z.literal("two_distinct_guest_descriptors"),
    database: candidateGroup,
    swap: candidateGroup,
  }),
]);
const providerFailure = z.enum(["access_denied", "unavailable"]);
const windowsReport = z.object({
  readOnly: z.literal(true),
  journalActivationEvaluated: z.literal(false),
  tokenScope: z.enum(["administrator", "standard", "unknown"]),
  localVolumeEvidence: z.object({ windows: volume, project: volume, userProfile: volume }),
  windowsPaging: z.object({
    state: z.enum(["reported", "none_reported", "unknown"]),
    evidence: providerFailure.optional(),
    volumes: z.array(volume).max(16),
  }),
  windowsSystemDumps: z.object({
    configuredKind: z.enum([
      "disabled",
      "complete_or_active",
      "kernel",
      "small",
      "automatic",
      "unknown",
    ]),
    evidence: providerFailure.optional(),
    target: volume.nullish(),
    dedicatedBacking: volume.nullish(),
  }),
  windowsVolumeSnapshots: z.object({
    state: z.enum(["present", "none_reported", "unknown"]),
    evidence: providerFailure.optional(),
  }),
});

async function reportFor(run, schema) {
  try {
    const parsed = schema.safeParse(await run());
    if (parsed.success) return parsed.data;
  } catch {
    /* Do not emit subprocess errors or raw metadata. */
  }
  return null;
}

export async function collectOwnedJournalHostReview(runBacking, runWindows) {
  const backing = await reportFor(runBacking, backingReport);
  const windows = await reportFor(runWindows, windowsReport);
  return { readOnly: true, activationEvaluated: false, backing, windows };
}

const root = fileURLToPath(new URL("../", import.meta.url));
const script = (name) => fileURLToPath(new URL(name, import.meta.url));
const exec = promisify(execFile);

async function runProbe(file, args, permittedExitCode) {
  if (process.platform !== "win32" || !process.env.USERPROFILE)
    throw new Error("Local Windows required");
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      /^(systemroot|windir|userprofile|localappdata|temp|tmp|onedrive\w*)$/i.test(name),
    ),
  );
  const { stdout } = await exec(file, args, {
    cwd: root,
    env,
    windowsHide: true,
    encoding: "utf8",
    maxBuffer: 16_384,
    timeout: 180_000,
  }).catch((error) => {
    if (error.code !== permittedExitCode || typeof error.stdout !== "string") throw error;
    return { stdout: error.stdout };
  });
  return JSON.parse(stdout);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pwsh = join(
    process.env.USERPROFILE ?? "",
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
  );
  const report = await collectOwnedJournalHostReview(
    () => runProbe(process.execPath, [script("check-owned-private-journal-backing.mjs")], 2),
    () =>
      runProbe(
        pwsh,
        ["-NoProfile", "-NonInteractive", "-File", script("check-owned-private-journal-host.ps1")],
        -1,
      ),
  );
  console.log(JSON.stringify(report));
  if (!report.backing || !report.windows) process.exitCode = 2;
}
