import assert from "node:assert/strict";
import {
  exactNativeDormantWebMarker,
  nativeDormantLabel,
  nativeDormantManifest,
  nativeDormantRehearsalLabel,
  nativeDormantSourceLabel,
  nativeDormantWebRevision,
  verifyNativeDormantStartupPackage,
  verifyNativeJournalBundle,
  verifyStagedNativeJournal,
} from "./owned-native-journal-dormant.mjs";

// Rehearsal images remain distinct even when the installer selects the same source and manifest.
export const candidateMode = "--native-dormant-candidate";
export const candidateWebRevision = "69a73dc9175d1e2362fc2366d63459f8c434c141";
export const candidateManifest = "8c9dbe948253c42251907d9f888040e9e16b2c0a2e2e7fc5941c42ffa8e11303";
const rehearsalLabels = (revision, manifest) =>
  Object.freeze({
    [nativeDormantLabel]: manifest,
    [nativeDormantSourceLabel]: revision,
    [nativeDormantRehearsalLabel]: "true",
  });
export const candidateBuildLabels = rehearsalLabels(candidateWebRevision, candidateManifest);

export function verifyJournalCandidateBundle(root, marker = candidateManifest) {
  assert.equal(marker, candidateManifest);
  return verifyNativeJournalBundle(root, marker, { revision: candidateWebRevision, files: 7 });
}

export function isolatedNativeDormantPair(mode) {
  if (mode === candidateMode)
    return {
      revision: candidateWebRevision,
      labels: candidateBuildLabels,
      verify: verifyJournalCandidateBundle,
    };
  if (mode === "--native-dormant")
    return {
      revision: nativeDormantWebRevision,
      labels: rehearsalLabels(nativeDormantWebRevision, nativeDormantManifest),
      verify: verifyStagedNativeJournal,
    };
}

export function journalCandidateStartup(web, verifyPackage, labels = candidateBuildLabels) {
  const marker = exactNativeDormantWebMarker(web, labels);
  return verifyNativeDormantStartupPackage(marker, verifyPackage);
}
