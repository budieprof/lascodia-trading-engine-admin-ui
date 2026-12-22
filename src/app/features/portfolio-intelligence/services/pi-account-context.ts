import { Injectable, signal } from '@angular/core';

/**
 * The account an account view is about, set by `PiAccountShellComponent` from its route (a positive integer, else
 * null = the not-found state without an engine call). Every account child reads it, so the views never parse the URL
 * themselves; a spec provides one with the id it wants.
 */
@Injectable()
export class PiAccountContext {
  readonly accountId = signal<number | null>(null);
  /** The account's display name when the trading-account read answered (advisory). */
  readonly accountName = signal<string | null>(null);
}

/** A context for specs / hosts with a fixed account. */
export function piAccountContext(
  accountId: number | null,
  name: string | null = null,
): PiAccountContext {
  const c = new PiAccountContext();
  c.accountId.set(accountId);
  c.accountName.set(name);
  return c;
}
