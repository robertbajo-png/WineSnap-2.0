import { uuid } from "./domain";
import type { WindowsJournalStore } from "./windows-store.server";

type ErasureStore = Pick<
  WindowsJournalStore,
  "holdErasure" | "erasureState" | "purgeErasure" | "acknowledgeErasure"
>;

export function createWindowsJournalErasure({
  owner,
  currentStore,
  queue,
  acknowledgePurge,
}: {
  owner: string;
  currentStore: () => ErasureStore | undefined;
  queue: (owner: string, operation: string) => Promise<boolean>;
  acknowledgePurge: (owner: string, operation: string) => Promise<boolean>;
}) {
  uuid.parse(owner);
  const pending = { queued: false, readyForAuthDeletion: false };
  async function advance(start: boolean) {
    let queued = false;
    try {
      const store = currentStore();
      const prior = store?.erasureState(owner);
      if (prior?.acknowledged) return { queued: true, readyForAuthDeletion: true };
      const operation = prior?.id ?? (start ? store?.holdErasure(owner) : undefined);
      if (!operation || !uuid.safeParse(operation).success) return pending;
      queued = (await queue(owner, operation)) === true;
      if (!queued || !store || currentStore() !== store || !store.purgeErasure(owner, operation))
        return { queued, readyForAuthDeletion: false };
      const acknowledged = (await acknowledgePurge(owner, operation)) === true;
      return {
        queued,
        readyForAuthDeletion:
          acknowledged && currentStore() === store && store.acknowledgeErasure(owner, operation),
      };
    } catch {
      return { queued, readyForAuthDeletion: false };
    }
  }
  return {
    // The local HTTP handler verifies a recent login for this exact actor before calling request.
    request: (actor: string) => (actor === owner ? advance(true) : Promise.resolve(pending)),
    // A scheduled retry only continues an existing durable hold; it never creates one.
    retry: () => advance(false),
  };
}
