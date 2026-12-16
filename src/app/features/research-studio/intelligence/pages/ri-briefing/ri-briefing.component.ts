import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import type { PagedData, ResponseData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { RiPendingComponent } from '../../components/ri-pending/ri-pending.component';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import { briefingHeadline, humanize, pageCount, stageEntries } from '../../model/ri-briefing';
import { isRouteMissing, parseReference } from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService } from '../../services/ri-api.service';
import type { ResearchBriefing, ResearchLoopStatus } from '../../types/ri.types';

const PAGE = 20;

/**
 * Briefing (FR-16; plan §10, vision §9): a RECORD of what the research system did and concluded — daily in the
 * organisation's time zone, or on demand. Nothing waits for it: acknowledging is optional and changes nothing in the
 * research flow. Items link to what they talk about; the narrative is written by the Briefing agent and shown as
 * untrusted text. Beside it, the research loop at a glance (`investigations/status`).
 */
@Component({
  selector: 'app-ri-briefing',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    RiPendingComponent,
    RiTranscriptComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Briefing</h2>
      <div class="row">
        <button
          type="button"
          class="btn"
          [disabled]="requesting()"
          data-testid="ri-briefing-request"
          (click)="requestNow()"
        >
          {{ requesting() ? 'Requesting…' : 'Brief me now' }}
        </button>
        <app-refresh-button [refreshing]="loading()" (refresh)="loadAll()" />
      </div>
    </div>
    <p class="muted small">
      A record of what the research system did and concluded. It is never awaited: reading or
      acknowledging it is optional.
    </p>

    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-briefing-notice"
      >
        <span>{{ n.text }}</span>
        <button
          type="button"
          class="btn btn-sm"
          (click)="notice.set(null)"
          aria-label="Dismiss message"
        >
          ×
        </button>
      </p>
    }

    @if (pending()) {
      <app-ri-pending
        detail="the engine does not publish briefings yet."
        waitsOn="feat/ri-b1 (agents, briefings, programmes)"
      />
    } @else {
      <app-rs-panel-state
        [state]="state()"
        emptyText="No briefing yet — the first daily briefing is built after research has run for a day (or ask for one now)."
        (retry)="loadLatest()"
      />

      @if (shown(); as b) {
        <section
          class="panel"
          aria-labelledby="ri-briefing-title"
          data-testid="ri-briefing-current"
        >
          <div class="panel__head">
            <h3 id="ri-briefing-title">
              {{ b.kind === 'OnDemand' ? 'On-demand briefing' : 'Daily briefing' }} ·
              {{ b.localDate }}
              <span class="muted small">({{ b.timeZoneId }})</span>
            </h3>
            @if (!isLatest()) {
              <button
                type="button"
                class="btn btn-sm"
                data-testid="ri-briefing-back"
                (click)="backToLatest()"
              >
                Back to the latest
              </button>
            }
          </div>
          <p class="small muted">
            {{ b.periodStartUtc | date: 'd MMM y, HH:mm' : 'UTC' }} –
            {{ b.periodEndUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC
            @if (b.deliveredVia) {
              · delivered via {{ b.deliveredVia }}
            }
          </p>
          <p [class]="'tone-' + headline().tone" data-testid="ri-briefing-headline">
            <strong>{{ headline().text }}</strong>
          </p>
          @if (b.summary) {
            <p data-testid="ri-briefing-summary">{{ b.summary }}</p>
          }

          @if (b.nothingMaterial) {
            <p class="notice notice--ok" role="status" data-testid="ri-briefing-nothing">
              <span
                >Nothing material changed. No finding, mandate, run or switch needs a look.</span
              >
            </p>
          } @else {
            @for (s of b.sections ?? []; track s.title) {
              <section class="section" [attr.aria-label]="s.title">
                <h4>{{ s.title }}</h4>
                <ul data-testid="ri-briefing-items">
                  @for (item of s.items; track item.key) {
                    <li>
                      {{ item.text }}
                      @for (l of item.links; track l) {
                        @let t = ref(l);
                        @if (t.route) {
                          <a class="small" [routerLink]="t.route">{{ t.text }}</a>
                        } @else {
                          <span class="small muted">{{ t.text }}</span>
                        }
                        {{ ' ' }}
                      }
                    </li>
                  }
                </ul>
              </section>
            }
          }

          @if (b.narrative) {
            <h4>Narrative</h4>
            <app-ri-transcript
              [text]="b.narrative"
              [allUntrusted]="true"
              untrustedLabel="Narrative written by the Briefing agent — untrusted"
            />
          }

          <div class="row" data-testid="ri-briefing-ack">
            @if (b.acknowledgedAtUtc) {
              <span class="tone-ok small">
                Acknowledged {{ b.acknowledgedAtUtc | date: 'd MMM y, HH:mm' }}
                @if (b.acknowledgedBy) {
                  by {{ b.acknowledgedBy }}
                }
              </span>
            } @else if (b.status === 'Delivered') {
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="acking()"
                data-testid="ri-briefing-acknowledge"
                (click)="acknowledge(b)"
              >
                {{ acking() ? 'Acknowledging…' : 'Acknowledge' }}
              </button>
              <span class="muted small">Optional — nothing waits for it.</span>
            }
          </div>
        </section>
      }

      <section class="panel" aria-labelledby="ri-briefing-loop" data-testid="ri-briefing-loop">
        <h3 id="ri-briefing-loop">Research loop</h3>
        @if (loopPending()) {
          <app-ri-pending detail="the loop status is not published yet." waitsOn="feat/ri-b1" />
        } @else {
          <app-rs-panel-state
            [state]="loop()"
            emptyText="The loop has not started."
            (retry)="loadLoop()"
          />
          @if (loop().data; as l) {
            <dl class="kv">
              <dt>Open blocking objections</dt>
              <dd [class.bad]="l.openBlockingObjections > 0" data-testid="ri-briefing-blocking">
                {{ l.openBlockingObjections }}
              </dd>
              <dt>Pending triggers</dt>
              <dd>{{ l.pendingTriggers }}</dd>
              <dt>Open confirmation requests</dt>
              <dd>{{ l.openConfirmationRequests }}</dd>
              @if (l.latestRankingAtUtc) {
                <dt>Director's latest ranking</dt>
                <dd>{{ l.latestRankingAtUtc | date: 'd MMM y, HH:mm' }}</dd>
              }
            </dl>
            @if (stages().length) {
              <ul
                class="plain small row"
                aria-label="Investigations by stage"
                data-testid="ri-briefing-stages"
              >
                @for (s of stages(); track s.stage) {
                  <li class="pill">{{ humanize(s.stage) }}: {{ s.count }}</li>
                }
              </ul>
            }
            @if (l.queue.length) {
              <div class="tbl-wrap">
                <table class="tbl">
                  <caption>
                    Queue
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Investigation</th>
                      <th scope="col">Stage</th>
                      <th scope="col">Priority</th>
                      <th scope="col">Decision value</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (i of l.queue; track i.id) {
                      <tr>
                        <th scope="row">
                          <a [routerLink]="['../investigations', i.id]"
                            >#{{ i.id }} {{ i.title }}</a
                          >
                          @if (i.exploration) {
                            <span class="pill tone-info">exploration</span>
                          }
                        </th>
                        <td>{{ humanize(i.stage) }}</td>
                        <td>{{ i.priority.toFixed(2) }}</td>
                        <td>{{ i.decisionValue.toFixed(2) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
        }
      </section>

      <section class="panel" aria-labelledby="ri-briefing-list-h">
        <h3 id="ri-briefing-list-h">Earlier briefings</h3>
        <div class="filters">
          <label>
            Kind
            <select
              [ngModel]="kind()"
              (ngModelChange)="kind.set($event); page.set(1); loadList()"
              data-testid="ri-briefing-kind"
            >
              <option value="">All</option>
              <option value="Daily">Daily</option>
              <option value="OnDemand">On demand</option>
            </select>
          </label>
          <label class="row">
            <input
              type="checkbox"
              [ngModel]="unacknowledged()"
              (ngModelChange)="unacknowledged.set($event); page.set(1); loadList()"
              data-testid="ri-briefing-unack"
            />
            Not acknowledged only
          </label>
        </div>
        <app-rs-panel-state [state]="list()" emptyText="No briefings match." (retry)="loadList()" />
        @if (list().data; as pg) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-briefing-list">
              <caption class="sr-only">
                Earlier briefings
              </caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Status</th>
                  <th scope="col">Summary</th>
                  <th scope="col">Read</th>
                </tr>
              </thead>
              <tbody>
                @for (r of pg.data; track r.id) {
                  <tr [attr.data-testid]="'ri-briefing-row-' + r.id">
                    <th scope="row">
                      <button type="button" class="link-btn" (click)="open(r.id)">
                        {{ r.localDate }}
                      </button>
                    </th>
                    <td>{{ r.kind === 'OnDemand' ? 'On demand' : r.kind }}</td>
                    <td>{{ r.status }}</td>
                    <td class="clip">
                      {{ r.nothingMaterial ? 'Nothing material changed' : r.summary }}
                    </td>
                    <td>{{ r.acknowledgedAtUtc ? 'Yes' : '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
            >
              Previous
            </button>
            <span class="small">Page {{ page() }} of {{ pages() }}</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
            >
              Next
            </button>
          </div>
        }
      </section>
    }
  `,
})
export class RiBriefingPageComponent implements OnInit {
  private readonly api = inject(RiAgentsApiService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly humanize = humanize;

  readonly state = signal<PanelState<ResearchBriefing>>(IDLE);
  readonly latest = signal<ResearchBriefing | null>(null);
  readonly selected = signal<ResearchBriefing | null>(null);
  readonly shown = computed(() => this.selected() ?? this.latest());
  readonly isLatest = computed(() => !this.selected() || this.selected()?.id === this.latest()?.id);
  readonly headline = computed(() => {
    const b = this.shown();
    return b ? briefingHeadline(b) : { tone: 'muted' as const, text: '' };
  });
  readonly pending = signal(false);
  readonly loading = signal(false);
  readonly requesting = signal(false);
  readonly acking = signal(false);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly loop = signal<PanelState<ResearchLoopStatus>>(IDLE);
  readonly loopPending = signal(false);
  readonly stages = computed(() => stageEntries(this.loop().data?.byStage));

  readonly list = signal<PanelState<PagedData<ResearchBriefing>>>(IDLE);
  readonly kind = signal('');
  readonly unacknowledged = signal(false);
  readonly page = signal(1);
  readonly pages = computed(() => pageCount(this.list().data?.pager.totalItemCount, PAGE));

  ngOnInit(): void {
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('briefing').subscribe(() => {
        if (!this.loading()) this.loadAll(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  ref(link: string) {
    return parseReference(link);
  }

  loadAll(quiet = false): void {
    this.loadLatest(quiet);
    this.loadLoop(quiet);
    this.loadList(quiet);
  }

  loadLatest(quiet = false): void {
    this.loading.set(true);
    if (!quiet || !this.latest()) this.state.set(LOADING);
    this.api.latestBriefing().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.setLatest(r, quiet);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (isRouteMissing(e)) {
          this.pending.set(true);
          return;
        }
        const s = failureState<ResearchBriefing>(e, 'The briefing could not be read.');
        if (quiet && this.latest()) return;
        // `-14` "No briefing yet" (HTTP 404 with the envelope) is a successful read with nothing in it.
        this.state.set(
          s.status === 'notFound' ? { status: 'empty', data: null, message: null } : s,
        );
      },
    });
  }

  private setLatest(r: ResponseData<ResearchBriefing>, quiet: boolean): void {
    const s = envelopeState(r, 'The briefing could not be read.');
    if (s.status === 'notFound') {
      this.latest.set(null);
      this.state.set({ status: 'empty', data: null, message: null });
      return;
    }
    if (quiet && s.status !== 'ready' && this.latest()) return;
    this.latest.set(s.data);
    // The current briefing is shown by the page itself (the panel state only renders the non-ready states).
    this.state.set(s.status === 'ready' ? { status: 'idle', data: null, message: null } : s);
  }

  loadLoop(quiet = false): void {
    if (!quiet || !this.loop().data) this.loop.set(LOADING);
    this.api.loopStatus().subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The loop status could not be read.');
        if (quiet && s.status !== 'ready' && this.loop().data) return;
        this.loop.set(s);
      },
      error: (e: unknown) => {
        if (isRouteMissing(e)) {
          this.loopPending.set(true);
          return;
        }
        if (quiet && this.loop().data) return;
        this.loop.set(failureState(e, 'The loop status could not be read.'));
      },
    });
  }

  loadList(quiet = false): void {
    if (!quiet || !this.list().data) this.list.set(LOADING);
    this.api
      .briefings({
        kind: this.kind() || null,
        unacknowledged: this.unacknowledged() ? true : null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The briefings could not be read.', (d) => !d.data?.length);
          if (quiet && s.status !== 'ready' && this.list().data) return;
          this.list.set(s);
        },
        error: (e: unknown) => {
          if (isRouteMissing(e)) {
            this.pending.set(true);
            return;
          }
          if (quiet && this.list().data) return;
          this.list.set(failureState(e, 'The briefings could not be read.'));
        },
      });
  }

  go(p: number): void {
    this.page.set(p);
    this.loadList();
  }

  open(id: number): void {
    if (id === this.latest()?.id) {
      this.selected.set(null);
      return;
    }
    this.api.briefing(id).subscribe({
      next: (r) => {
        if (r.status && r.data) this.selected.set(r.data);
        else this.notice.set({ tone: 'bad', text: r.message ?? 'The briefing could not be read.' });
      },
      error: (e: unknown) =>
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The briefing could not be read.').message,
        }),
    });
  }

  backToLatest(): void {
    this.selected.set(null);
  }

  acknowledge(b: ResearchBriefing): void {
    this.acking.set(true);
    this.api.acknowledgeBriefing(b.id).subscribe({
      next: (r) => {
        this.acking.set(false);
        if (!r.status || !r.data) {
          this.notice.set({ tone: 'bad', text: r.message ?? 'The acknowledgement was refused.' });
          return;
        }
        this.replace(r.data);
        this.loadList(true);
      },
      error: (e: unknown) => {
        this.acking.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The acknowledgement was refused.').message,
        });
      },
    });
  }

  requestNow(): void {
    this.requesting.set(true);
    this.api.requestBriefing().subscribe({
      next: (r) => {
        this.requesting.set(false);
        if (!r.status || !r.data) {
          this.notice.set({ tone: 'bad', text: r.message ?? 'The briefing request was refused.' });
          return;
        }
        this.selected.set(r.data);
        this.notice.set({
          tone: 'ok',
          text: `Briefing #${r.data.id} ${r.data.status === 'Requested' ? 'requested — it appears here when it is built' : r.data.status.toLowerCase()}.`,
        });
        this.loadList(true);
      },
      error: (e: unknown) => {
        this.requesting.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The briefing request was refused.').message,
        });
      },
    });
  }

  private replace(b: ResearchBriefing): void {
    if (this.latest()?.id === b.id) this.latest.set(b);
    if (this.selected()?.id === b.id) this.selected.set(b);
  }
}
