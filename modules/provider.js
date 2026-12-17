import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";

export const programs = ["texconv", "texdiag", "texassemble"];
const api = "https://api.github.com/repos/microsoft/DirectXTex/releases/";
const releases = "https://github.com/microsoft/DirectXTex/releases/download/";

export function validTag(tag) {
  return typeof tag === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(tag);
}

function request(url, fetcher, signal) {
  const timeout = AbortSignal.timeout(60000);
  return fetcher(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { "User-Agent": "directxtex-runtime" },
  });
}

export async function discover(tag, { fetcher = fetch, signal }) {
  const response = await request(api + (tag ? "tags/" + tag : "latest"), fetcher, signal);
  if (!response.ok) throw Error("DirectXTex release lookup failed (HTTP " + response.status + ").");
  const release = await response.json();
  if (release.draft || release.prerelease || !validTag(release.tag_name) ||
      (tag && release.tag_name !== tag)) throw Error("Unexpected DirectXTex release.");
  const hashes = {};
  for (const program of programs) {
    const name = program + ".exe";
    const assets = release.assets.filter((asset) => asset.name === name);
    if (assets.length !== 1 || !/^sha256:[a-f0-9]{64}$/.test(assets[0].digest))
      throw Error("Missing or ambiguous asset or SHA-256 for " + name);
    hashes[program] = assets[0].digest.slice(7);
  }
  return { tag: release.tag_name, hashes };
}

export async function download(descriptor, program, path, { fetcher = fetch, signal }) {
  const url = releases + descriptor.tag + "/" + program + ".exe";
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const response = await request(url, fetcher, signal);
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      if (attempt < 2 && [408, 500, 502, 503, 504].includes(response.status)) {
        await delay(250 * 2 ** attempt, undefined, { signal });
        continue;
      }
      throw Error(program + " download failed (HTTP " + response.status + ").");
    }
    const hash = createHash("sha256");
    await pipeline(response.body, async function* (chunks) {
      for await (const chunk of chunks) {
        hash.update(chunk);
        yield chunk;
      }
    }, createWriteStream(path, { flags: "wx", mode: 0o700 }), { signal });
    if (hash.digest("hex") !== descriptor.hashes[program])
      throw Error("SHA-256 mismatch for " + program);
    return;
  }
}
