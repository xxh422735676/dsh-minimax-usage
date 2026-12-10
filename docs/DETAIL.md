# MiniMax balance

Shows the remaining MiniMax Token Plan quota in the web UI and lets Settings choose the provider,
the query address, the refresh interval, and the API key.

## What it does

The plugin adds one pill to the composer's dock row, under the input box. The pill shows the
5-hour window and the weekly window as remaining percentages, for example `5h 94% · week 99%`.
Its colour follows the 5-hour window: green above 50%, amber at 20–50%, red at 20% or below.

Hovering the pill shows the reset countdown and the time of the last refresh.

It also adds a **MiniMax balance** page to Settings. That page edits:

- the provider preset (MiniMax China, MiniMax International, or a custom name),
- the query address (the MiniMax Token Plan endpoint by default),
- the query interval in seconds (5 to 3600),
- the API key.

Saving applies the new target immediately: the Host reloads this small plugin row, so its next poll
uses the new address and interval, and the pill reloads as soon as the page saves.

## How it works

The Host polls the configured endpoint on the configured interval and keeps the newest snapshot in
memory. It serves that snapshot to the browser through one local JSON route. The browser reads the
route on the same cadence and renders it.

The API key stays on the Host: it is resolved from the credential store (`MINIMAX_CN_API_KEY` by
default) and never reaches the page. When you enter a key on the Settings page, the Host writes it
to that credential reference; the page only ever learns whether a key is stored, never its value.

## Configuration

The bundle's patch row carries these fields, and the Settings page writes the same fields:

| Field | Default | Meaning |
|---|---|---|
| `provider` | `minimax-cn` | Provider preset name. Known names supply a default address; any other name is a custom provider. |
| `endpoint` | *(empty)* | Query address. Empty uses the preset address for `provider`. |
| `apiKeyEnv` | `MINIMAX_CN_API_KEY` | Credential reference the key is stored under and read from. |
| `intervalMs` | `60000` | Poll interval in milliseconds; the Host clamps it to 5000–3600000. |
| `timeoutMs` | `15000` | Upstream request timeout in milliseconds. |

Known provider presets: `minimax-cn` → `https://api.minimaxi.com/v1/token_plan/remains`,
`minimax-intl` → `https://api.minimax.io/v1/token_plan/remains`.

A custom provider is any other name plus its own address. The response shape must stay
MiniMax-shaped: the plugin reads the `model_remains` array of the Token Plan response.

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
- The plan's percentages are what MiniMax computes; a bucket the account does not use (for
  example `video`) stays at 100%.
- The first poll runs when the plugin mounts, so the pill fills in within a second of opening a
  session rather than after a full interval.
- The routes are protected by the Host's connection admission, so an unauthenticated peer is
  refused.
- The API key is stored in the DSH credential store, not in the profile patch; the patch keeps only
  the reference name.
