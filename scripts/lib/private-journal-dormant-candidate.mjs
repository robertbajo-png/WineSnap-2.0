import assert from "node:assert/strict";
import {
  exactNativeDormantWebMarker,
  nativeDormantLabel,
  nativeDormantSourceLabel,
  verifyNativeDormantStartupPackage,
  verifyNativeJournalBundle,
} from "./owned-native-journal-dormant.mjs";

// This package is available only to the isolated rehearsal, not the owned updater.
export const candidateMode = "--native-dormant-candidate";
export const candidateWebRevision = "69a73dc9175d1e2362fc2366d63459f8c434c141";
export const candidateManifest = "8c9dbe948253c42251907d9f888040e9e16b2c0a2e2e7fc5941c42ffa8e11303";
export const candidateBuildLabels = Object.freeze({
  [nativeDormantLabel]: candidateManifest,
  [nativeDormantSourceLabel]: candidateWebRevision,
  "winesnap.rehearsal-native-candidate": "true",
});

export function verifyJournalCandidateBundle(root, marker = candidateManifest) {
  assert.equal(marker, candidateManifest);
  return verifyNativeJournalBundle(root, marker, { revision: candidateWebRevision, files: 7 });
}

export function journalCandidateStartup(web, verifyPackage) {
  const marker = exactNativeDormantWebMarker(web, candidateBuildLabels);
  return verifyNativeDormantStartupPackage(marker, verifyPackage);
}
