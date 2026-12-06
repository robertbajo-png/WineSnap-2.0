import { createPinnedJournalExecutor, journalDatabasePin } from "./owned-private-journal-psql.mjs";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function createNativeErasureCommands({ pin, installation, owner, isolated = false, run }) {
  const checked = journalDatabasePin(pin, isolated);
  if (checked.journalId !== installation || !uuid.test(owner) || (run && !isolated))
    throw new Error("Native erasure binding refused");
  const execute = createPinnedJournalExecutor(checked, { isolated, run });
  const command = (name) => async (actor, operation) => {
    if (actor !== owner || !uuid.test(operation)) return false;
    const result = await execute(
      `SET statement_timeout = '4s'; SELECT winesnap_native_erasure.${name}('${checked.journalId}'::uuid,'${owner}'::uuid,'${operation}'::uuid);`,
    );
    return result.trim() === "t";
  };
  async function verifyBinding() {
    const result = await execute(`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
      SET LOCAL statement_timeout = '4s';
      SELECT EXISTS (SELECT 1 FROM winesnap_native_erasure.binding
        WHERE owner = '${owner}'::uuid AND installation = '${checked.journalId}'::uuid);
      ROLLBACK;`);
    return result.trim() === "t";
  }

  async function fixtureHostAdmission() {
    if (!isolated) throw new Error("Native host admission is fixture-only");
    const runId = checked.backendId.slice(0, 16);
    const result = await execute(`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
      SET LOCAL statement_timeout = '4s';
      WITH binding AS (
        SELECT b.owner, p.operation, p.purged, r.user_id IS NOT NULL AS received,
          a.id IS NULL OR a.deleted_at IS NOT NULL AS retired,
          a.deleted_at IS NULL AND a.raw_app_meta_data->>'winesnap_dev11_fixture' = '${runId}'
          AND a.email IN ('planning-owner-${runId}@example.test', 'planning-peer-${runId}@example.test',
            'planning-unmarked-${runId}@example.test') AS marked
        FROM winesnap_native_erasure.binding b
        LEFT JOIN winesnap_native_erasure.pending p ON p.owner = b.owner
        LEFT JOIN public.privacy_erasure_receipts r ON r.user_id = b.owner
        LEFT JOIN auth.users a ON a.id = b.owner
        WHERE b.owner = '${owner}'::uuid AND b.installation = '${checked.journalId}'::uuid
      )
      SELECT CASE
        WHEN operation IS NULL AND NOT received AND marked
          THEN pg_catalog.jsonb_build_object('state', 'active', 'operation', NULL)
        -- The native purge acknowledgement survives ordinary receipt retirement.
        WHEN operation IS NOT NULL AND ((received AND marked) OR (retired AND purged))
          THEN pg_catalog.jsonb_build_object('state', 'erasing', 'operation', operation)
        ELSE NULL
      END FROM binding;
      ROLLBACK;`);
    if (!result.trim()) return;
    const value = JSON.parse(result);
    if (
      value &&
      Object.keys(value).length === 2 &&
      ((value.state === "active" && value.operation === null) ||
        (value.state === "erasing" &&
          typeof value.operation === "string" &&
          uuid.test(value.operation)))
    )
      return Object.freeze({ state: value.state, operation: value.operation });
  }

  return {
    verifyBinding,
    fixtureHostAdmission,
    queue: command("queue"),
    acknowledgePurge: command("purge_confirmed"),
  };
}
