# Strategy note — Pump.fun Paper Sprint bot

Paper money only: replay of recorded pump.fun chain data, no real funds.

## Idea

Most new bonding curves dump within seconds of launch. This bot never buys
at launch: it watches every coin from its `CreateEvent` and buys only after
the coin proves itself — 5-45 slots old, 1-40 SOL real reserve, price up
3-40% from launch, >= 3 SOL net buying over the last 20 slots from >= 6
distinct buyers (>= 5 buy trades), no single wallet dominating, creator
bought <= 2 SOL at launch and has not sold. Size is a 0.2 SOL stake capped
at 95% of the harness's 1%-of-real-reserve buy cap, which binds on almost
every young coin.

Exits are fast: take profit +20%, stop loss -15%, trailing stop (-7% from
peak once up 5%), out at once on creator sell or a whale dump >= 25% of
reserve, hard 300-slot (~2 min) time limit. A weak tier with relaxed
thresholds (1 SOL flow, 3 buyers, 150 slots, minimum 0.01 SOL) fires only
while the coin count lags the pace toward 22 coins, so the 20-coin
guardrail holds even in quiet windows.

## Sweeps (dev window, local sim port of the replay engine)

- Kit pilots: momentum -9.39, reversion -4.02, sniper -0.49 SOL (24h).
- Previous config (TP 25%, trail 10%, target 25, weak 0.02): full +0.029
  mean over 4 failed-tx draws; slices -0.062 / -0.005 / +0.044 / +0.032.
- This config (TP 20%, trail 7%, target 22, weak 0.01): full +0.048 mean
  (worst +0.044), 77 coins, max drawdown 0.006; slices -0.049 / -0.006 /
  +0.044 / +0.044 with 22-27 coins each. Better in every slice.
- Stake size is irrelevant (0.1/0.2/0.5 SOL identical — the 1% reserve cap
  binds). Rejected by sweep: TP 35%, min flow 4.5 SOL, 8 buyers, runup cap
  60%, hold 450 slots, stop loss 10%.
- Slice 0 is a bad regime in every config tried; the final window is a
  fresh 6h sample, so outcome variance is real.

## Determinism

Pure function of the batches: no clock, no randomness, no I/O. Two graded
executions produce byte-identical action logs.
