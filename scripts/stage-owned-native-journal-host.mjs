import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readdir,
  realpath,
  rename,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import {
  buildPinnedJournalWer,
  journalWerBuildFiles,
} from "./lib/build-owned-native-journal-wer.mjs";

assert.equal(process.platform, "win32");
const revision = process.argv[2];
assert.ok(process.argv.length === 3 && /^[a-f0-9]{40}$/.test(revision));
const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const out = await mkdir(join(root, "dist"), { recursive: true }).then(() =>
  realpath(join(root, "dist")),
);
assert.equal(out.toLowerCase(), join(root, "dist").toLowerCase());
assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(out));
const git = (...args) =>
  execFileSync("git.exe", args, {
    cwd: root,
    timeout: 12_000,
    maxBuffer: 512 * 1024,
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"],
  });
assert.equal(git("rev-parse", "HEAD").toString().trim(), revision);
assert.equal(git("status", "--porcelain=v1", "--untracked-files=normal").toString().trim(), "");
const pwsh = join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
);
const launcher = join(root, "scripts", "run-owned-native-journal-host.ps1");
const vault = join(root, "scripts", "lib", "owned-private-journal-vault.ps1");
const sources = [
  "scripts/owned-native-journal-host.ts",
  "scripts/owned-native-journal-wer.cc",
  "scripts/lib/owned-dev11-loopback.mjs",
  "scripts/lib/owned-native-journal-erasure.mjs",
  "scripts/lib/owned-private-journal-export.mjs",
  "scripts/lib/owned-private-journal-psql.mjs",
  "scripts/lib/owned-backend.mjs",
  "scripts/lib/owned-process-input.mjs",
  "supabase/functions/_shared/privacy.ts",
  ...[
    "domain",
    "handler.server",
    "notice",
    "windows-archive.server",
    "windows-control-witness.server",
    "windows-diagnostics.server",
    "windows-erasure.server",
    "windows-runtime.server",
    "windows-scheduler.server",
    "windows-store-path.server",
    "windows-store.server",
  ].map((name) => `src/features/private-journal/${name}.ts`),
];
const copied = new Map([
  ["dev11-native-erasure.sql", "config/owned-windows/dev11-native-erasure.sql"],
  ["lib/owned-private-journal-vault.ps1", "scripts/lib/owned-private-journal-vault.ps1"],
  ["lib/owned-native-journal-wer.ps1", "scripts/lib/owned-native-journal-wer.ps1"],
  ["lib/owned-native-journal-copy-scope.ps1", "scripts/lib/owned-native-journal-copy-scope.ps1"],
  ["run-owned-native-journal-archive.ps1", "scripts/run-owned-native-journal-archive.ps1"],
]);

const id = randomUUID().replaceAll("-", "");
const source = join(out, "dev11-native-host-source-" + id);
const scratch = join(out, "dev11-native-host-stage-" + id);
const nativeBuild = join(out, "dev11-native-host-build-" + id);
const destination = join(out, "dev11-native-host-package-" + revision);
const done = (path) =>
  lstat(path).then(
    () => true,
    (e) => {
      if (e.code === "ENOENT") return false;
      throw e;
    },
  );
assert.ok(!(await done(destination)), "Never replace an existing staged package");
const privateDirectory = (path) =>
  execFileSync(
    pwsh,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$ErrorActionPreference='Stop'; . $env:WSJ_LIB; $null=New-OwnedJournalDirectory $env:WSJ_DIR",
    ],
    {
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([key]) =>
            /^(systemroot|windir|temp|tmp|userprofile|localappdata|onedrive\w*)$/i.test(key),
          ),
        ),
        WSJ_LIB: vault,
        WSJ_DIR: path,
      },
      cwd: root,
      windowsHide: true,
      timeout: 15_000,
      stdio: "ignore",
    },
  );
const file = (path) => {
  const record = git("ls-tree", revision, "--", path).toString().trim();
  assert.match(record, /^100(?:644|755) blob [a-f0-9]{40}\t[^\r\n]+$/);
  const bytes = git("cat-file", "blob", `${revision}:${path}`);
  assert.ok(bytes.length > 0);
  return bytes;
};
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function clean(path, allowed, base = path) {
  if (!(await done(path))) return;
  const resolved = await realpath(path);
  assert.equal(resolved.toLowerCase(), path.toLowerCase());
  for (const name of await readdir(path)) {
    const item = join(path, name);
    const location = relative(base, item).replaceAll("\\", "/");
    const info = await lstat(item);
    const toolTemp =
      allowed.includes("tool-temp") &&
      (location === "tool-temp" || location.startsWith("tool-temp/"));
    if (
      info.isDirectory() &&
      (toolTemp || allowed.some((entry) => entry.startsWith(location + "/")))
    )
      await clean(item, allowed, base);
    else {
      assert.ok(info.isFile() && (toolTemp || allowed.includes(location)));
      await unlink(item);
    }
  }
  await rmdir(path);
}

try {
  privateDirectory(source);
  privateDirectory(scratch);
  privateDirectory(join(scratch, "lib"));
  privateDirectory(nativeBuild);
  privateDirectory(join(nativeBuild, "tool-temp"));
  for (const path of sources) {
    await mkdir(dirname(join(source, path)), { recursive: true });
    await writeFile(join(source, path), file(path), { flag: "wx" });
  }
  const dependencies = await realpath(join(root, "node_modules"));
  assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(dependencies));
  const bundle = await build({
    absWorkingDir: source,
    entryPoints: ["scripts/owned-native-journal-host.ts"],
    nodePaths: [dependencies],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    write: false,
    metafile: true,
    legalComments: "inline",
    logLevel: "silent",
  });
  assert.equal(bundle.outputFiles.length, 1);
  for (const path of Object.keys(bundle.metafile.inputs)) {
    if (sources.includes(path)) continue;
    const actual = await realpath(resolve(source, path));
    const zod = await realpath(join(dependencies, "zod"));
    assert.ok(
      actual.toLowerCase().startsWith(zod.toLowerCase() + "\\") &&
        !/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(actual),
    );
  }
  const assets = new Map([
    ...Array.from(copied, ([name, path]) => [name, file(path)]),
    ["host.mjs", bundle.outputFiles[0].contents],
    [
      "journal-wer.node",
      await buildPinnedJournalWer(join(source, "scripts/owned-native-journal-wer.cc"), nativeBuild),
    ],
  ]);
  const records = [];
  for (const path of [...assets.keys()].sort()) {
    const bytes = assets.get(path);
    await writeFile(join(scratch, path), bytes, { flag: "wx" });
    records.push({ path, sha256: hash(bytes) });
  }
  const manifest = JSON.stringify({ version: 5, revision, files: records });
  const manifestSha256 = hash(manifest);
  await writeFile(join(scratch, "manifest.json"), manifest, { flag: "wx" });
  const verified = JSON.parse(
    execFileSync(
      pwsh,
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        launcher,
        "-Bundle",
        scratch,
        "-Revision",
        revision,
        "-ManifestSha256",
        manifestSha256,
      ],
      { cwd: root, timeout: 30_000, windowsHide: true },
    ),
  );
  assert.ok(
    verified.verified && verified.revision === revision && verified.files === records.length,
  );
  assert.equal((await realpath(scratch)).toLowerCase(), scratch.toLowerCase());
  assert.equal((await realpath(dirname(destination))).toLowerCase(), out.toLowerCase());
  assert.ok(!(await done(destination)));
  await clean(nativeBuild, journalWerBuildFiles);
  await clean(source, sources);
  await rename(scratch, destination);
  console.log(
    JSON.stringify({
      staged: true,
      revision,
      files: records.length,
      manifestSha256,
      installed: false,
    }),
  );
} finally {
  await clean(source, sources);
  await clean(nativeBuild, journalWerBuildFiles);
  await clean(scratch, ["manifest.json", "host.mjs", "journal-wer.node", ...copied.keys()]);
}
