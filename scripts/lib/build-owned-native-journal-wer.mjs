import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

const version = "26.13.1";
const headersTar = `node-v${version}-headers.tar.gz`;
const headerRoot = `node-v${version}/include/node`;
const headerFiles = [
  "node_api.h",
  "node_api_types.h",
  "js_native_api.h",
  "js_native_api_types.h",
].map((name) => headerRoot + "/" + name);
const payload = "journal-wer.node";
const releases = new Map([
  [headersTar, [headersTar, "f4466bc8df8b13aff09762f70631f415e790d8b021eadc6e54affa20bc52d547"]],
  [
    "node.lib",
    ["win-x64/node.lib", "caad0090dc3add94c06abd01e395e8ec0f1586c10071bda1f99480445d695f6f"],
  ],
]);
export const journalWerBuildFiles = [
  "tool-temp",
  ...releases.keys(),
  ...headerFiles,
  payload,
  "journal-wer.obj",
  "journal-wer.exp",
  "journal-wer.lib",
  "journal-wer.pdb",
  "journal-wer.node.manifest",
];

async function local(path) {
  path = resolve(path);
  const resolved = await realpath(path);
  assert.equal(resolved.toLowerCase(), path.toLowerCase());
  assert.ok(/^[a-z]:\\/i.test(path) && !/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(path));
  return resolved;
}

async function download(file, relativeUrl, sha256) {
  const response = await fetch("https://nodejs.org/dist/v" + version + "/" + relativeUrl, {
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  assert.ok(response.ok && response.body);
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    assert.ok(length <= 12 * 1024 * 1024, "Unbounded Node build input");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks, length);
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    sha256,
    "Node build input digest mismatch",
  );
  await writeFile(file, bytes, { flag: "wx" });
}

export async function buildPinnedJournalWer(source, directory) {
  assert.equal(process.platform, "win32");
  assert.equal(process.arch, "x64");
  assert.equal(process.version, "v" + version);
  const scratch = await local(directory);
  const input = await local(source);
  const out = dirname(scratch);
  assert.match(relative(out, scratch), /^dev11-native-host-build-[a-f0-9]{32}$/);
  assert.match(
    relative(out, input),
    /^dev11-native-host-source-[a-f0-9]{32}\\scripts\\owned-native-journal-wer\.cc$/,
  );
  const windows = await local(process.env.SystemRoot);
  const system32 = await local(join(windows, "System32"));
  const programs = await local(process.env["ProgramFiles(x86)"]);
  const vswhere = await local(join(programs, "Microsoft Visual Studio/Installer/vswhere.exe"));
  const toolTemp = await local(join(scratch, "tool-temp"));
  const env = {
    SystemRoot: windows,
    WINDIR: windows,
    PATH: system32,
    TEMP: toolTemp,
    TMP: toolTemp,
    LOCALAPPDATA: toolTemp,
    APPDATA: toolTemp,
  };
  const exec = (command, args, environment = env) =>
    execFileSync(command, args, {
      cwd: scratch,
      env: environment,
      windowsHide: true,
      timeout: 45_000,
      maxBuffer: 128 * 1024,
      encoding: "utf8",
    });
  const selected = exec(vswhere, [
    "-latest",
    "-products",
    "*",
    "-requires",
    "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
    "-property",
    "installationPath",
  ]).trim();
  const vs = await local(selected);
  assert.ok(
    relative(join(programs, "Microsoft Visual Studio"), vs).match(/^(?!\.\.\\)\d{4}\\[\w ]+$/),
  );
  const toolsVersion = (
    await readFile(join(vs, "VC/Auxiliary/Build/Microsoft.VCToolsVersion.default.txt"), "utf8")
  ).trim();
  assert.match(toolsVersion, /^\d+\.\d+\.\d+$/);
  const tools = await local(join(vs, "VC/Tools/MSVC", toolsVersion));
  const compiler = await local(join(tools, "bin/Hostx64/x64/cl.exe"));
  const sdk = await local(join(programs, "Windows Kits/10"));
  const kitVersion = "10.0.26100.0";
  const include = join(sdk, "Include", kitVersion);
  const lib = join(sdk, "Lib", kitVersion);
  const headers = [
    join(tools, "include"),
    ...["shared", "um", "ucrt"].map((name) => join(include, name)),
  ];
  const libraries = [join(tools, "lib/x64"), join(lib, "um/x64"), join(lib, "ucrt/x64")];
  for (const dir of [...headers, ...libraries]) await local(dir);
  for (const [file, [url, sha256]] of releases) await download(join(scratch, file), url, sha256);
  exec(await local(join(system32, "tar.exe")), ["-xzf", headersTar, ...headerFiles]);
  for (const path of headerFiles) await local(join(scratch, path));

  exec(
    compiler,
    [
      "/nologo",
      "/W4",
      "/WX",
      "/O2",
      "/MT",
      "/GS",
      "/guard:cf",
      "/LD",
      "/TP",
      "/DNAPI_VERSION=8",
      "/D_WIN32_WINNT=0x0A00",
      "/DNTDDI_VERSION=NTDDI_WIN10_RS2",
      "/I" + join(scratch, headerRoot),
      "/Fo" + join(scratch, "journal-wer.obj"),
      input,
      "/link",
      "/OUT:" + join(scratch, payload),
      "/IMPLIB:" + join(scratch, "journal-wer.lib"),
      "/INCREMENTAL:NO",
      "/DYNAMICBASE",
      "/NXCOMPAT",
      "/guard:cf",
      join(scratch, "node.lib"),
      "kernel32.lib",
      "advapi32.lib",
    ],
    {
      ...env,
      PATH: dirname(compiler) + ";" + system32,
      INCLUDE: headers.join(";"),
      LIB: libraries.join(";"),
    },
  );
  return readFile(await local(join(scratch, payload)));
}
