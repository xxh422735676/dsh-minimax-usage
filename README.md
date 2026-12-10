# dsh-minimax-usage

Show the remaining **MiniMax Token Plan** quota inside the DeepSeek Harness web UI, and manage the
provider, the query address, the refresh interval, and the API key from the Settings page.

The plugin adds one pill to the composer dock (under the input box):

```
5h 94% · week 99%
```

The pill turns amber below 50% and red at or below 20% of the 5-hour window. Hovering it shows the
reset countdown and the time of the last refresh. A **MiniMax balance** page in Settings edits the
provider preset, the query address, the query interval, and the stored API key.

> The API key never reaches the browser. It lives in the DSH credential store, and the page only
> ever learns whether a key is stored, never its value.

## Requirements

- DSH `>=0.2.2-rc.3 <0.3.0` (the Web profile).
- A MiniMax account with a **Token Plan** subscription, and its API key.
- Node.js 20 or newer.

## Install

### From a tarball (recommended)

The package ships as a DSH bundle: it declares `dsh.bundle.patch`, so installing it both adds the
dependency and appends the bundle to the profile's `dsh.profile.bundles` list.

```sh
npm pack                       # produces dsh-minimax-usage-<version>.tgz
dsh plugin --profile <name> add ./dsh-minimax-usage-<version>.tgz
```

The tarball needs no build approval: it contains the runnable files, not sources.

### From a local checkout

```sh
dsh plugin --profile <name> add ./path/to/dsh-minimax-usage
```

pnpm links the checkout, so edits under `index.js` / `client.js` take effect on the next restart.
Keep the checkout's own `node_modules` in place if it has one.

### From npm

```sh
dsh plugin --profile <name> add dsh-minimax-usage
```

The bare name `dsh-minimax-usage` is already taken on the public registry by another project, so
publishing under it needs a scope of your own (for example `@your-scope/dsh-minimax-usage`). Keep
the package name, the patch row name, and the client module id in sync when you rename it.

### Verify the layer

```sh
dsh --profile <name> --dump-config   # shows a "# == dsh-minimax-usage" layer
dsh --profile <name>                 # boot the profile
```

## Configure

Everything is configurable from **Settings → MiniMax balance**; saving applies immediately,
without a restart. The same fields can be set in the profile patch, where later layers win:

```yaml
- insert:
    - id: minimax-usage
      name: 'dsh-minimax-usage'
      config:
        provider: minimax-cn
        endpoint: ''
        apiKeyEnv: MINIMAX_CN_API_KEY
        intervalMs: 60000
        timeoutMs: 15000
```

| Field | Default | Meaning |
|---|---|---|
| `provider` | `minimax-cn` | Provider preset. `minimax-cn` → `https://api.minimaxi.com/v1/token_plan/remains`, `minimax-intl` → `https://api.minimax.io/v1/token_plan/remains`. Any other name is a custom provider. |
| `endpoint` | *(empty)* | Query address. Empty uses the preset address of `provider`. |
| `apiKeyEnv` | `MINIMAX_CN_API_KEY` | Credential reference the key is stored under and read from. |
| `intervalMs` | `60000` | Poll interval in milliseconds. The Host clamps it to `5000`–`3600000`. The Settings page edits it in seconds (5–3600). |
| `timeoutMs` | `15000` | Upstream request timeout in milliseconds. |

The first poll runs when the plugin mounts, so the pill fills in within a second of opening a
session rather than after a full interval.

## How it works

- **Host half** (`index.js`): polls the configured endpoint on the configured interval, keeps the
  newest snapshot in memory, and serves it at `/plugins/dsh-minimax-usage/usage`. The settings
  route `/plugins/dsh-minimax-usage/settings` reads and writes the provider, the address, the
  interval, and the stored key.
- **Browser half** (`client.js`): renders the pill in the composer dock
  (`conversation.composer.dock`, id `minimax-balance`) and the Settings page
  (`settings.section`, id `minimax-usage`). It reads the cached snapshot from the Host; it never
  talks to MiniMax directly.

Both routes are protected by the Host's connection admission, so an unauthenticated peer is
refused.

## States

| State | Pill | Meaning |
|---|---|---|
| `pending` | "Reading balance" | The first poll has not finished yet. |
| `ok` | Percentages | The last poll succeeded. |
| `no-credential` | "MiniMax key not set" | The credential reference resolved to nothing. |
| `error` | "Balance unavailable" | The last poll failed; the tooltip carries the reason. |

## Limitations

- MiniMax's Token Plan reports **credit percentages, not token counts**. The endpoint does not
  expose the number of tokens used, so this plugin cannot show a K/M figure. Token counts for a
  session live in the DSH session logs instead.
- The percentages are what MiniMax computes; a bucket the account does not use (for example
  `video`) stays at 100%.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| "MiniMax key not set" | No key under `apiKeyEnv`. | Enter the key on the Settings page, or store it yourself under the same reference. |
| "Balance unavailable" with an HTTP error | Wrong endpoint, expired key, or no Token Plan. | Check the provider preset and the query address; the tooltip carries the upstream message. |
| The pill stays "Reading balance" | The Host has not completed a poll, or the key is missing. | Open the Settings page to check the stored key, then save to trigger an immediate refresh. |
| The pill never updates | The browser is reading a stale snapshot. | Reload the page; the pill re-reads the snapshot on the Host's cadence. |

## Development

```sh
npm pack                                   # build the distributable tarball
dsh plugin --profile <name> add ./dsh-minimax-usage   # link the checkout for iteration
dsh --profile <name> --dump-config        # inspect the composed layer
```

The package is plain ESM with no build step: `index.js` is the Host half, `client.js` is the
browser half in the client module system's lazy-CJS factory format, `cordis.patch.yml` is the
bundle layer, and `locale/*.json` carries the plugin's title and description.

## Documentation

- [docs/DETAIL.md](docs/DETAIL.md) — configuration fields, states, and limitations in depth.
- [Client module system](https://github.com/deepseek-ai/deepseek-harness) — how the browser half is
  mounted.

## License

MIT
