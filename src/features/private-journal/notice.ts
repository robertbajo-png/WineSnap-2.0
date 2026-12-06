export const journalConsentVersion = 1;
// Advancing this gate requires the reviewed copy and the matching SQL version.
const reviewedOwnedConsentVersion: number | null = null;
const syntheticBuildKey = "sb_publishable_runtime_check_not_a_real_key";

export function isReviewedJournalNotice(version: number, reviewedVersion: number | null) {
  return Number.isInteger(version) && version > 1 && version === reviewedVersion;
}

export function ownedJournalNoticeReviewed() {
  return isReviewedJournalNotice(journalConsentVersion, reviewedOwnedConsentVersion);
}

export function journalNoticeScope(publicKey: string | undefined, fixtureRun: string | undefined) {
  if (ownedJournalNoticeReviewed()) return { kind: "reviewed" } as const;
  if (publicKey !== syntheticBuildKey || !fixtureRun || !/^[a-f0-9]{16}$/.test(fixtureRun)) return;
  return { kind: "fixture", run: fixtureRun } as const;
}

export function isJournalFixtureAccount(
  user: { email?: string; app_metadata?: Record<string, unknown> },
  run: string,
) {
  return (
    user.app_metadata?.winesnap_dev11_fixture === run &&
    user.email?.match(/^planning-(?:owner|peer|unmarked)-([a-f0-9]{16})@example\.test$/)?.[1] ===
      run
  );
}
