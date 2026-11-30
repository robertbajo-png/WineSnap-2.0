import { describe, expect, it } from "vitest";
import { ownedBackingEvidence } from "../check-owned-private-journal-backing.mjs";

const db = "6" + "a".repeat(31);
const swap = "6" + "b".repeat(31);
const unrelated = "6" + "c".repeat(31);
const guest = `naa.${db}\nnaa.${swap}\n`;
const observed = (descriptors) => ({ service: "a".repeat(64), descriptors });
const compare = (descriptors, host) =>
  ownedBackingEvidence(observed(descriptors), host, observed(descriptors));
const descriptor = (identifier, format = 3) => ({ state: "reported", identifier, format });
const absent = { state: "host_attachment_not_reported" };
const volume = (status) => ({
  status,
  evidence: "BitLocker",
  shadowCopies: {
    source: "none_reported",
    differentialStorage: "unknown",
    differentialProtection: "not_applicable",
    evidence: "vss_sources_cross_checked",
  },
});

describe("owned journal backing evidence", () => {
  it("accepts only observed exact descriptors without reporting raw identifiers", () => {
    const report = compare(guest, {
      database: [descriptor(db.toUpperCase())],
      swap: [descriptor(`naa.${swap}`, 8), descriptor(unrelated)],
    });
    expect(report).toEqual({
      readOnly: true,
      evidence: "two_distinct_guest_descriptors",
      database: {
        evidence: "unique_candidate_descriptor_match",
        candidateStates: ["descriptor_reported"],
      },
      swap: {
        evidence: "unique_candidate_descriptor_match",
        candidateStates: ["descriptor_reported", "descriptor_reported"],
      },
      activationEvaluated: false,
    });
    for (const value of [db, swap, unrelated]) expect(JSON.stringify(report)).not.toContain(value);
  });

  it("never infers a match from presence, absence of attachment or incomplete inventory", () => {
    const report = compare(guest, {
      database: [absent],
      swap: [descriptor(swap), { state: "provider_unavailable", path: "local test filename" }],
    });
    expect(report.database.evidence).toBe("unverified");
    expect(report.swap.evidence).toBe("unverified");
    expect(JSON.stringify(report)).not.toContain("local test filename");
  });

  it("preserves only the exact matched file's redacted volume evidence", () => {
    const report = compare(guest, {
      database: [{ ...descriptor(db), volume: { ...volume("protected"), path: "private path" } }],
      swap: [
        { ...descriptor(unrelated), volume: volume("protected") },
        { ...descriptor(swap), volume: volume("not_protected") },
      ],
    });
    expect(report.database.matchedFileVolume).toEqual(volume("protected"));
    expect(report.swap.matchedFileVolume).toEqual(volume("not_protected"));
    expect(JSON.stringify(report)).not.toContain("private path");
    expect(report.activationEvaluated).toBe(false);
  });

  it.each(["partial", "duplicate", "invalid volume"])(
    "does not bind volume results for %s proof",
    (state) => {
      const file = { ...descriptor(swap), volume: volume("protected") };
      const bad =
        state === "partial"
          ? [file, absent]
          : state === "duplicate"
            ? [file, file]
            : [{ ...file, volume: { status: "protected" } }];
      const report = compare(guest, { database: [absent], swap: bad });
      expect(report.swap.matchedFileVolume).toBeUndefined();
    },
  );

  it("distinguishes complete mismatches from ambiguous duplicates", () => {
    const report = compare(guest, {
      database: [descriptor(unrelated)],
      swap: [descriptor(swap), descriptor(`NAa.${swap.toUpperCase()}`, 8)],
    });
    expect(report.database.evidence).toBe("no_descriptor_match");
    expect(report.swap.evidence).toBe("ambiguous_match");
  });

  it.each([descriptor(db, 8), descriptor(db, 1), descriptor(db, "3"), descriptor("0".repeat(32))])(
    "refuses a missing or different descriptor format",
    (candidate) => {
      const report = compare(guest, { database: [candidate], swap: [] });
      expect(report.database).toEqual({
        evidence: "unverified",
        candidateStates: ["descriptor_unavailable"],
      });
      expect(report.swap.evidence).toBe("unverified");
    },
  );

  it.each([undefined, `naa.${db}\nnaa.${db}`, `naa.${db}\neui.${swap}`, guest + "extra\n"])(
    "does not publish partial, duplicate or unsupported guest evidence",
    (input) => {
      expect(compare(input, { database: [descriptor(db)], swap: [] })).toEqual({
        readOnly: true,
        evidence: "unavailable",
        activationEvaluated: false,
      });
    },
  );

  it("refuses a device or container change while collecting Windows metadata", () => {
    const host = { database: [descriptor(db)], swap: [descriptor(swap)] };
    expect(
      ownedBackingEvidence(observed(guest), host, observed(`naa.${db}\nnaa.${unrelated}`)).evidence,
    ).toBe("unavailable");
    expect(
      ownedBackingEvidence(observed(guest), host, { ...observed(guest), service: "b".repeat(64) })
        .evidence,
    ).toBe("unavailable");
  });
});
