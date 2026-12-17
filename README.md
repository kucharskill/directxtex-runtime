# DirectXTex Runtime

Inspect, convert and assemble textures with Microsoft's DirectXTex tools on Windows x64.
Install x64 Node.js 22.18 or later with npm, then run this command in a folder containing `texture.dds`.

```powershell
npx -y --prefer-online directxtex-runtime@latest texdiag info texture.dds
```

The report shows the image dimensions, format and mip levels. The first run downloads
`texdiag.exe`, `texconv.exe` and `texassemble.exe` from one
[Microsoft release](https://github.com/microsoft/DirectXTex/releases) and checks each SHA-256 digest.

## Convert and assemble

Create `first.dds` from a bitmap, then build a two-layer DDS array from two
bitmaps of the same size and format.

```powershell
npx -y --prefer-online directxtex-runtime@latest texconv -m 1 -ft dds first.bmp
npx -y --prefer-online directxtex-runtime@latest texassemble array -o layers.dds first.bmp second.bmp
npx -y --prefer-online directxtex-runtime@latest texdiag info layers.dds
```

The first argument selects the tool. Everything after it goes to that tool,
including help options such as `texconv --help`. The program uses your working
directory and standard streams. The wrapper returns the program's exit code.
Use `--help` or `--version` before selecting a tool for wrapper usage or version.
Diagnostics go to stderr.

## Versions and offline use

`@latest` selects the npm wrapper. The three tools share a separate cache in
`%LOCALAPPDATA%\directxtex-runtime\Cache`. The next run at least 24 hours after
the previous check looks for a stable DirectXTex release. If an update fails,
the last verified set remains available. A failed check also starts a 24-hour
interval. Missing or damaged files can be repaired from saved release metadata.

| Environment variable | Use |
| --- | --- |
| `DIRECTXTEX_TAG` | Select an exact Microsoft release tag such as `dec2026`. A cached match stays pinned. |
| `DIRECTXTEX_OFFLINE` | Set to `true` for cached tools only. Defaults to `false`. |
| `DIRECTXTEX_CACHE_DIR` | Choose an absolute directory for downloaded tools. |

For a disconnected machine, first run the command online to populate both caches.
Then use npm's offline option as well.

```powershell
$env:DIRECTXTEX_OFFLINE = 'true'
npx -y --offline directxtex-runtime@latest texdiag info texture.dds
Remove-Item Env:DIRECTXTEX_OFFLINE
```

This independent wrapper is MIT licensed. The executables are downloaded separately
and are subject to the [DirectXTex license](https://github.com/microsoft/DirectXTex/blob/main/LICENSE).
