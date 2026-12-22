import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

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

import { RiScorecardComponent } from '../../components/ri-scorecard/ri-scorecard.component';
import { typedMatches } from '../../model/ri-logic';
import {
  CONCLUSION_TONE,
  PHASE_TONE,
  REGISTER_WORD,
  registerBody,
  registerProblems,
  words,
  type RegisterDraft,
} from '../../model/ri-method';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import {
  COMPARISON_PHASES,
  type ComparisonProtocol,
  type DirectorPolicy,
  type PolicyComparisonSummary,
  type ScorecardDocument,
  type ScorecardSummary,
} from '../../types/ri-method.types';

/**
 * RI-11 method learning (FR-32, FR-33; roadmap L1–L4): the predeclared comparison protocol and its EXTERNAL exit status (it
 * starts with the first House run after release — never backdated), the three-forecast scorecard computed now, the Director
 * comparisons, the Director policy with every version (adoption, automatic reversion and its signal, retry eligibility) and the
 * published daily scorecards. Everything `intel.read`; registering a comparison from the committed template is `intel.admin`
 * (reason + typed REGISTER; `-11` while RI-11 is off or another comparison is open). Observer view: the loop never waits.
 */
@Component({
  selector: 'app-ri-method',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
    RiScorecardComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Method learning</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small">
      <a routerLink="/research-studio/intelligence/method/decisions"
        >The decision population (every recorded decision, its follow-ups and scores)</a
      >
    </p>

    <section class="panel" aria-labelledby="ri-ml-p-h" data-testid="ri-ml-protocol">
      <h3 id="ri-ml-p-h">The Director comparison protocol</h3>
      <app-rs-panel-state [state]="protocol()" (retry)="loadProtocol()" />
      @if (protocol().data; as p) {
        <p class="notice notice--info" role="note" data-testid="ri-ml-exit">
          <span>{{ p.exitStatus }}</span>
        </p>
        <dl class="kv">
          <dt>Protocol</dt>
          <dd>
            {{ p.key }} ({{ p.schema }}) · digest
            <code data-testid="ri-ml-digest">{{ p.templateDigest }}</code>
          </dd>
          <dt>Sample size</dt>
          <dd>
            {{ p.familiesPerArm }} families per arm × {{ p.arms }} arms · replication cohort
            {{ p.replicationFamiliesPerArm }} per arm
          </dd>
          <dt>Switches</dt>
          <dd data-testid="ri-ml-switches">
            method learning {{ p.enabled ? 'on' : 'off' }} · shadow challenger
            {{ p.shadowChallenger ? 'on' : 'off' }} · prospective assignment
            {{ p.prospectiveAssignment ? 'on' : 'off' }} · automatic reversion
            {{ p.automaticReversion ? 'on' : 'off' }}
          </dd>
        </dl>
        @for (v of p.validationProblems; track v) {
          <p class="small bad" role="alert">{{ v }}</p>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-ml-s-h" data-testid="ri-ml-scorecard">
      <h3 id="ri-ml-s-h">The three-forecast scorecard (computed now)</h3>
      <form class="filters" (ngSubmit)="loadScorecard()" aria-label="Scorecard window">
        <label>
          From (UTC)
          <input
            class="input"
            type="datetime-local"
            name="from"
            [(ngModel)]="from"
            data-testid="ri-ml-from"
          />
        </label>
        <label>
          To (UTC)
          <input
            class="input"
            type="datetime-local"
            name="to"
            [(ngModel)]="to"
            data-testid="ri-ml-to"
          />
        </label>
        <button type="submit" class="btn btn-sm">Compute</button>
        @if (windowProblem()) {
          <span class="small bad" role="alert">{{ windowProblem() }}</span>
        }
      </form>
      <app-rs-panel-state [state]="scorecard()" (retry)="loadScorecard()" />
      @if (scorecard().data; as d) {
        <app-ri-scorecard [doc]="d" />
      }
    </section>

    <section class="panel" aria-labelledby="ri-ml-c-h" data-testid="ri-ml-comparisons">
      <h3 id="ri-ml-c-h">Director comparisons</h3>
      <label class="small">
        Phase
        <select
          class="input"
          [(ngModel)]="phase"
          (ngModelChange)="loadComparisons()"
          data-testid="ri-ml-phase"
          aria-label="Comparison phase"
        >
          <option value="">Any</option>
          @for (p of phases; track p) {
            <option [value]="p">{{ words(p) }}</option>
          }
        </select>
      </label>
      <app-rs-panel-state
        [state]="comparisons()"
        (retry)="loadComparisons()"
        emptyText="No comparison registered yet."
      />
      @if (comparisons().data?.data?.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Director comparisons">
          <table class="tbl">
            <caption class="sr-only">
              Director comparisons, newest first
            </caption>
            <thead>
              <tr>
                <th scope="col">Comparison</th>
                <th scope="col">Phase</th>
                <th scope="col">Incumbent vs challenger</th>
                <th scope="col">Registered</th>
              </tr>
            </thead>
            <tbody>
              @for (c of comparisons().data!.data; track c.id) {
                <tr [attr.data-testid]="'ri-ml-comparison-' + c.id">
                  <td>
                    <a [routerLink]="['/research-studio/intelligence/method/comparisons', c.id]"
                      >#{{ c.id }} {{ c.title || c.key }}</a
                    >
                  </td>
                  <td>
                    <span class="pill" [class]="'pill tone-' + (phaseTone[c.phase] ?? 'muted')">{{
                      words(c.phase)
                    }}</span>
                    @if (c.conclusion !== 'None') {
                      <span
                        class="pill"
                        [class]="'pill tone-' + (conclusionTone[c.conclusion] ?? 'muted')"
                        >{{ words(c.conclusion) }}</span
                      >
                    }
                  </td>
                  <td class="small">{{ c.incumbentPolicyKey }} vs {{ c.challengerPolicyKey }}</td>
                  <td class="small">{{ c.registeredAtUtc }} UTC</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="panel" aria-labelledby="ri-ml-pol-h" data-testid="ri-ml-policy">
      <h3 id="ri-ml-pol-h">The Director policy and its reversions</h3>
      <app-rs-panel-state [state]="policy()" (retry)="loadPolicy()" />
      @if (policy().data; as pol) {
        <p>
          Active: <strong data-testid="ri-ml-active">{{ pol.activePolicyKey }}</strong>
          {{
            pol.defaultIncumbent
              ? '(the engine’s own ranking — no challenger adopted)'
              : '(an adopted challenger)'
          }}
        </p>
        @if (pol.versions.length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Director policy versions">
            <table class="tbl" data-testid="ri-ml-versions">
              <caption class="sr-only">
                Every Director policy version, nothing deleted
              </caption>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Status</th>
                  <th scope="col">Why</th>
                  <th scope="col">Reversion signal</th>
                  <th scope="col">Active</th>
                </tr>
              </thead>
              <tbody>
                @for (v of pol.versions; track v.id) {
                  <tr [attr.data-testid]="'ri-ml-version-' + v.id">
                    <th scope="row">
                      v{{ v.versionNumber }} {{ v.policyKey }}
                      <code class="small">{{ v.policyDigest.slice(0, 12) }}</code>
                    </th>
                    <td>
                      <span
                        class="pill"
                        [class.tone-bad]="v.status === 'Reverted'"
                        [class.tone-ok]="v.status === 'Active'"
                        >{{ v.status }}</span
                      >
                    </td>
                    <td class="small">
                      {{ v.reason
                      }}{{ v.comparisonId ? ' (comparison #' + v.comparisonId + ')' : '' }}
                    </td>
                    <td class="small">
                      {{ v.revertSignal === 'None' ? '—' : words(v.revertSignal) }}
                      @if (v.retryEligibleAfterUtc) {
                        <div>retry eligible after {{ v.retryEligibleAfterUtc }} UTC</div>
                      }
                    </td>
                    <td class="small">{{ v.activatedAtUtc }} → {{ v.endedAtUtc ?? 'now' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-ml-pub-h" data-testid="ri-ml-published">
      <h3 id="ri-ml-pub-h">Published daily scorecards</h3>
      <app-rs-panel-state
        [state]="published()"
        (retry)="loadPublished()"
        emptyText="No scorecard published yet."
      />
      @if (published().data?.data?.length) {
        <ul class="plain">
          @for (s of published().data!.data; track s.id) {
            <li class="small">
              <a [routerLink]="['/research-studio/intelligence/method/scorecards', s.id]">{{
                s.period
              }}</a>
              — {{ s.decisions }} decisions, {{ s.scored }} scored, {{ s.missing }} missing,
              {{ s.pending }} pending ·
              <code>{{ s.contentDigest.slice(0, 12) }}</code>
            </li>
          }
        </ul>
      }
    </section>

    @if (canAdmin) {
      <section class="panel" aria-labelledby="ri-ml-r-h">
        <h3 id="ri-ml-r-h">Register a comparison (intel.admin)</h3>
        <p class="small muted">
          Optional: the worker registers the House comparison itself. Registers from the committed
          template now — never backdated; one open comparison at a time.
        </p>
        <form
          class="filters"
          (ngSubmit)="review()"
          data-testid="ri-ml-register-form"
          aria-label="Register a comparison"
        >
          <label>
            Key (optional)
            <input
              class="input"
              name="key"
              maxlength="64"
              [(ngModel)]="draft.key"
              data-testid="ri-ml-key"
            />
          </label>
          <label>
            Fresh evidence after (UTC, optional)
            <input
              class="input"
              type="datetime-local"
              name="fresh"
              [(ngModel)]="draft.freshEvidenceAfterUtc"
            />
          </label>
          <button type="submit" class="btn btn-sm btn-primary" data-testid="ri-ml-register">
            Register…
          </button>
        </form>
        @for (p of formProblems(); track p) {
          <p class="small bad" role="alert">{{ p }}</p>
        }
        @if (notice(); as n) {
          <p
            class="notice"
            [class]="'notice notice--' + n.tone"
            role="status"
            data-testid="ri-ml-notice"
          >
            <span>{{ n.text }}</span>
          </p>
        }
      </section>
    }

    <app-rs-reason-dialog
      [open]="confirming()"
      title="Register a Director comparison?"
      message="The comparison is registered from the committed template with its digest; its shadow phase starts on the next cycle."
      confirmLabel="Register"
      [problems]="confirmProblems()"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="register()"
      (cancelled)="confirming.set(false)"
    >
      <app-typed-confirm [word]="word" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class RiMethodPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.IntelAdmin);
  readonly phases = COMPARISON_PHASES;
  readonly phaseTone = PHASE_TONE;
  readonly conclusionTone = CONCLUSION_TONE;
  readonly words = words;
  readonly word = REGISTER_WORD;
  from = '';
  to = '';
  phase = '';
  draft: RegisterDraft = { key: '', freshEvidenceAfterUtc: '' };

  readonly loading = signal(false);
  readonly windowProblem = signal<string | null>(null);
  readonly protocol = signal<PanelState<ComparisonProtocol>>(LOADING);
  readonly scorecard = signal<PanelState<ScorecardDocument>>(LOADING);
  readonly comparisons = signal<PanelState<PagedData<PolicyComparisonSummary>>>(LOADING);
  readonly policy = signal<PanelState<DirectorPolicy>>(LOADING);
  readonly published = signal<PanelState<PagedData<ScorecardSummary>>>(LOADING);
  readonly formProblems = signal<string[]>([]);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('method').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  confirmProblems(): string[] {
    const p = registerProblems(this.draft);
    if (!typedMatches(this.typed(), REGISTER_WORD)) p.push(`Type ${REGISTER_WORD} to confirm.`);
    return p;
  }

  load(quiet = false): void {
    this.loadProtocol(quiet);
    this.loadScorecard(quiet);
    this.loadComparisons(quiet);
    this.loadPolicy(quiet);
    this.loadPublished(quiet);
  }

  loadProtocol(quiet = false): void {
    if (!quiet) this.protocol.set(LOADING);
    this.api.protocol().subscribe({
      next: (r) => this.protocol.set(envelopeState(r, 'The engine refused the protocol.')),
      error: (e) => this.protocol.set(failureState(e, 'Could not load the protocol.')),
    });
  }

  loadScorecard(quiet = false): void {
    const iso = (s: string) => (s.trim() ? new Date(`${s.trim()}Z`).toISOString() : null);
    let f: string | null = null;
    let t: string | null = null;
    try {
      f = iso(this.from);
      t = iso(this.to);
    } catch {
      this.windowProblem.set('Give the window as dates and times.');
      return;
    }
    if (f && t && t <= f) {
      this.windowProblem.set('The end must be after the start.');
      return;
    }
    this.windowProblem.set(null);
    if (!quiet) this.scorecard.set(LOADING);
    this.loading.set(true);
    this.api.scorecard(f, t).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.scorecard.set(envelopeState(r, 'The engine refused the scorecard.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.scorecard.set(failureState(e, 'Could not compute the scorecard.'));
      },
    });
  }

  loadComparisons(quiet = false): void {
    if (!quiet) this.comparisons.set(LOADING);
    this.api.comparisons(this.phase || null).subscribe({
      next: (r) =>
        this.comparisons.set(
          envelopeState(r, 'The engine refused the comparisons.', (d) => !d?.data?.length),
        ),
      error: (e) => this.comparisons.set(failureState(e, 'Could not load the comparisons.')),
    });
  }

  loadPolicy(quiet = false): void {
    if (!quiet) this.policy.set(LOADING);
    this.api.policy().subscribe({
      next: (r) => this.policy.set(envelopeState(r, 'The engine refused the policy.', () => false)),
      error: (e) => this.policy.set(failureState(e, 'Could not load the policy.')),
    });
  }

  loadPublished(quiet = false): void {
    if (!quiet) this.published.set(LOADING);
    this.api.scorecards().subscribe({
      next: (r) =>
        this.published.set(
          envelopeState(r, 'The engine refused the scorecards.', (d) => !d?.data?.length),
        ),
      error: (e) => this.published.set(failureState(e, 'Could not load the scorecards.')),
    });
  }

  review(): void {
    const p = registerProblems(this.draft);
    this.formProblems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.error.set(null);
    this.confirming.set(true);
  }

  register(): void {
    if (this.confirmProblems().length) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.registerComparison(registerBody(this.draft)).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status) {
          this.confirming.set(false);
          this.draft = { key: '', freshEvidenceAfterUtc: '' };
          this.notice.set({ tone: 'ok', text: r.message || `Comparison #${r.data} registered.` });
          this.loadComparisons(true);
        } else if (r?.responseCode === '-202-approval') {
          this.confirming.set(false);
          this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
        } else {
          this.error.set(r?.message || 'The engine refused the registration.');
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(writeFailure(e, 'The engine refused the registration.').message);
      },
    });
  }
}
