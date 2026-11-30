import { describe, expect, it, vi } from "vitest";
import { collectOwnedJournalHostReview } from "../check-owned-private-journal-host-review.mjs";

function windowsFixture(tokenScope = "standard") {
  const volume = {
    status: "unknown",
    evidence: "access_denied",
    onWindowsVolume: true,
    shadowCopies: {
      source: "unknown",
      differentialStorage: "unknown",
      differentialProtection: "unknown",
      evidence: "unavailable",
      rawCopyId: "never include this identifier",
    },
  };
  return {
    readOnly: true,
    journalActivationEvaluated: false,
    tokenScope,
    localVolumeEvidence: { windows: volume, project: volume, userProfile: volume },
    windowsPaging: { state: "reported", volumes: [volume] },
    windowsSystemDumps: { configuredKind: "small", target: volume, dedicatedBacking: null },
    windowsVolumeSnapshots: { state: "unknown", evidence: "unavailable" },
    rawPath: "never include this path",
  };
}

describe("owned journal host review collection", () => {
  it("retains independent evidence and strips fields outside the report contract", async () => {
    const report = await collectOwnedJournalHostReview(
      async () => ({
        readOnly: true,
        activationEvaluated: false,
        evidence: "two_distinct_guest_descriptors",
        database: {
          evidence: "unverified",
          candidateStates: ["host_attachment_not_reported"],
          rawDevice: "never include this device",
          matchedFileVolume: windowsFixture().localVolumeEvidence.windows,
        },
        swap: { evidence: "unverified", candidateStates: ["provider_unavailable"] },
      }),
      async () => windowsFixture(),
    );
    expect(report.readOnly).toBe(true);
    expect(report.activationEvaluated).toBe(false);
    expect(report.backing.database.evidence).toBe("unverified");
    expect(report.backing.database.matchedFileVolume).toBeUndefined();
    expect(report.windows.tokenScope).toBe("standard");
    expect(report.windows.localVolumeEvidence.windows.shadowCopies.source).toBe("unknown");
    expect(JSON.stringify(report)).not.toContain("never include");
  });

  it("forwards redacted file volume evidence only on a unique match", async () => {
    const report = await collectOwnedJournalHostReview(
      async () => ({
        readOnly: true,
        activationEvaluated: false,
        evidence: "two_distinct_guest_descriptors",
        database: {
          evidence: "unique_candidate_descriptor_match",
          candidateStates: ["descriptor_reported"],
          matchedFileVolume: windowsFixture().localVolumeEvidence.windows,
        },
        swap: { evidence: "unverified", candidateStates: ["provider_unavailable"] },
      }),
      async () => windowsFixture(),
    );
    expect(report.backing.database.matchedFileVolume.status).toBe("unknown");
    expect(JSON.stringify(report)).not.toContain("never include");
  });

  it("runs Windows even when the backing subprocess fails", async () => {
    const readWindows = vi.fn(async () => windowsFixture("administrator"));
    const report = await collectOwnedJournalHostReview(async () => {
      throw new Error("never include this process error");
    }, readWindows);
    expect(readWindows).toHaveBeenCalledOnce();
    expect(report.backing).toBeNull();
    expect(report.windows.tokenScope).toBe("administrator");
    expect(report.activationEvaluated).toBe(false);
    expect(JSON.stringify(report)).not.toContain("never include");
  });

  it("preserves an explicit unavailable backing result without accepting an invalid Windows report", async () => {
    const backing = {
      readOnly: true,
      activationEvaluated: false,
      evidence: "unavailable",
      phase: "windows_candidates",
    };
    const report = await collectOwnedJournalHostReview(
      async () => backing,
      async () => ({ ...windowsFixture(), tokenScope: "never include this value" }),
    );
    expect(report.backing).toEqual(backing);
    expect(report.windows).toBeNull();
    expect(JSON.stringify(report)).not.toContain("never include");
  });
});
