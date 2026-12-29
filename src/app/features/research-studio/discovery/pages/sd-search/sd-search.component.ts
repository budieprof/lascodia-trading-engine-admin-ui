import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  duration,
  num,
  shortSha,
  utcStamp,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  REJECTED_OUTCOMES,
  attemptState,
  campaignActions,
  isRejected,
  methodLabel,
  parseObject,
  remaining,
  spaceDocument,
  spaceProblems,
  type Remaining,
} from '../../model/sd-logic';
import { SdActivityService } from '../../services/sd-activity.service';
import { SdApiService } from '../../services/sd-api.service';
import { SdCampaignContext } from '../../services/sd-campaign-context';
import { SdContextService } from '../../services/sd-context.service';
import {
  ATTEMPT_OUTCOMES,
  SEARCH_METHODS,
  type CampaignView,
  type DiscoveryAttemptDto,
} from '../../types/sd.types';

type Lifecycle = 'pause' | 'resume' | 'cancel';

/**
 * Search (vision §3.3 "Watch the search"): distinct families, attempted variants, rejections, compute, time remaining and
 * the next test; Pause / Resume / Cancel / Replay / Fork through `rk-confirm-action` (sd.campaign); every attempt —
 * rejected, refused or failed to compile — is listed and searchable (`GET campaigns/{id}/attempts`).
 */
@Component({
  selector: 'app-sd-search',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkChipComponent,
    RkConfirmActionComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  template: `
    @if (c.view(); as v) {
      @let r = remOf(v);
      <div class="pair">
        <rk-section title="Progress" testId="sd-search-progress">
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Search progress">
            <table class="rk-table">
              <caption class="sr-only"> Search progress </caption>
              <tbody>
                <tr>
                  <th scope="row">Distinct families</th>
                  <td class="num" data-testid="sd-s-families">{{ v.progress.families }}</td>
                  <td class="cell-sub">of {{ v.space.space.caps.maxFamilies }} allowed</td>
                </tr>
                <tr>
                  <th scope="row">Attempted variants</th>
                  <td class="num" data-testid="sd-s-attempts">{{ v.progress.attempts }}</td>
                  <td class="cell-sub">
                    of {{ r.attemptsCap }} allowed · {{ v.progress.evaluated }} evaluated
                  </td>
                </tr>
                <tr>
                  <th scope="row">Rejections</th>
                  <td class="num" data-testid="sd-s-rejected">{{ v.progress.rejected }}</td>
                  <td class="cell-sub">{{ rejectedShare() }} of attempts · each a counted trial</td>
                </tr>
                <tr>
                  <th scope="row">Compute</th>
                  <td class="num">{{ dur(v.progress.computeSeconds) }}</td>
                  <td class="cell-sub">of {{ dur(r.computeCapSeconds) }} campaign cap</td>
                </tr>
                <tr>
                  <th scope="row">Time remaining</th>
                  <td class="num" data-testid="sd-s-time">{{ hours(r) }}</td>
                  <td class="cell-sub">
                    {{
                      r.hoursLeft === null
                        ? 'the start time was not sent'
                        : 'of the ' + r.hoursCap + ' h elapsed-time cap'
                    }}{{ r.binding ? ' · nearest limit: ' + r.binding : '' }}
                  </td>
                </tr>
                <tr>
                  <th scope="row">Generation</th>
                  <td class="num">{{ v.progress.generation ?? '—' }}</td>
                  <td class="cell-sub">checkpointed before each batch</td>
                </tr>
                <tr>
                  <th scope="row">Next test</th>
                  <td colspan="2" data-testid="sd-s-next">
                    {{ v.progress.nextTest ?? 'none scheduled' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </rk-section>

        <rk-section
          title="Control the search"
          hint="Stopping is always allowed. Resuming rechecks authority and budget; a cancelled campaign starts no new evaluation."
          testId="sd-search-actions"
        >
          <div class="toolbar">
            <rk-confirm-action
              label="Pause"
              title="Pause this campaign?"
              summary="No new evaluation starts after the pause commits; the one running finishes and is recorded."
              [changes]="['The campaign becomes Paused and the runner skips it.']"
              [unchanged]="[
                'Attempts, families and the checkpoint stay as they are.',
                'The mandate keeps its unspent budget.',
              ]"
              undo="Resume it (authority and budget are rechecked)."
              [disabled]="!acts().pause.allowed"
              [busy]="busy() === 'pause'"
              busyLabel="Pausing…"
              testId="sd-act-pause"
              (confirmed)="lifecycle('pause')"
            />
            <rk-confirm-action
              label="Resume"
              title="Resume this campaign?"
              summary="The engine rechecks the mandate's authority and budget first; if either fails, it stays paused with the reason."
              [changes]="[
                'The runner continues from the last checkpoint; new attempts are charged to the mandate.',
              ]"
              [unchanged]="['Earlier attempts are not re-run.']"
              undo="Pause it again."
              [disabled]="!acts().resume.allowed"
              [busy]="busy() === 'resume'"
              busyLabel="Resuming…"
              testId="sd-act-resume"
              (confirmed)="lifecycle('resume')"
            />
            <rk-confirm-action
              label="Cancel"
              title="Cancel this campaign?"
              summary="No new evaluation starts after the cancel commits. The campaign cannot be restarted — fork it to continue the question."
              [changes]="['The campaign becomes Cancelled.']"
              [unchanged]="[
                'Every attempt stays counted in the family trial count.',
                'No strategy or account changes.',
              ]"
              undo="Cannot be undone. A fork starts a new linked campaign."
              word="CANCEL"
              variant="destructive"
              [disabled]="!acts().cancel.allowed"
              [busy]="busy() === 'cancel'"
              busyLabel="Cancelling…"
              testId="sd-act-cancel"
              (confirmed)="lifecycle('cancel')"
            />
            <rk-confirm-action
              label="Replay"
              title="Replay this campaign?"
              summary="A new campaign linked to this one re-runs its saved seeds and frozen inputs, to check that the same attempts, families and winner come out."
              [changes]="[
                'A new linked campaign is commissioned and charged to the mandate again; its trials count with this one’s.',
                'A replay never confirms or hands off.',
              ]"
              [unchanged]="['This campaign, its attempts and its result are not changed.']"
              undo="Cancel the replay campaign; asking again answers with the same replay."
              [disabled]="!acts().replay.allowed"
              [busy]="busy() === 'replay'"
              busyLabel="Commissioning…"
              testId="sd-act-replay"
              (confirmed)="replay()"
            />
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="!acts().fork.allowed"
              data-testid="sd-act-fork-open"
              (click)="openFork()"
            >
              Fork…
            </button>
          </div>
          <ul class="list" style="margin-top: 8px" data-testid="sd-act-why">
            @for (w of whyNot(); track w) {
              <li class="small muted">{{ w }}</li>
            }
          </ul>
          @if (forkJson() !== null) {
            <label class="form" style="margin-top: 8px">
              <span class="small"
                >Design space for the fork (sd-space/1 — the fork's trial count includes this
                campaign's)</span
              >
              <textarea
                class="input"
                [ngModel]="forkJson()"
                (ngModelChange)="forkJson.set($event)"
                data-testid="sd-fork-space"
              ></textarea>
            </label>
            @if (forkProblem(); as p) {
              <p class="problems">{{ p }}</p>
            }
            <div class="toolbar" style="margin-top: 6px">
              <rk-confirm-action
                label="Fork"
                title="Fork this campaign?"
                summary="A new campaign linked to this one is commissioned over the edited design space."
                [changes]="[
                  'A new campaign starts inside the same mandate; it inherits this campaign’s trial history for counting.',
                ]"
                [unchanged]="['This campaign is not changed or stopped.']"
                undo="Cancel the fork."
                variant="primary"
                [disabled]="!!forkProblem()"
                [busy]="busy() === 'fork'"
                busyLabel="Forking…"
                testId="sd-act-fork"
                (confirmed)="fork()"
              />
              <button type="button" class="btn btn-sm" (click)="forkJson.set(null)">Close</button>
            </div>
          }
          @if (notice(); as m) {
            <p
              class="notice"
              [class]="'notice notice--' + m.tone"
              role="status"
              data-testid="sd-act-notice"
            >
              <span
                >{{ m.text }}
                @if (m.link) {
                  <a [routerLink]="m.link">Open it</a>
                }
              </span>
            </p>
          }
        </rk-section>
      </div>

      <rk-section
        title="Attempts by outcome"
        [hint]="
          'Over the ' +
          rows().length +
          ' attempts on this page — rejections are information, not errors.'
        "
        testId="sd-search-outcomes"
      >
        <div class="chips">
          @for (o of outcomeCounts(); track o.outcome) {
            <button type="button" class="link-btn" (click)="filterOutcome(o.outcome)">
              <rk-chip
                [state]="aState(o.outcome)"
                [label]="aState(o.outcome).label + ' · ' + o.count"
                size="sm"
              />
            </button>
          } @empty {
            <span class="muted small">Nothing attempted yet.</span>
          }
        </div>
      </rk-section>

      <rk-section
        title="Every attempt"
        [count]="attempts().data?.pager?.totalItemCount ?? null"
        countNoun="attempts"
        [flush]="rows().length > 0"
        testId="sd-search-attempts"
      >
        <div rkToolbar class="toolbar">
          <label class="small"
            >Outcome
            <select class="input" [(ngModel)]="outcome" data-testid="sd-a-outcome">
              <option value="">Any</option>
              <option value="rejected">Every rejection</option>
              @for (o of outcomes; track o) {
                <option [value]="o">{{ aState(o).label }}</option>
              }
            </select>
          </label>
          <label class="small"
            >Method
            <select class="input" [(ngModel)]="method" data-testid="sd-a-method">
              <option value="">Any</option>
              @for (m of methods; track m) {
                <option [value]="m">{{ mLabel(m) }}</option>
              }
            </select>
          </label>
          <label class="small"
            >Family
            <input
              class="input"
              style="width: 80px"
              inputmode="numeric"
              [(ngModel)]="family"
              data-testid="sd-a-family"
          /></label>
          <label class="small"
            >Search
            <input
              class="input"
              style="width: 180px"
              placeholder="code, detail, key…"
              [(ngModel)]="search"
              (keydown.enter)="apply()"
              data-testid="sd-a-search"
          /></label>
          <button type="button" class="btn btn-sm" (click)="apply()" data-testid="sd-a-apply">
            Apply
          </button>
        </div>
        @if (attempts().status === 'loading' && !rows().length) {
          <rk-skeleton shape="table" [count]="8" label="Loading attempts…" />
        } @else if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Attempts table">
            <table class="rk-table" data-testid="sd-attempt-table">
              <caption class="sr-only"> Attempts </caption>
              <thead>
                <tr>
                  <th scope="col">Attempt</th>
                  <th scope="col">Method</th>
                  <th scope="col" class="num">Gen.</th>
                  <th scope="col">Family</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Why</th>
                  <th scope="col">Development metrics (dev folds only)</th>
                  <th scope="col" class="num">Compute (s)</th>
                  <th scope="col">Recorded (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (a of rows(); track a.id) {
                  <tr [attr.data-testid]="'sd-attempt-' + a.id">
                    <th scope="row">
                      #{{ a.id }}
                      @if (a.designId) {
                        <div class="cell-sub">
                          <a [routerLink]="['/research-studio/builder', a.designId]"
                            >design #{{ a.designId }}</a
                          >
                        </div>
                      } @else {
                        <div class="cell-sub">no design (refused before emission)</div>
                      }
                      @if (a.parentAttemptIds.length) {
                        <div class="cell-sub">from #{{ a.parentAttemptIds.join(', #') }}</div>
                      }
                    </th>
                    <td>{{ mLabel(a.method) }}</td>
                    <td class="num">{{ a.generation }}</td>
                    <td>
                      @if (a.familyId) {
                        <a
                          [routerLink]="['/research-studio/campaigns', c.id(), 'families']"
                          [queryParams]="{ family: a.familyId }"
                          >#{{ a.familyId }}</a
                        >
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td><rk-chip [state]="aState(a.outcome)" size="sm" /></td>
                    <td class="wrap">
                      @if (a.rejectionCode) {
                        <code>{{ a.rejectionCode }}</code>
                      }
                      {{ a.rejectionDetail ?? (a.rejectionCode ? '' : '—') }}
                    </td>
                    <td class="wrap small">{{ metricText(a) }}</td>
                    <td class="num">{{ n(a.computeSeconds, 1) }}</td>
                    <td>
                      {{ stamp(a.recordedAtUtc) }}
                      <div class="cell-sub" [title]="a.exactKey">key {{ sha(a.exactKey) }}</div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (pages() > 1) {
            <nav class="pager" aria-label="Attempt pages" style="padding: 0 14px 10px">
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() <= 1"
                (click)="go(page() - 1)"
              >
                Previous
              </button>
              <span>Page {{ page() }} of {{ pages() }}</span>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() >= pages()"
                (click)="go(page() + 1)"
              >
                Next
              </button>
            </nav>
          }
        } @else {
          <rk-state
            [panel]="attempts()"
            emptyText="No attempt matches. The runner records every attempt here, including refused and failed ones."
            (retry)="load()"
          />
        }
      </rk-section>
    }
  `,
})
export class SdSearchTabComponent implements OnInit {
  readonly c = inject(SdCampaignContext);
  private readonly ctx = inject(SdContextService);
  private readonly api = inject(SdApiService);
  private readonly router = inject(Router);
  private readonly activity = inject(SdActivityService);
  private readonly destroyRef = inject(DestroyRef);

  readonly outcomes = ATTEMPT_OUTCOMES;
  readonly methods = SEARCH_METHODS;
  outcome = '';
  method = '';
  family = '';
  search = '';
  readonly page = signal(1);
  readonly attempts = signal<PanelState<PagedData<DiscoveryAttemptDto>>>(LOADING);
  readonly rows = computed(() => this.attempts().data?.data ?? []);
  readonly pages = computed(() => {
    const p = this.attempts().data?.pager;
    return p && p.itemCountPerPage > 0
      ? Math.max(1, Math.ceil(p.totalItemCount / p.itemCountPerPage))
      : 1;
  });

  readonly busy = signal<Lifecycle | 'replay' | 'fork' | null>(null);
  readonly notice = signal<{
    tone: 'ok' | 'warn' | 'bad' | 'info';
    text: string;
    link?: (string | number)[];
  } | null>(null);
  readonly forkJson = signal<string | null>(null);

  readonly acts = computed(() => {
    const v = this.c.view();
    return v
      ? campaignActions(v, this.ctx.canCampaign(), this.ctx.settings())
      : campaignActions(
          { status: '', progress: { attempts: 0 } } as unknown as CampaignView,
          false,
          null,
        );
  });
  readonly whyNot = computed(() => {
    const a = this.acts();
    const all = [a.pause, a.resume, a.cancel, a.replay, a.fork]
      .filter((x) => !x.allowed && x.why)
      .map((x) => x.why!);
    return [...new Set(all)];
  });
  readonly rejectedShare = computed(() => {
    const p = this.c.view()?.progress;
    return p && p.attempts > 0 ? `${num((p.rejected / p.attempts) * 100, 0)} %` : '—';
  });
  readonly outcomeCounts = computed(() => {
    const m = new Map<string, number>();
    for (const a of this.rows()) m.set(a.outcome, (m.get(a.outcome) ?? 0) + 1);
    return [...m.entries()]
      .map(([outcome, count]) => ({ outcome, count }))
      .sort((x, y) => y.count - x.count);
  });
  readonly forkProblem = computed(() => {
    const t = this.forkJson();
    if (t === null) return null;
    const v = parseObject(t);
    if (!v) return 'The design space is not valid JSON.';
    return spaceProblems(v)[0] ?? null;
  });

  /** One request key per intent: a repeated confirm answers with the same replay; a new one only after a created replay. */
  private replayKey = newRequestKey();

  ngOnInit(): void {
    const q = this.router.parseUrl(this.router.url).queryParams;
    if (typeof q['outcome'] === 'string') this.outcome = q['outcome'];
    if (typeof q['search'] === 'string') this.search = q['search'];
    if (typeof q['family'] === 'string' && /^[1-9]\d*$/.test(q['family']))
      this.family = q['family'];
    this.load();
    const sub = this.activity.changes('search').subscribe(() => this.load());
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }
  go(p: number): void {
    this.page.set(p);
    this.load();
  }
  filterOutcome(o: string): void {
    this.outcome = o;
    this.apply();
  }

  load(): void {
    const id = this.c.id();
    if (!id) return;
    this.attempts.update((s) => (s.data ? s : LOADING));
    const fam = /^[1-9]\d*$/.test(this.family.trim()) ? Number(this.family.trim()) : null;
    // "Every rejection" is the server's `outcome=rejected` group (the same seven outcomes as REJECTED_OUTCOMES).
    this.api
      .attempts(id, {
        outcome: this.outcome,
        method: this.method,
        familyId: fam,
        search: this.search.trim(),
        currentPage: this.page(),
        itemCountPerPage: 50,
      })
      .subscribe({
        next: (r) =>
          this.attempts.set(
            envelopeState(r, 'The engine refused the attempts.', (d) => !d.data?.length),
          ),
        error: (e) => this.attempts.set(failureState(e, 'The attempts could not be read.')),
      });
  }

  lifecycle(action: Lifecycle): void {
    if (this.busy()) return;
    this.busy.set(action);
    this.notice.set(null);
    this.api.lifecycle(this.c.id(), action).subscribe({
      next: (r) => {
        this.busy.set(null);
        if (r.status && r.data !== false) {
          this.notice.set({
            tone: 'ok',
            text: action === 'pause' ? 'Paused.' : action === 'resume' ? 'Resumed.' : 'Cancelled.',
          });
          this.c.load();
        } else if (r.responseCode === '-202-approval')
          this.notice.set({ tone: 'info', text: 'Sent for approval.' });
        else if (r.responseCode === '-409') {
          this.notice.set({
            tone: 'warn',
            text: 'The campaign changed meanwhile; it was read again.',
          });
          this.c.load();
        } else
          this.notice.set({ tone: 'warn', text: r.message || 'The engine refused the change.' });
      },
      error: (e) => {
        this.busy.set(null);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The change could not be made.').message,
        });
      },
    });
  }

  replay(): void {
    if (this.busy()) return;
    this.busy.set('replay');
    this.notice.set(null);
    this.api.replay(this.c.id(), this.replayKey).subscribe({
      next: (r) => {
        this.busy.set(null);
        const id = r.data?.replayCampaignId ?? null;
        if (r.status && id) {
          if (r.data?.created) this.replayKey = newRequestKey();
          this.notice.set({
            tone: r.data?.created ? 'ok' : 'info',
            text: r.data?.message ?? `Replay campaign #${id}.`,
            link: ['/research-studio/campaigns', id],
          });
        } else
          this.notice.set({
            tone: 'warn',
            text: r.data?.message || r.message || 'The engine refused the replay.',
          });
      },
      error: (e) => {
        this.busy.set(null);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The replay could not be commissioned.').message,
        });
      },
    });
  }

  openFork(): void {
    const v = this.c.view();
    if (!v) return;
    this.notice.set(null);
    // The view carries the parsed record; a fork sends the sd-space/1 document (the parser's member names).
    this.forkJson.set(JSON.stringify(spaceDocument(v.space.space), null, 2));
  }

  fork(): void {
    const t = this.forkJson();
    const space = t === null ? null : parseObject(t);
    if (!space || this.forkProblem() || this.busy()) return;
    this.busy.set('fork');
    this.api.fork(this.c.id(), space).subscribe({
      next: (r) => {
        this.busy.set(null);
        if (r.status && r.data) {
          this.forkJson.set(null);
          this.notice.set({
            tone: 'ok',
            text: `Fork commissioned as campaign #${r.data}.`,
            link: ['/research-studio/campaigns', r.data],
          });
        } else this.notice.set({ tone: 'warn', text: r.message || 'The engine refused the fork.' });
      },
      error: (e) => {
        this.busy.set(null);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The fork could not be made.').message,
        });
      },
    });
  }

  remOf(v: CampaignView): Remaining {
    return remaining(v, Date.now());
  }
  hours(r: Remaining): string {
    return r.hoursLeft === null ? 'unknown' : `${num(r.hoursLeft, 1)} h`;
  }
  aState(o: string) {
    return attemptState(o);
  }
  mLabel(m: string): string {
    return methodLabel(m);
  }
  rejected(o: string): boolean {
    return isRejected(o);
  }
  metricText(a: DiscoveryAttemptDto): string {
    const m = a.developmentMetrics;
    if (!m) return isRejected(a.outcome) && !a.designId ? 'not evaluated' : 'not sent';
    const keys = Object.keys(m).slice(0, 4);
    return keys.length ? keys.map((k) => `${k} ${num(m[k], 2)}`).join(' · ') : 'none';
  }
  dur(s: number): string {
    return duration(s);
  }
  n(v: number, d: number): string {
    return num(v, d);
  }
  sha(s: string): string {
    return shortSha(s);
  }
  stamp(iso: string): string {
    return utcStamp(iso);
  }
}

function newRequestKey(): string {
  const c = globalThis.crypto as Crypto | undefined;
  return c?.randomUUID
    ? c.randomUUID()
    : `replay-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Re-exported for specs: the outcomes "Every rejection" stands for. */
export const SEARCH_REJECTIONS = REJECTED_OUTCOMES;
