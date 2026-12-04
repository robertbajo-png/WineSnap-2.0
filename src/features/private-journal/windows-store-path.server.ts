import { existsSync, lstatSync, realpathSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";

export function assertNativePath(path: string) {
  if (
    !/^[a-z]:\\/i.test(path) ||
    path.slice(2).includes(":") ||
    /(?:^|\\)onedrive[^\\]*(?:\\|$)/i.test(path)
  )
    throw new Error("Native journal requires a local protected directory");

  if (
    existsSync(path) &&
    (lstatSync(path).isSymbolicLink() ||
      realpathSync.native(path).toLowerCase() !== path.toLowerCase())
  )
    throw new Error("Native journal path was redirected");
}

export function nativeIdentity(path: string, directory: boolean) {
  assertNativePath(path);
  const stat = lstatSync(path, { bigint: true });
  if (!(directory ? stat.isDirectory() : stat.isFile()) || stat.ino === 0n)
    throw new Error("Native journal file identity unavailable");
  return { path, directory, device: stat.dev, inode: stat.ino };
}

export function requireNativeIdentity(expected: ReturnType<typeof nativeIdentity>) {
  const actual = nativeIdentity(expected.path, expected.directory);
  if (actual.device !== expected.device || actual.inode !== expected.inode)
    throw new Error("Native journal file identity changed");
}

export function overlappingNativeDirectories(first: string, second: string) {
  const inside = (parent: string, child: string) => {
    const path = relative(parent.toLowerCase(), child.toLowerCase());
    return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
  };
  return inside(first, second) || inside(second, first);
}
