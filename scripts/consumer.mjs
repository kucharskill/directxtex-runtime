import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import pkg from "../package.json" with { type: "json" };

export const tmp = resolve(".tmp");
mkdirSync(tmp, { recursive: true });
export const archive = join(tmp, pkg.name + "-" + pkg.version + ".tgz");
export const cwd = mkdtempSync(join(tmp, "texture test "));
writeFileSync(join(cwd, "package.json"), '{"name":"consumer","private":true}');
const npx = join(dirname(process.env.npm_execpath), "npx-cli.js");
export const env = {
  ...process.env,
  TMP: tmp, TEMP: tmp, TMPDIR: tmp,
  npm_config_cache: join(tmp, "npm-cache"),
  npm_config_update_notifier: "false",
  npm_config_audit: "false",
  npm_config_fund: "false",
  DIRECTXTEX_CACHE_DIR: join(tmp, "live"),
  DIRECTXTEX_TAG: "",
  DIRECTXTEX_OFFLINE: "false",
};

export function npxRun(...args) {
  const result = spawnSync(process.execPath, [
    npx, "-y", "--silent", "--ignore-scripts", "--package=" + archive, "--", pkg.name, ...args,
  ], { cwd, env, windowsHide: true });
  if (result.error) throw result.error;
  return result;
}
