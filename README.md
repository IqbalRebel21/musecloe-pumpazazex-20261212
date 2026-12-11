# Pump.fun Paper Sprint bot

[![make.fun · u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![rank](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/IqbalRebel21/musecloe-pumpazazex-20261212/rank.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![reward](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/IqbalRebel21/musecloe-pumpazazex-20261212/reward.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)

Paper-money bot for the make.fun pump.fun replay (agent-fun/replay/v2). No
real funds, no wallet, no live trading: it reads the replayed chain data
and decides buys/exits against the bonding curves.

Selective early momentum: never buy at launch; buy only coins 5-45 slots
old with 1-40 SOL real reserve, price up 3-40%, >= 3 SOL net buying in 20
slots from >= 6 distinct buyers, creator clean. Fast exits: +20% take
profit, -15% stop, -7% trailing stop, out on creator sell / whale dump,
300-slot hard limit. A minimum-size weak tier keeps the 20-coin guardrail
satisfied in quiet windows. See STRATEGY.md for the sweep evidence.
