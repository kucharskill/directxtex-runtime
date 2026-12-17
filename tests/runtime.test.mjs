import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, readFile, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ensureRuntime, settings } from "../modules/runtime.js";
import { programs } from "../modules/provider.js";
import { fixture } from "./provider.mjs";

const tmp = resolve(".tmp");
await mkdir(tmp, { recursive: true });
const env = { ...process.env, TMP: tmp, TEMP: tmp, TMPDIR: tmp };
Object.assign(process.env, { TMP: tmp, TEMP: tmp, TMPDIR: tmp });
const fresh = async () => fixture(await mkdtemp(join(tmp, "cache-")));
const day = 86400000;

test("Windows x64 only, stable absolute paths and strict options", () => {
  const options = { LOCALAPPDATA: tmp };
  assert.throws(() => settings(options, "linux", "x64"), /Windows x64/);
  assert.throws(() => settings(options, "win32", "arm64"), /arm64/);
  const win = (changes) => settings({ ...options, ...changes }, "win32", "x64");
  assert.equal(win().root, join(tmp, "directxtex-runtime", "Cache", "win32-x64"));
  assert.throws(() => win({ DIRECTXTEX_CACHE_DIR: "." }), /absolute/);
  assert.throws(() => win({ DIRECTXTEX_TAG: "../bad" }), /TAG/);
  assert.throws(() => win({ DIRECTXTEX_OFFLINE: "typo" }), /OFFLINE/);
});

test("separate processes and working directories share one check and one set", async () => {
  const { root } = await fresh();
  const url = (file) => JSON.stringify(pathToFileURL(resolve(file)).href);
  const code = [
    "import { ensureRuntime } from " + url("modules/runtime.js"),
    "import { fixture } from " + url("tests/provider.mjs"),
    "const set = await ensureRuntime(fixture(process.argv[1]))",
    "console.log(set[process.argv[2]])",
  ].join(";\n");
  const results = await Promise.all(programs.map((program, i) =>
    promisify(execFile)(process.execPath, ["--input-type=module", "-e", code, root, program],
      { env, cwd: i ? tmp : root, windowsHide: true })));
  const requests = (await readFile(join(root, "requests"), "utf8")).trim().split("\n");
  assert.equal(requests.length, 4);
  assert.match(requests[0], /releases\/latest$/);
  for (const [i, name] of programs.entries()) {
    assert.ok(requests[i + 1].endsWith("/dec2026/" + name + ".exe"));
    assert.ok(results[i].stdout.trim().endsWith(name + ".exe"));
  }
});

test("24 h from attempt, unchanged release, outages and corrupt update", async () => {
  const mock = await fresh();
  const first = await ensureRuntime(mock);
  assert.deepEqual(mock.downloads, programs);
  mock.time += day - 1;
  assert.deepEqual(await ensureRuntime(mock), first);
  assert.equal(mock.lookups, 1);
  mock.time++;
  assert.deepEqual(await ensureRuntime(mock), first);
  assert.equal(mock.lookups, 2);
  assert.deepEqual(mock.downloads, programs);
  mock.time += day;
  mock.down = true;
  assert.match((await ensureRuntime(mock)).warning, /offline/);
  mock.time += day - 1;
  assert.deepEqual(await ensureRuntime(mock), first);
  assert.equal(mock.lookups, 3);
  mock.time++;
  mock.down = false;
  mock.tagName = "jan2027";
  mock.bad = "texassemble";
  const fallback = await ensureRuntime(mock);
  assert.match(fallback.warning, /SHA-256/);
  assert.equal(fallback.texconv, first.texconv);
  assert.deepEqual(await ensureRuntime(mock), first);
  assert.equal(mock.lookups, 4);
  mock.bad = null;
  mock.time += day;
  const updated = await ensureRuntime(mock);
  assert.notEqual(updated.texdiag, first.texdiag);
  assert.equal(mock.lookups, 5);
  assert.deepEqual(await ensureRuntime({ ...mock, tag: "dec2026", offline: true }), first);
  assert.deepEqual(await ensureRuntime({ ...mock, tag: "dec2026" }), first);
  assert.equal(mock.lookups, 5);
});

test("offline miss, exact tag, repair one broken file, recover missing pointer", async () => {
  const mock = await fresh();
  await assert.rejects(ensureRuntime({ ...mock, offline: true }), /offline/);
  assert.equal(mock.lookups, 0);
  const first = await ensureRuntime(mock);
  await writeFile(first.texdiag, "bad");
  await assert.rejects(ensureRuntime({ ...mock, offline: true }), /offline/);
  const fixed = await ensureRuntime(mock);
  assert.deepEqual(mock.downloads, [...programs, "texdiag"]);
  assert.equal(mock.lookups, 1);
  await unlink(join(mock.root, "latest.json"));
  assert.deepEqual(await ensureRuntime({ ...mock, offline: true }), fixed);
  await assert.rejects(ensureRuntime({ ...mock, tag: "other" }), /Unexpected/);
  assert.match(await readFile(join(mock.root, "requests"), "utf8"), /releases\/tags\/other/);
});

test("no installation after missing digest, bad download or wrong PE architecture", async () => {
  for (const [change, pattern] of [
    [{ missing: true }, /SHA-256/], [{ bad: "texconv" }, /SHA-256/],
    [{ machine: 0xaa64 }, /Windows x64/], [{ down: true }, /offline/],
  ]) {
    const mock = Object.assign(await fresh(), change);
    await assert.rejects(ensureRuntime(mock), pattern);
    await assert.rejects(ensureRuntime({ ...mock, offline: true }), /offline/);
    if (mock.down) await assert.rejects(ensureRuntime(mock), /24-hour/);
    assert.equal(mock.lookups, 1);
  }
});

test("abort a blocked waiter and a download, then resume without a new lookup", async () => {
  const mock = await fresh();
  let unblock;
  const gate = new Promise((resolve) => { unblock = resolve; });
  let entered;
  const started = new Promise((resolve) => { entered = resolve; });
  const cancel = new AbortController();
  const first = ensureRuntime({
    ...mock, signal: cancel.signal,
    fetcher: async (url) => {
      entered();
      await gate;
      return mock.fetcher(url);
    },
  });
  await started;
  try {
    await assert.rejects(ensureRuntime({ ...mock, signal: AbortSignal.timeout(50) }), /abort/i);
  } finally {
    mock.cancel = cancel;
    unblock();
  }
  await assert.rejects(first, /abort/i);
  assert.ok((await ensureRuntime(mock)).texconv);
  assert.equal(mock.lookups, 1);
});
