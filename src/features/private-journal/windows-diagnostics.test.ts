import { describe, expect, it } from "vitest";
import {
  journalPowerShellEnvironment,
  nativeJournalLaunchRestricted,
} from "./windows-diagnostics.server";

const report = {
  reportOnFatalError: false,
  reportOnUncaughtException: false,
  reportOnSignal: false,
};
const launch = {
  execArgv: [],
  env: { SYSTEMROOT: "C:\\Windows" },
  report,
  inspectorListening: false,
};

describe("native private journal process restrictions", () => {
  it("sets private child diagnostics before launch and passes only required Windows paths", () => {
    expect(
      journalPowerShellEnvironment({
        UserProfile: "C:\\local-fixture",
        SystemRoot: "C:\\Windows",
        tmp: "C:\\local-fixture\\temp",
        OneDriveConsumer: "C:\\refuse-this-directory",
        NODE_OPTIONS: "--report-uncaught-exception",
        CoMpLuS_EnableDiagnostics: "1",
        dotnet_enablediagnostics: "1",
        DOTNET_DiagnosticPorts: "fixture-port",
        DOTNET_DbgEnableMiniDump: "1",
        POWERSHELL_TELEMETRY_OPTOUT: "0",
        PRIVATE_FIXTURE_VALUE: "not-for-the-child",
      }),
    ).toEqual({
      UserProfile: "C:\\local-fixture",
      SystemRoot: "C:\\Windows",
      tmp: "C:\\local-fixture\\temp",
      OneDriveConsumer: "C:\\refuse-this-directory",
      DOTNET_EnableDiagnostics: "0",
      POWERSHELL_TELEMETRY_OPTOUT: "1",
    });
  });

  it("requires known-off automatic reporting with no Node flags or inspector", () => {
    expect(nativeJournalLaunchRestricted(launch)).toBe(true);
    expect(nativeJournalLaunchRestricted({ ...launch, report: undefined })).toBe(false);
    expect(nativeJournalLaunchRestricted({ ...launch, inspectorListening: true })).toBe(false);
    expect(nativeJournalLaunchRestricted({ ...launch, execArgv: ["--inspect"] })).toBe(false);
    expect(
      nativeJournalLaunchRestricted({ ...launch, env: { node_options: "--report-on-fatalerror" } }),
    ).toBe(false);
    for (const key of ["reportOnFatalError", "reportOnUncaughtException", "reportOnSignal"]) {
      expect(nativeJournalLaunchRestricted({ ...launch, report: { ...report, [key]: true } })).toBe(
        false,
      );
    }
  });
});
