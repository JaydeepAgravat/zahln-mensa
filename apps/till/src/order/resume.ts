// Resume after a kill (PLAN 4.2): what the till does at start (and after a sign-in) with an
// order intent it finds on disk. Pure, so Vitest checks every case in Node.
import type { SavedOrderIntent } from './intentStore';

/**
 * An unsent intent older than this is dropped instead of replayed. An order lives 5 minutes;
 * after that the customer has long gone, and a replay whose first POST never arrived would
 * create a fresh order nobody is waiting for.
 */
export const REPLAY_MAX_AGE_MS = 5 * 60 * 1000;

export type ResumeDecision =
  /** Nothing to do: no intent, someone else's, or too old. */
  | { kind: 'none' }
  /** The 201 had arrived: show that order's QR screen again (it fetches the order). */
  | { kind: 'showOrder'; orderId: string }
  /** Killed while the POST was out: send the same key and body again. */
  | { kind: 'replay'; saved: SavedOrderIntent }
  /** An unsent intent too old to matter: forget it. */
  | { kind: 'drop' };

/**
 * Only the owner resumes: another cashier would send the owner's key with their own token.
 * A stranger's intent stays on disk for its owner (it is replaced on that cashier's next
 * "Ring up"). `nowMs` is server time.
 */
export function resumeDecision(
  saved: SavedOrderIntent | null,
  username: string,
  nowMs: number,
): ResumeDecision {
  if (saved === null || saved.owner !== username) return { kind: 'none' };
  if (saved.orderId !== undefined) return { kind: 'showOrder', orderId: saved.orderId };
  const age = nowMs - Date.parse(saved.createdAt);
  return age > REPLAY_MAX_AGE_MS ? { kind: 'drop' } : { kind: 'replay', saved };
}
