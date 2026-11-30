import { describe, expect, it, vi } from "vitest";
import {
  isJournalFixtureAccount,
  isReviewedJournalNotice,
  journalNoticeScope,
  ownedJournalNoticeReviewed,
} from "./notice";

const syntheticKey = "sb_publishable_runtime_check_not_a_real_key";
const run = "0123456789abcdef";

describe("journal notice review boundary", () => {
  it("never treats the draft as reviewed", () => {
    expect(ownedJournalNoticeReviewed()).toBe(false);
    expect(isReviewedJournalNotice(1, 1)).toBe(false);
    expect(isReviewedJournalNotice(2, 1)).toBe(false);
    expect(isReviewedJournalNotice(2, null)).toBe(false);
    expect(isReviewedJournalNotice(2.5, 2.5)).toBe(false);
    expect(isReviewedJournalNotice(2, 2)).toBe(true);
  });

  it("rejects the draft in an ordinary build even with a fixture run set", () => {
    expect(journalNoticeScope("sb_publishable_owned_configuration", run)).toBeUndefined();
    expect(journalNoticeScope(undefined, run)).toBeUndefined();
    expect(journalNoticeScope(syntheticKey, undefined)).toBeUndefined();
    expect(journalNoticeScope(syntheticKey, "too-short")).toBeUndefined();
    expect(journalNoticeScope(syntheticKey, run)).toEqual({ kind: "fixture", run });
  });

  it("requires trusted metadata for the exact fixture run and address", () => {
    const user = { email: `planning-owner-${run}@example.test` };
    const metadata = { winesnap_dev11_fixture: run };
    const selfMarked = { ...user, user_metadata: metadata };
    expect(isJournalFixtureAccount(selfMarked, run)).toBe(false);
    expect(isJournalFixtureAccount({ ...user, app_metadata: metadata }, run)).toBe(true);
    expect(isJournalFixtureAccount({ ...user, app_metadata: metadata }, "abcdef0123456789")).toBe(
      false,
    );
    expect(
      isJournalFixtureAccount({ email: "local-owner@example.test", app_metadata: metadata }, run),
    ).toBe(false);
  });
});

describe("journal UI notice gate", () => {
  it.each([
    { mode: "production", origin: "http://127.0.0.1:5212", allowed: false },
    { mode: "private-journal-check", origin: "http://127.0.0.1:5212", allowed: false },
    { mode: "private-journal-check", origin: "http://127.0.0.1:5291", allowed: true },
  ])(
    "matches the reviewed or isolated audience for $mode on $origin",
    async ({ mode, origin, allowed }) => {
      vi.resetModules();
      try {
        vi.stubEnv("MODE", mode);
        vi.stubEnv("VITE_PRIVATE_JOURNAL_ENABLED", "true");
        vi.stubEnv("VITE_OWNED_BACKEND_ENABLED", "true");
        vi.stubGlobal("window", { location: { origin } });
        const { canOpenPrivateJournal } = await import("./feature");
        expect(canOpenPrivateJournal()).toBe(allowed);
      } finally {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
      }
    },
  );
});
