import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureRuntime, settings } from "../modules/runtime.js";
import { cwd, env, npxRun } from "./consumer.mjs";

function bitmap(name, color) {
  const bytes = Buffer.alloc(54 + 8 * 8 * 3);
  bytes.write("BM");
  for (const [offset, value] of [[2, bytes.length], [10, 54], [14, 40], [18, 8], [22, 8]])
    bytes.writeUInt32LE(value, offset);
  bytes.writeUInt16LE(1, 26);
  bytes.writeUInt16LE(24, 28);
  for (let i = 54; i < bytes.length; i += 3) bytes[i + color] = 255;
  writeFileSync(join(cwd, name), bytes);
}

bitmap("first.bmp", 0);
bitmap("second.bmp", 2);
bitmap("Łódź ą.bmp", 1);
const result = npxRun("texdiag", "info", "first.bmp");
assert.equal(result.status, 0, result.stderr.toString() + result.stdout.toString());
env.DIRECTXTEX_OFFLINE = "true";
const tools = await ensureRuntime(settings(env));
function compare(program, args, output, failure = false) {
  const native = spawnSync(tools[program], args, { cwd, env, windowsHide: true });
  if (native.error) throw native.error;
  const read = () => readFileSync(join(cwd, output));
  const expected = output && read();
  if (output) unlinkSync(join(cwd, output));
  const packed = npxRun(program, ...args);
  console.log(program, ...args, "exit", native.status, packed.status);
  assert.equal(packed.status, native.status, packed.stderr.toString());
  if (failure !== null) assert.equal(packed.status !== 0, failure, packed.stdout.toString());
  assert.deepEqual(packed.stdout, native.stdout);
  assert.deepEqual(packed.stderr, native.stderr);
  if (output) {
    const actual = read();
    assert.deepEqual(actual, expected);
    assert.equal(actual.toString("ascii", 0, 4), "DDS ");
    assert.equal(actual.readUInt32LE(12), 8);
    assert.equal(actual.readUInt32LE(16), 8);
    if (program === "texassemble") assert.equal(actual.readUInt32LE(140), 2);
  }
  return packed.stdout.toString();
}
compare("texdiag", ["info", "Łódź ą.bmp"]);
compare("texconv", ["-m", "1", "-ft", "dds", "first.bmp"], "first.dds");
compare("texassemble", ["array", "-o", "layers.dds", "first.bmp", "second.bmp"], "layers.dds");
console.log(compare("texdiag", ["info", "layers.dds"]));
compare("texdiag", ["info", "missing.dds"], null, true);
for (const program of ["texconv", "texdiag", "texassemble"]) {
  for (const flag of ["-h", "-?", "--help"]) compare(program, [flag], null, null);
}
