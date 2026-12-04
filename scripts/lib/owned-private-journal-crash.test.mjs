import { describe, expect, it, vi } from "vitest";
import {
  crashProcessEvidence,
  inspectOwnedCrashRoutes,
} from "../check-owned-private-journal-crash.mjs";

const installation = "1".repeat(32);
const webId = "a".repeat(64);
const databaseId = "b".repeat(64);

function container(service) {
  const web = service === "web";
  return {
    Name: `/winesnap-owned-${service}`,
    Id: web ? webId : databaseId,
    Config: {
      Labels: { "winesnap.scope": "owned-windows-local", "winesnap.installation": installation },
      User: web ? "node" : "postgres",
    },
    State: { Running: true },
    HostConfig: {
      PidMode: "",
      Privileged: false,
      ReadonlyRootfs: true,
      CapDrop: ["ALL"],
      SecurityOpt: ["no-new-privileges:true"],
      LogConfig: { Type: "none" },
      PortBindings: web ? { "3000/tcp": [{ HostIp: "127.0.0.1", HostPort: "5212" }] } : {},
    },
    Mounts: web
      ? []
      : [
          {
            Type: "volume",
            Name: "winesnap-owned-database",
            Destination: "/var/lib/postgresql/data",
            RW: true,
          },
        ],
    NetworkSettings: {
      Networks: { "winesnap-owned-internal": {}, ...(web ? { "winesnap-owned-egress": {} } : {}) },
    },
  };
}

function fixture(webReport = "wsl_pipe 1 0 0", databaseReport = "wsl_pipe 9 0 0") {
  const entries = { "winesnap-owned-web": container("web"), "winesnap-owned-db": container("db") };
  const run = vi.fn(async (args) => {
    if (args[0] === "container" && args[1] === "inspect")
      return Buffer.from(JSON.stringify(entries[args.at(-1)]));
    if (args[1] === webId) return Buffer.from(webReport);
    if (args[1] === databaseId) return Buffer.from(databaseReport);
    throw new Error("Unexpected probe");
  });
  return { entries, run };
}

describe("owned journal crash evidence", () => {
  it("recognizes explicit output and does not accept absent, malformed or excessive evidence", () => {
    expect(crashProcessEvidence("file_pattern 9 0 0\n")).toEqual({
      route: "file_pattern",
      processLimits: "all_zero",
      processesSampled: 9,
    });
    expect(crashProcessEvidence("file_pattern 1 1 1").processLimits).toBe("nonzero_limit_present");
    expect(crashProcessEvidence("file_pattern 1 0 1").processLimits).toBe("unknown");
    expect(crashProcessEvidence("file_pattern 0 0 0").processLimits).toBe("unknown");
    for (const invalid of ["", "pipe x 0 0", "file_pattern 256 1 0", "file_pattern 1 0 0 raw"]) {
      expect(crashProcessEvidence(invalid)).toEqual({
        route: "unknown",
        processLimits: "unknown",
        processesSampled: 0,
      });
    }
  });

  it("checks only the pinned owned containers and never treats zero limits as pipe protection", async () => {
    const { run } = fixture("file_pattern 1 0 0", "wsl_pipe 9 0 0");
    const result = await inspectOwnedCrashRoutes(run);
    expect(result.evidence).toBe("external_handler_detected");
    expect(run.mock.calls.map(([args]) => args[0])).toEqual([
      "container",
      "container",
      "exec",
      "exec",
    ]);
    expect(run.mock.calls.slice(2).map(([args]) => args.slice(1, 4))).toEqual([
      [webId, "/bin/sh", "-c"],
      [databaseId, "/bin/sh", "-c"],
    ]);
    expect(JSON.stringify(result)).not.toContain(installation);
    expect(JSON.stringify(result)).not.toContain(databaseId);
  });

  it.each([
    ["file_pattern 2 0 0", "file_pattern_zero_limits_at_sample"],
    ["file_pattern 1 0 1", "inconclusive"],
    ["file_pattern 1 1 0", "nonzero_limit_detected"],
    ["other_pipe 2 0 0", "external_handler_detected"],
    ["socket_handler 2 0 0", "external_handler_detected"],
  ])("classifies %s without overstating coverage", async (databaseReport, result) => {
    expect(
      (await inspectOwnedCrashRoutes(fixture("file_pattern 1 0 0", databaseReport).run)).evidence,
    ).toBe(result);
  });

  it.each(["namespace", "privilege", "installation", "stopped"])(
    "does not exec after %s drift",
    async (drift) => {
      const { entries, run } = fixture();
      const web = entries["winesnap-owned-web"];
      if (drift === "namespace") web.HostConfig.PidMode = "host";
      if (drift === "privilege") web.HostConfig.Privileged = true;
      if (drift === "installation") web.Config.Labels["winesnap.installation"] = "2".repeat(32);
      if (drift === "stopped") web.State.Running = false;
      expect(await inspectOwnedCrashRoutes(run)).toEqual({
        evidence: "unavailable",
        readOnly: true,
      });
      expect(run.mock.calls.map(([args]) => args[0])).toEqual(["container", "container"]);
    },
  );
});
