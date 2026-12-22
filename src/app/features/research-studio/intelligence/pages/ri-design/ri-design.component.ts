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
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';

import { DESIGN_STATUS_TONE, DISPOSITION_TONE } from '../../model/ri-design';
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

/**
 * RI-9 Design & critique (FR-27, FR-28): design records (the reason for a trial, frozen before any Execute tool spends
 * compute or exposure — status, rivals, distinct actions, feasibility, precedent hidden when the viewer may not see it),
 * the blind two-pass Critic's passes (pass 1 reconstructs the claim WITHOUT the recommendation; pass 2 challenges it),
 * the critique resolutions (deterministic checks first, then each objection's disposition), and the design / critic
 * benchmark suites — `intel.read`; queuing a benchmark run is `intel.admin`, confirmed. Every list may be narrowed to one
 * investigation (`?investigationId=`). The engine's loop visibility hides records of sealed or private research.
 */
@Component({
  selector: 'app-ri-design',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ConfirmDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Design &amp; critique</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      Every trial has a frozen design first; every recommendation passes a blind Critic, then a
      challenge, then deterministic checks. Optional observer view: the loop runs on its own.
    </p>
    <form class="filters" (ngSubmit)="load()" aria-label="Filter design and critique records">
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
      <label>
        Design status
        <select class="input" name="ds" [(ngModel)]="designStatus" data-testid="ri-des-status">
          <option value="">Any</option>
          @for (s of designStatuses; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <label>
        Pass
        <select class="input" name="pass" [(ngModel)]="pass" data-testid="ri-des-pass">
          <option value="">Both</option>
          <option value="Blind">Blind (pass 1)</option>
          <option value="Challenge">Challenge (pass 2)</option>
        </select>
      </label>
      <label>
        Disposition
        <select
          class="input"
          name="disp"
          [(ngModel)]="disposition"
          data-testid="ri-des-disposition"
        >
          <option value="">Any</option>
          @for (d of dispositions; track d) {
            <option [value]="d">{{ d }}</option>
          }
        </select>
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>

    <section class="panel" aria-labelledby="ri-des-d-h">
      <h3 id="ri-des-d-h">Design records</h3>
      <app-rs-panel-state [state]="designs()" (retry)="load()" emptyText="No design record." />
      @if (designs().data?.data?.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Design records">
          <table class="tbl" data-testid="ri-des-designs">
            <caption class="sr-only">
              Design records, newest first
            </caption>
            <thead>
              <tr>
                <th scope="col">Design</th>
                <th scope="col">Status</th>
                <th scope="col">Rivals · actions</th>
                <th scope="col">Precedent</th>
                <th scope="col">Investigation</th>
              </tr>
            </thead>
            <tbody>
              @for (d of designs().data!.data; track d.id) {
                <tr [attr.data-testid]="'ri-des-design-' + d.id">
                  <td>
                    <a [routerLink]="['/research-studio/intelligence/designs', d.id]"
                      >#{{ d.id }} {{ d.title }}</a
                    >
                  </td>
                  <td>
                    <span class="pill" [class]="'pill tone-' + dTone(d.status)">{{
                      d.status
                    }}</span>
                    @if (d.waitingFor) {
                      <div class="small">waiting for {{ d.waitingFor }}</div>
                    }
                  </td>
                  <td>
                    {{ d.rivalCount }} · {{ d.distinctActions
                    }}{{ d.feasible ? '' : ' · infeasible' }}
                  </td>
                  <td class="small">{{ d.precedentKey ?? 'none or hidden' }}</td>
                  <td>
                    @if (d.investigationId) {
                      <a
                        [routerLink]="[
                          '/research-studio/intelligence/investigations',
                          d.investigationId,
                        ]"
                        >#{{ d.investigationId }}</a
                      >
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="panel" aria-labelledby="ri-des-p-h">
      <h3 id="ri-des-p-h">Critic passes</h3>
      <app-rs-panel-state [state]="passes()" (retry)="load()" emptyText="No Critic pass." />
      @if (passes().data?.data?.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Critic passes">
          <table class="tbl" data-testid="ri-des-passes">
            <caption class="sr-only">
              Critic passes
            </caption>
            <thead>
              <tr>
                <th scope="col">Pass</th>
                <th scope="col">Status</th>
                <th scope="col">Investigation · iteration</th>
                <th scope="col">Independence</th>
                <th scope="col">Conclusion / agreement</th>
              </tr>
            </thead>
            <tbody>
              @for (p of passes().data!.data; track p.id) {
                <tr [attr.data-testid]="'ri-des-pass-' + p.id">
                  <td>
                    <a [routerLink]="['/research-studio/intelligence/critic-passes', p.id]"
                      >#{{ p.id }}
                      {{ p.pass === 'Blind' ? 'Blind (pass 1)' : 'Challenge (pass 2)' }}</a
                    >
                  </td>
                  <td>{{ p.status }}{{ p.failedReason ? ' — ' + p.failedReason : '' }}</td>
                  <td>
                    <a
                      [routerLink]="[
                        '/research-studio/intelligence/investigations',
                        p.investigationId,
                      ]"
                      >#{{ p.investigationId }}</a
                    >
                    · {{ p.iteration }}
                  </td>
                  <td class="small">
                    {{ p.independence }}{{ p.modelId ? ' · ' + p.modelId : '' }}
                  </td>
                  <td class="small">
                    {{
                      p.pass === 'Blind'
                        ? (p.provisionalConclusion ?? '—')
                        : p.agreesWithRecommendation === null
                          ? '—'
                          : p.agreesWithRecommendation
                            ? 'agrees'
                            : 'disagrees'
                    }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="panel" aria-labelledby="ri-des-r-h">
      <h3 id="ri-des-r-h">Critique resolutions</h3>
      <app-rs-panel-state
        [state]="resolutions()"
        (retry)="load()"
        emptyText="No critique resolution."
      />
      @if (resolutions().data?.data?.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Critique resolutions">
          <table class="tbl" data-testid="ri-des-resolutions">
            <caption class="sr-only">
              Critique resolutions
            </caption>
            <thead>
              <tr>
                <th scope="col">Resolution</th>
                <th scope="col">Disposition</th>
                <th scope="col">Investigation · iteration</th>
                <th scope="col">Unresolved reversing</th>
                <th scope="col">Reason</th>
              </tr>
            </thead>
            <tbody>
              @for (r of resolutions().data!.data; track r.id) {
                <tr [attr.data-testid]="'ri-des-resolution-' + r.id">
                  <td>
                    <a [routerLink]="['/research-studio/intelligence/critic-resolutions', r.id]"
                      >#{{ r.id }}</a
                    >
                  </td>
                  <td>
                    <span class="pill" [class]="'pill tone-' + rTone(r.disposition)">{{
                      r.disposition
                    }}</span>
                    @if (r.recommendationWithheld) {
                      <span class="pill tone-bad">recommendation withheld</span>
                    }
                  </td>
                  <td>
                    <a
                      [routerLink]="[
                        '/research-studio/intelligence/investigations',
                        r.investigationId,
                      ]"
                      >#{{ r.investigationId }}</a
                    >
                    · {{ r.iteration }}
                  </td>
                  <td>{{ r.unresolvedReversing }}</td>
                  <td class="small">{{ r.reason }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="panel" aria-labelledby="ri-des-s-h" data-testid="ri-des-suites">
      <h3 id="ri-des-s-h">Design and critic benchmark</h3>
      <app-rs-panel-state [state]="suites()" (retry)="loadSuites()" emptyText="No suite." />
      @for (s of suites().data ?? []; track s.suiteKey) {
        <p class="small" [attr.data-testid]="'ri-des-suite-' + s.suiteKey">
          <strong>{{ s.suiteKey }}</strong> v{{ s.version }} · {{ s.cases }} case(s) ({{
            byKind(s)
          }}) · {{ s.sealedCases }} sealed, {{ s.retiredCases }} retired ·
          {{ s.materialised ? 'materialised' : 'not materialised' }} · frozen {{ s.frozenOn }} ·
          exit: {{ s.exitCriterion }} (target {{ s.target }}) ·
          <code>{{ s.digest.slice(0, 12) }}</code>
        </p>
      }
      <p class="small">
        <a routerLink="/research-studio/intelligence/benchmark">Runs are listed under Benchmark.</a>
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
            <select class="input" name="suite" [(ngModel)]="suite" data-testid="ri-des-run-suite">
              <option value="design">Design</option>
              <option value="critic">Critic</option>
            </select>
          </label>
          <label>
            Mode
            <select class="input" name="mode" [(ngModel)]="mode" data-testid="ri-des-run-mode">
              <option value="offline">Offline (recorded responses)</option>
              <option value="realModel">Real model (spends a mandate)</option>
            </select>
          </label>
          @if (mode === 'realModel') {
            <label>
              Mandate id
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
            <input class="input" name="label" maxlength="64" [(ngModel)]="label" />
          </label>
          <button type="submit" class="btn btn-sm btn-primary" data-testid="ri-des-run-start">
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
            <span>{{ n.text }}</span>
          </p>
        }
      }
    </section>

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
      [loading]="busy()"
      [confirmDisabled]="typed().trim() !== 'RUN'"
      (confirm)="start()"
      (cancelled)="confirming.set(false)"
    >
      <app-typed-confirm word="RUN" [(typed)]="typed" />
    </app-confirm-dialog>
  `,
})
export class RiDesignPageComponent implements OnInit {
  private readonly api = inject(RiDesignApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.IntelAdmin);
  readonly designStatuses = DESIGN_STATUSES;
  readonly dispositions = CRITIC_DISPOSITIONS;
  investigation = '';
  designStatus = '';
  pass = '';
  disposition = '';
  suite: 'design' | 'critic' = 'design';
  mode: 'offline' | 'realModel' = 'offline';
  mandate = '';
  label = '';
  readonly typed = signal('');
  readonly problem = signal<string | null>(null);
  readonly runProblems = signal<string[]>([]);
  readonly loading = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly designs = signal<PanelState<PagedData<ResearchDesignSummary>>>(LOADING);
  readonly passes = signal<PanelState<PagedData<ResearchCriticPass>>>(LOADING);
  readonly resolutions = signal<PanelState<PagedData<ResearchCriticResolution>>>(LOADING);
  readonly suites = signal<PanelState<ResearchDesignSuite[]>>(LOADING);

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap.get('investigationId');
    if (q && /^\d+$/.test(q)) this.investigation = q;
    this.load();
    this.loadSuites();
    if (this.activity) {
      const sub = this.activity.changes('design').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  dTone(s: string): string {
    return DESIGN_STATUS_TONE[s] ?? 'muted';
  }
  rTone(s: string): string {
    return DISPOSITION_TONE[s] ?? 'muted';
  }
  byKind(s: ResearchDesignSuite): string {
    return Object.entries(s.casesByKind ?? {})
      .map(([k, n]) => `${k} ${n}`)
      .join(', ');
  }

  load(quiet = false): void {
    const t = this.investigation.trim();
    if (t && !/^[1-9]\d*$/.test(t)) {
      this.problem.set('The investigation id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    const investigationId = t ? Number(t) : null;
    this.loading.set(true);
    if (!quiet) {
      this.designs.set(LOADING);
      this.passes.set(LOADING);
      this.resolutions.set(LOADING);
    }
    let pending = 3;
    const done = () => {
      if (--pending === 0) this.loading.set(false);
    };
    const empty = (d: PagedData<unknown>) => !d?.data?.length;
    this.api
      .designs({ investigationId, status: this.designStatus || null, itemCountPerPage: 50 })
      .subscribe({
        next: (r) => (
          this.designs.set(envelopeState(r, 'The engine refused the designs.', empty)),
          done()
        ),
        error: (e) => (this.designs.set(failureState(e, 'Could not load the designs.')), done()),
      });
    this.api
      .criticPasses({ investigationId, pass: this.pass || null, itemCountPerPage: 50 })
      .subscribe({
        next: (r) => (
          this.passes.set(envelopeState(r, 'The engine refused the Critic passes.', empty)),
          done()
        ),
        error: (e) => (
          this.passes.set(failureState(e, 'Could not load the Critic passes.')),
          done()
        ),
      });
    this.api
      .criticResolutions({
        investigationId,
        disposition: this.disposition || null,
        itemCountPerPage: 50,
      })
      .subscribe({
        next: (r) => (
          this.resolutions.set(envelopeState(r, 'The engine refused the resolutions.', empty)),
          done()
        ),
        error: (e) => (
          this.resolutions.set(failureState(e, 'Could not load the resolutions.')),
          done()
        ),
      });
  }

  loadSuites(): void {
    this.api.suites().subscribe({
      next: (r) => this.suites.set(envelopeState(r, 'The engine refused the suites.')),
      error: (e) => this.suites.set(failureState(e, 'Could not load the suites.')),
    });
  }

  review(): void {
    const p: string[] = [];
    if (this.mode === 'realModel' && !/^[1-9]\d*$/.test(this.mandate.trim()))
      p.push('A real-model run is charged to a mandate: give its id.');
    if (this.label.length > 64) p.push('The label is at most 64 characters.');
    this.runProblems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.confirming.set(true);
  }

  start(): void {
    if (this.typed().trim() !== 'RUN') return;
    this.busy.set(true);
    this.api
      .startRun({
        suite: this.suite,
        mode: this.mode,
        label: this.label.trim() || null,
        mandateId: this.mode === 'realModel' ? Number(this.mandate.trim()) : null,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.confirming.set(false);
          if (r?.status)
            this.notice.set({
              tone: 'ok',
              text: `${r.message || 'Benchmark run queued.'} Run #${r.data}.`,
            });
          else if (r?.responseCode === '-202-approval')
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
