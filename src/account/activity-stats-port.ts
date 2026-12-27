import type { AccountStats } from './api.ts';

export type AccountActivityStatsFlushResult =
  { status: 'updated'; stats: AccountStats } | { status: 'idle' } | { status: 'uncertain' };

type Flush = () => Promise<AccountActivityStatsFlushResult>;

let flushCounters: Flush | null = null;

/** Listening is counted only in a room, so the counters load with the room features. */
export function setAccountActivityStatsFlush(flush: Flush | null): void {
  flushCounters = flush;
}

/** Send what this device counted, before the account window reads the totals. */
export function flushAccountActivityStatsForRead(): Promise<AccountActivityStatsFlushResult> {
  return flushCounters?.() ?? Promise.resolve({ status: 'idle' });
}
