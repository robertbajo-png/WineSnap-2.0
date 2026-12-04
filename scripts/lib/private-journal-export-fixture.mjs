import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { lstat, mkdir, readFile, readdir, realpath, rmdir, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { openDev11Loopback } from "./owned-dev11-loopback.mjs";
import {
  preparePrivateJournalExportWriter,
  privateJournalExportName,
  verifyWindowsPrivateJournalExportDirectory,
} from "./owned-private-journal-export.mjs";

const exec = promisify(execFile);
const vault = fileURLToPath(new URL("./owned-private-journal-vault.ps1", import.meta.url));

function windowsFixture(command, target) {
  const pwsh = join(
    homedir(),
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
  );
  return exec(
    pwsh,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `$ErrorActionPreference='Stop'; . $env:WINESNAP_FIXTURE_LIB; ${command}`,
    ],
    {
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([name]) =>
            /^(?:path|pathext|systemroot|windir|temp|tmp|userprofile|localappdata|onedrive\w*)$/i.test(
              name,
            ),
          ),
        ),
        WINESNAP_FIXTURE_LIB: vault,
        WINESNAP_FIXTURE_PATH: target,
      },
      timeout: 30000,
      maxBuffer: 8192,
      windowsHide: true,
    },
  );
}

export async function openPrivateJournalFormsScratch(parent) {
  assert.equal(process.platform, "win32");
  parent = resolve(parent);
  assert.equal((await realpath(parent)).toLowerCase(), parent.toLowerCase());
  assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(parent));
  const directory = join(parent, "dev11-forms-" + randomUUID());
  await windowsFixture("$null=New-OwnedJournalDirectory $env:WINESNAP_FIXTURE_PATH", directory);
  return {
    directory,
    async close() {
      assert.equal((await realpath(directory)).toLowerCase(), directory.toLowerCase());
      // Do not inspect or remove unexpected diagnostic files.
      await rmdir(directory);
    },
  };
}

export async function openPrivateJournalExportFixture(parent) {
  assert.equal(process.platform, "win32");
  parent = resolve(parent);
  assert.equal((await realpath(parent)).toLowerCase(), parent.toLowerCase());
  const directory = join(parent, "export-fixture-" + randomUUID());
  const inherited = join(directory, "inherited");
  let inheritedCreated = false;
  let write;
  const close = async () => {
    const found = await lstat(directory).catch((error) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (!found) return;
    assert.ok(found.isDirectory());
    assert.equal((await realpath(directory)).toLowerCase(), directory.toLowerCase());
    if (inheritedCreated) await rmdir(inherited);
    for (const name of await readdir(directory)) {
      assert.ok(privateJournalExportName.test(name));
      await unlink(join(directory, name));
    }
    await rmdir(directory);
  };
  try {
    await windowsFixture("$null=New-OwnedJournalDirectory $env:WINESNAP_FIXTURE_PATH", directory);
    write = await preparePrivateJournalExportWriter(
      directory,
      verifyWindowsPrivateJournalExportDirectory,
    );
    await mkdir(inherited);
    inheritedCreated = true;
    await assert.rejects(
      () => verifyWindowsPrivateJournalExportDirectory(inherited, AbortSignal.timeout(20000)),
      (error) => error.code === 1 && !error.killed,
    );
  } catch (error) {
    await close();
    throw error;
  }
  return {
    write,
    async read(name, { priorFile } = {}) {
      assert.ok(privateJournalExportName.test(name));
      const expected = ["inherited", name];
      if (priorFile !== undefined) {
        assert.ok(privateJournalExportName.test(priorFile) && priorFile !== name);
        expected.push(priorFile);
      }
      assert.deepEqual((await readdir(directory)).sort(), expected.sort());
      const path = join(directory, name);
      await windowsFixture(
        "$null=Assert-OwnedJournalPrivate $env:WINESNAP_FIXTURE_PATH $false",
        path,
      );
      return JSON.parse(await readFile(path, "utf8"));
    },
    close,
  };
}

// The compiled test container has no published port; its existing Docker relay carries the request.
export async function openCompiledJournalExportBridge({ request, proof, writeExport }) {
  const path = "/api/dev11/export";
  const address = (server) => "http://127.0.0.1:" + server.address().port;
  const relay = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, (req, res) => {
    void (async () => {
      try {
        const token = /^Bearer ([a-zA-Z0-9._-]{20,4096})$/.exec(
          req.headers.authorization ?? "",
        )?.[1];
        if (
          req.socket.remoteAddress !== "127.0.0.1" ||
          req.url !== path ||
          req.method !== "POST" ||
          req.headers["x-winesnap-dev11-proof"] !== proof ||
          !token
        )
          return res.writeHead(404).end();
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 4096) return res.writeHead(413).end();
          chunks.push(chunk);
        }
        const response = await request("export", token, JSON.parse(Buffer.concat(chunks)));
        if (res.destroyed) return;
        for (const name of ["content-type", "cache-control", "content-disposition"]) {
          if (typeof response.headers[name] === "string")
            res.setHeader(name, response.headers[name]);
        }
        res.writeHead(response.status).end(response.body);
      } catch {
        if (!res.destroyed && !res.headersSent) res.writeHead(502).end();
      }
    })();
  });
  let bridge;
  const stop = async (server) => {
    if (!server?.listening) return;
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  };
  const close = async () => {
    try {
      await stop(bridge);
    } finally {
      await stop(relay);
    }
  };
  try {
    relay.listen({ host: "127.0.0.1", port: 0, exclusive: true });
    await once(relay, "listening");
    const origin = address(relay);
    bridge = await openDev11Loopback({
      proof,
      upstream: origin,
      pageOrigin: origin,
      port: 0,
      writeExport,
    });
    return {
      export: (token, input) =>
        fetch(address(bridge) + path, {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            Origin: origin,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(45000),
          redirect: "error",
        }),
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
