// Pump.fun Paper Sprint bot (paper money replay; no real funds move).
//
// Idea: most new bonding curves dump within seconds of launch, so this bot
// never buys at launch. It watches every coin from its CreateEvent and buys
// only after the coin proves itself: 5-45 slots old, 1-40 SOL real reserve,
// price up 3-40% from launch, at least 3 SOL of net buying over the last 20
// slots from at least 6 distinct buyers, no single wallet dominating the
// flow, and a creator who bought at most 2 SOL at launch and never sold.
// The stake is 0.2 SOL capped at 95% of the harness buy cap (1% of real
// reserve), which binds on almost every young coin.
//
// Exits are fast: take profit +20%, stop loss -15%, a trailing stop 7%
// under the peak once up 5%, out at once on a creator sell or a whale dump
// of 25%+ of reserve, and a hard 300-slot time limit. A weak tier with
// relaxed thresholds (1 SOL flow, 3 buyers, 150 slots, 0.01 SOL minimum)
// fires only while the coin count lags the pace toward 22 coins, so the
// 20-coin guardrail holds even in a quiet window.
//
// Deterministic: a pure function of the batches. No clock, no randomness,
// no I/O beyond the shim's stdin/stdout.

import { runBot, LAMPORTS_PER_SOL } from './vendor/makefun-bot.ts';
import type { OrderInput } from './vendor/makefun-bot.ts';

const SOL = Number(LAMPORTS_PER_SOL);
const STAKE_LAMPORTS = 200_000_000n; // 0.2 SOL target stake
const WEAK_MIN_LAMPORTS = 10_000_000n; // 0.01 SOL guardrail round trip
const FLOW_WINDOW_SLOTS = 20;
const HOLD_LIMIT_SLOTS = 300;
const PACE_TARGET_COINS = 22;
const WINDOW_SLOTS = 54_000; // six hours at ~400ms per slot
const BUY_SLIPPAGE_BPS = 500;
const SELL_SLIPPAGE_BPS = 1_000;

interface Trade {
  slot: number;
  user: string;
  buy: boolean;
  sol: number;
}

interface Coin {
  creator: string;
  createdSlot: number;
  launchPrice: number;
  creatorLaunchBuySol: number;
  creatorSold: boolean;
  trades: Trade[];
}

interface Held {
  entrySlot: number;
  entryPrice: number;
  peakRatio: number;
  dumpSignal: boolean;
}

const coins = new Map<string, Coin>();
const held = new Map<string, Held>();
const bought = new Set<string>();
const recentCreates: { slot: number; mint: string }[] = [];
let firstSlot: number | null = null;

function priceOf(virtualQuote: bigint, virtualToken: bigint): number {
  return virtualToken === 0n ? 0 : Number(virtualQuote) / Number(virtualToken);
}

await runBot({
  onBatch(state, batch) {
    if (firstSlot === null) firstSlot = batch.slot;
    const now = batch.slot;
    const orders: OrderInput[] = [];

    // Fills: open/close our per-position bookkeeping.
    for (const fill of batch.fills) {
      if (fill.side === 'buy' && fill.status === 'filled') {
        const entryPrice =
          BigInt(fill.token_amount) > 0n
            ? Number(BigInt(fill.quote_lamports)) / Number(BigInt(fill.token_amount))
            : 0;
        held.set(fill.mint, { entrySlot: fill.slot, entryPrice, peakRatio: 1, dumpSignal: false });
      } else if (fill.side === 'buy') {
        bought.delete(fill.mint); // rejected/failed: the coin may qualify again
      } else if (fill.status === 'filled') {
        held.delete(fill.mint);
      }
    }

    // Events: track coins from creation; flag dump signals on held coins.
    const tradedMints: string[] = [];
    for (const event of batch.events) {
      if (event.event === 'CreateEvent') {
        recentCreates.push({ slot: event.slot, mint: event.mint });
        coins.set(event.mint, {
          creator: event.creator,
          createdSlot: event.slot,
          launchPrice: priceOf(
            BigInt(event.virtual_quote_reserves),
            BigInt(event.virtual_token_reserves),
          ),
          creatorLaunchBuySol: 0,
          creatorSold: false,
          trades: [],
        });
      } else if (event.event === 'TradeEvent') {
        tradedMints.push(event.mint);
        const coin = coins.get(event.mint);
        if (!coin) continue;
        const sol = Number(BigInt(event.quote_amount)) / SOL;
        coin.trades.push({ slot: event.slot, user: event.user, buy: event.is_buy, sol });
        if (event.user === coin.creator) {
          if (event.is_buy && event.slot <= coin.createdSlot + 1) {
            coin.creatorLaunchBuySol += sol;
          }
          if (!event.is_buy) coin.creatorSold = true;
        }
        const position = held.get(event.mint);
        if (position && !event.is_buy) {
          const reserve = BigInt(event.real_quote_reserves);
          if (event.user === coin.creator || BigInt(event.quote_amount) * 4n >= reserve) {
            position.dumpSignal = true;
          }
        }
      }
    }

    // Prune stale coin tracking so memory stays bounded over six hours.
    if (now % 250 === 0) {
      for (const [mint, coin] of coins) {
        if (now - coin.createdSlot > 400 && !held.has(mint)) coins.delete(mint);
      }
    }

    // Exits first: they free position slots and cash for entries.
    const pendingSells = new Set<string>();
    for (const pending of state.pending.values()) {
      if (pending.order.side === 'sell') pendingSells.add(pending.order.mint);
    }
    for (const [mint, position] of state.positions) {
      let info = held.get(mint);
      if (!info) {
        const entryPrice =
          position.token_amount > 0n
            ? Number(position.cost_lamports) / Number(position.token_amount)
            : 0;
        info = { entrySlot: now, entryPrice, peakRatio: 1, dumpSignal: false };
        held.set(mint, info);
      }
      const curve = state.curves.get(mint);
      if (!curve || curve.complete || pendingSells.has(mint)) {
        info.dumpSignal = false;
        continue;
      }
      const price = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      // Exit rules key off the price move since the fill, not value vs cost:
      // fees are sunk, and keying off cost would delay every trigger by the
      // fee percentage on both sides.
      const ratio = info.entryPrice > 0 ? price / info.entryPrice : 1;
      if (ratio > info.peakRatio) info.peakRatio = ratio;
      const exit =
        info.dumpSignal ||
        ratio >= 1.2 || // take profit +20%
        ratio <= 0.85 || // stop loss -15%
        (info.peakRatio >= 1.05 && ratio <= info.peakRatio * 0.93) || // trailing stop
        now - info.entrySlot >= HOLD_LIMIT_SLOTS; // hard time limit
      info.dumpSignal = false;
      if (exit) {
        orders.push({
          side: 'sell',
          mint,
          token_amount: position.token_amount,
          max_slippage_bps: SELL_SLIPPAGE_BPS,
        });
      }
    }

    // Entries: coins that traded this slot can newly qualify, and so can
    // coins that just reached the minimum age of 5 slots — their flow from
    // the launch slots still counts even if this slot brought no trade.
    // (Without a trade every other condition only decays, so those two sets
    // cover every coin that can newly qualify.)
    while (recentCreates.length > 0 && recentCreates[0].slot < now - 5) {
      recentCreates.shift();
    }
    for (const created of recentCreates) {
      if (created.slot === now - 5) tradedMints.push(created.mint);
    }
    // Weak tier pace: expected coins by now if the 22-coin target is spread
    // evenly over the window. It stays off for the first 1,000 slots so the
    // strong tier gets first pick of the early coins, then fires only while
    // the actual coin count trails that pace.
    const elapsed = now - (firstSlot ?? now);
    const paceExpected = PACE_TARGET_COINS * Math.min(1, elapsed / WINDOW_SLOTS);
    const weakWarmupSlots = 1_000;
    const weakActive = elapsed >= weakWarmupSlots && bought.size < paceExpected;
    let committed = state.committedPositionCount();
    let freeCash = state.freeCashLamports();
    const txFee = state.txFeeLamports();
    const maxPositions = state.hello.caps.max_open_positions;
    const maxOrders = state.hello.caps.max_orders_per_batch;

    for (const mint of new Set(tradedMints)) {
      if (orders.length >= maxOrders || committed >= maxPositions) break;
      if (bought.has(mint) || state.positions.has(mint)) continue;
      const coin = coins.get(mint);
      const curve = state.curves.get(mint);
      if (!coin || !curve || curve.complete) continue;
      const age = now - coin.createdSlot;
      if (age < 5 || age > 150) continue;
      const reserveSol = Number(curve.real_quote_reserves) / SOL;
      if (reserveSol < 1 || reserveSol > 40) continue;
      if (coin.creatorSold || coin.creatorLaunchBuySol > 2) continue;
      const price = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      const runup = coin.launchPrice > 0 ? price / coin.launchPrice - 1 : 0;
      if (runup < 0.03 || runup > 0.4) continue;

      // Flow over the last 20 slots: net buying, breadth, dominance.
      let net = 0;
      let grossBuy = 0;
      let buyTrades = 0;
      const buyerGross = new Map<string, number>();
      for (const trade of coin.trades) {
        if (trade.slot <= now - FLOW_WINDOW_SLOTS) continue;
        if (trade.buy) {
          net += trade.sol;
          grossBuy += trade.sol;
          buyTrades++;
          buyerGross.set(trade.user, (buyerGross.get(trade.user) ?? 0) + trade.sol);
        } else {
          net -= trade.sol;
        }
      }
      const buyers = buyerGross.size;
      let maxBuyer = 0;
      for (const gross of buyerGross.values()) if (gross > maxBuyer) maxBuyer = gross;
      if (grossBuy <= 0 || maxBuyer * 2 > grossBuy) continue; // one wallet dominating

      const strong = age <= 45 && net >= 3 && buyers >= 6 && buyTrades >= 5;
      const weak = weakActive && net >= 1 && buyers >= 3 && buyTrades >= 3;
      if (!strong && !weak) continue;

      const cap = state.maxBuyLamports(mint);
      let stake = (cap * 95n) / 100n;
      if (stake > STAKE_LAMPORTS) stake = STAKE_LAMPORTS;
      if (stake <= 0n) continue;
      if (!strong && stake < WEAK_MIN_LAMPORTS) continue;
      if (stake + txFee > freeCash) continue;

      orders.push({ side: 'buy', mint, quote_lamports: stake, max_slippage_bps: BUY_SLIPPAGE_BPS });
      bought.add(mint);
      committed++;
      freeCash -= stake + txFee;
    }

    return orders.slice(0, maxOrders);
  },
});
