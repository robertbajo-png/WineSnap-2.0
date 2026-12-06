import { expect, it, vi } from "vitest";
import { createNativeErasureCommands } from "./owned-native-journal-erasure.mjs";
import { createPinnedJournalExecutor } from "./owned-private-journal-psql.mjs";

const runId = "a".repeat(16);
const pin = {
  mode: "fixture",
  backendId: runId + runId,
  journalId: "5b6de4a3-8a64-497e-8f11-e7ec7bebdedd",
  container: "b".repeat(64),
  image: "sha256:" + "c".repeat(64),
  network: "d".repeat(64),
};
const inspected = () => ({
  Id: pin.container,
  Name: `/winesnap-planning-check-${runId}-db`,
  Image: pin.image,
  State: { Running: true },
  Config: {
    User: "postgres",
    Labels: { "winesnap.scope": "planning-database-check", "winesnap.planning-check": runId },
  },
  HostConfig: {
    ReadonlyRootfs: true,
    CapDrop: ["ALL"],
    SecurityOpt: ["no-new-privileges:true"],
    LogConfig: { Type: "none" },
    PortBindings: {},
  },
  NetworkSettings: {
    Networks: { [`winesnap-planning-check-${runId}-network`]: { NetworkID: pin.network } },
  },
  Mounts: [],
});

it("sends bounded inputs only through stdin to the verified container ID and Unix socket", async () => {
  const query = "SELECT 'synthetic';";
  const run = vi
    .fn()
    .mockResolvedValueOnce(Buffer.from(JSON.stringify(inspected())))
    .mockResolvedValueOnce(Buffer.from("synthetic\n"));
  const execute = createPinnedJournalExecutor(pin, { isolated: true, run });
  expect(await execute(query)).toBe("synthetic\n");
  const [[metadata], [args, input]] = run.mock.calls;
  expect(metadata[0]).toBe("container");
  expect(metadata[3]).not.toMatch(/\.Config\.Env/);
  expect(metadata.at(-1)).toBe(pin.container);
  expect(args.slice(0, 7)).toEqual([
    "exec",
    "--interactive",
    "--user",
    "postgres",
    pin.container,
    "/usr/bin/env",
    "-i",
  ]);
  expect(args).toContain("/tmp");
  expect(args.join(" ")).not.toContain(query);
  expect(input).toBe(query);
});

it.each([
  (value) => {
    value.Image = "sha256:" + "0".repeat(64);
  },
  (value) => {
    value.Config.Labels["winesnap.scope"] = "owned-windows-local";
  },
  (value) => {
    Object.values(value.NetworkSettings.Networks)[0].NetworkID = "0".repeat(64);
  },
  (value) => {
    value.HostConfig.PortBindings["5432/tcp"] = [{}];
  },
  (value) => {
    value.Mounts.push({ Type: "volume" });
  },
])("does not run SQL when the container projection disagrees with the pin", async (alter) => {
  const value = inspected();
  alter(value);
  const run = vi.fn().mockResolvedValue(Buffer.from(JSON.stringify(value)));
  const execute = createPinnedJournalExecutor(pin, { isolated: true, run });
  await expect(execute("SELECT 1;")).rejects.toThrow("Pinned private journal database unavailable");
  expect(run).toHaveBeenCalledTimes(1);
});

it("refuses fixture pins in the owned worker and malformed input before Docker", async () => {
  const run = vi.fn();
  expect(() => createPinnedJournalExecutor(pin, { run })).toThrow();
  const execute = createPinnedJournalExecutor(pin, { isolated: true, run });
  await expect(execute("x".repeat(600_000))).rejects.toThrow();
  expect(run).not.toHaveBeenCalled();
});

it("requires the owned label and exact local data volume for an owned pin", async () => {
  const owned = { ...pin, mode: "owned" };
  const value = inspected();
  value.Name = "/winesnap-owned-db";
  value.Config.Labels = {
    "winesnap.scope": "owned-windows-local",
    "winesnap.installation": owned.backendId,
  };
  value.NetworkSettings.Networks = { "winesnap-owned-internal": { NetworkID: pin.network } };
  value.Mounts = [
    {
      Type: "volume",
      Name: "winesnap-owned-database",
      Destination: "/var/lib/postgresql/data",
      RW: true,
    },
  ];
  const run = vi
    .fn()
    .mockResolvedValueOnce(Buffer.from(JSON.stringify(value)))
    .mockResolvedValueOnce(Buffer.from("1"));
  const execute = createPinnedJournalExecutor(owned, { run });
  await expect(execute("SELECT 1;")).resolves.toBe("1");
  value.Mounts[0].Name = "unexpected-volume";
  run.mockResolvedValueOnce(Buffer.from(JSON.stringify(value)));
  await expect(execute("SELECT 1;")).rejects.toThrow();
  expect(run).toHaveBeenCalledTimes(3);
});

const operation = "854fbaf3-315a-43df-ae05-201afa48f72a";
it.each([
  ['{"state":"active","operation":null}\n', { state: "active", operation: null }],
  [JSON.stringify({ state: "erasing", operation }), { state: "erasing", operation }],
  ["\n", undefined],
  [JSON.stringify({ state: "erasing", operation: null }), undefined],
  [JSON.stringify({ state: "active", operation }), undefined],
  [JSON.stringify({ state: "erasing", operation, owner: "unexpected" }), undefined],
])("accepts only exact read-only fixture admission metadata (%s)", async (output, expected) => {
  const run = vi
    .fn()
    .mockResolvedValueOnce(Buffer.from(JSON.stringify(inspected())))
    .mockResolvedValueOnce(Buffer.from(output));
  const scoped = createNativeErasureCommands({
    pin,
    owner: operation,
    installation: pin.journalId,
    isolated: true,
    run,
  });
  expect(await scoped.fixtureHostAdmission()).toEqual(expected);
  expect(run).toHaveBeenCalledTimes(2);
  expect(run.mock.calls[1][1]).toMatch(/BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;/);
  expect(run.mock.calls[1][1]).not.toMatch(/raw_user_meta_data|INSERT|UPDATE|DELETE FROM/);
});
