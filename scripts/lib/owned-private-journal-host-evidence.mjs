import { z } from "zod";

export const hostVolumeEvidence = z.object({
  status: z.enum(["protected", "not_protected", "unknown"]),
  evidence: z.enum([
    "BitLocker",
    "access_denied",
    "unavailable",
    "unresolved_volume",
    "unresolved_local_path",
  ]),
  onWindowsVolume: z.boolean().optional(),
  shadowCopies: z.object({
    source: z.enum(["present", "none_reported", "unknown"]),
    differentialStorage: z.enum([
      "another_volume_id_reported",
      "source_volume_reported_for_all",
      "unknown",
    ]),
    differentialProtection: z.enum([
      "at_least_one_target_not_protected",
      "all_reported_targets_protected",
      "not_applicable",
      "unknown",
    ]),
    evidence: z.enum([
      "access_denied",
      "unavailable",
      "unresolved_local_path",
      "unresolved_volume",
      "copy_scope_limit",
      "source_rows_unverified",
      "source_inventory_mismatch",
      "vss_sources_cross_checked",
      "differential_volume_scope_limit",
      "differential_location_unreported",
    ]),
  }),
});
