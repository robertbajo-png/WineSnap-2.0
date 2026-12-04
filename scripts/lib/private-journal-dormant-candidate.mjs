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
export const candidateWebRevision = "147bd28e8f22356342b74dda82d75783d699098d";
export const candidateManifest = "2211888d6ba8e0f93c13a3561f8a9862b7b386d8e48f67f0a2bb788b30c2714d";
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
