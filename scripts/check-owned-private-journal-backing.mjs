import { execFile } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { checkOwnedContainer } from "./lib/owned-backend.mjs";
import { hostVolumeEvidence } from "./lib/owned-private-journal-host-evidence.mjs";
import { localJournalDocker } from "./lib/owned-private-journal-psql.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const database = "winesnap-owned-db";
const allowedStates = new Set([
  "candidate_not_present",
  "image_not_resolved",
  "host_attachment_not_reported",
  "no_unique_host_disk",
  "provider_unavailable",
]);
const inspect = `{"Id":{{json .Id}},"Name":{{json .Name}},
"Config":{"Labels":{{json .Config.Labels}},"User":{{json .Config.User}}},
"State":{"Running":{{json .State.Running}}},
"HostConfig":{"Privileged":{{json .HostConfig.Privileged}},"PidMode":{{json .HostConfig.PidMode}},
"ReadonlyRootfs":{{json .HostConfig.ReadonlyRootfs}},"CapDrop":{{json .HostConfig.CapDrop}},
"SecurityOpt":{{json .HostConfig.SecurityOpt}},"LogConfig":{"Type":{{json .HostConfig.LogConfig.Type}}},
"PortBindings":{{json .HostConfig.PortBindings}},"PublishAllPorts":{{json .HostConfig.PublishAllPorts}}},
"NetworkSettings":{"Networks":{{json .NetworkSettings.Networks}}},"Mounts":{{json .Mounts}}}`;

// The bounded subprocess output is consumed in memory, never part of the report.
const guestProbe = `
get_naa() {
  path=$(readlink -f -- "$1" 2>/dev/null) || return 1
  case "$path" in /sys/devices/*) ;; *) return 1;; esac
  if [ -f "$path/partition" ]; then path=$(dirname -- "$path"); fi
  IFS= read -r kind 2>/dev/null <"$path/device/type" || return 1
  [ "$kind" = 0 ] || return 1
  IFS= read -r descriptor 2>/dev/null <"$path/device/wwid" || return 1
  printf '%s\\n' "$descriptor" | grep -Eiq '^naa\\.[[:xdigit:]]{32}$' || return 1
  printf '%s\\n' "$descriptor"
}
block=$(stat -c '%Hd:%Ld' /var/lib/postgresql/data 2>/dev/null) || exit 1
printf '%s\\n' "$block" | grep -Eq '^[0-9]{1,8}:[0-9]{1,8}$' || exit 1
data_id=$(get_naa "/sys/dev/block/$block") || exit 1
swap_id=
count=0
while read -r entry type size used priority; do
  [ "$entry" = Filename ] && continue
  count=$((count + 1))
  [ "$count" -eq 1 ] && [ "$type" = partition ] || exit 1
  case "$entry" in /dev/*) name=\${entry#/dev/};; *) exit 1;; esac
  case "$name" in ''|*[!a-zA-Z0-9_-]*) exit 1;; esac
  swap_id=$(get_naa "/sys/class/block/$name") || exit 1
done </proc/swaps
[ "$count" -eq 1 ] || exit 1
printf '%s\\n%s\\n' "$data_id" "$swap_id"
`;

const windowsProbe = String.raw`
$ErrorActionPreference='Stop'
$WarningPreference='SilentlyContinue'
$ProgressPreference='SilentlyContinue'
. './scripts/check-owned-private-journal-host.ps1' -MetadataFunctionsOnly
function Read-Candidate([string]$Candidate) {
  try {
    $full=Assert-OwnedJournalPath $Candidate
    if(-not [IO.File]::Exists($full)){return @{state='candidate_not_present'}}
    $image=@(Get-DiskImage -ImagePath $full)
    if($image.Count -ne 1 -or $image[0].ImagePath -ine $full){return @{state='image_not_resolved'}}
    if($image[0].Attached -ne $true){return @{state='host_attachment_not_reported'}}
    $disk=@($image[0] | Get-Disk)
    if($disk.Count -ne 1){return @{state='no_unique_host_disk'}}
    return @{
      state='reported'; format=$disk[0].UniqueIdFormat; identifier=$disk[0].UniqueId
      volume=(Get-LocalPathEvidence $full)
    }
  } catch { return @{state='provider_unavailable'} }
}
$docker=Join-Path $env:LOCALAPPDATA 'Docker\wsl\disk\docker_data.vhdx'
$roots=@($env:TEMP,$env:TMP,(Join-Path $env:LOCALAPPDATA 'Temp')) | Where-Object {$_} | Sort-Object -Unique
$swap=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach($value in $roots) {
  $parent=Assert-OwnedJournalPath $value
  if(-not [IO.Directory]::Exists($parent)){continue}
  $directories=@(Get-ChildItem -LiteralPath $parent -Directory -Force | Where-Object {
    $guid=[guid]::Empty
    [guid]::TryParse($_.Name,[ref]$guid) -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
  } | Select-Object -First 65 -ExpandProperty FullName)
  if($directories.Count -gt 64){throw 'Candidate scope limit.'}
  foreach($directory in @($parent) + $directories) {
    $candidate=Join-Path $directory 'swap.vhdx'
    if([IO.File]::Exists($candidate)){$null=$swap.Add($candidate)}
    if($swap.Count -gt 8){throw 'Candidate scope limit.'}
  }
}
[ordered]@{database=@(Read-Candidate $docker); swap=@(foreach($path in $swap){Read-Candidate $path})} | ConvertTo-Json -Depth 7 -Compress
`;

function naa(value, prefixRequired) {
  if (typeof value !== "string") return undefined;
  const pattern = prefixRequired ? /^naa\.([0-9a-f]{32})$/i : /^(?:naa\.)?([0-9a-f]{32})$/i;
  const hex = pattern.exec(value)?.[1]?.toLowerCase();
  return hex && !/^0+$/.test(hex) ? hex : undefined;
}

function compareCandidates(active, candidates) {
  const observed = candidates.map((row) => {
    if (allowedStates.has(row?.state)) return { state: row.state };
    const format = row?.format;
    const id =
      row?.state === "reported" && [3, 8].includes(format)
        ? naa(row.identifier, format === 8)
        : undefined;
    return id
      ? { state: "descriptor_reported", id, volume: row.volume }
      : { state: "descriptor_unavailable" };
  });
  const matches = observed.filter(({ id }) => id === active);
  const complete = observed.length > 0 && observed.every(({ id }) => id);
  const matchedVolume =
    complete && matches.length === 1 ? hostVolumeEvidence.safeParse(matches[0].volume) : null;
  return {
    evidence:
      matches.length > 1
        ? "ambiguous_match"
        : !complete
          ? "unverified"
          : matches.length === 1
            ? "unique_candidate_descriptor_match"
            : "no_descriptor_match",
    candidateStates: observed.map(({ state }) => state).sort(),
    ...(matchedVolume?.success ? { matchedFileVolume: matchedVolume.data } : {}),
  };
}

export function ownedBackingEvidence(before, host, after) {
  const noEvidence = { readOnly: true, evidence: "unavailable", activationEvaluated: false };
  if (
    !/^[a-f0-9]{64}$/.test(before?.service ?? "") ||
    before?.service !== after?.service ||
    before?.descriptors !== after?.descriptors
  )
    return noEvidence;
  const rawGuest = before.descriptors;
  if (typeof rawGuest !== "string" || rawGuest.length > 90) return noEvidence;
  const [dbLine, swapLine, ...extra] = rawGuest.trimEnd().split(/\r?\n/);
  const dbId = naa(dbLine, true);
  const swapId = naa(swapLine, true);
  if (
    extra.length ||
    !dbId ||
    !swapId ||
    dbId === swapId ||
    !Array.isArray(host?.database) ||
    host.database.length !== 1 ||
    !Array.isArray(host.swap) ||
    host.swap.length > 8
  )
    return noEvidence;
  return {
    readOnly: true,
    evidence: "two_distinct_guest_descriptors",
    database: compareCandidates(dbId, host.database),
    swap: compareCandidates(swapId, host.swap),
    activationEvaluated: false,
  };
}

async function readGuest() {
  const run = localJournalDocker();
  const raw = await run(["container", "inspect", "--format", inspect, database], undefined, 16_384);
  const observed = JSON.parse(raw.toString("utf8"));
  const installation = observed.Config?.Labels?.["winesnap.installation"];
  if (
    !/^[a-f0-9]{32}$/.test(installation ?? "") ||
    !/^[a-f0-9]{64}$/.test(observed.Id) ||
    observed.State?.Running !== true ||
    observed.Config?.User !== "postgres" ||
    observed.HostConfig?.Privileged !== false ||
    observed.HostConfig?.PidMode !== ""
  )
    throw new Error("Owned guest metadata unavailable");
  checkOwnedContainer(observed, database, installation);
  const descriptors = (
    await run(["exec", observed.Id, "/bin/sh", "-c", guestProbe], undefined, 256)
  ).toString("utf8");
  return { service: observed.Id, descriptors };
}

async function readWindows() {
  const pwsh = join(
    process.env.USERPROFILE,
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
  );
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      /^(systemroot|windir|userprofile|localappdata|temp|tmp|onedrive\w*)$/i.test(name),
    ),
  );
  const { stdout } = await promisify(execFile)(
    pwsh,
    ["-NoProfile", "-NonInteractive", "-Command", windowsProbe],
    { cwd: root, env, encoding: "utf8", windowsHide: true, timeout: 60_000, maxBuffer: 8192 },
  );
  return JSON.parse(stdout);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let evidence;
  let phase = "guest_before";
  try {
    const before = await readGuest();
    phase = "windows_candidates";
    const host = await readWindows();
    phase = "guest_after";
    const after = await readGuest();
    evidence = ownedBackingEvidence(before, host, after);
  } catch {
    evidence = { ...ownedBackingEvidence(undefined, undefined), phase };
  }
  console.log(JSON.stringify(evidence));
  if (
    ![evidence.database, evidence.swap].every(
      (entry) => entry?.evidence === "unique_candidate_descriptor_match",
    )
  )
    process.exitCode = 2;
}
