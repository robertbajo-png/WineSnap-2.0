import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { ownedInstallationFingerprint } from "./owned-meal-photo-delivery.mjs";
import {
  assessJournalCatalog,
  deliverDormantJournal,
  journalDeliveryLabel,
  journalDeliveryTransition,
  journalExportPriorWebImage,
  journalExportWebRevision,
  journalInstallationTransaction,
  journalLabelKey,
  journalPriorWebImage,
  journalWebRevision,
  rehearseNativeDormantCandidate,
  requireJournalRecovery,
} from "./owned-private-journal-delivery.mjs";
import {
  nativeDormantBuildLabel,
  nativeDormantBuildLabels,
  nativeDormantLabel,
  nativeDormantManifest,
  nativeDormantSourceLabel,
  nativeDormantStartup,
  nativeDormantWebMarker,
  nativeDormantWebRevision,
  requireNativeDormantBuildLabels,
} from "./owned-native-journal-dormant.mjs";
import { ownedWebBuildFlags } from "./owned-web-build.mjs";
import {
  candidateBuildLabels,
  candidateManifest,
  candidateMode,
  candidateWebRevision,
  isolatedNativeDormantPair,
  journalCandidateStartup,
  witnessedCandidateMode,
} from "./private-journal-dormant-candidate.mjs";

const installation = "1".repeat(32);
const archive = "owned-20261128-120000000.dpapi";
const archiveSha256 = "2".repeat(64);
const now = Date.parse("2026-11-28T13:00:00Z");
const binding = { archiveSha256, installation, previousImage: journalPriorWebImage };
function evidence() {
  const common = {
    project: "winesnap-owned-local",
    checkedAt: "2026-11-28T12:01:00Z",
    completed: true,
    productionTouched: false,
    hostedTestTouched: false,
    backupFile: archive,
    backupArchiveSha256: archiveSha256,
    backupInstallationFingerprint: ownedInstallationFingerprint(installation),
  };
  return {
    archives: { application: [archive] },
    reports: {
      backup: {
        ...common,
        backupWebImage: journalPriorWebImage,
        encryptedRoundtripVerified: true,
        backupIncludesAuthHashes: true,
        backupIncludesImageBytes: true,
        backupIncludesPrivateJournal: false,
      },
      restore: {
        ...common,
        checkedAt: "2026-11-28T12:04:00Z",
        archiveVersion: 2,
        cleanupCompleted: true,
        cleanupInventoryVerified: true,
        isolatedOwnedRestoreVerified: true,
        runningInstallationStopped: false,
        sourceDatabaseConnected: false,
        providerCredentialsLoaded: false,
        publicPorts: 0,
        permanentVolumesCreated: 0,
        originalUserPasswordsEnteredOrReset: false,
        authHashesAndIdentitiesMatched: true,
        grantsPoliciesAndFunctionsMatched: true,
        allTableRowsAndShareIdsMatched: true,
        syntheticCloneLoginAndWrongPassword: true,
        restoredOwnerIsolationWithRealJwt: true,
        tablesVerified: 82,
        storageFilesVerified: 1,
        restoredObjectsDownloaded: 1,
        ordinaryJournalExclusionVerified: true,
      },
    },
  };
}

describe("dormant journal delivery safety", () => {
  it("pins the exact previous web image and requires current restore and journal exclusion evidence", () => {
    expect(() => requireJournalRecovery(evidence(), archive, binding, now)).not.toThrow();
    expect(() =>
      requireJournalRecovery(
        evidence(),
        archive,
        { ...binding, previousImage: "sha256:" + "3".repeat(64) },
        now,
      ),
    ).toThrow("Unreviewed");
    expect(() =>
      requireJournalRecovery(
        evidence(),
        archive,
        { ...binding, archiveSha256: "4".repeat(64) },
        now,
      ),
    ).toThrow("digest changed");
    expect(() => requireJournalRecovery(evidence(), archive, binding, now + 2 * 3600000)).toThrow();
    const changed = evidence();
    changed.reports.restore.ordinaryJournalExclusionVerified = false;
    expect(() => requireJournalRecovery(changed, archive, binding, now)).toThrow();
    changed.reports.restore.ordinaryJournalExclusionVerified = true;
    changed.reports.backup.backupIncludesPrivateJournal = true;
    expect(() => requireJournalRecovery(changed, archive, binding, now)).toThrow();
  });

  it("pins both delivery transitions and cannot reuse the DEV-10 archive for an export refresh", () => {
    expect(journalDeliveryTransition(journalPriorWebImage)).toEqual({
      webRevision: journalWebRevision,
      priorLabel: undefined,
      mayCreateSchema: true,
    });
    expect(journalDeliveryTransition(journalExportPriorWebImage)).toEqual({
      webRevision: journalExportWebRevision,
      priorLabel: journalDeliveryLabel,
      mayCreateSchema: false,
    });
    const refresh = { ...binding, previousImage: journalExportPriorWebImage };
    expect(() => requireJournalRecovery(evidence(), archive, refresh, now)).toThrow(
      "different web image",
    );
    const current = evidence();
    current.reports.backup.backupWebImage = journalExportPriorWebImage;
    expect(() => requireJournalRecovery(current, archive, refresh, now)).not.toThrow();
  });

  it.each([undefined, false, "true"])(
    "requires positive Docker inventory proof after isolated recovery (%s)",
    (verified) => {
      const current = evidence();
      current.reports.restore.cleanupInventoryVerified = verified;
      expect(() => requireJournalRecovery(current, archive, binding, now)).toThrow(
        "cleanup inventory is not verified",
      );
    },
  );

  it("does not silently adopt a manually created or partially removed schema", () => {
    const absent = { schemas: 0, roleExists: false, bridgeExists: false, triggerCount: 0 };
    expect(assessJournalCatalog(absent)).toBe("absent");
    for (const partial of [{ roleExists: true }, { triggerCount: 1 }, { schemas: 1 }])
      expect(() => assessJournalCatalog({ ...absent, ...partial })).toThrow();
    expect(() => assessJournalCatalog({ ...absent, schemas: 2 })).toThrow("Unreviewed");
  });

  it("pins the SQL bytes, preserves the migration ledger and makes the browser flag non-overridable", async () => {
    const source = await readFile(
      new URL("../../config/owned-windows/dev11.sql", import.meta.url),
      "utf8",
    );
    const ledger = Array.from({ length: 42 }, (_, i) => ({
      name: "fixture_" + i,
      sha256: "d".repeat(64),
    }));
    const transaction = journalInstallationTransaction(source, installation, ledger);
    expect(transaction).toContain("LOCK TABLE winesnap_local.migrations IN SHARE MODE;");
    expect(transaction).toContain("CREATE ROLE winesnap_dev11_api NOLOGIN");
    expect(transaction).not.toMatch(
      /INSERT INTO (?:winesnap_local\.migrations|winesnap_dev11_control\.installation)/,
    );
    expect(() =>
      journalInstallationTransaction(source + "-- change", installation, ledger),
    ).toThrow("source changed");
    expect(() => journalInstallationTransaction(source, installation, ledger.slice(1))).toThrow();
    expect(
      ownedWebBuildFlags({ originBuild: { VITE_PRIVATE_JOURNAL_ENABLED: "true" } })
        .VITE_PRIVATE_JOURNAL_ENABLED,
    ).toBe("false");
  });

  it("stops before installation if the state changed while compiling", async () => {
    const previous = {
      Id: "1".repeat(64),
      Image: journalPriorWebImage,
      State: { Running: true },
      Config: { Labels: {} },
    };
    const apply = vi.fn(),
      retain = vi.fn();
    const guard = vi
      .fn()
      .mockResolvedValueOnce({ schema: "absent" })
      .mockResolvedValueOnce({ schema: "dormant" });
    await expect(
      deliverDormantJournal({
        previous,
        guard,
        build: async () => "sha256:" + "3".repeat(64),
        retain,
        apply,
        readWeb: async () => previous,
        stage: vi.fn(),
      }),
    ).rejects.toThrow("changed during build");
    expect(apply).not.toHaveBeenCalled();
    expect(retain).not.toHaveBeenCalled();
  });

  it("refuses a refresh with no existing dormant schema before building or writing anything", async () => {
    const previous = {
      Id: "1".repeat(64),
      Image: journalExportPriorWebImage,
      State: { Running: true },
      Config: { Labels: { [journalLabelKey]: journalDeliveryLabel } },
    };
    const apply = vi.fn(),
      build = vi.fn(),
      retain = vi.fn(),
      removeWeb = vi.fn();
    await expect(
      deliverDormantJournal({
        previous,
        guard: async () => ({ schema: "absent" }),
        build,
        retain,
        apply,
        removeWeb,
      }),
    ).rejects.toThrow("reviewed empty dormant schema");
    for (const action of [build, retain, apply, removeWeb]) expect(action).not.toHaveBeenCalled();
  });

  it("requires the exact native-dormant baseline and refuses a live native fence before build", async () => {
    expect(journalDeliveryTransition(journalExportPriorWebImage, true)).toEqual({
      webRevision: nativeDormantWebRevision,
      priorLabel: journalDeliveryLabel,
      mayCreateSchema: false,
    });
    expect(() => journalDeliveryTransition(journalPriorWebImage, true)).toThrow(
      "exact installed baseline",
    );
    const previous = {
      Id: "1".repeat(64),
      Image: journalExportPriorWebImage,
      State: { Running: true },
      Config: { Labels: { [journalLabelKey]: journalDeliveryLabel } },
    };
    const build = vi.fn(),
      apply = vi.fn(),
      retain = vi.fn();
    await expect(
      deliverDormantJournal({
        previous,
        nativeDormant: true,
        guard: async () => ({ schema: "dormant", nativeUnbound: false }),
        readWeb: async () => previous,
        build,
        apply,
        retain,
      }),
    ).rejects.toThrow("Native journal fence must be absent");
    for (const effect of [build, apply, retain]) expect(effect).not.toHaveBeenCalled();
  });

  it("keeps the normal app dormant with an unavailable package but rejects activation settings", async () => {
    const web = {
      Config: {
        Labels: {
          [journalLabelKey]: journalDeliveryLabel,
          ...nativeDormantBuildLabels,
        },
        Env: ["SUPABASE_URL=http://fixture.invalid", "VITE_OWNED_NATIVE_ERASURE_ENABLED=false"],
      },
    };
    expect(() => requireNativeDormantBuildLabels(web.Config.Labels)).not.toThrow();
    expect(nativeDormantWebMarker(web)).toBe(nativeDormantManifest);
    const verify = vi
      .fn()
      .mockRejectedValueOnce(new Error("synthetic package missing"))
      .mockResolvedValueOnce(undefined);
    expect(await nativeDormantStartup(web, verify)).toBe("bundle_unverified_dormant");
    expect(await nativeDormantStartup(web, verify)).toBe("bundle_verified_dormant");
    expect(verify.mock.calls).toEqual([[nativeDormantManifest], [nativeDormantManifest]]);
    web.Config.Env.push("WINESNAP_OWNED_DEV11_ENABLED=true");
    await expect(nativeDormantStartup(web, verify)).rejects.toThrow("activation settings");
    web.Config.Env.pop();
    web.Config.Env.push("vite_private_journal_enabled");
    await expect(nativeDormantStartup(web, verify)).rejects.toThrow("activation settings");
    web.Config.Env.pop();
    web.Config.Env.push("VITE_OWNED_NATIVE_ERASURE_ENABLED=true");
    await expect(nativeDormantStartup(web, verify)).rejects.toThrow("activation settings");
    web.Config.Labels[nativeDormantLabel] = "unknown";
    await expect(nativeDormantStartup(web, verify)).rejects.toThrow("Unreviewed");
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it("refuses the synthetic image even when it shares the installer source and manifest", async () => {
    const selected = isolatedNativeDormantPair("--native-dormant");
    expect(selected.revision).toBe(nativeDormantWebRevision);
    expect(selected.labels[nativeDormantLabel]).toBe(nativeDormantManifest);
    const web = {
      Config: {
        Labels: { [journalLabelKey]: journalDeliveryLabel, ...selected.labels },
        Env: ["VITE_PRIVATE_JOURNAL_ENABLED=false"],
      },
    };
    const verify = vi.fn(async () => {});
    expect(() => requireNativeDormantBuildLabels(web.Config.Labels)).toThrow(
      "refuses rehearsal images",
    );
    await expect(nativeDormantStartup(web, verify)).rejects.toThrow("refuses rehearsal images");
    expect(verify).not.toHaveBeenCalled();
    expect(await journalCandidateStartup(web, verify, selected.labels)).toBe(
      "bundle_verified_dormant",
    );
    expect(verify).toHaveBeenCalledExactlyOnceWith(nativeDormantManifest);
    web.Config.Env[0] = "VITE_PRIVATE_JOURNAL_ENABLED=true";
    expect(() => journalCandidateStartup(web, verify, selected.labels)).toThrow(
      "activation settings",
    );
    expect(verify).toHaveBeenCalledOnce();
  });

  it("rehearses the installer pin without assigning it the owned-build label", () => {
    const staged = isolatedNativeDormantPair(candidateMode);
    const selected = isolatedNativeDormantPair("--native-dormant");
    expect(selected.revision).toBe(nativeDormantWebRevision);
    expect(staged.revision).toBe(candidateWebRevision);
    expect(staged.labels[nativeDormantLabel]).toBe(candidateManifest);
    expect(selected.revision).not.toBe(staged.revision);
    expect(selected.labels[nativeDormantLabel]).not.toBe(staged.labels[nativeDormantLabel]);
    expect(selected.labels[nativeDormantBuildLabel]).toBeUndefined();
    expect(selected.verify).not.toBe(staged.verify);
  });

  it("keeps the witnessed Windows package test separate from the configured installer", async () => {
    const staged = isolatedNativeDormantPair(witnessedCandidateMode);
    expect(staged.revision).not.toBe(nativeDormantWebRevision);
    expect(staged.labels[nativeDormantSourceLabel]).toBe(staged.revision);
    expect(staged.labels[nativeDormantLabel]).not.toBe(nativeDormantManifest);
    expect(staged.labels[nativeDormantBuildLabel]).toBeUndefined();
    expect(() => requireNativeDormantBuildLabels(staged.labels)).toThrow(
      "refuses rehearsal images",
    );
    await expect(staged.verify("unused", nativeDormantManifest)).rejects.toThrow();
  });

  it.each([undefined, "synthetic"])("requires the owned-build label, got %s", async (mark) => {
    const labels = { ...nativeDormantBuildLabels, [journalLabelKey]: journalDeliveryLabel };
    if (mark === undefined) delete labels[nativeDormantBuildLabel];
    else labels[nativeDormantBuildLabel] = mark;
    const verify = vi.fn();
    expect(() => requireNativeDormantBuildLabels(labels)).toThrow("reviewed pair");
    await expect(
      nativeDormantStartup({ Config: { Labels: labels, Env: [] } }, verify),
    ).rejects.toThrow("web build does not match the reviewed pair");
    expect(verify).not.toHaveBeenCalled();
  });

  it.each([
    "winesnap.rehearsal",
    "winesnap.rehearsal-source",
    "WineSnap.Rehearsal-native-candidate",
  ])("refuses rehearsal label %s even with every owned build label present", (key) => {
    const labels = { ...nativeDormantBuildLabels, [key]: "" };
    expect(() => requireNativeDormantBuildLabels(labels)).toThrow("refuses rehearsal images");
  });

  it.each([{ NetworkMode: "bridge" }, { PortBindings: { "3000/tcp": [{ HostPort: "5212" }] } }])(
    "rejects a candidate rehearsal outside networkless test scope",
    (overrides) => {
      const run = "1".repeat(16);
      const guard = vi.fn();
      const previous = {
        Name: `/winesnap-planning-check-${run}-web`,
        Config: {
          Labels: { "winesnap.scope": "planning-database-check", "winesnap.planning-check": run },
        },
        HostConfig: { NetworkMode: "none", ...overrides },
        Mounts: [],
      };
      expect(() =>
        rehearseNativeDormantCandidate(
          { previous, nativeDormant: true, guard },
          candidateBuildLabels,
        ),
      ).toThrow();
      expect(guard).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, "a".repeat(40)])(
    "refuses a current package paired with an absent or different web source (%s)",
    async (source) => {
      const web = {
        Config: {
          Labels: {
            [journalLabelKey]: journalDeliveryLabel,
            ...nativeDormantBuildLabels,
            [nativeDormantSourceLabel]: source,
          },
          Env: [],
        },
      };
      const verify = vi.fn();
      expect(() => requireNativeDormantBuildLabels(web.Config.Labels)).toThrow("reviewed pair");
      await expect(nativeDormantStartup(web, verify)).rejects.toThrow(
        "does not match the reviewed pair",
      );
      delete web.Config.Labels[nativeDormantLabel];
      web.Config.Labels[nativeDormantSourceLabel] = nativeDormantWebRevision;
      await expect(nativeDormantStartup(web, verify)).rejects.toThrow("has no package marker");
      expect(verify).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["v1", "de217f00033d168c61ec89c0db4491a989620e44c72bc293f80e30e46b8b4e72"],
    ["v4", "e8c71af61cecdcf2a193f6cc9d0785a5c29e20c5f6b7c96ba2a525e0810d5ad2"],
    [
      "v5",
      "e5f551e7ed255987f5505d8d8e02c7ec0b1956bb40a31290b80f276c2a2ca2eb",
      "2793a3db8c0909e02e8c72aceb97c466fbf2ae11",
    ],
    [
      "69a73dc owned build",
      "8c9dbe948253c42251907d9f888040e9e16b2c0a2e2e7fc5941c42ffa8e11303",
      "69a73dc9175d1e2362fc2366d63459f8c434c141",
      "owned",
    ],
    ["147bd28 owned build", candidateManifest, candidateWebRevision, "owned"],
    [
      "020f490 owned build",
      "af2c907df2f8fd32bf832cb8aa34cb40b915e447b099b1190c0b0184a1dbc89b",
      "020f490ac1c4e7ce59e98c0a8fed49c9849151cd",
      "owned",
    ],
  ])(
    "verifies the historical dormant pair (%s) without selecting it for refresh",
    async (_, historical, source, build) => {
      const web = {
        Config: {
          Labels: {
            [journalLabelKey]: journalDeliveryLabel,
            [nativeDormantLabel]: historical,
            ...(source ? { [nativeDormantSourceLabel]: source } : {}),
            ...(build ? { [nativeDormantBuildLabel]: build } : {}),
          },
          Env: ["VITE_PRIVATE_JOURNAL_ENABLED=false"],
        },
      };
      const verify = vi.fn().mockResolvedValue(undefined);
      expect(historical).not.toBe(nativeDormantManifest);
      expect(() => requireNativeDormantBuildLabels(web.Config.Labels)).toThrow("reviewed pair");
      expect(await nativeDormantStartup(web, verify)).toBe("bundle_verified_dormant");
      expect(verify).toHaveBeenCalledExactlyOnceWith(historical);
      web.Config.Env.push("WINESNAP_NATIVE_HOST_FIXTURE_ROOT=example");
      await expect(nativeDormantStartup(web, verify)).rejects.toThrow("activation settings");
      expect(verify).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { unsafe: "witness root", env: ["WINESNAP_NATIVE_HOST_WITNESS_ROOT=fixture"] },
    { unsafe: "runtime activation", env: ["WINESNAP_OWNED_DEV11_ENABLED=true"] },
    { unsafe: "browser activation", env: ["VITE_PRIVATE_JOURNAL_ENABLED=true"] },
    {
      unsafe: "case and duplicate values",
      env: ["VITE_OWNED_NATIVE_ERASURE_ENABLED=false", "vite_owned_native_erasure_enabled=true"],
    },
    { unsafe: "missing environment metadata", env: undefined },
    { unsafe: "wrong image", env: [], wrongImage: true },
  ])("rejects $unsafe before retaining or starting a candidate", async ({ env, wrongImage }) => {
    const previous = {
      Id: "1".repeat(64),
      Image: journalExportPriorWebImage,
      State: { Running: true },
      Config: { Labels: { [journalLabelKey]: journalDeliveryLabel } },
    };
    const candidate = "sha256:" + "3".repeat(64);
    const readCandidateImage = vi.fn(async () => ({
      Id: wrongImage ? previous.Image : candidate,
      Config: { Labels: nativeDormantBuildLabels, Env: env },
    }));
    const retain = vi.fn(),
      removeWeb = vi.fn(),
      startWeb = vi.fn(),
      tagWeb = vi.fn(),
      apply = vi.fn();
    await expect(
      deliverDormantJournal({
        previous,
        nativeDormant: true,
        guard: async () => ({ schema: "dormant", nativeUnbound: true }),
        build: async () => candidate,
        readCandidateImage,
        retain,
        removeWeb,
        startWeb,
        tagWeb,
        apply,
        readWeb: async () => previous,
        stage: vi.fn(),
      }),
    ).rejects.toThrow(wrongImage ? "Candidate image inspection changed" : "activation settings");
    expect(readCandidateImage).toHaveBeenCalledExactlyOnceWith(candidate);
    for (const effect of [retain, removeWeb, startWeb, tagWeb, apply])
      expect(effect).not.toHaveBeenCalled();
  });

  it.each([
    { nativeDormant: false, drift: undefined, failure: "injected refresh failure" },
    { nativeDormant: true, drift: undefined, failure: "injected refresh failure" },
    { nativeDormant: true, drift: "rehearsal label", failure: "refuses rehearsal images" },
    { nativeDormant: true, drift: "activation setting", failure: "activation settings" },
  ])(
    "restores the exact baseline on refresh failure ($nativeDormant, $failure)",
    async ({ nativeDormant, drift, failure }) => {
      const previous = {
        Id: "1".repeat(64),
        Image: journalExportPriorWebImage,
        State: { Running: true },
        Config: { Labels: { [journalLabelKey]: journalDeliveryLabel } },
      };
      const candidate = "sha256:" + "3".repeat(64);
      const apply = vi.fn(),
        tagWeb = vi.fn(),
        recovery = vi.fn();
      const dormant = async () => ({ schema: "dormant", nativeUnbound: true });
      let web = previous;
      const startWeb = vi.fn(async (Image, label) => {
        web = {
          ...previous,
          Id: (Image === candidate ? "2" : "4").repeat(64),
          Image,
          Config: {
            Labels: {
              [journalLabelKey]: label,
              ...(Image === candidate && nativeDormant ? nativeDormantBuildLabels : {}),
              ...(Image === candidate && drift === "rehearsal label"
                ? { "winesnap.rehearsal": "dev11" }
                : {}),
            },
            Env: [
              Image === candidate && drift === "activation setting"
                ? "VITE_PRIVATE_JOURNAL_ENABLED=true"
                : "VITE_PRIVATE_JOURNAL_ENABLED=false",
            ],
          },
        };
      });
      const verifyWeb = vi.fn(async (image) => {
        if (image === candidate) throw new Error("injected refresh failure");
      });
      await expect(
        deliverDormantJournal({
          previous,
          nativeDormant,
          guard: dormant,
          build: async () => candidate,
          readCandidateImage: async () => ({
            Id: candidate,
            Config: { Labels: nativeDormantBuildLabels, Env: [] },
          }),
          retain: vi.fn(),
          apply,
          assess: dormant,
          verifyBackend: vi.fn(),
          readWeb: async () => web,
          removeWeb: async () => {
            web = undefined;
          },
          startWeb,
          verifyWeb,
          tagWeb,
          recovery,
          stage: vi.fn(),
        }),
      ).rejects.toThrow(failure);
      expect(startWeb.mock.calls).toEqual([
        [candidate, journalDeliveryLabel],
        [previous.Image, journalDeliveryLabel],
      ]);
      expect(verifyWeb).toHaveBeenLastCalledWith(previous.Image, journalDeliveryLabel);
      expect(tagWeb).toHaveBeenCalledWith(previous.Image);
      expect(recovery).toHaveBeenCalledWith("exact_web_fallback_verified");
      expect(apply).not.toHaveBeenCalled();
    },
  );

  it("never removes a foreign web container during a failed replacement", async () => {
    const previous = {
      Id: "1".repeat(64),
      Image: journalPriorWebImage,
      State: { Running: true },
      Config: { Labels: {} },
    };
    const removeWeb = vi.fn(),
      tagWeb = vi.fn();
    let web = previous;
    await expect(
      deliverDormantJournal({
        previous,
        guard: async () => ({ schema: "dormant" }),
        build: async () => "sha256:" + "3".repeat(64),
        retain: vi.fn(),
        apply: vi.fn(),
        assess: async () => ({ schema: "dormant" }),
        verifyBackend: vi.fn(),
        readWeb: async () => web,
        removeWeb,
        tagWeb,
        stage: vi.fn(),
        async startWeb(_, label) {
          expect(label).toBe(journalDeliveryLabel);
          web = {
            ...previous,
            Id: "2".repeat(64),
            Image: "sha256:" + "4".repeat(64),
            Config: { Labels: { [journalLabelKey]: journalDeliveryLabel } },
          };
          throw new Error("test failure");
        },
      }),
    ).rejects.toThrow("Unexpected web container");
    expect(removeWeb.mock.calls).toEqual([[previous.Id]]);
    expect(tagWeb).not.toHaveBeenCalled();
  });
});
