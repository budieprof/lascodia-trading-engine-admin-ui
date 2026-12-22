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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { SdAdmissionViewComponent } from '../../components/sd-admission-view/sd-admission-view.component';
import { SdEligibilityComponent } from '../../components/sd-eligibility/sd-eligibility.component';
import { SdRetirementViewComponent } from '../../components/sd-retirement-view/sd-retirement-view.component';
import {
  DOSSIER_AREA,
  REHAB_STATE_TONE,
  admissionVersions,
  words,
  withHidden,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import type { StrategyDossier } from '../../types/dossier.types';

/**
 * One strategy's dossier (`GET dossier/{strategyId}?asOf`, smx.read): admission record versions (newest first), retirement
 * reviews with their diagnosis, negative knowledge and reopen triggers (RI-10 stop links), rehabilitations with their
 * eligibility, and the timeline — "as of" an instant shows only what was known then. `-14` = hidden from you or does not exist (a hidden record is withheld whole).
 */
@Component({
  selector: 'app-sd-dossier',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    SdAdmissionViewComponent,
    SdRetirementViewComponent,
    SdEligibilityComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Strategy dossier{{ id() ? ' — #' + id() : '' }}</h2>
      @if (id()) {
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      }
    </div>
    <form class="filters" (ngSubmit)="open()" aria-label="Open a strategy's dossier">
      <label>
        Strategy id
        <input
          class="input"
          name="sid"
          inputmode="numeric"
          [(ngModel)]="strategy"
          data-testid="sd-d-strategy"
        />
      </label>
      <label>
        As of (UTC, optional)
        <input
          class="input"
          type="datetime-local"
          name="asof"
          [(ngModel)]="asOf"
          data-testid="sd-d-asof"
        />
      </label>
      <button type="submit" class="btn btn-sm" data-testid="sd-d-open">Open</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>

    @if (!id() && state().status === 'idle') {
      <p class="small muted" data-testid="sd-d-hint">Give a strategy id to read its dossier.</p>
    } @else {
      <app-rs-panel-state
        [state]="state()"
        (retry)="load()"
        emptyText="The engine returned nothing for this strategy."
      />
    }
    @if (state().data; as d) {
      <section class="panel" aria-labelledby="sd-d-h" data-testid="sd-d-summary">
        <h3 id="sd-d-h">
          <a [routerLink]="['/strategies', d.strategyId]">{{ d.name }}</a>
          <span class="small muted">{{ d.symbol }} {{ d.timeframe }}</span>
        </h3>
        <dl class="kv">
          <dt>Lifecycle</dt>
          <dd>
            {{ d.lifecycleStage }} · {{ d.status
            }}{{ d.pauseReason ? ' (' + d.pauseReason + ')' : '' }}
          </dd>
          @if (d.asOf) {
            <dt>As of</dt>
            <dd data-testid="sd-d-asof-shown">{{ utc(d.asOf) }} — only what was known then</dd>
          }
          @if (d.rehabilitationOf; as of) {
            <dt>Rehabilitation of</dt>
            <dd data-testid="sd-d-rehab-of">
              <a [routerLink]="[area, 'strategies', of.retiredStrategyId]"
                >retired strategy #{{ of.retiredStrategyId }}</a
              >
              — <a [routerLink]="[area, 'rehabilitations', of.id]">rehabilitation #{{ of.id }}</a
              >: {{ of.premise }}
            </dd>
          }
          <dt>Cross-capability (SX-6)</dt>
          <dd class="row" data-testid="sd-d-sx6">
            <a
              [routerLink]="['/strategy-intelligence/investigations']"
              [queryParams]="{ strategyId: d.strategyId }"
              data-testid="sd-d-investigations"
              >Investigations of this strategy</a
            >
            <a
              [routerLink]="['/strategy-intelligence/investigations/strategies', d.strategyId]"
              data-testid="sd-d-stitched"
              >Timeline across every capability</a
            >
            @if (canManage) {
              <a
                [routerLink]="['/strategy-intelligence/investigations/ask']"
                [queryParams]="{ strategyId: d.strategyId }"
                data-testid="sd-d-ask"
                >Ask why it weakened…</a
              >
            }
          </dd>
        </dl>
      </section>

      <section class="panel" aria-labelledby="sd-d-a-h" data-testid="sd-d-admissions">
        <h3 id="sd-d-a-h">Admission records ({{ d.admissions.length }} version(s))</h3>
        @for (a of versions(); track a.id) {
          <app-sd-admission-view [admission]="a" />
        } @empty {
          <p class="small">No admission record yet.</p>
        }
      </section>

      <section class="panel" aria-labelledby="sd-d-r-h" data-testid="sd-d-retirements">
        <h3 id="sd-d-r-h">Retirement reviews</h3>
        @for (r of d.retirements; track r.id) {
          <app-sd-retirement-view [review]="r" [canPropose]="canManage" />
        } @empty {
          <p class="small">No retirement review.</p>
        }
      </section>

      <section class="panel" aria-labelledby="sd-d-h-h" data-testid="sd-d-rehabilitations">
        <h3 id="sd-d-h-h">Rehabilitations</h3>
        <p class="small row">
          <a
            [routerLink]="[area, 'rehabilitations']"
            [queryParams]="{ retiredStrategyId: d.strategyId }"
            data-testid="sd-d-rehabs-of"
            >Rehabilitations of this strategy</a
          >
          <a
            [routerLink]="[area, 'rehabilitations']"
            [queryParams]="{ candidateStrategyId: d.strategyId }"
            data-testid="sd-d-rehabs-created"
            >The rehabilitation that created it</a
          >
        </p>
        @for (x of d.rehabilitations; track x.id) {
          <article class="panel" [attr.data-testid]="'sd-d-rehab-' + x.id">
            <h4>
              <a [routerLink]="[area, 'rehabilitations', x.id]">Rehabilitation #{{ x.id }}</a>
              <span class="pill" [class]="'pill tone-' + (rehabTone[x.state] ?? 'muted')">{{
                words(x.state)
              }}</span>
            </h4>
            <p>{{ x.premise }}</p>
            @if (x.candidateStrategyId) {
              <p class="small">
                New paused draft:
                <a [routerLink]="['/strategies', x.candidateStrategyId]"
                  >strategy #{{ x.candidateStrategyId }}</a
                >
              </p>
            }
            <app-sd-eligibility [eligibility]="x.eligibility" />
          </article>
        } @empty {
          <p class="small">No rehabilitation.</p>
        }
      </section>

      <section class="panel" aria-labelledby="sd-d-t-h">
        <h3 id="sd-d-t-h">Timeline</h3>
        <p class="small">
          The dossier's own records. For Studio, memory, Designer, Critic, portfolio, risk,
          execution and market in one place:
          <a
            [routerLink]="['/strategy-intelligence/investigations/strategies', d.strategyId]"
            data-testid="sd-d-timeline-stitched"
            >the stitched timeline</a
          >.
        </p>
        <ol class="plain" data-testid="sd-d-timeline">
          @for (t of d.timeline; track t.kind + t.id + t.atUtc) {
            <li>
              <span class="small muted">{{ utc(t.atUtc) }}</span>
              <span class="pill">{{ words(t.kind) }}</span> {{ t.title }}
            </li>
          }
        </ol>
      </section>
    }
  `,
})
export class SdDossierPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = DOSSIER_AREA;
  readonly utc = utc;
  readonly words = words;
  readonly rehabTone = REHAB_STATE_TONE;
  strategy = '';
  asOf = '';
  readonly id = signal<number | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<StrategyDossier>>(IDLE);
  readonly versions = computed(() => admissionVersions(this.state().data?.admissions ?? []));

  ngOnInit(): void {
    const snap = this.route.snapshot;
    const raw = snap.paramMap.get('strategyId');
    this.strategy = raw ?? '';
    const a = snap.queryParamMap.get('asOf');
    if (a) this.asOf = a.slice(0, 16);
    if (raw !== null) {
      const id = positiveId(raw);
      if (id === null)
        this.state.set({ status: 'notFound', data: null, message: 'No such strategy id.' });
      this.id.set(id);
      if (id !== null) this.load();
    }
    if (this.activity) {
      const sub = this.activity
        .changes('dossier')
        .subscribe(() => this.id() && !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  open(): void {
    const id = positiveId(this.strategy.trim());
    if (id === null) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    const asOf = asOfIso(this.asOf);
    void this.router.navigate([DOSSIER_AREA, 'strategies', id], {
      queryParams: asOf ? { asOf } : {},
    });
  }

  load(quiet = false): void {
    const id = this.id();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.dossier(id, asOfIso(this.asOf)).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(
          withHidden(
            envelopeState(r, 'The dossier could not be read.', () => false),
            'strategy',
          ),
        );
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(withHidden(failureState(e, 'The dossier could not be read.'), 'strategy'));
      },
    });
  }
}
