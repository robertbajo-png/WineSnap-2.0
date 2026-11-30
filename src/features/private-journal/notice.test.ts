import { describe, expect, it } from "vitest";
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
