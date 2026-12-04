# DEV-11: Safety and data protection review

Reviewed 2026-11-28 against source `ce0799e` and the
[canonical plan](development-plan.md#dev-11-optional-meal-goals-and-measured-ketones).
**Design approved for source and synthetic tests only.** This is an engineering review
and impact-assessment screening, not a signed DPIA, legal opinion, medical
validation, or authorization to collect real measurements.

## Existing WineSnap Boundary

| Area | Observed in source | DEV-11 decision |
| --- | --- | --- |
| Recipe nutrition and Keto | [NutritionPanel](../src/features/nutrition/NutritionPanel.tsx) starts in Standard and keeps the adult comparison mode and limit in temporary view state. [Calculation contract](recipe-nutrition-2026-10-25.md) preserves incomplete totals and separates label conventions. | Reuse the calculation and display provenance. Do not turn Keto mode, a draft limit or recipe adaptation into consent, stored settings or measured data. |
| Meal history and households | [Meals API](../src/features/meals/api.ts) reads saved cook sessions and wine links. Its family and diner paths have their own sharing scope. | Reuse the Kitchen placement and owner checks, not household membership, diner identifiers, completed cooking as proof of intake, or taste-memory permissions. |
| Photo meals | [Meal photo contract](../src/features/meal-photos/domain.ts) distinguishes image ranges, entered grams and unknown quantities. [DEV-10 local update](owned-meal-photo-local-update.md) records the private image path. | A confirmed photo item or manually entered food weight is still not a ketone reading. Do not add measurements to the image payload, photo table or bucket. |
| Authentication, export and erasure | [Account write scope](../src/lib/accountWriteScope.ts) helps with stale client actions but is not authorization. [Privacy export](../supabase/functions/privacy-export/handler.ts) enumerates allowed tables, and the [erasure worker](../supabase/functions/_shared/privacyErasure.ts) deletes the account after its file cleanup. | Reuse verified account checks and rights flows with explicitly scoped DEV-11 data. Existing owner, export and whole-account rules do not cover feature withdrawal or individual measurement erasure. |
| Local storage and recovery | [Kitchen offline storage](../src/features/kitchen/storage.ts) and the [service worker](../public/sw.js) preserve ordinary offline use. [Owned backup](../scripts/run-owned-windows.ps1) encrypts application archives with Windows DPAPI and rotates at most seven copies, dropping files older than seven days when a backup succeeds. [Portable backup](portable-backup-2026-11-01.md) can wrap that application archive for off-device use. | Do not add health data to offline storage. Review old-archive restoration, expiry with a failed scheduler, and portable exclusion before enabling real measurements. Archive encryption does not prove live disk encryption. |

The source inventory found no stored personal carbohydrate goal or ketone
measurement contract. The installed DEV-10 evidence is a baseline for local
delivery, not evidence of DEV-11 ownership, retention or recovery.

## Proposed Product Contract

Purpose: a personal recipe comparison and a private journal for an adult
using their own local account. No household, child, coaching, clinician or
public view. Each of the two features can be used without the other.

- **Meal goal:** one editable, explicitly self-set available-carbohydrate
  goal in grams per meal or per day, without a suggested amount. Compare
  a per-meal goal only to an explicitly selected and complete recipe
  estimate, clearly labelled as an estimate. A daily comparison requires
  a complete, explicitly confirmed total for the same metric and period.
  Existing recipe, cook and photo rows do not establish that total: show
  the goal without a progress verdict when consumption is unverified. No
  automatic adaptation, deficit, score, streak or restriction.
- **Measurement journal:** manually enter a reading already obtained by
  the account owner. Store owner and entry IDs, method, unit or categorical
  scale, observed reading and measured time. Show the selected time and
  resolve ambiguous local times explicitly. Store a canonical instant and
  enforce the retention window by measured time, not edit time.
- **Methods:** blood beta-hydroxybutyrate in `mmol/L`, breath acetone
  measured in `ppm`, and urine acetoacetate as the exact category of a
  reviewed, identified strip scale. A numeric blood or breath reading
  must be finite with validated precision and the exact supported unit.
  Do not map proprietary scores or an out-of-range display to a number.
  Do not convert urine categories to a concentration or assign a numeric
  zero to a negative strip. Preserve original supported distinctions and
  reject unsupported combinations without guessing.
- **Display:** show method, unit, time and manual provenance with each
  reading. History is ordered by time within the same method and unit
  (and same scale for urine); no mixed series, inferred values, severity
  labels, clinical ranges, "confirmed ketosis" or treatment suggestions.
  No optional free-text notes, device identifiers, photos, symptom
  fields, medication data, syncing or automated device import.

The proposed formats reflect [FDA's blood meter decision summary](https://www.accessdata.fda.gov/cdrh_docs/reviews/K182593.pdf),
[Suntrup et al.'s original breath study](https://pmc.ncbi.nlm.nih.gov/articles/PMC7520093/),
and the [FDA urine strip decision summary](https://www.accessdata.fda.gov/cdrh_docs/reviews/k170587.pdf).
The [manufacturer's strip legend](https://shop.ascensiadiabetes.com/pages/ketostix-insert)
is evidence for that specific scale only. These are input-format references,
not device endorsements, conversion rules or clinical thresholds. The product
is a journal, not for diagnosis, treatment or monitoring a medical condition.
Intended use, actual behavior and claims all matter. Reassess qualification
before any device connection, interpretation, clinical alert or medical claim
under the [MDR, recital 19 and Article 2](https://eur-lex.europa.eu/eli/reg/2017/745/oj/eng/pdf)
and [MDCG software guidance, revision 1](https://health.ec.europa.eu/latest-updates/update-mdcg-2019-11-rev1-qualification-and-classification-software-regulation-eu-2017745-and-2025-06-17_en).

## Consent and Data Lifecycle

Design on the basis that identifiable ketone readings are health data.
Protect the saved target and its setting too, since context may reveal
health information. Where GDPR applies, the proposed basis for each
optional purpose is consent under Article 6(1)(a), with explicit consent
under Article 9(2)(a) where required. This is not a determination of the
operator's basis. A private Windows host does not decide whether the
household exception applies or who is controller or processor. Resolve
those roles and contacts before real activation; the existing
[processing assessment](privacy-processing-assessment-2026-10-25.md) did
not verify the legal entity or approve this purpose. See the
[GDPR, Articles 2, 4, 5, 6, 7, 9 and 13; recitals 18 and 35](https://eur-lex.europa.eu/legal-content/EN-SV/TXT/?uri=CELEX%3A32016R0679),
[IMY on sensitive data](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/introduktion-till-gdpr/personuppgifter/kansliga-personuppgifter/nar-far-ni-behandla-kansliga-personuppgifter/)
and [EDPB consent guidelines](https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_202005_consent_en.pdf).

- Release disabled; for an eligible account, present two separate off-by-default
  controls with clear scope, retention, access and rights before opt-in. No
  prechecked box, bundled terms, previous Keto selection or change to ordinary
  features on refusal. Keep only proof needed for the selected purpose and
  version. Withdrawal must be as easy as opt-in, without a support request.
- **Proposal:** retain only the current meal goal until it is replaced, deleted,
  switched off or the account is erased. Retain readings for 90 days from
  measurement, or less when deleted or switched off. Block expired reads and
  exports from the deadline and cover purge retries and restart. No historical
  target versions or renewed reading retention by editing.
- A successful off action revokes reads/writes and removes that feature's
  stored content, including pending work. Clear open views immediately and
  refuse stale requests using a server-side account and consent check at
  commit. Keep the other feature unchanged. A later opt-in starts empty.
  Support correction, individual reading deletion and whole-account erasure.
  Do not report a failed or offline deletion as complete.
- Provide an explicit, machine-readable owner export with the original
  method, unit, scale, reading, time and separate goal. Recheck owner,
  account and consent when returning results. Use a protected local path
  and no share link; tell the owner a file they save is a separate copy.
  Do not omit DEV-11 data from the local rights process. See
  [GDPR Articles 15 to 17 and 20](https://eur-lex.europa.eu/eli/reg/2016/679/2016-05-04/eng/pdf).
- Self-hosting is not, by itself, an access or encryption control. Only
  the verified local account, narrowly scoped local processes and necessary
  Windows/Docker infrastructure may handle the records. Do not promise
  protection against a compromised OS or administrator. Verify encryption
  of the live database disk and temporary/WAL data, and rule out OS/cloud
  sync of the relevant paths before real activation.

### Backup and Withdrawal

Propose only protected, same-installation archives for DEV-11 content,
with an enforced maximum of seven days. Expire stale copies even after a
missed backup before making recovery available. The existing backup rotation
alone is not proof of that bound. Block portable creation/export containing
DEV-11 data until verified exclusion exists; do not silently label a partial
backup complete. User-requested data export is a separate action.

Restore with DEV-11 locked, in isolation first. Keep the minimum revocation
and deletion evidence outside the restorable archive so an older copy
cannot replace the newer decisions. Record only protected, opaque identifiers
and scope/timing needed to suppress restored data, never measurement or goal
content. This is still protected metadata. Propose keeping a deletion receipt
only while a permitted archive may contain the data, with at most one
verification day after archive expiry (at most eight days from deletion).
Settle its basis before activation; do not extend the window silently.
Reapply withdrawal, per-entry deletion, account erasure and
expiry before either feature or its export opens. If independent evidence
is missing or stale, keep DEV-11 locked: do not serve resurrected records
or infer consent from a snapshot. Ordinary WineSnap recovery remains
separate. Build a synthetic proof that a retained record can be restored,
while one erased after the snapshot cannot, including interruption/restart.

### Existing Routes and Portable Copy Paths

Both the [gated proxy](../config/owned-windows/gated-internet.conf) and
[alternate proxy](../config/owned-windows/internet.conf) forward app paths
and backend REST paths. The [ordinary privacy export](../src/routes/api/privacy/privacy-export.ts)
is an app path. A paused tunnel is an operating constraint, not proof
that these routes would reject the new data if it were reopened.

- Use distinct local-only entry points for DEV-11 reads, writes and the
  owner export. Block those entry points in both ingress configurations;
  verify the local server boundary independently. Do not trust a client
  flag, Host header or the fact that a request passed the outer login gate.
  Deny direct access to DEV-11 tables and functions through backend REST
  with any browser token, including the owner's. The local handler still
  verifies owner, active account and current consent.
- Keep the ordinary export available for its existing data. The local
  rights interface labels it separately from the dedicated DEV-11 export.
  Do not add these records to a shared allowlist also used by proxied exports.
  The [browser rehearsal](owned-private-journal.md#separate-account-and-journal-exports)
  checked the ordinary downloaded file while the journal was held and
  available. It does not replace the first-use rights review.
  Rehearse denial with authenticated synthetic owners at both simulated
  ingress modes and their direct REST paths, leaving the real tunnel paused.

The [portable wrapper](../scripts/run-owned-portable.ps1) reads a verified
app archive for Create. Its Export action can copy an existing encrypted
file as is, without decrypting it. An off switch or filename is therefore
not proof of what an older artifact contains.

- Before enabling real data, verify exclusion from the actual portable
  payload, including the database dump, not just its inventory. Create must
  verify the contents and bind trusted exclusion evidence to the resulting
  archive bytes before making the file available. Before either copy path
  runs, compare that evidence against the exact source file. Stop safely
  without a match; preserve verified pre-DEV-11 archives.
- Rehearse and RecoverFiles must also verify permitted scope before
  materializing recovered files. Test refusal of a portable artifact with
  DEV-11 content as well as restoration of an eligible local archive from
  before a withdrawal. Do not let previously approved app recovery reopen
  this new data class or bypass the separate withdrawal evidence.

## Risks and Required Evidence

| Risk | Proposed reduction | Evidence before real activation |
| --- | --- | --- |
| A comparison is mistaken for clinical advice or a missing serving for zero intake. | Neutral self-set goal, input provenance, no recommendation/alert; method-specific journal with no estimates. | Invalid units, missing data, timestamps/DST, all three methods, and no mixed history or claims; check mobile wording and layout. |
| A stale tab or another account sees or writes data. | Backend default-off and owner authorization, separate feature scope, active account and current consent checks, restrictive grants/RLS, epoch-based invalidation. Request body does not establish owner. | Synthetic owner, peer, household member, anonymous and erasing-account tests; revoke during in-flight save/export, logout, back navigation and account switch. |
| Records escape via caches, sharing, logs or AI. | Local-only routes and export; deny at ingress as well as server, not a browser flag or forwarded-header check. No health text/values in URLs, offline caches, SSR, telemetry or provider context. | Loopback works only when enabled; simulated proxy/direct-RPC attempts denied; inspect network traffic, cache and logs with synthetic data. Test unrelated cellar, recipe, household and chat flows unchanged. |
| Host or backup loss exposes values, or restore undoes erasure. | Disk and archive controls, isolated recovery, independent revocation evidence and exclusion from portable copies. | Verify host protection and retention jobs, loss-of-journal fail-closed behavior, exact backup/restore scope, erasure and rollback with no newer data overwritten. |
| Feature is used for minors, third parties or healthcare. | First use limited to the verified adult owner's account; no age/health dossier, family link, device connection, clinical interpretation or public release. | Review the actual audience/access path and notice. Reassess before expanding to other users or uses. |

Identifiable health data and potentially harmful misuse justify a scoped
impact assessment as a release gate even for a small local pilot. Assess
the actual scale, recipients, audience, safeguards and residual risk under
[GDPR Articles 25, 32, 35 and 36](https://eur-lex.europa.eu/eli/reg/2016/679/2016-05-04/eng/pdf)
and [IMY's DPIA screening criteria](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/konsekvensbedomning/nar-ska-en-konsekvensbedomning-genomforas/).
Consent alone does not remove the need for an impact assessment where
required. If high residual risk cannot be reduced, do not activate; obtain
qualified advice on any prior consultation obligation.

## Owner Decision

The owner approved the two separate controls, manual methods, 90-day live
history, deletion on withdrawal and local-only seven-day backup design for
a disabled build and synthetic verification only. See the
[implementation notes](owned-private-journal.md) for subsequent evidence.
The owner later approved and received the dormant local installation. That
window did not approve real use, processing roles or the draft notice below.
Before real use, complete the scoped impact review, settle controller
responsibility, withdrawal evidence and retention, verify technical and host
controls, and publish the specific notice in the local app. The individual
account still has to explicitly opt in. Do not activate or collect actual
values through chat, development fixtures or an approval of this document.

This checkpoint reviewed the repository and primary sources only. No app
code, schema, stored data, runtime, connector, old production or abandoned
Supabase test was changed. DEV-09 remains out of scope.

## Draft Activation Impact Review

**Not approved for collection.** The proposed first use covers one adult
account holder recording their own data on the private Windows installation.
It excludes other people, household sharing, remote access, healthcare and
public release. Do not infer a purely personal purpose, the controller or a
contact from the installation or the previous site's notice. The operator
must confirm how and for whom the feature will be used, who determines its
purpose and means, and any actual recipients. If GDPR applies, record the
basis for each purpose and for any retained control metadata, and supply the
Article 13 information. Consent to use one feature is not consent to the
other or permission for broader use. See [GDPR Articles 2, 4, 6, 7, 9 and 13](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng).

- **Necessity and proportionality:** keep one current user-entered target
  and only the measurements the owner enters, with method, value/unit or
  category, and measurement time. Preserve no target history, inferred
  intake, third-party values, symptoms, identifiers for measuring devices,
  images or AI context for either purpose. A simple journal and separate
  estimate comparison are sufficient; neither needs scoring or profiling.
- **Withdrawal evidence differs from the initial proposal.** The
  [actual schema](../config/owned-windows/dev11.sql) uses only the current
  account binding, purpose-specific consent time, notice version and
  revision, and permits for still-current measurements. Off clears the
  selected purpose's consent information; deleting or expiring a reading
  removes its permit. The restore check requires positive current evidence
  outside the backup. It does not store a separate eight-day deletion receipt.
  Review and accept this smaller design explicitly, including the owner
  binding and revisions retained while enrolled and removal on account erasure.
- **Residual risk:** installed denial in the dormant configuration and the
  synthetic role, restore and expiry checks are evidence of those cases,
  not of protected real use. The [December 3 host check](owned-private-journal.md#december-3-elevated-combined-result)
  verified encryption and reported VSS differential placement for the
  Windows volume. Even with an administrator token it did not establish the
  active Docker and WSL backing or its snapshot and sync coverage. The
  running web and database containers have a WSL crash collector route;
  a zero core limit or absent dump folder does not establish protected
  handling.
  [Registered Cloud Files and File History checks](owned-private-journal.md#registered-sync-and-file-history)
  narrowed the known copy paths; they did not establish exclusion from VSS
  or independent backup and sync.
  The runtime job and its independent recovery state are not enrolled.
  Missing protection or stale control state is a no-go for live data,
  not an accepted residual risk.
- **Export destination must be verified on the installed host.** The
  browser-selected download was replaced in source by the
  [protected local save](owned-private-journal.md#protected-local-export).
  Before activation, verify the installed destination on a protected,
  non-synced volume with a synthetic export, and retain a viable rights
  process when export is paused. The app cannot erase a separately saved copy.

This is a product release check even if a purely personal use is established.
If GDPR applies, the operator must record the actual screening decision and
ratings against [IMY's DPIA criteria](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/konsekvensbedomning/nar-ska-en-konsekvensbedomning-genomforas/)
and [Articles 35 and 36](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng).
Sensitive data is a relevant criterion; limited scale does not itself decide
the outcome. Reassess on any change of audience, access or purpose. If high
residual risk remains, do not activate and seek qualified advice on whether
prior consultation is required.

### Notice Draft For Review

- **Meal goal:** "Save a carbohydrate goal you choose. It is used to compare
  with labelled meal estimates, not to infer what you ate or whether you are
  in ketosis. Only your current goal is saved. You can replace it, delete it
  or turn this off separately from the ketone journal."
- **Ketone journal:** "Save your own manually measured result, method, unit
  or category, and measurement time. Results are available for at most 90
  days from measurement, or until you delete them or turn this off. Blood,
  breath and urine are separate. This is not for diagnosis or treatment."
- **Both choices:** "Leaving either off does not limit ordinary WineSnap.
  WineSnap does not send these journal entries to family, the public or AI.
  If you turn a feature off, its content is removed from the live journal.
  Separate encrypted local backups may contain a copy that can be used for
  recovery for up to seven days from capture, but not to bring back withdrawn,
  deleted or expired entries. Cleanup runs when maintenance can complete."
- **Export:** "Export saves a separate JSON file in your private local export
  folder. The file itself is not encrypted. Removing data from the journal
  does not remove any file you have exported or copied."

The [Swedish in-app draft](../src/features/private-journal/PrivateJournalPanel.tsx)
shows the technical handling before either separate choice. It distinguishes
recovery eligibility from removal of old files, and local exports from data
that WineSnap can erase. The draft is reviewable in the synthetic browser
build, not a complete notice or permission for real use. No controller,
contact or legal basis was inferred. Version `1` is the existing synthetic
contract and is not evidence that an actual account saw or approved this copy.

The source keeps version `1` out of the owned-use path even if the runtime
or browser feature flags are set early. The draft runtime path requires
the synthetic build marker and matching administrator-set Auth metadata for
the disposable test run; ordinary account metadata does not grant access.
See [Supabase's distinction between user and application metadata](https://supabase.com/docs/guides/database/postgres/row-level-security#authjwt).
There is no environment override to mark a notice reviewed. A new, reviewed
notice must be assigned a distinct matching version in the client, server
and guarded SQL. This source check does not establish consent, authorize
an installation or change the current dormant database.

Before delivery, fill in the approved responsibility and rights contact,
purposes and basis where applicable, recipients and transfers, retention of
the control metadata, and how to make a request or complain where applicable.
Review the exact Swedish notice in the app before presenting either checkbox.
Use a distinct consent version for that approved copy, enforced by the client,
server and installed SQL. Check disclosure and export again with the approved
copy on a narrow screen and with synthetic data only. Do not publish
placeholder contact information or enable the feature on the strength of this
draft.

### Draft Rights Process During Local Interruptions

This process is a prerequisite for activation, not an alternate way to access
health data or an approved notice. Confirm the person responsible, a reachable
private contact and the retention of any request records before including them
in the actual notice. Do not reuse the published app's contact without review.

1. **Normal local access:** the owner signs in on the owned PC and opens
   Profile, Your data, then the separate meal-goal and journal entry. Ordinary
   account export is a different operation. The journal saves a separate file
   in the verified private folder and shows a filename receipt. No reading or
   exported file should be sent in chat, email or support attachments.
2. **Temporary hold:** the journal hides content and refuses export. The
   operator reviews why it is held without reading journal values. If host and
   recovery protections can be re-established, release the hold explicitly,
   require a new successful maintenance run, then ask the same signed-in owner
   to reload and request a new export. A hold release is not itself availability.
   Withdrawal is still possible when the database can confirm it; record a failure
   as unconfirmed, not as deletion. Do not force withdrawal to resolve an export.
3. **Longer interruption:** use the private contact approved in the actual
   notice. Collect the minimum needed to verify the requester and track the date,
   scope and outcome, without copying values or requesting credentials. If GDPR
   applies, the designated controller must handle the request on its own
   timeline; a technical interruption does not close it or automatically extend
   it. See [Article 12](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng#art_12),
   [IMY's identification guidance](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/de-registrerades-rattigheter/identifiering/)
   and [IMY's response deadlines](https://www.imy.se/privatperson/dataskydd/dina-rattigheter/galler-for-alla-rattigheterna/tidsfrister).
   Escalate when safe recovery cannot complete; do not turn on public access,
   dump private tables or recover expired or withdrawn entries for an export.

Distinguish a reachable but held journal from a failed private connection.
In the latter case, treat an action without a receipt as **unconfirmed**.
It may not have reached the service, or it may already be pending. Do not
replay it through ordinary account deletion, require renewed consent or
interpret a queued receipt as completion. Re-read state on the same
verified account when the private connection returns. If the interruption
persists, confirm receipt and status through the approved private contact,
without requesting the journal contents. The recipient of a request should
preserve the actual receipt time where [GDPR time limits apply](https://www.imy.se/privatperson/dataskydd/dina-rattigheter/galler-for-alla-rattigheterna/tidsfrister);
do not reset it merely because a confirmation was lost.

Record the approved contact, fallback and response responsibility in the
activation review. Verify the installed local flow with a synthetic owner,
including a hold, release without a fresh run, recovered receipt and withdrawal.
The isolated rehearsal does not verify the installed destination, a staffed
contact or the process for actual requests.

The [synthetic interruption follow-up](owned-private-journal.md#private-connection-interruption)
verified separate failure and recovery in the browser, including a lost
account-erasure receipt. It does not show that a person can submit a request
through an actual private fallback when WineSnap is unavailable. Before real
use, confirm who receives those requests, at what private contact, and how
the responsible person verifies identity, acknowledges receipt and follows
up without collecting measurements or requiring a working journal login.

The [native rights receipt rehearsal](owned-private-journal.md#native-rights-receipt-recovery)
also recovered a queued receipt in Windows without repeating the erasure
request. With the same valid, recent sign-in, a separate status-only view
can check receipt after the journal window closes. It cannot grant access
to the journal or replace a missing login. A status check confirms only
what the database has received, not completion. An unavailable or ended
session still needs the separate private fallback described above. The
test did not approve or fill in that contact.

With current, verified control still available, the
[withdrawal-before-recovery rehearsal](owned-private-journal.md#withdrawal-before-recovery)
allowed withdrawal when only journal content was absent. It did not
recover or disclose any value to process the request. This is not a
substitute for the private fallback when control, identity or the
service cannot be verified.

## Windows-Only Design Decision

**Source and synthetic testing approved December 3; no installation,
activation or real data authorized.** The active WSL disks could not be tied to exact protected host
volumes. Keep ordinary WineSnap and Auth as they are, but terminate private
journal requests in the existing Windows loopback boundary. The isolated
[network and storage evidence](owned-private-journal.md#windows-only-storage-candidate)
supports further source work; it does not prove a protected installed service.

- **Content and access:** Keep the two unchecked choices independent. Only
  a separately bound adult owner can store their own current meal goal and
  manually entered method, unit/category, value and time. Keep estimates,
  goals and readings separate. Keep contents and choice state out of Docker,
  AI, analytics, shared profiles and internet routes. Resolve the owner
  through the pinned local Auth service, and verify that the account is
  still active. Identity responses are not authorization to release a
  prepared reply after its owner revision changes.
- **Erasure ordering:** The existing [request and receipt](../supabase/migrations/20261013180000_privacy_controls.sql)
  disable ordinary account writes, but [GoTrue deletion](../supabase/functions/_shared/privacyErasure.ts)
  cannot cascade into a native Windows store. Route owned erasure requests
  through a coordinator that durably holds the journal and invalidates
  prepared replies before acknowledging the request. The ordinary deletion
  worker must not delete Auth until Windows confirms the owner's journal
  and restore permits were removed. Both entry paths and retries must respect
  this rule. If the Windows store is unavailable, deny journal release, keep
  the request pending and do not claim erasure. Renewed access after an
  interruption requires a fresh account check and the current native state.
- **Storage and recovery:** Seal content before database and transaction
  writes, with a Windows-protected key and verified local permissions.
  Choose, pin and test the actual supported storage runtime before delivery.
  Keep the 90-day measurement limit and seven-day selective recovery. A
  withdrawn or deleted entry cannot be restored by an archive. Require a
  trustworthy current permit ledger outside the content archive. After a
  whole-host rollback or uncertain ledger, hold recovery; do not treat a
  restored local copy of the ledger as fresh. The
  [held-store rehearsal](owned-private-journal.md#recovery-hold-and-copy-suppression)
  ran pruning without creating a new archive. The archive adapter refused
  to open the archive for restore when current continuity was unverified.
  A valid older copy or a healthy maintenance tick does not authorize
  release. Keep protected export separate and disclose that the app cannot
  erase an independent exported file.
- **Before any installation:** Prove owner/peer and stale-token denial,
  concurrent erasure and export, interrupted erasure retry, control-ledger
  loss and replay, retention, recovery and responsive browser behavior with
  synthetic data. Review the actual Windows service's paging, dump, VSS,
  backup and sync scope. Prepare and verify a dormant rollback with no
  migration of journal content into Docker.

The owner approved implementation and testing of this revised design in
source with synthetic data only. It does not settle controller
or contact decisions, approve the final notice, authorize installation,
allow real data, reopen the tunnel or change the old production app.

## First-Use Decision Sheet: Native Windows Journal

**December 3 source checkpoint. Not an approved notice, signed impact
assessment, enrollment or authorization to use real values.** The current
build and host still admit only the disposable fixture, and both installed
choices remain off. Do not copy identity, approval or contact settings from
ordinary WineSnap into this purpose without review.

| Decision to record | Proposed boundary and remaining evidence |
| --- | --- |
| Purpose, audience and responsibility | One adult on the owned Windows PC, entering their own data with no household, third-party or remote use. Confirm the actual arrangement and identify who determines purpose and means, and who can receive or access data. Do not assume the household exception from local hosting. See [IMY's responsibility guidance](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/personuppgiftsansvariga-och-personuppgiftsbitraden) and Articles 2 and 4 in [IMY's full text of the GDPR](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/introduktion-till-gdpr/dataskyddsforordningen-i-fulltext/). |
| Basis and exact notice | If GDPR applies and consent is the selected basis, assess Article 6 and the applicable Article 9 condition separately. Two explicit, optional choices are the proposed design, not an already accepted legal basis. Confirm the responsible person or entity, contact, actual recipients and transfers, timing, rights and the exact Swedish copy before assigning a reviewed version. Approval to prepare or install is not consent from the account holder. See [IMY on sensitive data](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/introduktion-till-gdpr/personuppgifter/kansliga-personuppgifter/nar-far-ni-behandla-kansliga-personuppgifter/) and the [EDPB consent guidelines](https://www.edpb.europa.eu/documents/guideline/guidelines-052020-on-consent-under-regulation-2016679_en). |
| Local owner and scope | Bind the approved owner and exact installation from trusted Windows enrollment, not browser input or account metadata. The native source now checks that pairing before opening the store, verifies it against the current Auth caller on requests, and refuses an unknown binding rather than assuming ordinary unbound deletion. The installed binding and enrolled executable are still missing. |
| Data and retention | The native encrypted control ledger stores the current version and selection time per purpose, an opaque revision and still-current recovery permits. It does not keep a consent history or an eight-day receipt for every deleted reading. Older or unversioned choices cannot release data or authorize restore. The identity-only database binding and account-erasure operation are separate and retained with that installation to protect interrupted erasure. Decide and document the criteria for retiring this metadata before use. Keep the 90-day live and seven-day archive proposal, and separate independently saved export copies. |
| Withdrawal and rights while held | The owner can turn a superseded choice off and erase it without renewing consent. The dedicated journal export includes only choices still valid and the app labels omitted held data. The ordinary account export never includes journal records. Confirm a reachable, private rights route for information withheld from the journal export, and exercise the full recovery and withdrawal process. Do not require renewed consent as the price of processing a rights request. See Article 7 in [IMY's full text](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/introduktion-till-gdpr/dataskyddsforordningen-i-fulltext/) and [IMY's consent guidance](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/rattslig-grund/samtycke/). |
| Actual host and residual risks | Verify the intended Windows data, archive, export, paging and application dump paths, their volume protection and their exclusion from unapproved sync, VSS and backup copies. Then rehearse with synthetic data on the eventual installed scope. The one-account scope lowers exposure but does not settle the impact assessment. Record the outcome under Article 35 where applicable, including the sensitive-data criterion, and keep activation blocked if a material safeguard is unverified. See [IMY's impact-assessment criteria](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/konsekvensbedomning/nar-ska-en-konsekvensbedomning-genomforas/). |

The paired dormant release verifies the web source and the staged package
as a pair. It still has a separate backup, restore and owner approval
requirement. Real-use release additionally needs exact reviewed
notice bytes and version, local host binding and a separately approved
rights and residual-risk result. Do not reuse the synthetic runtime token,
override the notice version with an environment variable or enable either
purpose by default.

The [native Windows preflight](owned-private-journal.md#native-windows-candidate-host-preflight)
checks the candidate paths without creating them. Its ancestor, Cloud Files,
WER and File History observations do not verify the actual destinations,
effective reporting or independent backup scope. Record those safeguards for
the exact setup before approving real use.

The [read-only witness placement review](owned-private-journal.md#read-only-witness-placement)
found no reported fixed volume outside Windows and the planned journal
locations. It selected no witness destination. Before provisioning, review
an exact destination and its independently verifiable restore policy for
both the witness and the separate key. Neither a split directory nor a
different logical volume is evidence that a restore preserves current
withdrawal and erasure state.

The [copy boundary rehearsal](owned-private-journal.md#native-journal-copy-boundary)
now refuses a registered Cloud Files root or an unknown status at the exact
destinations. It verifies the ordinary WineSnap backup exclusions in source
and in disposable tests, not independent copy policy. Record which producers
can include the journal, viewer, export and diagnostic paths, and how their
copies affect retention, withdrawal and deletion. An unreviewed full-volume
copy remains a real-use blocker even when a path passes the Cloud Files check.

The [process rehearsal](owned-private-journal.md#process-level-diagnostics-rehearsal)
verified controls for the pinned synthetic Node and PowerShell processes.
The tested Chrome viewer still started a crash handler and is not approved
for handling journal values. A replacement needs verified local diagnostic
scope, retention, upload prevention, and copy exclusions; the earlier impact
and notice decisions still apply.

The [Windows WER rehearsal](owned-private-journal.md#windows-wer-heap-flag-rehearsal)
verified a per-process heap setting in the staged native host and
PowerShell workers. The browser did not share that setting, and the
check is not evidence that local dumps, independent diagnostics or
copies are disabled.

The [runtime diagnostic recheck](owned-private-journal.md#runtime-diagnostic-recheck)
blocked a prepared fixture export on a simulated loss of diagnostic
readback. Checks at the guarded operations and a held reopen do not
qualify effective crash capture or independent copy behavior for real use.

The [LocalDumps start check](owned-private-journal.md#localdumps-start-check)
adds a refusal for configured or unknown registry scopes without reading
value contents. An empty or absent machine key and no exact image keys
do not verify effective crash handling. The real-use decision still needs
the actual installed process and diagnostic/backup scope; do not activate
on the strength of the registry inventory alone.

The [WebView2 rehearsal](owned-private-journal.md#webview2-protected-profile-rehearsal)
found a private failure folder inside its disposable profile and verified
normal and controlled-error cleanup. It did not verify system crash
capture, effective diagnostic uploads, retention after loss of the host
process or exclusion from independent copies. Review these separately for
the actual installation and keep real use disabled until the final review.

The later [disposable WebView2 app journey](owned-private-journal.md#native-journal-journey-in-webview2)
verified the owner and peer boundary, separate choices, protected export
and withdrawal during the hold using synthetic accounts. These are
application controls in a test viewer, not new evidence about Windows
diagnostic transmission, orphaned profiles, copies or a reviewed legal basis.

The [viewer fault rehearsal](owned-private-journal.md#viewer-failure-hold-and-renderer-evidence)
verified a simulated signal that stops the test viewer and denies new
navigation and resource requests. The two observed renderers did not
match the launcher process's WER restriction. The launcher's result
therefore cannot qualify a process that renders the data, and WebView2's
vendor reporting setting does not establish a local dump exclusion.
Verify a separate protective boundary for the actual viewer and its
copies before authorizing real use. Do not recover by opening another
ordinary browser profile or reusing the failed session.

An [isolated WinForms candidate](owned-private-journal.md#native-windows-forms-candidate)
uses native controls in the WER-restricted host and no WebView2 renderer.
Its source and synthetic test do not establish Windows-wide crash, paging,
or copy protection. Before real use, review the exact viewer and notices,
its session and rights flow, and the intended folder and recovery policies.
The fixture notice and synthetic credentials cannot be reused for enrollment.

The [one-way portion rehearsal](owned-private-journal.md#one-way-recipe-portion-handoff)
confirms that only the estimated amount per portion enters the native
comparison, without returning the private goal or result to the recipe
view. Do not persist the estimate with journal measurements, assume zero
for missing data, compare a single portion to a daily goal, or infer
ketosis. The real launcher must preserve this review boundary and bind
the handoff to the current authorized viewer before any installed use.

The [parent-scoped Forms session](owned-private-journal.md#parent-scoped-forms-session)
now verifies the fixture identity and active installation before opening
the form. The form receives no Auth token; its inherited pipes allow only
the existing journal, export receipt and erasure operations. An installed
opener must still be reviewed for actual owner binding, logout and parent
loss. This synthetic result does not qualify real enrollment or the host's
crash, paging or backup protection.

The [Forms process-loss rehearsal](owned-private-journal.md#windows-forms-launcher-exit)
now verifies empty controls and closure before reply expiry after actual
termination of the disposable launcher. A future installed launcher must
still end the corresponding private view on account changes and sign-out.
This result does not verify operating-system crash or copy protection.

The [Auth-scoped rehearsal](owned-private-journal.md#auth-scoped-forms-revocation)
now exercises local sign-out and owner-to-peer replacement with the real
SDK and disposable Auth. The prior viewer closes and a prepared owner
reply is not released. An installed launcher must retain this boundary.
The separate [server-side session check](owned-private-journal.md#server-check-for-ended-journal-sessions)
also denied an unexpired token after actual sign-out and withheld an
in-flight read and pending export. It does not change general sign-out,
cover every Auth policy or qualify the installed host. Verify the exact
reviewed pair and operating decisions before actual enrollment.

The [retirement rehearsal](owned-private-journal.md#deferred-webview2-profile-retirement)
adds a verified retry after an observed group exit, including an exit of
the launcher while the viewer survives. If the viewer or Windows stops
before the event is recorded, an unverified profile remains held. The new
[later-boot policy](owned-private-journal.md#test-profile-recovery-after-a-later-boot)
was exercised with real same-boot evidence and a simulated later startup,
not with an actual Windows restart. The applicable decisions on crash
handling, independent copies, rights and consent remain open.

The [prepared restart control](owned-private-journal.md#prepared-real-restart-check)
provides a bounded next test without personal values. A later real boot may
verify that control's recovery, not the treatment of real profiles, system
captures or copies. Keep the actual restart and those other decisions
separate from source approval.
