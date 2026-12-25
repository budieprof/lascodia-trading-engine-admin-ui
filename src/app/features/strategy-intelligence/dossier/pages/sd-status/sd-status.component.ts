import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  num,
  ofTotal,
  ratioPct,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { SdStateComponent } from '../../components/sd-state/sd-state.component';
import { DOSSIER_AREA, situationState } from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import { RETIREMENT_SITUATIONS, type StrategyIntelligenceStatus } from '../../types/dossier.types';

interface SituationBar {
  key: string;
  n: number;
  share: string;
  width: number;
}

/**
 * Status (`GET lifecycle/status`, smx.read): is SX-4 running for us (platform / worker / organisation switches), how much
 * of the book has an admission record (and how much was backfilled), how many reviews await their mandatory response,
 * and the diagnoses by situation — all five plus insufficient evidence, in contract order, as shares of the diagnosed
 * reviews (the engine sends a count per situation; zero is shown as zero). Every figure links to the list it counts.
 */
@Component({
  selector: 'app-sd-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RefreshButtonComponent,
    SdStateComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
    '../../styles/sd.scss',
  ],
  styles: [
    `
      .bars {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .bars li {
        display: grid;
        grid-template-columns: minmax(150px, 230px) minmax(0, 1fr) auto;
        gap: 4px 10px;
        align-items: center;
        font-size: 12.5px;
      }
      .bars a {
        text-decoration: none;
      }
      .track {
        height: 10px;
        border-radius: 3px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        overflow: hidden;
      }
      .fill {
        height: 100%;
        border-radius: 0 3px 3px 0;
        background: var(--rk-tone-info);
      }
      .fill.t-ok {
        background: var(--rk-tone-ok);
      }
      .fill.t-warn {
        background: var(--rk-tone-warn);
      }
      .fill.t-bad {
        background: var(--rk-tone-bad);
      }
      .fill.t-neutral {
        background: var(--rk-tone-neutral);
      }
      .cnt {
        font-variant-numeric: tabular-nums;
        text-align: right;
        white-space: nowrap;
      }
      .go {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 16px;
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: 12.5px;
      }
      .go a {
        color: var(--accent);
        text-decoration: underline; /* links in text look like links (WCAG 1.4.1) */
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
        font-weight: 600;
      }
      @media (max-width: 560px) {
        .bars li {
          grid-template-columns: minmax(0, 1fr) auto;
        }
        .track {
          grid-column: 1 / -1;
          grid-row: 2;
        }
      }
    `,
  ],
  template: `
    @if (state().data; as s) {
      <rk-page-shell
        eyebrow="Status · lifecycle/status"
        [title]="title()"
        lede="Admission records, retirement reviews and rehabilitations are recorded by the engine on its own; this page reads what is there."
        [kpis]="kpis()"
        kpiLabel="Strategy intelligence at a glance"
        [asOf]="readAt()"
        [source]="'lifecycle/status · switch from ' + s.source"
        testId="sd-status"
      >
        <ng-container rkStatus>
          <rk-chip
            [state]="
              onOff(
                s.platformEnabled && s.workerEnabled && s.organisationEnabled,
                'Running',
                'Switched off'
              )
            "
          />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        @if (stale(); as m) {
          <p rkNotice class="notice notice--warn" role="status" data-testid="sd-stale">
            <span>Could not refresh: {{ m }} Showing the last answer.</span>
          </p>
        }

        <ul class="go" aria-label="Open the lists these figures count">
          <li>
            <a
              [routerLink]="[area, 'retirements']"
              [queryParams]="{ state: 'AwaitingMandatoryResponse' }"
              data-testid="sd-st-go-awaiting"
              >Reviews awaiting their mandatory response ({{
                num(s.reviewsAwaitingMandatoryResponse)
              }})</a
            >
          </li>
          <li>
            <a
              [routerLink]="[area, 'retirements']"
              [queryParams]="{ state: 'Diagnosed' }"
              data-testid="sd-st-go-diagnosed"
              >Diagnosed reviews ({{ num(s.reviewsDiagnosed) }})</a
            >
          </li>
          <li>
            <a
              [routerLink]="[area, 'admissions']"
              [queryParams]="{ backfilled: 'true' }"
              data-testid="sd-st-go-backfilled"
              >Backfilled admission records ({{ num(s.backfilledRecords) }})</a
            >
          </li>
          <li>
            <a [routerLink]="[area, 'rehabilitations']" data-testid="sd-st-go-rehabs"
              >Rehabilitations — every state ({{ num(s.openRehabilitations) }} open)</a
            >
          </li>
        </ul>

        <div class="sd-pairs">
          <rk-section
            title="Switches"
            hint="Each must be on for new records to be written."
            testId="sd-st-switches"
          >
            <rk-fact-grid [facts]="switchFacts()" [columns]="3" />
          </rk-section>

          <rk-section
            title="Diagnoses by situation"
            [count]="s.reviewsDiagnosed"
            countNoun="diagnosed reviews"
            hint="Shares of the diagnosed reviews, in contract order; insufficient evidence is never a retirement claim."
            testId="sd-st-situations"
          >
            <ul class="bars">
              @for (b of bars(); track b.key) {
                <li [attr.data-testid]="'sd-st-sit-' + b.key">
                  <a
                    [routerLink]="[area, 'retirements']"
                    [queryParams]="{ situation: b.key }"
                    [attr.aria-label]="
                      sit(b.key).label +
                      ': ' +
                      b.n +
                      ' of ' +
                      s.reviewsDiagnosed +
                      ' diagnosed reviews'
                    "
                    ><rk-chip [state]="sit(b.key)" size="sm"
                  /></a>
                  <span class="track" aria-hidden="true"
                    ><span
                      class="fill"
                      [class]="'fill t-' + sit(b.key).tone"
                      [style.width.%]="b.width"
                    ></span
                  ></span>
                  <span class="cnt"
                    >{{ b.n }}
                    <span class="muted">of {{ s.reviewsDiagnosed }} · {{ b.share }}</span></span
                  >
                </li>
              }
            </ul>
          </rk-section>
        </div>
        <p class="sd-note" data-testid="sd-st-coverage">
          {{ num(s.strategiesWithAdmissionRecord) }} of {{ num(s.strategies) }} strategies have an
          admission record; {{ num(uncovered()) }} have none yet (the engine lists no ids for those
          — open a strategy's dossier to see its own).
        </p>
      </rk-page-shell>
    } @else {
      <div class="panel__head">
        <h2>Status</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <app-sd-state
        [state]="state()"
        skeleton="kpis"
        [skeletonCount]="5"
        loadingLabel="Loading the status…"
        (retry)="load()"
      />
    }
  `,
})
export class SdStatusPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = DOSSIER_AREA;
  readonly num = num;
  readonly sit = situationState;
  readonly state = signal<PanelState<StrategyIntelligenceStatus>>(LOADING);
  readonly loading = signal(false);
  readonly readAt = signal<string | null>(null);
  readonly stale = signal<string | null>(null);
  readonly ready = computed(() => this.state().status === 'ready');
  readonly uncovered = computed(() => {
    const s = this.state().data;
    return s ? Math.max(0, s.strategies - s.strategiesWithAdmissionRecord) : 0;
  });

  readonly title = computed(() => {
    const s = this.state().data;
    if (!s) return 'Status';
    return s.platformEnabled && s.workerEnabled && s.organisationEnabled
      ? 'Strategy intelligence is recording for this organisation'
      : 'Strategy intelligence is switched off — nothing new is recorded';
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const s = this.state().data;
    if (!s) return [];
    return [
      {
        label: 'Admission record coverage',
        value: ofTotal(s.strategiesWithAdmissionRecord, s.strategies),
        caption: `${ratioPct(s.strategiesWithAdmissionRecord, s.strategies)} of strategies · ${num(
          Math.max(0, s.strategies - s.strategiesWithAdmissionRecord),
        )} without one`,
        testId: 'sd-st-covered',
      },
      {
        label: 'Backfilled records',
        value: num(s.backfilledRecords),
        unit: 'records',
        caption: 'reconstructed after the fact from what was recorded then',
      },
      {
        label: 'Awaiting mandatory response',
        value: num(s.reviewsAwaitingMandatoryResponse),
        unit: 'reviews',
        caption: 'the lifecycle’s protection acts first; not diagnosed yet',
        tone: s.reviewsAwaitingMandatoryResponse > 0 ? 'warn' : undefined,
        testId: 'sd-st-awaiting',
      },
      {
        label: 'Diagnosed',
        value: num(s.reviewsDiagnosed),
        unit: 'reviews',
        caption: 'one of five situations or insufficient evidence',
      },
      {
        label: 'Open rehabilitations',
        value: num(s.openRehabilitations),
        unit: 'proposals',
        caption: 'each a NEW paused draft, never a reactivation',
      },
    ];
  });

  readonly switchFacts = computed<RkFact[]>(() => {
    const s = this.state().data;
    if (!s) return [];
    return [
      { label: 'Platform', value: null, state: this.onOff(s.platformEnabled) },
      { label: 'Worker', value: null, state: this.onOff(s.workerEnabled) },
      {
        label: 'This organisation',
        value: null,
        state: this.onOff(s.organisationEnabled),
        aside: `source: ${s.source}`,
        testId: 'sd-st-enabled',
      },
    ];
  });

  readonly bars = computed<SituationBar[]>(() => {
    const s = this.state().data;
    if (!s) return [];
    const total = s.reviewsDiagnosed;
    // The engine sends a count per situation: a missing key is a situation with no diagnosis yet (0), in contract order.
    return RETIREMENT_SITUATIONS.map((key) => {
      const n = s.diagnosesBySituation[key] ?? 0;
      return {
        key,
        n,
        share: ratioPct(n, total),
        width: total > 0 ? Math.min(100, (n / total) * 100) : 0,
      };
    });
  });

  onOff(on: boolean, yes = 'On', no = 'Off') {
    return on ? { tone: 'ok' as const, label: yes } : { tone: 'neutral' as const, label: no };
  }

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('status')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    const keep = quiet && this.ready();
    if (!keep) this.state.set(LOADING);
    this.api.status().subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = envelopeState(r, 'The engine refused the status.', () => false);
        if (keep && next.status !== 'ready') {
          this.stale.set(next.message ?? 'the engine did not answer.');
          return;
        }
        this.stale.set(null);
        this.readAt.set(new Date().toISOString());
        this.state.set(next);
      },
      error: (e) => {
        this.loading.set(false);
        const next = failureState<StrategyIntelligenceStatus>(e, 'Could not load the status.');
        if (keep) {
          this.stale.set(next.message ?? 'the engine did not answer.');
          return;
        }
        this.state.set(next);
      },
    });
  }
}
