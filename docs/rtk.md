# RTK integration

Optional integration with [RTK](https://github.com/rtk-ai/rtk) (Rust Token Killer) for compressing
command output and audit exports.

## Library API

- `isRtkAvailable()` — probe for the `rtk` CLI
- `rtkWrap({ command, args, ... })` — run via `rtk wrap --` when available; otherwise run the command directly
- `compressViaRtkCli(text)` — run `rtk compress` (throws on failure)
- `deduplicateRepeatedLines(text)` — line deduplication fallback used by `audit export --compress-rtk`

## CLI

`vakt audit export --compress-rtk` compresses JSON export with RTK, or uses line deduplication as fallback.

RTK is optional: vakt never requires it at install time.
