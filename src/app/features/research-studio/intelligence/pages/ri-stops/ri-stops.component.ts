import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '../../../components/reason-dialog/reason-dialog.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';

import { typedMatches } from '../../model/ri-logic';
import {
  STOP_STATUS_TONE,
  conclusionView,
  emptyEventDraft,
  eventBody,
  eventProblems,
  words,
  type ReopenEventDraft,
} from '../../model/ri-stopping';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiStoppingApiService } from '../../services/ri-stopping-api.service';
import {
  REOPEN_EVENT_KINDS,
  STOP_SITUATIONS,
  STOP_STATUSES,
  type ResearchStopSuite,
  type ResearchStopSummary,
  type ResearchStopTable,
  type T14Readiness,
} from '../../types/ri-stopping.types';

const EVENT_WORD = 'REOPEN';

/**
 * RI-10 scoped stops (FR-29): every stop with its SCIENTIFIC conclusion apart from the OPERATIONAL reason (an operational
 * stop is "not assessed"), the narrowest conclusion, the reopen trigger, status and last event; the engine's seven-row
 * stop table, the stop / reopen exit suite and the T14 readiness (what prevents the thinning control from running). All
 * `intel.read`. Posting a reopening event (`POST stops/events`) is `intel.admin`, with a reason and the typed word REOPEN;
 * the engine refuses it `-11` while stopping is off. Observer view: the loop never waits for a person.
 */
@Component({
  selector: 'app-ri-stops',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Stops &amp; reopening</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      Why the work stopped is kept apart from what was concluded: a budget, a revoked mandate or a
      failure is never a rejection. Each stop names the condition that would reopen it.
    </p>
    <form class="filters" (ngSubmit)="load()" aria-label="Filter stops">
      <label>
        Investigation id
        <input
          class="input"
          name="inv"
          inputmode="numeric"
          [(ngModel)]="investigation"
          data-testid="ri-stops-investigation"
        />
      </label>
      <label>
        Situation
        <select class="input" name="sit" [(ngModel)]="situation" data-testid="ri-stops-situation">
          <option value="">Any</option>
          @for (s of situations; track s) {
            <option [value]="s">{{ words(s) }}</option>
          }
        </select>
      </label>
      <label>
        Status
        <select class="input" name="st" [(ngModel)]="status" data-testid="ri-stops-status">
          <option value="">Any</option>
          @for (s of statuses; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>

    <section class="panel" aria-labelledby="ri-stops-h">
      <h3 id="ri-stops-h">Stops</h3>
      <app-rs-panel-state [state]="stops()" (retry)="load()" emptyText="No stop recorded." />
      @if (stops().data?.data?.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Stops">
          <table class="tbl" data-testid="ri-stops-table">
            <caption class="sr-only">
              Stops, newest first · times in UTC
            </caption>
            <thead>
              <tr>
                <th scope="col">Stop</th>
                <th scope="col">Scientific conclusion</th>
                <th scope="col">Operational reason</th>
                <th scope="col">Reopen when</th>
                <th scope="col">Status · last event</th>
              </tr>
            </thead>
            <tbody>
              @for (s of stops().data!.data; track s.id) {
                @let c = view(s);
                <tr [attr.data-testid]="'ri-stop-row-' + s.id">
                  <td>
                    <a [routerLink]="['/research-studio/intelligence/stops', s.id]"
                      >#{{ s.id }} {{ words(s.situation) }}</a
                    >
                    @if (s.investigationId) {
                      <div class="small">
                        <a
                          [routerLink]="[
                            '/research-studio/intelligence/investigations',
                            s.investigationId,
                          ]"
                          >investigation #{{ s.investigationId }}</a
                        >
                      </div>
                    }
                  </td>
                  <td [attr.data-testid]="'ri-stop-conclusion-' + s.id">
                    <strong>{{ c.scientific }}</strong>
                    @if (c.narrowest) {
                      <div class="small">{{ c.narrowest }}</div>
                    }
                  </td>
                  <td [attr.data-testid]="'ri-stop-operational-' + s.id">
                    {{ c.operational ?? '—' }}
                  </td>
                  <td class="small">{{ s.triggerText }}</td>
                  <td>
                    <span class="pill" [class]="'pill tone-' + (statusTone[s.status] ?? 'muted')">{{
                      s.status
                    }}</span>
                    <div class="small">
                      {{ s.lastEventKey ?? 'no event yet'
                      }}{{ s.lastEventAtUtc ? ' · ' + s.lastEventAtUtc + ' UTC' : '' }}
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="small muted">{{ stops().data!.pager.totalItemCount }} stop(s) visible to you.</p>
      }
    </section>

    <section class="panel" aria-labelledby="ri-stops-t-h" data-testid="ri-stops-rules">
      <h3 id="ri-stops-t-h">The stop table</h3>
      <app-rs-panel-state [state]="table()" (retry)="loadRules()" />
      @if (table().data; as t) {
        <p class="small muted">
          Rules {{ t.rulesVersion }} · reopen rules {{ t.reopenRulesVersion }} · table
          {{ t.version }}
        </p>
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Stop table">
          <table class="tbl">
            <caption class="sr-only">
              The seven stop situations, their conclusion, action and reopen trigger
            </caption>
            <thead>
              <tr>
                <th scope="col">Situation</th>
                <th scope="col">Conclusion and action</th>
                <th scope="col">Trigger for further work</th>
              </tr>
            </thead>
            <tbody>
              @for (r of t.rows; track r.situation) {
                <tr>
                  <td>{{ words(r.situation) }}</td>
                  <td class="small">{{ r.conclusionAndAction }}</td>
                  <td class="small">{{ r.triggerForFurtherWork }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      @if (suite().data; as s) {
        <p class="small" data-testid="ri-stops-suite">
          Exit suite <strong>{{ s.suite }}</strong> v{{ s.version }}: {{ s.pairs }} pair(s) ({{
            pairsText(s)
          }}), frozen {{ s.frozenOn }}, target {{ s.target }} — {{ s.exitCriterion }} ·
          <code>{{ s.digest.slice(0, 12) }}</code>
        </p>
      }
    </section>

    <section class="panel" aria-labelledby="ri-stops-r-h" data-testid="ri-stops-t14">
      <h3 id="ri-stops-r-h">T14 thinning control readiness</h3>
      <app-rs-panel-state [state]="readiness()" (retry)="loadRules()" />
      @if (readiness().data; as r) {
        <p [class]="r.canExecute ? 'small ok' : 'small warn'">
          {{
            r.canExecute
              ? 'Every input exists: a frozen amendment of the design may be registered.'
              : 'Execution is prevented by the missing evidence below.'
          }}
        </p>
        <ul class="plain">
          @for (e of r.evidence; track e.item) {
            <li>
              <span class="pill" [class.tone-ok]="e.available" [class.tone-bad]="!e.available">{{
                e.available ? 'available' : 'missing'
              }}</span>
              <strong>{{ e.item }}</strong> — needed {{ e.needed }}, have {{ e.have }}
              <span class="small muted">({{ e.why }})</span>
            </li>
          }
        </ul>
        @for (v of r.planViolations; track v) {
          <p class="small bad">{{ v }}</p>
        }
        <p class="small muted">
          Plan <code>{{ r.planDigest.slice(0, 12) }}</code>
        </p>
      }
    </section>

    @if (canAdmin) {
      <section class="panel" aria-labelledby="ri-stops-e-h">
        <h3 id="ri-stops-e-h">Post a reopening event (intel.admin)</h3>
        <p class="small muted">
          For a kind no source reports (an assumption change, a verified repair, a restored tool).
          The engine evaluates it only against the active stops it touches; a replayed key does
          nothing.
        </p>
        <form
          class="col"
          (ngSubmit)="review()"
          data-testid="ri-stops-event-form"
          aria-label="Post a reopening event"
        >
          <div class="row">
            <label class="col">
              Key
              <input
                class="input"
                name="key"
                maxlength="200"
                [(ngModel)]="draft.key"
                data-testid="ri-ev-key"
              />
            </label>
            <label class="col">
              Kind
              <select class="input" name="kind" [(ngModel)]="draft.kind" data-testid="ri-ev-kind">
                @for (k of eventKinds; track k) {
                  <option [value]="k">{{ words(k) }}</option>
                }
              </select>
            </label>
            <label class="col">
              Subject ref
              <input
                class="input"
                name="subject"
                maxlength="400"
                [(ngModel)]="draft.subjectRef"
                data-testid="ri-ev-subject"
              />
            </label>
          </div>
          <div class="row">
            <label class="col">
              Touches (one ref per line)
              <textarea
                class="input"
                name="touches"
                rows="2"
                [(ngModel)]="draft.touches"
                data-testid="ri-ev-touches"
              ></textarea>
            </label>
            <label class="col">
              Material difference
              <textarea
                class="input"
                name="md"
                rows="2"
                maxlength="2000"
                [(ngModel)]="draft.materialDifference"
              ></textarea>
            </label>
            <label class="col">
              Mechanism
              <input class="input" name="mech" maxlength="1000" [(ngModel)]="draft.mechanism" />
            </label>
          </div>
          <div class="row">
            <label class="col">
              Assumption
              <input
                class="input"
                name="assumption"
                maxlength="400"
                [(ngModel)]="draft.assumption"
              />
            </label>
            <label class="col">
              Registration id
              <input
                class="input"
                name="reg"
                inputmode="numeric"
                [(ngModel)]="draft.registrationId"
              />
            </label>
            <label class="col">
              New independent events
              <input
                class="input"
                name="nie"
                inputmode="numeric"
                [(ngModel)]="draft.newIndependentEvents"
              />
            </label>
            <label class="col">
              Capability
              <input class="input" name="cap" maxlength="120" [(ngModel)]="draft.capability" />
            </label>
          </div>
          <div class="row">
            <label class="check"
              ><input type="checkbox" name="ce" [(ngModel)]="draft.correctedEvidence" /> Corrected
              evidence</label
            >
            <label class="check"
              ><input type="checkbox" name="ok" [(ngModel)]="draft.succeeded" /> Succeeded</label
            >
            <label class="col" style="flex: 1 1 40%">
              Detail
              <input class="input" name="detail" maxlength="2000" [(ngModel)]="draft.detail" />
            </label>
          </div>
          @for (p of formProblems(); track p) {
            <p class="small bad" role="alert">{{ p }}</p>
          }
          <div class="row">
            <button type="submit" class="btn btn-sm btn-primary" data-testid="ri-ev-review">
              Review…
            </button>
          </div>
        </form>
        @if (notice(); as n) {
          <p
            class="notice"
            [class]="'notice notice--' + n.tone"
            role="status"
            data-testid="ri-ev-notice"
          >
            <span>{{ n.text }}</span>
          </p>
        }
      </section>
    }

    <app-rs-reason-dialog
      [open]="confirming()"
      title="Post this reopening event?"
      message="Every active stop that depends on what it touches is evaluated now; a met condition wakes its question once."
      confirmLabel="Post event"
      [problems]="confirmProblems()"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="post($event)"
      (cancelled)="confirming.set(false)"
    >
      <p class="small" data-testid="ri-ev-summary">
        <code>api:{{ draft.key.trim() }}</code> · {{ words(draft.kind) }} ·
        {{ draft.subjectRef.trim() }}
      </p>
      <app-typed-confirm [word]="word" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class RiStopsPageComponent implements OnInit {
  private readonly api = inject(RiStoppingApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.IntelAdmin);
  readonly situations = STOP_SITUATIONS;
  readonly statuses = STOP_STATUSES;
  readonly eventKinds = REOPEN_EVENT_KINDS;
  readonly statusTone = STOP_STATUS_TONE;
  readonly words = words;
  readonly word = EVENT_WORD;

  investigation = '';
  situation = '';
  status = '';
  draft: ReopenEventDraft = emptyEventDraft();

  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly stops = signal<PanelState<PagedData<ResearchStopSummary>>>(LOADING);
  readonly table = signal<PanelState<ResearchStopTable>>(LOADING);
  readonly suite = signal<PanelState<ResearchStopSuite>>(LOADING);
  readonly readiness = signal<PanelState<T14Readiness>>(LOADING);
  readonly formProblems = signal<string[]>([]);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  /** A method, not a computed: the draft is a plain form object (ngModel), so a computed would not see its edits. */
  confirmProblems(): string[] {
    const p = eventProblems(this.draft);
    if (!typedMatches(this.typed(), EVENT_WORD)) p.push(`Type ${EVENT_WORD} to confirm.`);
    return p;
  }

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap.get('investigationId');
    if (q && /^\d+$/.test(q)) this.investigation = q;
    this.load();
    this.loadRules();
    if (this.activity) {
      const sub = this.activity
        .changes('stopping')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  view(s: ResearchStopSummary) {
    return conclusionView(s);
  }

  pairsText(s: ResearchStopSuite): string {
    return Object.entries(s.pairsBySituation ?? {})
      .map(([k, n]) => `${words(k)} ${n}`)
      .join(', ');
  }

  load(quiet = false): void {
    const t = this.investigation.trim();
    if (t && !/^[1-9]\d*$/.test(t)) {
      this.problem.set('The investigation id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    if (!quiet) this.stops.set(LOADING);
    this.loading.set(true);
    this.api
      .stops({
        investigationId: t ? Number(t) : null,
        situation: this.situation || null,
        status: this.status || null,
        itemCountPerPage: 50,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.stops.set(
            envelopeState(r, 'The engine refused the stops.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.stops.set(failureState(e, 'Could not load the stops.'));
        },
      });
  }

  loadRules(): void {
    this.api.table().subscribe({
      next: (r) => this.table.set(envelopeState(r, 'The engine refused the stop table.')),
      error: (e) => this.table.set(failureState(e, 'Could not load the stop table.')),
    });
    this.api.suite().subscribe({
      next: (r) => this.suite.set(envelopeState(r, 'The engine refused the suite.')),
      error: (e) => this.suite.set(failureState(e, 'Could not load the suite.')),
    });
    this.api.t14Readiness().subscribe({
      next: (r) => this.readiness.set(envelopeState(r, 'The engine refused the T14 readiness.')),
      error: (e) => this.readiness.set(failureState(e, 'Could not load the T14 readiness.')),
    });
  }

  review(): void {
    const p = eventProblems(this.draft);
    this.formProblems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.error.set(null);
    this.confirming.set(true);
  }

  post(_reason: string): void {
    if (this.confirmProblems().length) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.postEvent(eventBody(this.draft)).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status && r.data) {
          const d = r.data;
          this.confirming.set(false);
          this.draft = emptyEventDraft();
          this.notice.set({
            tone: 'ok',
            text: `Evaluated ${d.evaluated} stop(s): ${d.reopened} reopened, ${d.invalidated} invalidated, ${d.replayed} replayed, ${d.noAuthority} waiting for authority.`,
          });
          this.load(true);
        } else if (r?.responseCode === '-202-approval') {
          this.confirming.set(false);
          this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
        } else {
          this.error.set(r?.message || 'The engine refused the event.');
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(writeFailure(e, 'The engine refused the event.').message);
      },
    });
  }
}
