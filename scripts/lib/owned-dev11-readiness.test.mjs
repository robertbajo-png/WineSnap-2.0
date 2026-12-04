import { describe, expect, it } from "vitest";
import { assessOwnedDev11Readiness } from "../check-owned-dev11-readiness.mjs";
import { ownedScope } from "./owned-backend.mjs";
import {
  nativeDormantLabel,
  nativeDormantSourceLabel,
  nativeDormantWebRevision,
} from "./owned-native-journal-dormant.mjs";
import {
  journalDeliveryLabel,
  journalExportPriorWebImage,
} from "./owned-private-journal-delivery.mjs";
import {
  candidateBuildLabels,
  isolatedNativeDormantPair,
} from "./private-journal-dormant-candidate.mjs";

const releasePair = isolatedNativeDormantPair("--native-dormant");

const unknownVolume = { status: "unknown", evidence: "access_denied" };
const ancestor = {
  observedScope: "existing_ancestor_only",
  privateAcl: "not_provisioned",
  cloudFiles: "outside_registered_root",
  volume: unknownVolume,
};
const protectedDestination = {
  observedScope: "exact_directory",
  privateAcl: "private_inheritable_acl_observed",
  cloudFiles: "outside_registered_root",
  volume: { status: "protected", evidence: "BitLocker" },
};

function evidence(destination = ancestor) {
  return {
    source: true,
    web: {
      name: "/winesnap-owned-web",
      scope: ownedScope,
      image: journalExportPriorWebImage,
      running: true,
      journal: journalDeliveryLabel,
      pairLabels: "",
      activationFlags: "",
    },
    tunnelPaused: true,
    health: true,
    image: {
      id: "sha256:c5402541cd9af4ac84b5475e23f40696817458e9c8279fd4af3942d9e8b04287",
      labels: {
        ...releasePair.labels,
        "winesnap.rehearsal": "dev11",
        "winesnap.rehearsal-source": releasePair.revision,
      },
    },
    packageVerified: true,
    host: {
      protocol: "winesnap-native-journal-host-preflight-v2",
      readOnly: true,
      journalActivationEvaluated: false,
      tokenScope: "standard",
      candidateDirectories: Object.fromEntries(
        ["store", "storeKey", "archiveVault", "export"].map((name) => [
          name,
          structuredClone(destination),
        ]),
      ),
      windowsLocalDumps: { noObservedOverrides: true },
      windowsPaging: { state: "reported", volumes: [unknownVolume] },
      windowsSystemDumps: {
        configuredKind: "small",
        target: unknownVolume,
        dedicatedBacking: null,
      },
      windowsVolumeSnapshots: { state: "unknown" },
      currentUserFileHistory: "configuration_file_not_found",
      effectiveCrashCapture: "not_verified",
      independentBackupAndSyncCoverage: "not_verified",
    },
  };
}

describe("read-only owned DEV-11 delivery review", () => {
  it("reports the exact staged pair without interpreting any technical success as approval", () => {
    const report = assessOwnedDev11Readiness(evidence());
    expect(report).toMatchObject({
      readOnly: true,
      installationAuthorized: false,
      activationAuthorized: false,
      candidate: {
        rehearsalImageIsNotInstallable: true,
        configuredInstallerRevision: nativeDormantWebRevision,
      },
      dormant: {
        technicalPreflightPassed: true,
        blockers: [
          "separate_maintenance_approval_required",
          "fresh_exact_backup_and_isolated_restore_required",
        ],
      },
    });
    expect(Object.values(report.technical).every(Boolean)).toBe(true);
    expect(report.realUse.blockers).toContain("exact_native_directories_unverified");
  });

  it("does not infer effective crash, backup or rights readiness from complete path controls", () => {
    const report = assessOwnedDev11Readiness(evidence(protectedDestination));
    expect(report.realUse.blockers).not.toContain("exact_native_directories_unverified");
    expect(report.realUse.blockers).not.toContain("destination_acl_sync_or_volume_unverified");
    expect(report.realUse.blockers).toEqual([
      "effective_crash_and_independent_copy_scope_unverified",
      "actual_restart_recovery_unverified",
      "reviewed_notice_rights_and_risk_decisions_required",
      "fresh_owner_binding_and_installed_acceptance_required",
      "separate_real_use_approval_required",
    ]);
    expect(report.activationAuthorized).toBe(false);
  });

  it("blocks real use for one synced destination even if every ACL and volume is trusted", () => {
    const input = evidence(protectedDestination);
    input.host.candidateDirectories.export.cloudFiles = "inside_registered_root";
    const report = assessOwnedDev11Readiness(input);
    expect(report.realUse.windows.candidateDirectories.export.cloudFiles).toBe(
      "inside_registered_root",
    );
    expect(report.realUse.blockers).toContain("destination_acl_sync_or_volume_unverified");
  });

  it.each([
    [
      "superseded rehearsal image identity even with current labels",
      (input) => {
        input.image.id = "sha256:ad407e9f2711c65fb49b8f055399ecc760b4ab68ee8d95e40986cc2163a660e3";
      },
      "exactRehearsalImageAvailable",
    ],
    [
      "historical staged manifest on the current rehearsal image",
      (input) => {
        input.image.labels[nativeDormantLabel] = candidateBuildLabels[nativeDormantLabel];
      },
      "exactRehearsalImageAvailable",
    ],
    [
      "rehearsal source label",
      (input) => {
        input.image.labels[nativeDormantSourceLabel] = "f".repeat(40);
      },
      "exactRehearsalImageAvailable",
    ],
    [
      "package",
      (input) => {
        input.packageVerified = "true";
      },
      "stagedNativePackageVerified",
    ],
    [
      "local source",
      (input) => {
        input.source = false;
      },
      "reviewedSourceAvailableInCleanCheckout",
    ],
    [
      "running web image",
      (input) => {
        input.web.image = input.image.id;
      },
      "exactInstalledWebDormant",
    ],
    [
      "unexpected pair label",
      (input) => {
        input.web.pairLabels = "x";
      },
      "exactInstalledWebDormant",
    ],
    [
      "unexpected activation flag",
      (input) => {
        input.web.activationFlags = "x";
      },
      "exactInstalledWebDormant",
    ],
    [
      "tunnel state",
      (input) => {
        input.tunnelPaused = null;
      },
      "ownedTunnelPaused",
    ],
    [
      "health",
      (input) => {
        input.health = false;
      },
      "loopbackHealthOk",
    ],
  ])("fails closed when the %s does not match", (_name, update, blocker) => {
    const input = evidence();
    update(input);
    const report = assessOwnedDev11Readiness(input);
    expect(report.dormant.technicalPreflightPassed).toBe(false);
    expect(report.dormant.blockers[0]).toBe(blocker);
  });

  it("rejects unexpected host protocols or assertions of activation eligibility", () => {
    for (const mismatch of [
      { protocol: "other" },
      { readOnly: false },
      { journalActivationEvaluated: true },
    ]) {
      const input = evidence();
      Object.assign(input.host, mismatch);
      const { realUse } = assessOwnedDev11Readiness(input);
      expect(realUse.windows).toBeNull();
      expect(realUse.blockers).toContain("windows_metadata_unverified");
    }
  });

  it("never forwards private fields from the probe, local runtime or status objects", () => {
    const input = evidence();
    input.host.windowsLocalDumps.dumpLocation = "do-not-project";
    input.host.candidateDirectories.store.volume.id = "do-not-project";
    input.web.unexpected = "do-not-project";
    input.image.labels.extra = "do-not-project";
    const report = assessOwnedDev11Readiness(input);
    expect(JSON.stringify(report)).not.toContain("do-not-project");
    expect(report.dormant.technicalPreflightPassed).toBe(true);
  });
});
