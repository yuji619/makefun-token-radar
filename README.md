[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/yuji619/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/yuji619/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Built for the [make.fun token-radar-01 bounty](https://make.fun/bounty/token-radar-01): Build the best token launch radar, $1,325 in USDC.

# Token Radar — a token launch radar (model radar-2)

Ranks pre-token protocols by an implied value derived only from the sealed
snapshot's own figures, and gives each one a concrete farm plan.

## The model

```
implied = round( tvl × 0.30 × growth × maturity × chains )
growth   = 1 + clamp(change_7d, −50, 100) / 100 × 0.6
maturity = 0.55 + min(age_days, 1095) / 1095 × 0.45   (unknown age: 365 days)
chains   = 1 + 0.02 × min(chains − 1, 5)
```

- **TVL** is the size of the bet; **growth** its direction; **age** (time since first
listed with no token) how long the protocol has run with no token; **chain breadth**
a small durability term.
- The board covers the snapshot's whole 40-protocol watchlist plus every other
rankable pre-token protocol (not a wrapped, staked or bridged product, not an
exchange, not a versioned pool): 198 rows. Protocols whose token already trades
are set aside in the dashboard's Live view with their market cap, never ranked.
- No protocol name is special-cased; the same function scores every row.

## The dashboard

`dashboard/` is a static page with no network: a sortable, filterable board
(search, category, chain, watchlist-only, pre-token / live-token tabs), a detail
drawer per protocol showing the model's inputs and the farm plan, and a model
panel stating the formula. Each farm plan has seven steps, each with what it
costs and how long it takes, derived from the protocol's category, chains, TVL
and age.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

Node 22+, standard library only. The run is deterministic: two runs write
identical bytes. It writes `out/board.json`, `out/data.js`, `out/dashboard/`,
`out/screenshots/` and `out/dossier.json`.
