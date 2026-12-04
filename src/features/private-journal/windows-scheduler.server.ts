type ErasureResult = { queued: boolean; readyForAuthDeletion: boolean };
type ArchiveResult = {
  healthPublished: boolean;
  archiveWritten?: boolean;
  phase?: string;
};

export function startWindowsJournalMaintenance({
  retryErasure,
  tickArchive,
  report,
  intervalMs = 60 * 60_000,
  retryMs = 6 * 60_000,
}: {
  retryErasure: () => Promise<ErasureResult>;
  tickArchive: () => Promise<ArchiveResult>;
  report: (result: {
    healthPublished: boolean;
    archiveWritten: boolean;
    erasureQueued: boolean;
    erasureReady: boolean;
  }) => void;
  intervalMs?: number;
  retryMs?: number;
}) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let running: Promise<void> | undefined;

  const schedule = (delay: number) => {
    timer = setTimeout(() => {
      running = tick();
    }, delay);
  };
  async function tick() {
    const erasure = await retryErasure().catch(() => ({
      queued: false,
      readyForAuthDeletion: false,
    }));
    if (stopped) return;
    // Archive expiry still runs with an unavailable erasure queue or an erased account.
    const archive: ArchiveResult = await tickArchive().catch(() => ({ healthPublished: false }));
    if (stopped) return;
    const reportData = {
      healthPublished: archive.healthPublished,
      archiveWritten: archive.archiveWritten === true,
      erasureQueued: erasure.queued,
      erasureReady: erasure.readyForAuthDeletion,
    };
    report(reportData);
    const retiredAfterErasure = erasure.readyForAuthDeletion && archive.phase === "expire_readings";
    schedule(archive.healthPublished || retiredAfterErasure ? intervalMs : retryMs);
  }
  schedule(0);
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
