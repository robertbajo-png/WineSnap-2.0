import { createInterface } from "node:readline";
import { createOwnedJournalOperator } from "./lib/owned-private-journal-operator.mjs";
import {
  createPinnedJournalExecutor,
  journalDatabasePin,
} from "./lib/owned-private-journal-psql.mjs";

// Internal pipe only: the scheduled job cannot restore, change the access hold or run arbitrary SQL.
const isolated = process.argv[2] === "--fixture";
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
const lines = input[Symbol.asyncIterator]();
const send = (message) => process.stdout.write(JSON.stringify(message) + "\n");
process.stdout.on("error", () => process.exit(1));

async function next() {
  const line = await lines.next();
  if (line.done) return null;
  if (!line.value || line.value.length > 4096) throw new Error("Private pipe refused");
  return JSON.parse(line.value);
}

try {
  if (process.stdin.isTTY || process.stdout.isTTY || process.argv.length !== (isolated ? 3 : 2))
    throw new Error("Private pipe required");
  const hello = await next();
  if (hello?.protocol !== "winesnap-dev11-job-v1" || Object.keys(hello).length !== 2)
    throw new Error("Private pipe refused");
  const pin = journalDatabasePin(hello.pin, isolated);
  const operator = createOwnedJournalOperator({
    ...pin,
    execute: createPinnedJournalExecutor(pin, { isolated }),
  });
  const begin = await next();
  if (begin?.step !== "begin") throw new Error("Private pipe refused");
  const attempt = await operator.begin();
  send({ step: "begin", accepted: true, attempt });
  if (attempt) {
    const prune = await next();
    if (prune?.step !== "prune" || prune.attempt !== attempt)
      throw new Error("Private pipe refused");
    send({ step: "prune", accepted: true, removed: await operator.prune(attempt) });
    let step = await next();
    if (step?.step === "capture" && step.attempt === attempt) {
      const raw = await operator.capture(attempt);
      const bytes = raw === null ? null : Buffer.from(raw, "utf8");
      try {
        send({ step: "capture", accepted: true, bytes: bytes?.toString("base64") ?? null });
      } finally {
        bytes?.fill(0);
      }
      step = await next();
    }
    if (step !== null) {
      if (step?.step !== "pass" || step.attempt !== attempt)
        throw new Error("Private pipe refused");
      send({ step: "pass", accepted: true, verified: await operator.pass(attempt) });
    }
  }
} catch {
  send({ accepted: false });
  process.exitCode = 1;
} finally {
  input.close();
  process.stdin.destroy();
}
