import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkOwnedContainer } from "./lib/owned-backend.mjs";
import { localJournalDocker } from "./lib/owned-private-journal-psql.mjs";

const targets = {
  web: "winesnap-owned-web",
  database: "winesnap-owned-db",
};
const inspect = `{"Id":{{json .Id}},"Name":{{json .Name}},
"Config":{"Labels":{{json .Config.Labels}},"User":{{json .Config.User}}},
"State":{"Running":{{json .State.Running}}},
"HostConfig":{"PidMode":{{json .HostConfig.PidMode}},"Privileged":{{json .HostConfig.Privileged}},
"ReadonlyRootfs":{{json .HostConfig.ReadonlyRootfs}},"CapDrop":{{json .HostConfig.CapDrop}},
"SecurityOpt":{{json .HostConfig.SecurityOpt}},"LogConfig":{"Type":{{json .HostConfig.LogConfig.Type}}},
"PortBindings":{{json .HostConfig.PortBindings}},"PublishAllPorts":{{json .HostConfig.PublishAllPorts}}},
"NetworkSettings":{"Networks":{{json .NetworkSettings.Networks}}},"Mounts":{{json .Mounts}}}`;

// Do not print the actual handler, process names, IDs, or limits.
const sample = `
IFS= read -r pattern </proc/sys/kernel/core_pattern || exit 1
case "$pattern" in
  '|/wsl-capture-crash'|'|/wsl-capture-crash '*) route=wsl_pipe ;;
  '|'*) route=other_pipe ;;
  '@'*) route=socket_handler ;;
  '') route=unknown ;;
  *) route=file_pattern ;;
esac
is_limit() {
  [ "$1" = unlimited ] && return 0
  case "$1" in ''|*[!0-9]*) return 1;; esac
}
scanned=0
zero=0
allowed=0
unknown=0
for proc in /proc/[0-9]*; do
  [ "$proc" = "/proc/$$" ] && continue
  scanned=$((scanned + 1))
  [ "$scanned" -le 256 ] || exit 1
  result=unknown
  while read -r a b c d soft hard unit; do
    if [ "$a $b $c $d" = 'Max core file size' ]; then
      if [ "$unit" = bytes ] && is_limit "$soft" && is_limit "$hard"; then
        if [ "$soft:$hard" = 0:0 ]; then result=zero; else result=allowed; fi
      fi
      break
    fi
  done 2>/dev/null <"$proc/limits"
  case "$result" in
    zero) zero=$((zero + 1)) ;;
    allowed) allowed=$((allowed + 1)) ;;
    *) unknown=$((unknown + 1)) ;;
  esac
done
printf '%s %s %s %s\\n' "$route" "$zero" "$allowed" "$unknown"
`;

export function crashProcessEvidence(raw) {
  const match =
    /^(wsl_pipe|other_pipe|socket_handler|unknown|file_pattern) (\d{1,3}) (\d{1,3}) (\d{1,3})\s*$/.exec(
      raw,
    );
  if (!match) return { route: "unknown", processLimits: "unknown", processesSampled: 0 };
  const route = match[1];
  const [zero, allowed, unknown] = match.slice(2).map(Number);
  const processesSampled = zero + allowed + unknown;
  if (processesSampled > 256)
    return { route: "unknown", processLimits: "unknown", processesSampled: 0 };
  return {
    route,
    processLimits: allowed ? "nonzero_limit_present" : unknown || !zero ? "unknown" : "all_zero",
    processesSampled,
  };
}

export async function inspectOwnedCrashRoutes(run) {
  const unavailable = { evidence: "unavailable", readOnly: true };
  try {
    const entries = {};
    for (const [scope, target] of Object.entries(targets)) {
      const raw = await run(
        ["container", "inspect", "--format", inspect, target],
        undefined,
        16_384,
      );
      entries[scope] = JSON.parse(raw.toString("utf8"));
    }
    const installation = entries.database?.Config?.Labels?.["winesnap.installation"];
    if (!/^[a-f0-9]{32}$/.test(installation ?? "")) return unavailable;
    for (const [scope, target] of Object.entries(targets)) {
      const entry = entries[scope];
      checkOwnedContainer(entry, target, installation);
      if (
        entry.State.Running !== true ||
        entry.HostConfig.PidMode !== "" ||
        entry.HostConfig.Privileged !== false ||
        !/^[a-f0-9]{64}$/.test(entry.Id)
      )
        return unavailable;
    }
    if (entries.web.Id === entries.database.Id) return unavailable;

    const services = {};
    for (const scope of Object.keys(targets)) {
      const raw = await run(["exec", entries[scope].Id, "/bin/sh", "-c", sample], undefined, 256);
      services[scope] = crashProcessEvidence(raw.toString("utf8"));
    }
    const observed = Object.values(services);
    const evidence = observed.some(({ route }) =>
      ["wsl_pipe", "other_pipe", "socket_handler"].includes(route),
    )
      ? "external_handler_detected"
      : observed.some(({ processLimits }) => processLimits === "nonzero_limit_present")
        ? "nonzero_limit_detected"
        : observed.every(
              ({ route, processLimits }) =>
                route === "file_pattern" && processLimits === "all_zero",
            )
          ? "file_pattern_zero_limits_at_sample"
          : "inconclusive";
    return { evidence, readOnly: true, services };
  } catch {
    return unavailable;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await inspectOwnedCrashRoutes((...args) => localJournalDocker()(...args));
  console.log(JSON.stringify(result));
  if (result.evidence !== "file_pattern_zero_limits_at_sample") process.exitCode = 2;
}
