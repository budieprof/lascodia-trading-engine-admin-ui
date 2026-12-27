import {
  catchError,
  defer,
  EMPTY,
  filter,
  finalize,
  map,
  of,
  share,
  Subject,
  switchMap,
  type Observable,
  type Subscription,
  take,
  takeUntil,
  tap,
  throwError,
  throwIfEmpty,
} from 'rxjs';
import type { SavedSource } from '../../scripts/script-attachment';
import type { ChartScriptRun } from './chart-analysis-page.component';

type Grant = { allowed: boolean };
type Fetch = () => Observable<SavedSource>;
/** Undefined revision identifies the original text before any change. */
type VerifiedText = { source: string; revision?: number };

/** One requested version. A consumer holds a subscription only for as
 * long as its own attachment is waiting. The last departure cancels HTTP. */
export class SavedScriptEntry {
  private readonly retired = new Subject<void>();
  private readonly settled = new Subject<void>();
  private answer?: SavedSource;
  readonly source: Observable<SavedSource>;
  reading = false;
  failed = false;

  // The ordinary notification can also serve panes when the main row
  // is paused. Neither target owns the HTTP read or a copy of its answer.
  notification?: Subscription;
  /** Which occurrence received this notification, including a failed lookup. */
  notifiedMain?: number;
  /** A same-text notification changes the request number but not the result revision. */
  revision?: number;
  private prior?: VerifiedText;
  recovery?: {
    readonly attachment: number;
    read: Subscription;
    confirm?: ChartScriptRun;
  };

  constructor(
    readonly id: number,
    readonly version: number,
    private readonly current: () => boolean,
    fetch: Fetch,
    prior?: VerifiedText,
  ) {
    this.revision = version;
    this.prior = prior;
    const shared = defer(() => {
      this.reading = true;
      return fetch();
    }).pipe(
      take(1),
      throwIfEmpty(() => new Error('The saved script could not be read.')),
      map((saved) => {
        if (saved?.id !== String(id) || !saved.source)
          throw new Error('The saved script could not be read.');
        return saved;
      }),
      takeUntil(this.retired),
      tap({
        next: (saved) => {
          if (!current()) return;
          if (this.prior?.source === saved.source) this.revision = this.prior.revision;
          this.prior = undefined;
          this.answer = saved;
        },
        error: () => {
          this.failed = true;
        },
      }),
      finalize(() => {
        this.reading = false;
        this.settled.next();
      }),
      share({ resetOnError: false, resetOnComplete: false }),
    );
    // Recheck on subscription as well as delivery. In particular a source
    // captured by Return must not replay private text into another grant.
    this.source = defer(() => (!current() ? EMPTY : this.answer ? of(this.answer) : shared)).pipe(
      filter(current),
      catchError((error) => (current() ? throwError(() => error) : EMPTY)),
    );
  }

  whenIdle(): Observable<void> {
    return defer(() => (this.reading ? this.settled.pipe(take(1)) : of(undefined)));
  }

  // A newer save can interrupt a read. Compare echoes against the
  // last confirmed text, never the superseded request number.
  get verifiedText(): VerifiedText | undefined {
    if (!this.current()) return;
    return this.answer ? { source: this.answer.source, revision: this.revision } : this.prior;
  }

  get latest(): SavedSource | undefined {
    return this.current() ? this.answer : undefined;
  }

  retire(): void {
    this.notification?.unsubscribe();
    this.recovery?.read.unsubscribe();
    this.answer = undefined;
    this.prior = undefined;
    this.retired.next();
    this.retired.complete();
  }
}

/** Page lifetime. Grant identity includes both the reader and uninterrupted
 * access. Replacing the entry invalidates all subscribers, including panes
 * that are currently outside the rendered layout. */
export class SavedScriptEntries {
  private readonly entries = new Map<number, SavedScriptEntry>();
  private version = 0;
  private grant?: Grant;

  constructor(private readonly access: () => Grant | undefined) {}

  sync(): void {
    const grant = this.access();
    if (this.grant !== grant || !grant?.allowed) {
      this.grant = grant;
      this.clear();
    }
  }

  get(id: number): SavedScriptEntry | undefined {
    this.sync();
    return this.entries.get(id);
  }

  request(id: number, fetch: Fetch, prior?: VerifiedText): SavedScriptEntry {
    this.sync();
    const grant = this.grant;
    const existing = this.entries.get(id);
    if (existing) return existing;
    const current = (): boolean =>
      !!grant?.allowed && grant === this.access() && this.entries.get(id) === entry;
    const entry = new SavedScriptEntry(id, ++this.version, current, fetch, prior);
    if (grant?.allowed) this.entries.set(id, entry);
    return entry;
  }

  /** A new attachment must not inherit a retired row's confirmation.
   * The service supplies a cold, reader-bound request. Subscribe only
   * once the existing HTTP read ends, and only for the same revision. */
  freshForAttachment(id: number, request: Observable<SavedSource>): Observable<SavedSource> {
    const prior = this.get(id);
    if (!prior) return this.request(id, () => request).source;
    const grant = this.grant;
    return prior.whenIdle().pipe(
      switchMap(() => {
        const current = this.get(id);
        if (!current || grant !== this.grant) return EMPTY;
        // Another new pane may have started this very revision first.
        if (current !== prior) return current.source;
        this.discard(id);
        return this.request(id, () => request).source;
      }),
    );
  }

  /** The retired calculation no longer consumes permission recovery.
   * A surviving notification or pane can still own the shared request. */
  suspendMain(canRead: () => boolean): void {
    this.sync();
    for (const [id, entry] of this.entries) {
      entry.recovery?.read.unsubscribe();
      if (!entry.reading && !entry.latest) this.discard(id);
    }
    if (this.entries.size && !canRead()) this.clear();
  }

  /** All consumers of the same event see its one failure, even when
   * the service answers synchronously. Only a later event opens a retry. */
  retryFailed(id: number): void {
    const entry = this.get(id);
    if (entry?.failed && !entry.reading) this.discard(id);
  }

  discard(id: number): void {
    const entry = this.entries.get(id);
    this.entries.delete(id);
    entry?.retire();
  }

  clear(except?: ReadonlySet<number>): void {
    for (const id of [...this.entries.keys()]) if (!except?.has(id)) this.discard(id);
  }

  get activeReads(): number {
    return [...this.entries.values()].filter((entry) => entry.reading).length;
  }
}
