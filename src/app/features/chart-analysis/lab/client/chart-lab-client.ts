import {
  DestroyRef,
  Injectable,
  computed,
  inject,
  signal,
  type WritableSignal,
} from '@angular/core';
import { map, type Observable, type Subscription } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import type {
  FreshnessReport,
  ResearchMandate,
  ResearchQuestionSummary,
} from '@features/research-studio/intelligence/types/ri.types';
import type { ResearchDesignSummary } from '@features/research-studio/intelligence/types/ri-design.types';
import {
  attributionOf,
  investigationOf,
  investigationSummaryOf,
} from '@features/research-studio/laboratory/model/lab-wire';
import type { LabTickle } from '@features/research-studio/laboratory/model/lab.logic';
import {
  LabApiService,
  labQuery,
} from '@features/research-studio/laboratory/services/lab-api.service';
import { LabActivityService } from '@features/research-studio/laboratory/services/lab-context.service';
import type {
  LabAttribution,
  LabAttributionWire,
  LabInvestigation,
  LabInvestigationSummary,
  LabInvestigationSummaryWire,
  LabInvestigationWire,
  LabTrial,
} from '@features/research-studio/laboratory/types/lab.types';

import {
  capabilityOf,
  envelopeFailure,
  thrownFailure,
  type ChartLabAction,
  type ClientCapability,
  type Failure,
  type LabProbe,
} from './chart-lab-client.logic';

/**
 * An investigation row / record with U42's `closestPriorState: "Withheld"` kept (the shared mapping knows only
 * None | Fresh | Duplicate): a withheld prior reads "Withheld (hidden from you)" and is never linked.
 */
export type ChartLabInvestigationRow = LabInvestigationSummary & { priorWithheld: boolean };
export type ChartLabInvestigation = LabInvestigation & { priorWithheld: boolean };

const withheld = (w: { closestPriorState?: string | null }) =>
  (w.closestPriorState ?? '').toLowerCase() === 'withheld';

/** A read as the tab shows it. `empty` only after a successful empty read; a failed refresh keeps the rows. */
export interface ReadState<T> {
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'failed';
  data: T | null;
  failure: Failure | null;
}

const IDLE = { status: 'idle', data: null, failure: null } as const;
export function idle<T>(): ReadState<T> {
  return IDLE as ReadState<T>;
}

const SILENT = { silent: true } as const;
const LAB = '/alpha-lab';
const RI = '/research-intelligence';

/** Design records read per page (E10: filtered in the browser until the engine filters by `questionId`). */
export const DESIGN_PAGE = 100;

/**
 * The laboratory client of the chart's Laboratory tab (P2-B), provided by `ChartLabActionsComponent`. Capability states
 * (permission, then one probe), the reads the tab shows, and the `alphaLabActivity` tickle: a push re-reads only the
 * record it names, redeliveries are dropped by `dedupeKey` (`LabActivityService`), and the 15 s poll runs only while the
 * hub is down. Nothing starts until `activate()` (the person opened the tab) — a closed panel reads nothing.
 */
@Injectable()
export class ChartLabClient {
  private readonly api = inject(ApiService);
  private readonly lab = inject(LabApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(LabActivityService);
  private readonly subs: Subscription[] = [];

  readonly active = signal(false);
  readonly probe = signal<LabProbe>({ kind: 'loading' });

  readonly questions = signal<ReadState<ResearchQuestionSummary[]>>(idle());
  readonly mandates = signal<ReadState<ResearchMandate[]>>(idle());
  readonly designs = signal<ReadState<ResearchDesignSummary[]>>(idle());
  /** Total design records the engine counted for the request (for "Show more"). */
  readonly designsTotal = signal<number | null>(null);
  readonly investigations = signal<ReadState<ChartLabInvestigationRow[]>>(idle());
  readonly investigation = signal<ReadState<ChartLabInvestigation>>(idle());
  readonly trials = signal<ReadState<PagedData<LabTrial>>>(idle());
  readonly freshness = signal<ReadState<FreshnessReport>>(idle());

  /** Which question / investigation the list and detail follow (set by the component). */
  private questionId: number | null = null;
  private investigationId: number | null = null;
  private designPage = 1;
  private freshnessQuery: string | null = null;
  /** An attribution.completed push the tab is waiting for (the outcome-unknown re-read). */
  readonly attributionPushes = signal<number[]>([]);

  constructor() {
    this.subs.push(
      this.activity.changes('investigations').subscribe((t) => this.onTickle(t)),
      this.activity.changes('settings').subscribe((t) => {
        if (t.cause === 'push' && this.active()) this.runProbe();
      }),
    );
    inject(DestroyRef).onDestroy(() => {
      for (const s of this.subs.splice(0)) s.unsubscribe();
    });
  }

  has(key: string): boolean {
    return this.auth.hasPermission(key);
  }

  capability(action: ChartLabAction): ClientCapability {
    return capabilityOf(action, (k) => this.has(k), this.probe());
  }

  readonly explainCapability = computed(() => this.capability('explain'));
  readonly openCapability = computed(() => this.capability('open'));
  readonly listCapability = computed(() => this.capability('list'));
  readonly freshnessCapability = computed(() => this.capability('freshness'));

  /** The person opened the Laboratory tab: probe once, then read what the tab shows. */
  activate(): void {
    if (this.active()) return;
    this.active.set(true);
    if (this.has('lab.read')) this.runProbe();
    else this.probe.set({ kind: 'ready' });
    if (this.has('intel.read')) {
      this.loadQuestions('');
      this.loadMandates();
    }
  }

  runProbe(): void {
    this.api
      .get<ResponseData<unknown>>(
        `${LAB}/investigations${labQuery({ itemCountPerPage: 1 })}`,
        SILENT,
      )
      .subscribe({
        next: (r) => {
          if (r && r.status !== false) return this.probe.set({ kind: 'ready' });
          const f = envelopeFailure(r, 'The laboratory refused to answer.');
          this.probe.set(
            f.kind === 'switched-off'
              ? { kind: 'switched-off', reason: f.text }
              : { kind: 'error', message: 'text' in f ? f.text : 'not on this engine' },
          );
        },
        error: (e) => {
          const f = thrownFailure(e, 'The laboratory could not be read.');
          if (f.kind === 'not-on-engine') this.probe.set({ kind: 'not-on-engine' });
          else if (f.kind === 'switched-off')
            this.probe.set({ kind: 'switched-off', reason: f.text });
          else this.probe.set({ kind: 'error', message: f.text });
        },
      });
  }

  // ── RI reads ──

  loadQuestions(search: string): void {
    this.read(
      this.questions,
      this.api.get<ResponseData<PagedData<ResearchQuestionSummary>>>(
        `${RI}/questions/list${labQuery({ search: search.trim(), currentPage: 1, itemCountPerPage: 50 })}`,
        SILENT,
      ),
      (p) => p.data ?? [],
      'The questions could not be read.',
    );
  }

  /** Active mandates only (the chart never issues, edits, pauses or revokes one). */
  loadMandates(): void {
    this.read(
      this.mandates,
      this.api.get<ResponseData<PagedData<ResearchMandate>>>(
        `${RI}/mandates/list${labQuery({ status: 'Active', currentPage: 1, itemCountPerPage: 50 })}`,
        SILENT,
      ),
      (p) => p.data ?? [],
      'The mandates could not be read.',
    );
  }

  /**
   * Frozen design records. `questionId` is sent for engine gap E10 (an older engine ignores it); the component filters
   * the rows by question in the browser either way. `more` appends the next page.
   */
  loadDesigns(questionId: number, more = false): void {
    this.designPage = more ? this.designPage + 1 : 1;
    const prev = more ? (this.designs().data ?? []) : [];
    this.read(
      this.designs,
      this.api.get<ResponseData<PagedData<ResearchDesignSummary>>>(
        `${RI}/designs/list${labQuery({ status: 'Frozen', questionId, currentPage: this.designPage, itemCountPerPage: DESIGN_PAGE })}`,
        SILENT,
      ),
      (p) => {
        this.designsTotal.set(p.pager?.totalItemCount ?? null);
        return [...prev, ...(p.data ?? [])];
      },
      'The design records could not be read.',
    );
  }

  /** `GET freshness` for the selection's window (the engine's counts, never a client sum). */
  loadFreshness(
    q: { symbol: string; timeframe: string; fromMs: number; toMs: number } | null,
  ): void {
    if (!q || !this.has('intel.read')) {
      this.freshnessQuery = null;
      this.freshness.set(idle());
      return;
    }
    const query = labQuery({
      symbol: q.symbol,
      timeframe: q.timeframe,
      from: new Date(q.fromMs).toISOString(),
      to: new Date(q.toMs).toISOString(),
    });
    this.freshnessQuery = query;
    this.read(
      this.freshness,
      this.api.get<ResponseData<FreshnessReport>>(`${RI}/freshness${query}`, SILENT),
      (r) => r,
      'The trial counts could not be read.',
      () => false,
      () => this.freshnessQuery === query,
    );
  }

  // ── laboratory reads ──

  followQuestion(questionId: number | null): void {
    this.questionId = questionId;
    if (questionId === null || !this.has('lab.read')) {
      this.investigations.set(idle());
      return;
    }
    this.loadInvestigations();
  }

  loadInvestigations(): void {
    const qid = this.questionId;
    if (qid === null) return;
    this.read(
      this.investigations,
      this.api.get<ResponseData<PagedData<LabInvestigationSummaryWire>>>(
        `${LAB}/investigations${labQuery({ questionId: qid, sortBy: 'createdAtUtc', sortDirection: 'desc', currentPage: 1, itemCountPerPage: 25 })}`,
        SILENT,
      ),
      (p) =>
        (p.data ?? []).map((w) => ({ ...investigationSummaryOf(w), priorWithheld: withheld(w) })),
      'The investigations could not be read.',
      undefined,
      () => this.questionId === qid,
    );
  }

  followInvestigation(id: number | null): void {
    this.investigationId = id;
    if (id === null || !this.has('lab.read')) {
      this.investigation.set(idle());
      this.trials.set(idle());
      return;
    }
    this.loadInvestigation(id, true);
  }

  loadInvestigation(id: number, withTrials: boolean): void {
    this.read(
      this.investigation,
      this.getInvestigation(id),
      (d) => d,
      'The investigation could not be read.',
      () => false,
      () => this.investigationId === id,
    );
    if (withTrials)
      this.read(
        this.trials,
        this.lab.trials(id, 1, 20),
        (d) => d,
        'The trials could not be read.',
        (d) => !d.data?.length,
        () => this.investigationId === id,
      );
  }

  /** `GET investigations/{id}` once, for the re-read after an attribution of unknown outcome. */
  readInvestigationOnce(id: number): Observable<ResponseData<ChartLabInvestigation>> {
    return this.getInvestigation(id);
  }

  /** `GET alpha-lab/investigations/{id}` (U42: a sealed question or a private study answers `-14`). */
  getInvestigation(id: number): Observable<ResponseData<ChartLabInvestigation>> {
    return this.api
      .get<ResponseData<LabInvestigationWire>>(`${LAB}/investigations/${id}`, SILENT)
      .pipe(
        map((r) => ({
          ...r,
          data:
            r && r.status !== false && r.data
              ? { ...investigationOf(r.data), priorWithheld: withheld(r.data) }
              : null,
        })),
      );
  }

  /**
   * Engine gap E11: `GET alpha-lab/attributions?investigationId=&subjectKind=&subjectId=`. A plain 404 = this engine has
   * no list route (the caller falls back to `investigation.attributionIds`).
   */
  attributionsFor(q: {
    investigationId: number | null;
    subjectKind: string;
    subjectId: number;
  }): Observable<ResponseData<PagedData<LabAttributionWire>>> {
    return this.api.get<ResponseData<PagedData<LabAttributionWire>>>(
      `${LAB}/attributions${labQuery({ investigationId: q.investigationId, subjectKind: q.subjectKind, subjectId: q.subjectId, currentPage: 1, itemCountPerPage: 20 })}`,
      SILENT,
    );
  }

  attribution(id: number): Observable<ResponseData<LabAttribution>> {
    return this.lab.attribution(id);
  }

  mapAttribution(w: LabAttributionWire): LabAttribution {
    return attributionOf(w);
  }

  cancel(
    id: number,
    reason: string,
    expectedVersion: number | null,
  ): Observable<ResponseData<unknown>> {
    return this.lab.cancel(id, reason.trim(), expectedVersion);
  }

  // ── the tickle ──

  /**
   * A push re-reads ONLY the record it names: an investigation of the list or the one open (by id), a new one opened for
   * this question (read once, kept when it is this question's). An attribution push is handed to the tab (it may be the
   * answer of an outcome-unknown attribution). A poll (hub down) or a reconnect re-reads what the tab shows.
   */
  onTickle(t: LabTickle): void {
    if (!this.active()) return;
    if (t.cause !== 'push') {
      this.loadInvestigations();
      if (this.investigationId !== null) this.loadInvestigation(this.investigationId, true);
      return;
    }
    const id = t.subjectId ?? null;
    if (t.subjectType === 'lab-attribution') {
      if (id !== null) this.attributionPushes.update((a) => [...a, id]);
      if (this.investigationId !== null && t.kind === 'lab.attribution.completed') {
        const inv = this.investigation().data;
        if (inv && (inv.attributionIds.includes(id ?? -1) || inv.status === 'Running'))
          this.loadInvestigation(this.investigationId, true);
      }
      return;
    }
    if (t.subjectType !== 'lab-investigation' || id === null) return;
    if (id === this.investigationId) this.loadInvestigation(id, true);
    const rows = this.investigations().data;
    const listed = rows?.some((r) => r.investigationId === id) ?? false;
    if (listed || (this.questionId !== null && t.kind === 'lab.investigation.opened'))
      this.refreshRow(id);
  }

  /** Re-read one investigation and put it in the list (added when it is this question's and not listed yet). */
  private refreshRow(id: number): void {
    this.getInvestigation(id).subscribe({
      next: (r) => {
        const row = r?.status !== false ? r?.data : null;
        if (!row) return;
        const cur = this.investigations();
        const rows = cur.data ?? [];
        const at = rows.findIndex((x) => x.investigationId === id);
        if (at >= 0) {
          const next = [...rows];
          next[at] = row;
          this.investigations.set({ status: 'ready', data: next, failure: null });
        } else if (row.questionId === this.questionId) {
          this.investigations.set({ status: 'ready', data: [row, ...rows], failure: null });
        }
      },
      error: () => undefined,
    });
  }

  /** Every read: the envelope decides; a failed refresh keeps the rows and says so. */
  private read<W, T>(
    target: WritableSignal<ReadState<T>>,
    obs: Observable<ResponseData<W>>,
    pick: (w: W) => T,
    fallback: string,
    isEmpty: (d: T) => boolean = (d) => Array.isArray(d) && d.length === 0,
    current: () => boolean = () => true,
  ): void {
    const kept = target().data;
    target.set({ status: 'loading', data: kept, failure: null });
    obs.subscribe({
      next: (r) => {
        if (!current()) return;
        if (!r || r.status === false) {
          target.set({ status: 'failed', data: kept, failure: envelopeFailure(r, fallback) });
          return;
        }
        const d = r.data === null || r.data === undefined ? null : pick(r.data);
        if (d === null) target.set({ status: 'empty', data: null, failure: null });
        else target.set({ status: isEmpty(d) ? 'empty' : 'ready', data: d, failure: null });
      },
      error: (e) => {
        if (!current()) return;
        target.set({ status: 'failed', data: kept, failure: thrownFailure(e, fallback) });
      },
    });
  }
}
