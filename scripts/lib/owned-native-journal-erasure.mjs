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
  return { verifyBinding, queue: command("queue"), acknowledgePurge: command("purge_confirmed") };
}
