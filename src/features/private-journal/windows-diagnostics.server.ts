const inheritedWindowsPaths =
  /^(appdata|homedrive|homepath|localappdata|onedrive|onedriveconsumer|onedrivecommercial|systemroot|temp|tmp|userprofile|windir)$/i;

export function journalPowerShellEnvironment(source: NodeJS.ProcessEnv = process.env) {
  return {
    ...Object.fromEntries(
      Object.entries(source).filter(([name]) => inheritedWindowsPaths.test(name)),
    ),
    DOTNET_EnableDiagnostics: "0",
    POWERSHELL_TELEMETRY_OPTOUT: "1",
  };
}

export function nativeJournalLaunchRestricted({
  execArgv,
  env,
  report,
  inspectorListening,
}: Pick<NodeJS.Process, "execArgv" | "env"> & {
  report:
    | Pick<
        NonNullable<NodeJS.Process["report"]>,
        "reportOnFatalError" | "reportOnUncaughtException" | "reportOnSignal"
      >
    | undefined;
  inspectorListening: boolean;
}) {
  return (
    execArgv.length === 0 &&
    !Object.keys(env).some((name) => /^node_/i.test(name)) &&
    !inspectorListening &&
    report?.reportOnFatalError === false &&
    report.reportOnUncaughtException === false &&
    report.reportOnSignal === false
  );
}
