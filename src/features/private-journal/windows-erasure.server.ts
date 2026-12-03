import { uuid } from "./domain";
import type { WindowsJournalStore } from "./windows-store.server";

export function createWindowsJournalErasure({
  store,
  queue,
  acknowledgePurge,
}: {
  store: Pick<WindowsJournalStore, "holdErasure" | "purgeErasure">;
  queue: (owner: string, operation: string) => Promise<boolean>;
  acknowledgePurge: (owner: string, operation: string) => Promise<boolean>;
}) {
  // Only an authenticated Windows operator can supply the owner to this coordinator.
  return async (owner: string) => {
    if (!uuid.safeParse(owner).success) return { queued: false, readyForAuthDeletion: false };
    let queued = false;
    try {
      const operation = store.holdErasure(owner);
      if (!operation || !uuid.safeParse(operation).success)
        return { queued, readyForAuthDeletion: false };
      queued = (await queue(owner, operation)) === true;
      if (!queued || !store.purgeErasure(owner, operation))
        return { queued, readyForAuthDeletion: false };
      return { queued, readyForAuthDeletion: (await acknowledgePurge(owner, operation)) === true };
    } catch {
      return { queued, readyForAuthDeletion: false };
    }
  };
}
