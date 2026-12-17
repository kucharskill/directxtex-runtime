#!/usr/bin/env node
import pkg from "./package.json" with { type: "json" };
import { programs } from "./modules/provider.js";
import { ensureRuntime, settings } from "./modules/runtime.js";
import { passthrough } from "./modules/process.js";

const [program, ...args] = process.argv.slice(2);
const usage = "Usage: directxtex-runtime <texconv|texdiag|texassemble> [native arguments...]";
const controller = new AbortController();
const { signal } = controller;
for (const name of ["SIGINT", "SIGTERM"]) process.on(name, () => controller.abort(name));

try {
  if (program === "--help") console.log(usage);
  else if (program === "--version") console.log(pkg.version);
  else {
    if (!programs.includes(program)) throw Error(usage);
    const runtime = await ensureRuntime({ ...settings(), signal });
    if (runtime.warning) console.error("directxtex-runtime: " + runtime.warning);
    process.exitCode = await passthrough(runtime[program], args, signal);
  }
} catch (error) {
  if (!signal.aborted) console.error("directxtex-runtime: " + error.message);
  process.exitCode = 1;
} finally {
  if (signal.aborted) process.exitCode = signal.reason === "SIGINT" ? 130 : 143;
}
