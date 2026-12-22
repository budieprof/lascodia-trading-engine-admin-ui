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

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { LEVELS, TIGHTEN_WORD, ceilingProblems, ceilingSourceText } from '../../model/pi-govern';
import type { PortfolioAuthorityCeiling } from '../../types/pi-govern.types';
import { typedBlocked, typedWordProblems, utc } from '../../model/pi-logic';
import { calibrationText, criteriaRows } from '../../model/pi-observe';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiGovernApiService, PiObserveApiService } from '../../services/pi-observe-api.service';
import type {
  AuthorityLevel,
  PortfolioAuthority,
  PortfolioAuthorityEvaluation,
} from '../../types/pi-observe.types';

const PAGE = 20;

/**
 * The organisation's portfolio authority (PI-5 §8.3 P2, `GET authority` + `GET authority/evaluations`): the latest RECORDED
 * evaluation, the verdict as it would be computed now (not recorded), every criterion with its measure and bar, the
 * demotion triggers, the calibration and the append-only P2 evaluation history. Granting P2 only enables the Shadow
 * disposition. `portfolio.admin` may TIGHTEN the organisation's own ceiling (`PUT admin/level`, PI-6; never a raise) — it
 * bounds what may be applied to live accounts.
 */
@Component({
  selector: 'app-pi-authority',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    PanelStateComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Authority</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="pi-au-notice"
      >
        <span>{{ n.text }}</span>
      </p>
    }
    @if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-au-unavailable">
        <strong>Not available yet.</strong> This engine does not serve the PI-5 authority yet.
      </p>
    } @else {
      <app-rs-panel-state [state]="panel()" (retry)="load()" />
    }
    @if (authority(); as a) {
      <section class="panel" aria-labelledby="pi-au-now-h" data-testid="pi-au-current">
        <h3 id="pi-au-now-h">
          Earned now: {{ a.current.earnedLevel }}
          <span
            class="pill"
            [class.tone-ok]="a.current.p2Eligible"
            [class.tone-muted]="!a.current.p2Eligible"
            >{{ a.current.p2Eligible ? 'P2 eligible' : 'P2 not earned' }}</span
          >
          @if (a.current.demoted) {
            <span class="pill tone-bad">demoted</span>
          }
        </h3>
        <p class="small muted">
          Computed now, not recorded · platform ceiling {{ a.maxLevel }} · {{ a.note }}
        </p>
        <p class="small">
          {{ a.current.scoredProposals }} proposal(s) scored at their horizon ·
          {{ a.current.nonProspectiveExcluded }} not prospective (excluded) ·
          {{ a.current.duplicateProposalsExcluded }} repeated (counted once)
        </p>
        <p class="small" data-testid="pi-au-calibration">Calibration: {{ calibration(a) }}</p>
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Criteria for P2">
          <table class="tbl" data-testid="pi-au-criteria">
            <caption class="sr-only">
              Every criterion with its measure, bar and denominator
            </caption>
            <thead>
              <tr>
                <th scope="col">Criterion</th>
                <th scope="col">Measured</th>
                <th scope="col">Bar</th>
                <th scope="col">Met</th>
              </tr>
            </thead>
            <tbody>
              @for (c of a.current.criteria; track c.key) {
                <tr [attr.data-testid]="'pi-au-c-' + c.key">
                  <th scope="row">
                    {{ c.statement }} <code class="small">{{ c.key }}</code>
                  </th>
                  <td>
                    {{ c.measured
                    }}{{ (c.denominator ?? null) !== null ? ' (n = ' + c.denominator + ')' : '' }}
                  </td>
                  <td>{{ c.bar }}</td>
                  <td [class.bad]="!c.met">{{ c.met ? 'yes' : 'no' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (a.current.demotion.length) {
          <h4>Demotion triggers</h4>
          <ul class="plain" data-testid="pi-au-demotion">
            @for (c of a.current.demotion; track c.key) {
              <li [class.bad]="c.met">
                {{ c.statement }}: {{ c.measured }} (bar {{ c.bar }}){{ c.met ? ' — fired' : '' }}
              </li>
            }
          </ul>
        }
        @for (r of a.current.reasons; track $index) {
          <p class="small">{{ r }}</p>
        }
        @if (a.recorded; as rec) {
          <p class="small muted" data-testid="pi-au-recorded">
            Last recorded {{ utc(rec.evaluatedAtUtc) }}: {{ rec.earnedLevel
            }}{{ rec.previousLevel ? ' (was ' + rec.previousLevel + ')' : '' }}
          </p>
        } @else {
          <p class="small muted" data-testid="pi-au-recorded">No evaluation recorded yet.</p>
        }
      </section>
    }

    <section class="panel" aria-labelledby="pi-au-hist-h" data-testid="pi-au-history">
      <h3 id="pi-au-hist-h">P2 evaluation history</h3>
      <app-rs-panel-state
        [state]="historyPanel()"
        (retry)="loadHistory()"
        emptyText="No evaluation recorded yet."
      />
      @if (history().length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="P2 evaluation history">
          <table class="tbl">
            <caption class="sr-only">
              Recorded evaluations, newest first · times in UTC
            </caption>
            <thead>
              <tr>
                <th scope="col">Evaluated</th>
                <th scope="col">Level</th>
                <th scope="col">Change</th>
                <th scope="col">Scored proposals</th>
                <th scope="col">Calibration</th>
                <th scope="col">Quantity violations</th>
                <th scope="col">Unmet criteria</th>
              </tr>
            </thead>
            <tbody>
              @for (e of history(); track e.id) {
                <tr [attr.data-testid]="'pi-au-eval-' + e.id">
                  <td>{{ utc(e.evaluatedAtUtc) }}</td>
                  <td>{{ e.earnedLevel }}</td>
                  <td>
                    {{ e.promoted ? 'promoted' : e.demoted ? 'demoted' : '—'
                    }}{{ e.previousLevel ? ' (was ' + e.previousLevel + ')' : '' }}
                  </td>
                  <td>{{ e.scoredProposals }} ({{ e.nonProspectiveExcluded }} excluded)</td>
                  <td>
                    {{ e.calibrationWithinTolerance ? 'within tolerance' : 'outside tolerance' }}
                  </td>
                  <td [class.bad]="e.quantityViolations > 0">{{ e.quantityViolations }}</td>
                  <td class="small">{{ unmet(e) }}</td>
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

    @if (canAdmin) {
      <section class="panel" aria-labelledby="pi-au-ceil-h" data-testid="pi-au-ceiling">
        <h3 id="pi-au-ceil-h">Organisation ceiling (portfolio.admin)</h3>
        <p class="notice notice--warn" role="note">
          <span
            ><strong>Affects live accounts:</strong> the ceiling bounds the authority every account
            may hold — lowering it below P3 stops further governed changes to live allocations. It
            can only be TIGHTENED here (never raised).</span
          >
        </p>
        @if (ceiling(); as c) {
          <dl class="kv" data-testid="pi-au-in-force">
            <dt>In force</dt>
            <dd>
              <strong data-testid="pi-au-in-force-level">{{ c.ceiling.inForce }}</strong> ({{
                source(c.ceiling.inForceSource)
              }})
            </dd>
            <dt>Platform</dt>
            <dd>
              {{ c.ceiling.platformCeiling }} · {{ source(c.ceiling.platformCeilingSource) }}
              <code class="small">{{ c.ceiling.platformCeilingKey }}</code>
            </dd>
            <dt>Organisation</dt>
            <dd>
              {{ c.ceiling.organisationCeiling }} ·
              {{ source(c.ceiling.organisationCeilingSource) }} — base
              {{ c.ceiling.organisationBaseCeiling }} ({{
                source(c.ceiling.organisationBaseCeilingSource)
              }}{{ c.ceiling.isHouse ? ', House' : '' }})
            </dd>
            <dt>P3 opt-in</dt>
            <dd>
              {{ c.ceiling.optIn ? 'yes' : 'no' }} · {{ source(c.ceiling.optInSource) }}
              <code class="small">{{ c.ceiling.optInKey }}</code>
            </dd>
            <dt>Your own ceiling</dt>
            <dd>
              {{ c.ceiling.ownCeiling }} · {{ source(c.ceiling.ownCeilingSource) }}
              <code class="small">{{ c.ceiling.ownCeilingKey }}</code>
            </dd>
            <dt>Govern</dt>
            <dd>{{ c.governEnabled ? 'ON' : 'off' }} — {{ c.governDetail }}</dd>
          </dl>
          <p class="small muted">{{ c.note }}</p>
        } @else {
          @if (ceilingState().status === 'unavailable') {
            <p class="small" role="status" data-testid="pi-au-in-force-unavailable">
              This engine does not report the ceiling in force: nothing can be tightened here.
            </p>
          } @else {
            <app-rs-panel-state [state]="ceilingPanel()" (retry)="loadCeiling()" />
          }
        }
        <form
          class="filters"
          (ngSubmit)="openCeiling()"
          aria-label="Tighten the organisation ceiling"
        >
          <label>
            New ceiling
            <select class="input" name="level" [(ngModel)]="level" data-testid="pi-au-level">
              @for (l of levels; track l) {
                <option [value]="l">{{ l }}</option>
              }
            </select>
          </label>
          <button type="submit" class="btn btn-sm btn-destructive" data-testid="pi-au-level-open">
            Tighten…
          </button>
        </form>
        @for (p of formProblems(); track p) {
          <p class="small bad" role="alert">{{ p }}</p>
        }
      </section>
    }

    <app-rs-reason-dialog
      [open]="confirming()"
      [title]="'Tighten the organisation ceiling to ' + level + '?'"
      message="This changes what may be applied to LIVE accounts' allocations. It is audited and risk-sensitive; raising it again is not possible here."
      confirmLabel="Tighten"
      tone="danger"
      [max]="500"
      [problems]="confirmProblems()"
      [blocked]="confirmBlocked()"
      [focusCancel]="true"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="setCeiling($event)"
      (cancelled)="confirming.set(false)"
    >
      <app-typed-confirm [word]="word" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class PiAuthorityPageComponent implements OnInit {
  private readonly api = inject(PiObserveApiService);
  private readonly govern = inject(PiGovernApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.PortfolioAdmin);
  readonly levels = LEVELS;
  readonly word = TIGHTEN_WORD;
  readonly utc = utc;
  level: AuthorityLevel = 'P1';
  readonly loading = signal(false);
  readonly state = signal<PiState<PortfolioAuthority>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly authority = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  /** `GET admin/level`: the ceiling IN FORCE with every part's source — the exact basis of the tighten-only check. */
  readonly ceilingState = signal<PiState<PortfolioAuthorityCeiling>>(LOADING);
  readonly ceiling = computed(() =>
    this.ceilingState().status === 'ready' ? this.ceilingState().data : null,
  );
  readonly source = ceilingSourceText;
  readonly ceilingPanel = computed(() => asPanel(this.ceilingState()));
  readonly historyState = signal<PiState<PagedData<PortfolioAuthorityEvaluation>>>(LOADING);
  readonly historyPanel = computed(() => asPanel(this.historyState()));
  readonly history = computed(() =>
    this.historyState().status === 'ready' ? (this.historyState().data?.data ?? []) : [],
  );
  readonly page = signal(1);
  readonly pages = computed(() =>
    Math.max(1, Math.ceil((this.historyState().data?.pager?.totalItemCount ?? 0) / PAGE)),
  );
  readonly formProblems = signal<string[]>([]);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly confirmProblems = computed(() => typedWordProblems(this.typed(), TIGHTEN_WORD));
  readonly confirmBlocked = computed(() => typedBlocked(this.typed(), TIGHTEN_WORD));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('authority').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  calibration(a: PortfolioAuthority): string {
    return calibrationText(a.current.calibration);
  }

  unmet(e: PortfolioAuthorityEvaluation): string {
    const u = criteriaRows(e.criteria).filter((c) => !c.met);
    return u.length ? u.map((c) => c.key).join(', ') : 'none';
  }

  go(p: number): void {
    this.page.set(p);
    this.loadHistory();
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.authority().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(piEnvelope(r, 'The engine refused the authority.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the authority.'));
      },
    });
    this.loadHistory();
    this.loadCeiling();
  }

  loadCeiling(): void {
    this.govern.level().subscribe({
      next: (r) =>
        this.ceilingState.set(
          piEnvelope(r, 'The engine refused the ceiling in force.', () => false),
        ),
      error: (e) => this.ceilingState.set(piFailure(e, 'Could not load the ceiling in force.')),
    });
  }

  loadHistory(): void {
    this.api.authorityEvaluations(this.page(), PAGE).subscribe({
      next: (r) =>
        this.historyState.set(
          piEnvelope(r, 'The engine refused the evaluations.', (d) => !d?.data?.length),
        ),
      error: (e) => this.historyState.set(piFailure(e, 'Could not load the evaluations.')),
    });
  }

  openCeiling(): void {
    // The reason and the typed word are asked in the dialog; here only the tighten-only rule, against the ceiling IN FORCE.
    const p = ceilingProblems(this.ceiling()?.ceiling.inForce, this.level, 'reason', TIGHTEN_WORD);
    this.formProblems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.error.set(null);
    this.confirming.set(true);
  }

  setCeiling(reason: string): void {
    if (this.confirmProblems().length || this.confirmBlocked()) return;
    this.busy.set(true);
    this.error.set(null);
    this.govern.setCeiling({ level: this.level, reason }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status) {
          this.confirming.set(false);
          this.notice.set({
            tone: 'ok',
            text: r.message || `The organisation ceiling is now ${r.data ?? this.level}.`,
          });
          this.load(true);
        } else if (r?.responseCode === '-202-approval') {
          this.confirming.set(false);
          this.notice.set({
            tone: 'warn',
            text: r.message || 'Sent for approval: a second person must approve it.',
          });
        } else {
          this.error.set(r?.message || 'The engine refused the ceiling.');
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(writeFailure(e, 'The engine refused the ceiling.').message);
      },
    });
  }
}
