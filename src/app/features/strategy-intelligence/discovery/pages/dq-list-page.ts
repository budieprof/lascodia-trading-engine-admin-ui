import { DestroyRef, Directive, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, type ParamMap } from '@angular/router';
import type { Observable } from 'rxjs';

import type { PagedData, ResponseData } from '@core/api/api.types';
import { utcStamp } from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { asOfIso, isPolicyChange } from '../model/discovery-logic';
import { cleanQuery, keyOf, pageOf, queryKey, type QueryValue } from '../model/discovery-view';
import {
  DiscoveryActivityService,
  type DiscoveryTickle,
} from '../services/discovery-activity.service';

/**
 * What every discovery list shares (docs/design/research-ui-kit.md §6 / §9):
 *  - filters + page + asOf live in the query string, read on open (and when the URL changes under the page — a tab
 *    click, Back) and written on Apply / a page change (defaults left out, so a bare tab URL stays bare);
 *  - the first paint is a skeleton; a new filter shows loading; a QUIET re-read (a realtime tickle, Refresh) keeps the
 *    rows and, when it fails, keeps them with a "could not refresh" bar (`stale`) instead of wiping them;
 *  - the read time is kept for the one as-of line; the total is the engine's pager total, never derived.
 */
@Directive()
export abstract class DqListPage<T> implements OnInit {
  protected readonly route = inject(ActivatedRoute);
  protected readonly router = inject(Router);
  protected readonly destroyRef = inject(DestroyRef);
  private readonly activity = inject(DiscoveryActivityService, { optional: true });

  /** The query params this list reads and writes (`page` included). */
  protected abstract readonly keys: readonly string[];
  abstract readonly size: number;
  /** Fallback words for a refused read ("the admissions"). */
  protected abstract readonly what: string;
  /** Sets the filter fields from the URL. */
  protected abstract fromParams(m: ParamMap): void;
  /** The filters as query params (without `page`). */
  protected abstract params(): Record<string, QueryValue>;
  /** A validation problem with the filter fields, or null. */
  protected abstract problemOf(): string | null;
  protected abstract fetch(): Observable<ResponseData<PagedData<T>>>;

  /** The `datetime-local` value of the As of field (read as UTC). */
  asOf = '';
  private urlKey = '';
  readonly state = signal<PanelState<PagedData<T>>>(LOADING);
  readonly stale = signal<string | null>(null);
  readonly readAt = signal<string | null>(null);
  readonly loading = signal(false);
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  /** The asOf the shown rows were read at (null = now). */
  readonly sentAsOf = signal<string | null>(null);
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.data ?? []) : [],
  );
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  /**
   * The engine's `totals` over every row the filters select (engine 52637aa35: admissions and outcomes), never the page;
   * null when the list carries none (an older engine, or a list without totals) — then no breakdown is shown at all.
   */
  readonly totals = computed<unknown>(() =>
    this.state().status === 'ready' || this.state().status === 'empty'
      ? ((this.state().data as { totals?: unknown } | null)?.totals ?? null)
      : null,
  );

  /** The current filters with one value changed and the page reset (a totals chip's link). */
  withFilter(key: string, value: QueryValue): Record<string, string | null> {
    return cleanQuery({ ...this.params(), [key]: value, page: null });
  }
  readonly stamp = utcStamp;
  readonly stampShort = (iso: string | null | undefined) => utcStamp(iso).replace(' UTC', '');

  /** The asOf carried on every link out of this view (null when reading now). */
  asOfParam(): string | null {
    return this.sentAsOf();
  }

  /** "Viewing as known at …" / "Read now (…)" — the one as-of line above the rows. */
  readonly asOfLine = computed(() => {
    const at = this.sentAsOf();
    if (at) return `Viewing as known at ${utcStamp(at)}`;
    const r = this.readAt();
    return r ? `As known now · read ${utcStamp(r)}` : 'As known now';
  });

  ngOnInit(): void {
    const qm = this.route.queryParamMap as Observable<ParamMap> | undefined;
    if (qm) {
      const sub = qm.subscribe((m) => this.fromUrl(m));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    } else this.fromUrl(this.route.snapshot.queryParamMap);
    if (this.activity) {
      const sub = this.activity.changes().subscribe((t) => {
        if (this.wantsTickle(t)) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  /** A policy change moves budgets only (the status view): a list did not change. */
  protected wantsTickle(t: DiscoveryTickle): boolean {
    return !isPolicyChange(t.kind);
  }

  private fromUrl(m: ParamMap): void {
    const key = queryKey(m, this.keys);
    if (key === this.urlKey) return;
    this.urlKey = key;
    this.fromParams(m);
    this.page.set(pageOf(m.get('page')));
    this.load();
  }

  apply(): void {
    this.page.set(1);
    this.commit();
  }

  go(p: number): void {
    this.page.set(Math.max(1, p));
    this.commit();
  }

  /** Back to reading now (drops `asOf`). */
  readNow(): void {
    this.asOf = '';
    this.page.set(1);
    this.commit();
  }

  private commit(): void {
    const problem = this.problemOf();
    this.problem.set(problem);
    if (problem) return;
    const q = cleanQuery({ ...this.params(), page: this.page() });
    this.urlKey = keyOf(q, this.keys);
    void this.router.navigate([], { queryParams: q, replaceUrl: true });
    this.load();
  }

  load(quiet = false): void {
    const problem = this.problemOf();
    this.problem.set(problem);
    if (problem) return;
    const keep = quiet && this.state().status === 'ready';
    this.loading.set(true);
    if (!keep) this.state.set(LOADING);
    const at = asOfIso(this.asOf);
    this.fetch().subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = envelopeState(
          r,
          `The engine refused ${this.what}.`,
          (d: PagedData<T>) => !d?.data?.length,
        );
        if (keep && next.status !== 'ready' && next.status !== 'empty') {
          this.stale.set(next.message ?? 'The engine did not answer.');
          return;
        }
        this.stale.set(null);
        this.sentAsOf.set(at);
        this.state.set(next);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        this.loading.set(false);
        const next = failureState<PagedData<T>>(e, `Could not load ${this.what}.`);
        if (keep) {
          this.stale.set(next.message ?? `Could not load ${this.what}.`);
          return;
        }
        this.sentAsOf.set(at);
        this.state.set(next);
      },
    });
  }
}
