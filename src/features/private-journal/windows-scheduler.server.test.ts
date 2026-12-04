import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startWindowsJournalMaintenance } from "./windows-scheduler.server";

const minute = 60_000;
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Windows journal process maintenance", () => {
  it("retries interrupted runs without overlap and keeps the archive sweep independent", async () => {
    let finish!: (result: { queued: boolean; readyForAuthDeletion: boolean }) => void;
    const retryErasure = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error("synthetic queue outage"))
      .mockResolvedValue({ queued: false, readyForAuthDeletion: false });
    const tickArchive = vi
      .fn()
      .mockResolvedValueOnce({ healthPublished: false })
      .mockResolvedValue({ healthPublished: true });
    const report = vi.fn();
    const stop = startWindowsJournalMaintenance({ retryErasure, tickArchive, report });
    await vi.advanceTimersByTimeAsync(60 * minute);
    expect(retryErasure).toHaveBeenCalledTimes(1);
    expect(tickArchive).not.toHaveBeenCalled();
    finish({ queued: false, readyForAuthDeletion: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(report).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(6 * minute);
    expect(tickArchive).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenLastCalledWith({
      healthPublished: true,
      archiveWritten: false,
      erasureQueued: false,
      erasureReady: false,
    });
    await vi.advanceTimersByTimeAsync(60 * minute - 1);
    expect(tickArchive).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(tickArchive).toHaveBeenCalledTimes(3);
    await stop();
    await vi.advanceTimersByTimeAsync(60 * minute);
    expect(tickArchive).toHaveBeenCalledTimes(3);
  });

  it("does not start an archive or publish health after a stop during retry", async () => {
    let finish!: (result: { queued: boolean; readyForAuthDeletion: boolean }) => void;
    const retryErasure = () =>
      new Promise<{ queued: boolean; readyForAuthDeletion: boolean }>((resolve) => {
        finish = resolve;
      });
    const tickArchive = vi.fn();
    const report = vi.fn();
    const stop = startWindowsJournalMaintenance({ retryErasure, tickArchive, report });
    await vi.advanceTimersByTimeAsync(0);
    const stopped = stop();
    finish({ queued: true, readyForAuthDeletion: true });
    await stopped;
    expect(tickArchive).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });
});
