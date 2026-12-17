import { createHash, randomUUID } from "node:crypto";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import lockfile from "proper-lockfile";
import { discover, download, programs, validTag } from "./provider.js";

const day = 86400000;
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

export function settings(env = process.env, platform = process.platform, arch = process.arch) {
  if (platform !== "win32" || arch !== "x64")
    throw Error("DirectXTex requires Windows x64 and x64 Node.js. Detected " + platform + "/" + arch + ".");
  const root = env.DIRECTXTEX_CACHE_DIR ||
    join(env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "directxtex-runtime", "Cache");
  if (!isAbsolute(root)) throw Error("DIRECTXTEX_CACHE_DIR must be absolute.");
  const tag = env.DIRECTXTEX_TAG || "";
  if (tag && !validTag(tag)) throw Error("Invalid DIRECTXTEX_TAG.");
  const offline = env.DIRECTXTEX_OFFLINE ?? "false";
  if (!["true", "false"].includes(offline)) throw Error("DIRECTXTEX_OFFLINE must be true or false.");
  return { root: join(root, "win32-x64"), tag, offline: offline === "true" };
}

async function lock(root, signal) {
  for (;;) {
    signal?.throwIfAborted();
    try {
      return await lockfile.lock(root, { stale: 120000 });
    } catch (error) {
      if (error.code !== "ELOCKED") throw error;
      await delay(100, undefined, { signal });
    }
  }
}

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return null;
    throw error;
  }
}

async function save(path, data) {
  const temp = path + "." + randomUUID();
  try {
    await writeFile(temp, JSON.stringify(data), { flag: "wx", mode: 0o600 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

function matches(item, tag) {
  return validTag(item?.tag) && (!tag || tag === item.tag) &&
    programs.every((name) => /^[a-f0-9]{64}$/.test(item.hashes?.[name]));
}

async function validFile(file, digest) {
  try {
    if (!(await lstat(file)).isFile()) return false;
    const bytes = await readFile(file);
    if (sha256(bytes) !== digest || bytes.toString("hex", 0, 2) !== "4d5a") return false;
    const pe = bytes.readUInt32LE(60);
    return bytes.readUInt32LE(pe) === 0x4550 && bytes.readUInt16LE(pe + 4) === 0x8664;
  } catch {
    return false;
  }
}

async function inspect(root, item, tag) {
  if (!matches(item, tag) || !/^set-[a-f0-9-]{36}$/.test(item.dir)) return null;
  const paths = {};
  for (const program of programs) {
    const file = join(root, item.dir, program + ".exe");
    if (await validFile(file, item.hashes[program])) paths[program] = file;
  }
  return { item, paths, complete: programs.every((p) => paths[p]) };
}

// Recover a missing pointer or reuse a set installed by a different selector.
async function findSet(root, tag, descriptor) {
  const candidates = [];
  for (const dir of await readdir(root)) {
    if (!/^set-[a-f0-9-]{36}$/.test(dir)) continue;
    const item = await readJson(join(root, dir, "manifest.json"));
    if (item?.dir !== dir || !matches(item, tag)) continue;
    if (descriptor && programs.some((p) => item.hashes[p] !== descriptor.hashes[p])) continue;
    candidates.push(item);
  }
  for (const item of candidates.sort((a, b) => b.installedAt - a.installedAt)) {
    const hit = await inspect(root, item, tag);
    if (hit.complete) return hit;
  }
}

async function install(descriptor, previous, options) {
  const { root, signal } = options;
  const dir = "set-" + randomUUID();
  const destination = join(root, dir);
  const work = await mkdtemp(join(tmpdir(), "directxtex-"));
  try {
    await mkdir(destination, { mode: 0o700 });
    try {
      for (const program of programs) {
        signal?.throwIfAborted();
        const name = program + ".exe";
        let source = previous?.paths[program];
        if (!source || previous.item.hashes[program] !== descriptor.hashes[program]) {
          source = join(work, name);
          await download(descriptor, program, source, options);
        }
        await copyFile(source, join(destination, name));
      }
      const item = { ...descriptor, dir, installedAt: Date.now() };
      const verified = await inspect(root, item, descriptor.tag);
      if (!verified.complete) throw Error("Invalid DirectXTex Windows x64 executable or checksum.");
      signal?.throwIfAborted();
      await save(join(destination, "manifest.json"), item);
      return verified;
    } catch (error) {
      await rm(destination, { recursive: true, force: true });
      throw error;
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function ensureRuntime(options) {
  const { root, tag = "", offline, signal, now = Date.now } = options;
  const pointer = join(root, tag ? sha256(tag) + ".json" : "latest.json");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const unlock = await lock(root, signal);
  try {
    signal?.throwIfAborted();
    const state = (await readJson(pointer)) ?? {};
    const previous = await inspect(root, state.active, tag);
    const cached = previous?.complete ? previous : await findSet(root, tag);
    if (offline || (tag && cached)) {
      if (!cached) throw Error("No valid DirectXTex installation available offline. Run online first.");
      return cached.paths;
    }

    const time = now();
    const age = time - state.lastAttempt;
    const recent = Number.isFinite(age) && age >= 0 && age < day;
    if (cached && recent && (previous?.complete || state.failed)) return cached.paths;

    try {
      let descriptor = state.candidate;
      if (!recent) {
        // Persist the attempt before contacting GitHub, even if the process exits.
        state.lastAttempt = time;
        state.failed = true;
        delete state.candidate;
        await save(pointer, state);
        descriptor = await discover(tag, options);
        state.candidate = descriptor;
        await save(pointer, state);
      } else if (!matches(descriptor, tag)) {
        if (!previous) throw Error("Release check failed. Retry after the 24-hour check interval.");
        descriptor = previous.item;
      }
      const existing = await findSet(root, descriptor.tag, descriptor);
      const ready = existing ?? await install(descriptor, previous ?? cached, options);
      signal?.throwIfAborted();
      await save(pointer, { lastAttempt: state.lastAttempt, active: ready.item, candidate: descriptor });
      return ready.paths;
    } catch (error) {
      signal?.throwIfAborted();
      if (!cached) throw error;
      return { ...cached.paths, warning: error.message + " Using cached " + cached.item.tag + "." };
    }
  } finally {
    await unlock();
  }
}
