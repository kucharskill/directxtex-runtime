# DirectXTex Runtime

Convert bitmaps to DDS, inspect textures and build texture arrays with Microsoft's
DirectXTex tools on Windows x64. You need x64 Node.js 22.18 or later with npm.

In a folder containing `first.bmp`, run

```powershell
npx -y --prefer-online directxtex-runtime@latest texconv -m 1 -ft dds first.bmp
```

`texconv` writes `first.dds` in the current folder. The `-m 1` option keeps
only the original image level.

## Choose a tool

Put the tool name immediately after `directxtex-runtime@latest`. Use `texconv`
to convert images, `texdiag` to inspect them or `texassemble` to combine them.
The remaining arguments go directly to the selected tool.

Check the converted texture with `texdiag`.

```powershell
npx -y --prefer-online directxtex-runtime@latest texdiag info first.dds
```

The report shows the image dimensions, format and `mipLevels = 1`.

To build a two-layer texture array, add a second bitmap named `second.bmp`
with the same dimensions and format as `first.bmp`.

```powershell
npx -y --prefer-online directxtex-runtime@latest texassemble array -o layers.dds first.bmp second.bmp
npx -y --prefer-online directxtex-runtime@latest texdiag info layers.dds
```

`texassemble` creates `layers.dds`. The report for this file shows
`dimension = 2DArray` and `arraySize = 2`.

Use `texconv --help` for the converter's options. Use `--help` or `--version`
in place of a tool name for the wrapper's usage or version. Each tool inherits
your working directory and standard streams. The wrapper returns the tool's
exit code and sends its own diagnostics to stderr.

## Versions and offline use

`@latest` selects the npm wrapper. The first time you run any tool, the wrapper
downloads all three executables from one stable
[Microsoft release](https://github.com/microsoft/DirectXTex/releases), verifies
each SHA-256 digest and saves the tools in `%LOCALAPPDATA%\directxtex-runtime\Cache`.

By default, the next tool invocation at least 24 hours after the last check
looks for an update. All three tools share this interval, even after a failed
check. A verified update takes effect on that invocation. If the update fails,
the wrapper keeps using the previous verified set when available.

| Environment variable | Use |
| --- | --- |
| `DIRECTXTEX_TAG` | Select an exact Microsoft release tag such as `dec2026`. A cached match stays pinned. |
| `DIRECTXTEX_OFFLINE` | Set to `true` for cached tools only. Defaults to `false`. |
| `DIRECTXTEX_CACHE_DIR` | Choose an absolute directory for downloaded tools. |

For a disconnected machine, first run the command online to populate both caches.
Then use npm's offline option as well.

```powershell
$env:DIRECTXTEX_OFFLINE = 'true'
npx -y --offline directxtex-runtime@latest texdiag info first.dds
Remove-Item Env:DIRECTXTEX_OFFLINE
```

This independent wrapper is MIT licensed. The executables are downloaded separately
and are subject to the [DirectXTex license](https://github.com/microsoft/DirectXTex/blob/main/LICENSE).
