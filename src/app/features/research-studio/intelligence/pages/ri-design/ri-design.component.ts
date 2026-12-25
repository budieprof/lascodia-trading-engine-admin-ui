import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
  type WritableSignal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  shortSha,
  utcStamp,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';

import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { RiRefComponent, RiStaleComponent } from '../../components/ri-kit';
import { INTEL } from '../../model/ri-links';
import { riLabel, riState } from '../../model/ri-states';
import { readStr, showingText, writeQuery } from '../../model/ri-url';
import {
  agreementState,
  dispositionState,
  independenceWords,
  passWords,
  targetText,
} from '../../model/ri-view-design';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiDesignApiService } from '../../services/ri-design-api.service';
import {
  CRITIC_DISPOSITIONS,
  DESIGN_STATUSES,
  type ResearchCriticPass,
  type ResearchCriticResolution,
  type ResearchDesignSuite,
  type ResearchDesignSummary,
} from '../../types/ri-design.types';
import {
  countOf,
  type CriticPassTotals,
  type CriticResolutionTotals,
  type DesignTotals,
  type RiPage,
} from '../../types/ri-totals.types';

const PAGE = 50;
type ListKey = 'designs' | 'passes' | 'resolutions';

/** A KPI the engine did not count (an older engine without list totals) — never counted over the page. */
const NOT_COUNTED = 'not counted by the engine';

/**
 * RI-9 Design & critique (FR-27, FR-28): design records (the reason for a trial, frozen before any Execute tool spends
 * compute or exposure — status, rivals, distinct actions, feasibility, precedent hidden when the viewer may not see it),
 * the blind two-pass Critic's passes (pass 1 reconstructs the claim WITHOUT the recommendation; pass 2 challenges it),
 * the critique resolutions (deterministic checks first, then each objection's disposition), and the design / critic
 * benchmark suites — `intel.read`; queuing a benchmark run is `intel.admin`, confirmed with RUN. Every list may be
 * narrowed to one investigation (`?investigationId=`, in the URL with each list's own filter). The engine's loop
 * visibility hides records of sealed or private research: counts here are of the rows the engine sent.
 */
@Component({
  selector: 'app-ri-design',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    RefreshButtonComponent,
    ConfirmDialogComponent,
    TypedConfirmComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiRefComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .sections {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 8px 12px;
        margin: 0 0 10px;
      }
      .filters label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12px;
        min-width: 0;
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .clamp {
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        min-width: 16rem;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .refs {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        padding: 8px 14px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .pager .count {
        margin-right: auto;
        font-variant-numeric: tabular-nums;
      }
      .suites {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
        gap: 12px;
      }
      .suite h4 {
        margin: 0 0 6px;
        font-size: 13px;
        font-weight: 650;
      }
      .needs {
        margin: 8px 0 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .inv {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · Design & critique"
      [title]="
        investigationId()
          ? 'Design & critique · investigation #' + investigationId()
          : 'Design & critique'
      "
      [kpis]="kpis()"
      kpiLabel="Design and critique at a glance"
      [asOf]="kpiAsOf()"
      [source]="'newest record ' + newest() + ' · counts by the engine over every record'"
      testId="ri-des-summary"
    >
      <ng-container rkStatus>
        @if (investigationId(); as inv) {
          <span class="inv" data-testid="ri-des-scope">
            <app-ri-ref kind="investigation" [id]="inv" />
            <button type="button" class="btn btn-sm" (click)="clearInvestigation()">
              Show every investigation
            </button>
          </span>
        }
      </ng-container>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load(true); loadSuites(true)" />
      </ng-container>
      <p rkLede class="lede" role="note">
        Every trial has a frozen design first; every recommendation passes a blind Critic (without
        the recommendation), then a challenge, then deterministic checks. Optional observer view:
        the loop runs on its own.
      </p>
      <ng-container rkNotice>
        <app-ri-stale
          [message]="refreshError()"
          [readAt]="readAt()"
          (retry)="load(true); loadSuites(true)"
        />
      </ng-container>

      <form class="filters" (ngSubmit)="apply()" aria-label="Filter design and critique records">
        <label>
          Investigation id
          <input
            class="input"
            name="inv"
            inputmode="numeric"
            [(ngModel)]="investigation"
            data-testid="ri-des-investigation"
          />
        </label>
        <button type="submit" class="btn btn-sm">Apply</button>
        @if (problem()) {
          <span class="small bad" role="alert">{{ problem() }}</span>
        }
      </form>

      <div class="sections">
        <rk-section
          title="Design records"
          [count]="designs().data?.pager?.totalItemCount ?? null"
          countNoun="designs"
          hint="Each trial's reason, frozen before an Execute tool spends compute or exposure."
          [flush]="!!designs().data?.data?.length"
        >
          <label rkToolbar class="small">
            Design status
            <select
              class="input"
              name="ds"
              [ngModel]="designStatus"
              (ngModelChange)="setFilter('designs', $event)"
              data-testid="ri-des-status"
            >
              <option value="">Any</option>
              @for (s of designStatuses; track s) {
                <option [value]="s">{{ label('design', s) }}</option>
              }
            </select>
          </label>
          @if (designs().status === 'loading') {
            <div data-testid="rs-panel-loading">
              <rk-skeleton shape="table" [count]="3" label="Loading the design records…" />
            </div>
          } @else {
            <rk-state
              [panel]="designs()"
              [compact]="true"
              (retry)="loadList('designs')"
              emptyText="No design record. The Designer freezes one before a trial runs."
            />
          }
          @if (designs().data?.data?.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Design records table">
              <table class="rk-table" data-testid="ri-des-designs">
                <caption class="sr-only"> Design records, newest first </caption>
                <thead>
                  <tr>
                    <th scope="col">Design</th>
                    <th scope="col">Status</th>
                    <th scope="col" class="num">Rivals</th>
                    <th scope="col" class="num">Distinct actions</th>
                    <th scope="col">Feasible</th>
                    <th scope="col" class="num">Executed actions</th>
                    <th scope="col">Precedent</th>
                    <th scope="col">Related</th>
                    <th scope="col">Created (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of designs().data!.data; track d.id) {
                    <tr [attr.data-testid]="'ri-des-design-' + d.id">
                      <th scope="row" class="rk-wrap">
                        <a [routerLink]="[intel, 'designs', d.id]">#{{ d.id }} {{ d.title }}</a>
                        @if (d.key) {
                          <div class="sub"
                            ><code>{{ d.key }}</code></div
                          >
                        }
                      </th>
                      <td>
                        <rk-chip [state]="state('design', d.status)" size="sm" [hint]="d.status" />
                        @if (d.waitingFor) {
                          <div class="sub">waiting for {{ d.waitingFor }}</div>
                        }
                        @if (d.statusReason) {
                          <div class="sub">{{ d.statusReason }}</div>
                        }
                      </td>
                      <td class="num">{{ d.rivalCount }}</td>
                      <td class="num">{{ d.distinctActions }}</td>
                      <td>
                        <rk-chip
                          [tone]="d.feasible ? 'ok' : 'bad'"
                          [label]="d.feasible ? 'feasible' : 'infeasible'"
                          size="sm"
                        />
                      </td>
                      <td class="num">{{ d.executedActions }}</td>
                      <td class="small">
                        @if (precedentText(d); as pt) {
                          @if (pt.mono) {
                            <code [attr.data-testid]="'ri-des-precedent-' + d.id">{{
                              pt.text
                            }}</code>
                          } @else {
                            <span class="muted" [attr.data-testid]="'ri-des-precedent-' + d.id">{{
                              pt.text
                            }}</span>
                          }
                        }
                      </td>
                      <td>
                        <span class="refs">
                          @if (d.investigationId) {
                            <app-ri-ref kind="investigation" [id]="d.investigationId" />
                          }
                          @if (d.questionId) {
                            <app-ri-ref kind="question" [id]="d.questionId" />
                          }
                          @if (d.programmeId) {
                            <app-ri-ref kind="programme" [id]="d.programmeId" />
                          }
                          @if (d.registrationId) {
                            <app-ri-ref kind="registration" [id]="d.registrationId" />
                          }
                        </span>
                      </td>
                      <td>
                        {{ stamp(d.createdAtUtc) }}
                        <div class="sub">by {{ d.createdBy }}</div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <ng-container
              [ngTemplateOutlet]="pager"
              [ngTemplateOutletContext]="{ key: 'designs', p: designs().data }"
            />
          }
        </rk-section>

        <rk-section
          title="Critic passes"
          [count]="passes().data?.pager?.totalItemCount ?? null"
          countNoun="passes"
          hint="Pass 1 reconstructs the claim without the recommendation; pass 2 challenges it."
          [flush]="!!passes().data?.data?.length"
        >
          <label rkToolbar class="small">
            Pass
            <select
              class="input"
              name="pass"
              [ngModel]="pass"
              (ngModelChange)="setFilter('passes', $event)"
              data-testid="ri-des-pass"
            >
              <option value="">Both</option>
              <option value="Blind">Blind (pass 1)</option>
              <option value="Challenge">Challenge (pass 2)</option>
            </select>
          </label>
          @if (passes().status === 'loading') {
            <rk-skeleton shape="table" [count]="3" label="Loading the Critic passes…" />
          } @else {
            <rk-state
              [panel]="passes()"
              [compact]="true"
              (retry)="loadList('passes')"
              emptyText="No Critic pass. The Critic records one per iteration of an investigation."
            />
          }
          @if (passes().data?.data?.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Critic passes table">
              <table class="rk-table" data-testid="ri-des-passes">
                <caption class="sr-only"> Critic passes </caption>
                <thead>
                  <tr>
                    <th scope="col">Pass</th>
                    <th scope="col">Status</th>
                    <th scope="col">Investigation · iteration</th>
                    <th scope="col">Records</th>
                    <th scope="col">Model</th>
                    <th scope="col">Independence</th>
                    <th scope="col">Conclusion / agreement</th>
                    <th scope="col">Recorded (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of passes().data!.data; track p.id) {
                    <tr [attr.data-testid]="'ri-des-pass-' + p.id">
                      <th scope="row">
                        <a [routerLink]="[intel, 'critic-passes', p.id]"
                          >#{{ p.id }} {{ passWords(p.pass) }}</a
                        >
                      </th>
                      <td>
                        <rk-chip [state]="state('criticPass', p.status)" size="sm" />
                        @if (p.failedReason) {
                          <div class="sub">{{ p.failedReason }}</div>
                        }
                      </td>
                      <td>
                        <app-ri-ref kind="investigation" [id]="p.investigationId" />
                        <div class="sub">iteration {{ p.iteration }}</div>
                      </td>
                      <td>
                        <span class="refs">
                          @if (p.designRecordId) {
                            <app-ri-ref kind="design" [id]="p.designRecordId" />
                          }
                          @if (p.findingId) {
                            <app-ri-ref kind="finding" [id]="p.findingId" />
                          }
                          @if (p.agentRunId) {
                            <app-ri-ref kind="run" [id]="p.agentRunId" />
                          }
                        </span>
                      </td>
                      <td class="small">
                        {{ p.provider ?? '' }} {{ p.modelId ?? '' }}
                        @if (!p.provider && !p.modelId) {
                          <span class="muted">not recorded</span>
                        }
                      </td>
                      <td class="small">{{ independence(p.independence) }}</td>
                      <td class="small">
                        @if (p.pass === 'Blind') {
                          {{ p.provisionalConclusion ?? '—' }}
                        } @else if (p.agreesWithRecommendation === null) {
                          —
                        } @else {
                          <rk-chip [state]="agreement(p.agreesWithRecommendation)" size="sm" />
                        }
                      </td>
                      <td>{{ stamp(p.recordedAtUtc ?? p.createdAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <ng-container
              [ngTemplateOutlet]="pager"
              [ngTemplateOutletContext]="{ key: 'passes', p: passes().data }"
            />
          }
        </rk-section>

        <rk-section
          title="Critique resolutions"
          [count]="resolutions().data?.pager?.totalItemCount ?? null"
          countNoun="resolutions"
          hint="Deterministic checks first, then each objection; Withheld, Invalidated and Missing review block the recommendation."
          [tone]="blocking() > 0 ? 'bad' : null"
          [flush]="!!resolutions().data?.data?.length"
        >
          <label rkToolbar class="small">
            Disposition
            <select
              class="input"
              name="disp"
              [ngModel]="disposition"
              (ngModelChange)="setFilter('resolutions', $event)"
              data-testid="ri-des-disposition"
            >
              <option value="">Any</option>
              @for (d of dispositions; track d) {
                <option [value]="d">{{ label('disposition', d) }}</option>
              }
            </select>
          </label>
          @if (resolutions().status === 'loading') {
            <rk-skeleton shape="table" [count]="2" label="Loading the resolutions…" />
          } @else {
            <rk-state
              [panel]="resolutions()"
              [compact]="true"
              (retry)="loadList('resolutions')"
              emptyText="No critique resolution. One is recorded after each challenge."
            />
          }
          @if (resolutions().data?.data?.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Critique resolutions table"
            >
              <table class="rk-table" data-testid="ri-des-resolutions">
                <caption class="sr-only"> Critique resolutions </caption>
                <thead>
                  <tr>
                    <th scope="col">Resolution</th>
                    <th scope="col">Disposition</th>
                    <th scope="col">Investigation · iteration</th>
                    <th scope="col">Passes</th>
                    <th scope="col" class="num">Unresolved reversing objections</th>
                    <th scope="col">Reason</th>
                    <th scope="col">Recorded (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of resolutions().data!.data; track r.id) {
                    <tr [attr.data-testid]="'ri-des-resolution-' + r.id">
                      <th scope="row">
                        <a [routerLink]="[intel, 'critic-resolutions', r.id]">#{{ r.id }}</a>
                      </th>
                      <td>
                        <rk-chip [state]="disp(r.disposition)" size="sm" [hint]="r.disposition" />
                        @if (r.recommendationWithheld) {
                          <div
                            ><rk-chip tone="bad" label="recommendation withheld" size="sm"
                          /></div>
                        }
                      </td>
                      <td>
                        <app-ri-ref kind="investigation" [id]="r.investigationId" />
                        <div class="sub">iteration {{ r.iteration }}</div>
                        @if (r.findingId) {
                          <div class="sub"><app-ri-ref kind="finding" [id]="r.findingId" /></div>
                        }
                      </td>
                      <td>
                        <span class="refs">
                          @if (r.blindPassId) {
                            <app-ri-ref kind="critic-pass" [id]="r.blindPassId" title="blind" />
                          }
                          @if (r.challengePassId) {
                            <app-ri-ref
                              kind="critic-pass"
                              [id]="r.challengePassId"
                              title="challenge"
                            />
                          }
                        </span>
                      </td>
                      <td class="num" [class.tone-bad]="r.unresolvedReversing > 0">
                        {{ r.unresolvedReversing }}
                      </td>
                      <td class="small"
                        ><span class="clamp" [attr.title]="r.reason">{{ r.reason }}</span></td
                      >
                      <td>
                        {{ stamp(r.recordedAtUtc) }}
                        <div class="sub">by {{ r.recordedBy }}</div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <ng-container
              [ngTemplateOutlet]="pager"
              [ngTemplateOutletContext]="{ key: 'resolutions', p: resolutions().data }"
            />
          }
        </rk-section>

        <section data-testid="ri-des-suites">
          <rk-section
            title="Design and critic benchmark"
            [count]="suites().data?.length ?? null"
            countNoun="suites"
            hint="Frozen suites that grade the Designer and the Critic. Their runs are listed under Benchmark."
          >
            @if (suites().status === 'loading') {
              <rk-skeleton shape="facts" [count]="4" label="Loading the suites…" />
            } @else {
              <rk-state
                [panel]="suites()"
                [compact]="true"
                (retry)="loadSuites()"
                emptyText="No suite frozen yet."
              />
            }
            <div class="suites">
              @for (s of suites().data ?? []; track s.suiteKey) {
                <div class="suite" [attr.data-testid]="'ri-des-suite-' + s.suiteKey">
                  <h4>
                    {{ s.suiteKey }} v{{ s.version }} · {{ s.cases }} case(s)
                    <rk-chip
                      [tone]="s.materialised ? 'ok' : 'neutral'"
                      [label]="s.materialised ? 'materialised' : 'not materialised'"
                      size="sm"
                    />
                  </h4>
                  <rk-fact-grid [facts]="suiteFacts(s)" [columns]="3" />
                </div>
              }
            </div>
            <p class="small">
              <a [routerLink]="[intel, 'benchmark']">Runs are listed under Benchmark.</a>
            </p>
            @if (canAdmin) {
              <form
                class="filters"
                (ngSubmit)="review()"
                aria-label="Queue a design or critic benchmark run"
                data-testid="ri-des-run-form"
              >
                <label>
                  Suite
                  <select
                    class="input"
                    name="suite"
                    [(ngModel)]="suite"
                    data-testid="ri-des-run-suite"
                  >
                    <option value="design">Design</option>
                    <option value="critic">Critic</option>
                  </select>
                </label>
                <label>
                  Mode
                  <select
                    class="input"
                    name="mode"
                    [(ngModel)]="mode"
                    data-testid="ri-des-run-mode"
                  >
                    <option value="offline">Offline (recorded responses)</option>
                    <option value="realModel">Real model (spends a mandate)</option>
                  </select>
                </label>
                @if (mode === 'realModel') {
                  <label>
                    Mandate id (charged)
                    <input
                      class="input"
                      name="mandate"
                      inputmode="numeric"
                      [(ngModel)]="mandate"
                      data-testid="ri-des-run-mandate"
                    />
                  </label>
                }
                <label>
                  Label
                  <input class="input" name="label" maxlength="64" [(ngModel)]="label_" />
                </label>
                <button
                  type="submit"
                  class="btn btn-sm btn-primary"
                  [disabled]="busy()"
                  data-testid="ri-des-run-start"
                >
                  Queue run…
                </button>
              </form>
              @for (p of runProblems(); track p) {
                <p class="small bad" role="alert">{{ p }}</p>
              }
              @if (notice(); as n) {
                <p
                  class="notice"
                  [class]="'notice notice--' + n.tone"
                  role="status"
                  data-testid="ri-des-run-notice"
                >
                  <span
                    >{{ n.text }}
                    @if (n.runId) {
                      <a [routerLink]="[intel, 'benchmark', 'runs', n.runId]"
                        >Open run #{{ n.runId }}</a
                      >
                    }
                  </span>
                </p>
              }
            } @else {
              <p class="needs" data-testid="ri-des-run-needs">
                Queuing a benchmark run is an optional override that needs <code>intel.admin</code>.
              </p>
            }
          </rk-section>
        </section>
      </div>
    </rk-page-shell>

    <ng-template #pager let-key="key" let-p="p">
      <nav class="pager" [attr.aria-label]="key + ' pages'">
        <span class="count" aria-live="polite">{{
          showing(key, p.data.length, p.pager.totalItemCount)
        }}</span>
        @if (pages(p) > 1) {
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="pageOf(key)() <= 1"
            (click)="goPage(key, pageOf(key)() - 1)"
          >
            Previous
          </button>
          <span>Page {{ pageOf(key)() }} of {{ pages(p) }}</span>
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="pageOf(key)() >= pages(p)"
            (click)="goPage(key, pageOf(key)() + 1)"
          >
            Next
          </button>
        }
      </nav>
    </ng-template>

    <app-confirm-dialog
      [open]="confirming()"
      [title]="'Queue a ' + suite + ' benchmark run?'"
      [message]="
        mode === 'realModel'
          ? 'A real-model run spends the tokens of mandate #' +
            mandate.trim() +
            ' and retires the cases it exposes.'
          : 'An offline run scores the recorded responses: no model budget is spent.'
      "
      confirmLabel="Queue run"
      [confirmVariant]="mode === 'realModel' ? 'destructive' : 'primary'"
      [loading]="busy()"
      [confirmDisabled]="typed().trim() !== 'RUN'"
      (confirm)="start()"
      (cancelled)="confirming.set(false)"
    >
      <p class="small">
        Nothing in research waits for this run; the loop's designs and resolutions do not change.
        {{ mode === 'realModel' ? 'It cannot be undone.' : 'Nothing to undo.' }}
      </p>
      <app-typed-confirm word="RUN" [(typed)]="typed" />
    </app-confirm-dialog>
  `,
})
export class RiDesignPageComponent implements OnInit {
  private readonly api = inject(RiDesignApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly canAdmin = this.auth.hasPermission(Permission.IntelAdmin);
  readonly designStatuses = DESIGN_STATUSES;
  readonly dispositions = CRITIC_DISPOSITIONS;
  readonly passWords = passWords;
  readonly agreement = agreementState;
  readonly disp = dispositionState;
  readonly independence = independenceWords;
  readonly label = riLabel;
  readonly state = riState;

  investigation = '';
  designStatus = '';
  pass = '';
  disposition = '';
  suite: 'design' | 'critic' = 'design';
  mode: 'offline' | 'realModel' = 'offline';
  mandate = '';
  /** The run form's label field (`label` is the state-label resolver used by the template). */
  label_ = '';
  readonly investigationId = signal<number | null>(null);
  readonly typed = signal('');
  readonly problem = signal<string | null>(null);
  readonly runProblems = signal<string[]>([]);
  readonly loading = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string; runId?: number } | null>(
    null,
  );
  readonly designs = signal<PanelState<RiPage<ResearchDesignSummary, DesignTotals>>>(LOADING);
  readonly passes = signal<PanelState<RiPage<ResearchCriticPass, CriticPassTotals>>>(LOADING);
  readonly resolutions =
    signal<PanelState<RiPage<ResearchCriticResolution, CriticResolutionTotals>>>(LOADING);
  readonly suites = signal<PanelState<ResearchDesignSuite[]>>(LOADING);
  readonly pageDesigns = signal(1);
  readonly pagePasses = signal(1);
  readonly pageResolutions = signal(1);

  /** Blocking resolutions over the whole filtered list (engine totals); 0 while not counted. */
  readonly blocking = computed(() => this.resolutions().data?.totals?.blocking ?? 0);

  readonly newest = computed(() => {
    const times = [
      ...(this.designs().data?.data ?? []).map((d) => d.updatedAtUtc),
      ...(this.passes().data?.data ?? []).map((p) => p.recordedAtUtc ?? p.createdAtUtc),
      ...(this.resolutions().data?.data ?? []).map((r) => r.recordedAtUtc),
    ].filter((t): t is string => !!t);
    if (!times.length) return 'none';
    return utcStamp(times.reduce((a, b) => (a > b ? a : b)));
  });

  /** Engine gaps/ri: each count is the engine's over its WHOLE filtered list (`totals`), never the rows on the page. */
  readonly kpis = computed<RkKpi[]>(() => {
    const dt = this.designs().data?.totals ?? null;
    const pt = this.passes().data?.totals ?? null;
    const rt = this.resolutions().data?.totals ?? null;
    const all = 'visible to you, all pages';
    return [
      {
        label: 'Designs',
        value: this.designs().data ? (dt?.total ?? null) : null,
        caption: dt ? `${num(countOf(dt.byStatus, 'Waiting'))} waiting · ${all}` : NOT_COUNTED,
        testId: 'ri-des-kpi-designs',
      },
      {
        label: 'Frozen, not yet executed',
        value: dt ? countOf(dt.byStatus, 'Frozen') : null,
        unit: 'designs',
        caption: dt ? all : NOT_COUNTED,
        testId: 'ri-des-kpi-frozen',
      },
      {
        label: 'Critic passes recorded',
        value: pt ? countOf(pt.byStatus, 'Recorded') : null,
        caption: pt ? `${num(countOf(pt.byStatus, 'Failed'))} failed · ${all}` : NOT_COUNTED,
        tone: pt && countOf(pt.byStatus, 'Failed') > 0 ? 'warn' : undefined,
        testId: 'ri-des-kpi-passes',
      },
      {
        label: 'Resolutions blocking',
        value: rt ? rt.blocking : null,
        unit: 'resolutions',
        caption: rt ? `withheld, invalidated or missing review · ${all}` : NOT_COUNTED,
        tone: this.blocking() > 0 ? 'bad' : undefined,
        testId: 'ri-des-kpi-blocking',
      },
      {
        label: 'Unresolved reversing objections',
        value: rt ? rt.unresolvedReversing : null,
        unit: 'objections',
        caption: rt ? all : NOT_COUNTED,
        testId: 'ri-des-kpi-reversing',
      },
    ];
  });

  /** The engine's count time — the strip's as-of (the read time only when the engine sent no totals). */
  readonly kpiAsOf = computed(
    () =>
      this.designs().data?.totals?.computedAtUtc ??
      this.passes().data?.totals?.computedAtUtc ??
      this.resolutions().data?.totals?.computedAtUtc ??
      this.readAt(),
  );

  /** How a design row names its precedent: the key, "hidden from you" (engine `withheld`) or "no precedent". */
  precedentText(d: ResearchDesignSummary): { text: string; mono: boolean; muted: boolean } {
    if (d.precedentKey) return { text: d.precedentKey, mono: true, muted: false };
    if (d.precedentLink === 'withheld')
      return { text: 'hidden from you', mono: false, muted: true };
    if (d.precedentLink === 'none') return { text: 'no precedent', mono: false, muted: true };
    // An older engine without the field cannot tell the two apart.
    return { text: 'no precedent, or hidden from you', mono: false, muted: true };
  }

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParams ?? {};
    const inv = readStr(q, 'investigationId');
    if (inv && /^\d+$/.test(inv)) this.investigation = inv;
    this.designStatus = readStr(q, 'status');
    this.pass = readStr(q, 'pass');
    this.disposition = readStr(q, 'disposition');
    this.load();
    this.loadSuites();
    if (this.activity) {
      const sub = this.activity.changes('design').subscribe(() => {
        this.load(true);
        this.loadSuites(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  pageOf(key: ListKey): WritableSignal<number> {
    return key === 'designs'
      ? this.pageDesigns
      : key === 'passes'
        ? this.pagePasses
        : this.pageResolutions;
  }

  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }

  showing(key: ListKey, shown: number, total: number): string {
    return showingText(this.pageOf(key)(), PAGE, shown, total);
  }

  suiteFacts(s: ResearchDesignSuite): RkFact[] {
    return [
      {
        label: 'Cases by kind',
        value:
          Object.entries(s.casesByKind ?? {})
            .map(([k, n]) => `${k} ${n}`)
            .join(', ') || null,
        wide: true,
      },
      { label: 'Sealed', value: s.sealedCases, unit: 'cases' },
      { label: 'Retired', value: s.retiredCases, unit: 'cases' },
      { label: 'Frozen on', value: s.frozenOn },
      {
        label: 'Target',
        value: targetText(s.target),
        hint: 'Share of sealed cases graded correct.',
      },
      { label: 'Exit criterion', value: s.exitCriterion, wide: true },
      { label: 'Digest', value: shortSha(s.digest), mono: true, hint: s.digest },
    ];
  }

  /** Apply the investigation filter (the form's submit). */
  apply(): void {
    this.pageDesigns.set(1);
    this.pagePasses.set(1);
    this.pageResolutions.set(1);
    this.load();
  }

  clearInvestigation(): void {
    this.investigation = '';
    this.apply();
  }

  setFilter(key: ListKey, value: string): void {
    if (key === 'designs') this.designStatus = value ?? '';
    else if (key === 'passes') this.pass = value ?? '';
    else this.disposition = value ?? '';
    this.pageOf(key).set(1);
    this.syncUrl();
    this.loadList(key);
  }

  goPage(key: ListKey, n: number): void {
    this.pageOf(key).set(n);
    this.loadList(key);
  }

  private syncUrl(): void {
    if (!this.router || !this.route) return;
    writeQuery(this.router, this.route, {
      investigationId: this.investigationId(),
      status: this.designStatus || null,
      pass: this.pass || null,
      disposition: this.disposition || null,
    });
  }

  load(quiet = false): void {
    const t = this.investigation.trim();
    if (t && !/^[1-9]\d*$/.test(t)) {
      this.problem.set('The investigation id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    this.investigationId.set(t ? Number(t) : null);
    if (!quiet) this.syncUrl();
    this.refreshError.set(null);
    this.loadList('designs', quiet);
    this.loadList('passes', quiet);
    this.loadList('resolutions', quiet);
  }

  private pending = 0;

  loadList(key: ListKey, quiet = false): void {
    const investigationId = this.investigationId();
    const empty = (d: PagedData<unknown>) => !d?.data?.length;
    this.pending++;
    this.loading.set(true);
    const done = () => {
      if (--this.pending <= 0) {
        this.pending = 0;
        this.loading.set(false);
      }
    };
    const settle = <P extends PagedData<unknown>>(
      target: WritableSignal<PanelState<P>>,
      s: PanelState<P>,
    ) => {
      done();
      if (quiet && s.status !== 'ready' && s.status !== 'empty' && target().data) {
        this.refreshError.set(s.message ?? 'A list could not be refreshed.');
        return;
      }
      target.set(s);
      this.readAt.set(new Date().toISOString());
    };
    if (key === 'designs') {
      if (!quiet || !this.designs().data) this.designs.set(LOADING);
      this.api
        .designs({
          investigationId,
          status: this.designStatus || null,
          currentPage: this.pageDesigns(),
          itemCountPerPage: PAGE,
        })
        .subscribe({
          next: (r) =>
            settle(this.designs, envelopeState(r, 'The engine refused the designs.', empty)),
          error: (e) => settle(this.designs, failureState(e, 'Could not load the designs.')),
        });
    } else if (key === 'passes') {
      if (!quiet || !this.passes().data) this.passes.set(LOADING);
      this.api
        .criticPasses({
          investigationId,
          pass: this.pass || null,
          currentPage: this.pagePasses(),
          itemCountPerPage: PAGE,
        })
        .subscribe({
          next: (r) =>
            settle(this.passes, envelopeState(r, 'The engine refused the Critic passes.', empty)),
          error: (e) => settle(this.passes, failureState(e, 'Could not load the Critic passes.')),
        });
    } else {
      if (!quiet || !this.resolutions().data) this.resolutions.set(LOADING);
      this.api
        .criticResolutions({
          investigationId,
          disposition: this.disposition || null,
          currentPage: this.pageResolutions(),
          itemCountPerPage: PAGE,
        })
        .subscribe({
          next: (r) =>
            settle(
              this.resolutions,
              envelopeState(r, 'The engine refused the resolutions.', empty),
            ),
          error: (e) =>
            settle(this.resolutions, failureState(e, 'Could not load the resolutions.')),
        });
    }
  }

  loadSuites(quiet = false): void {
    if (!quiet || !this.suites().data) this.suites.set(LOADING);
    this.api.suites().subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The engine refused the suites.');
        if (quiet && s.status !== 'ready' && this.suites().data) {
          this.refreshError.set(s.message ?? 'The suites could not be refreshed.');
          return;
        }
        this.suites.set(s);
      },
      error: (e) => {
        if (quiet && this.suites().data) {
          this.refreshError.set(failureState(e, 'Could not load the suites.').message);
          return;
        }
        this.suites.set(failureState(e, 'Could not load the suites.'));
      },
    });
  }

  review(): void {
    const p: string[] = [];
    if (this.mode === 'realModel' && !/^[1-9]\d*$/.test(this.mandate.trim()))
      p.push('A real-model run is charged to a mandate: give its id.');
    if (this.label_.length > 64) p.push('The label is at most 64 characters.');
    this.runProblems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.confirming.set(true);
  }

  start(): void {
    if (this.typed().trim() !== 'RUN' || this.busy()) return;
    this.busy.set(true);
    this.api
      .startRun({
        suite: this.suite,
        mode: this.mode,
        label: this.label_.trim() || null,
        mandateId: this.mode === 'realModel' ? Number(this.mandate.trim()) : null,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.confirming.set(false);
          if (r?.status) {
            const id = Number(r.data);
            this.notice.set({
              tone: 'ok',
              text: `${r.message || 'Benchmark run queued.'} Run #${r.data}.`,
              ...(Number.isInteger(id) && id > 0 ? { runId: id } : {}),
            });
          } else if (r?.responseCode === '-202-approval')
            this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
          else this.notice.set({ tone: 'bad', text: r?.message || 'The engine refused the run.' });
        },
        error: (e) => {
          this.busy.set(false);
          this.confirming.set(false);
          this.notice.set({
            tone: 'bad',
            text: writeFailure(e, 'The engine refused the run.').message,
          });
        },
      });
  }
}
