import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { programs } from "../modules/provider.js";

export function fixture(root) {
  const mock = {
    root, time: 1000000000, tagName: "dec2026", lookups: 0, downloads: [],
    now: () => mock.time,
    async fetcher(url) {
      function binary(program) {
        const bytes = Buffer.alloc(160);
        bytes.write("MZ");
        bytes.writeUInt32LE(80, 60);
        bytes.writeUInt32LE(0x4550, 80);
        bytes.writeUInt16LE(mock.machine ?? 0x8664, 84);
        bytes.write(program + mock.tagName, 100);
        return bytes;
      }
      appendFileSync(join(root, "requests"), url + "\n");
      if (url.startsWith("https://api.github.com/")) {
        mock.lookups++;
        if (mock.down) throw Error("offline");
        const assets = programs.map((p) => ({
          name: p + ".exe",
          digest: "sha256:" + createHash("sha256").update(binary(p)).digest("hex"),
        }));
        if (mock.missing) delete assets[1].digest;
        assets.unshift({ name: "texconv_arm64.exe" });
        return Response.json({ tag_name: mock.tagName, assets });
      }
      const program = url.split("/").pop().slice(0, -4);
      mock.downloads.push(program);
      if (mock.cancel) mock.cancel.abort();
      return new Response(mock.bad === program ? "damaged" : binary(program));
    },
  };
  return mock;
}
