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
  /**
   * The account's currency from the same trading-account read (advisory: null when that read was refused). A view whose
   * own DTO names a currency prefers it; one whose DTO does not (decisions, dependencies, authority Σ) labels money with
   * this one — never with a guess.
   */
  readonly currency = signal<string | null>(null);
}

/** A context for specs / hosts with a fixed account. */
export function piAccountContext(
  accountId: number | null,
  name: string | null = null,
  currency: string | null = null,
): PiAccountContext {
  const c = new PiAccountContext();
  c.accountId.set(accountId);
  c.accountName.set(name);
  c.currency.set(currency);
  return c;
}
