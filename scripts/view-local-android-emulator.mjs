import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { openAndroidMirror } from "./lib/android-emulator-mirror.mjs";

const [serial, avd, portArg, ...extra] = process.argv.slice(2);
const port = Number(portArg);
if (
  process.platform !== "win32" ||
  !/^emulator-\d{4,5}$/.test(serial ?? "") ||
  !/^[a-zA-Z0-9._-]{1,60}$/.test(avd ?? "") ||
  !Number.isInteger(port) ||
  port < 1024 ||
  port > 65535 ||
  extra.length
)
  throw new Error("Specify a local Android emulator, its AVD and a viewer port");
const sdk = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  join(process.env.LOCALAPPDATA, "Android/Sdk"),
];
const adb = sdk
  .filter(Boolean)
  .map((root) => join(root, "platform-tools/adb.exe"))
  .find(existsSync);
if (!adb) throw new Error("Existing Android SDK not found");
const run = promisify(execFile);

async function checkDevice() {
  const { stdout } = await run(adb, ["-s", serial, "emu", "avd", "name"], {
    timeout: 5000,
    windowsHide: true,
  });
  if (stdout.split(/\r?\n/)[0].trim() !== avd)
    throw new Error("Expected Android device is unavailable");
}
await checkDevice();
await openAndroidMirror(port, async () => {
  await checkDevice();
  const { stdout } = await run(adb, ["-s", serial, "exec-out", "screencap", "-p"], {
    timeout: 6000,
    windowsHide: true,
    encoding: "buffer",
    maxBuffer: 8 * 1024 * 1024,
  });
  return stdout;
});
