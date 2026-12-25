import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  type RkKpi,
} from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  attemptState,
  failureGroups,
  failureKindText,
  withUnavailableText,
} from '../../model/pi-govern-view';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import type { FailureResponse } from '../../types/pi-govern.types';

/** The guarantees common to every failure (engine FR-P22), shown once as chips above the catalogue. */
const GUARANTEES = [
  'At most one effective change per decision',
  'Never more than the capacity',
  'Never an order',
  'A complete audit trail',
];

/**
 * FR-P22 (`GET govern/failure-behaviours`, portfolio.read): one defined, tested response per failure of governed
 * application, as a reference catalogue grouped by outcome. Each entry: the failure kind, its outcome, whether protective
 * management (exits, stops) is affected — bad tone when it is — and, expanded, what should happen, the response and the
 * test that proves it. Read only.
 */
@Component({
  selector: 'app-pi-failure-behaviours',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PiStateComponent,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .guarantees {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .list {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .item {
        border-top: 1px solid var(--rk-hairline);
      }
      .item:first-child {
        border-top: 0;
      }
      .item summary {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
        padding: 8px 14px;
        cursor: pointer;
        min-width: 0;
      }
      .kind {
        font-weight: 600;
        font-size: 13px;
      }
      .resp {
        flex: 1 1 260px;
        min-width: 0;
        font-size: 12.5px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .body {
        padding: 0 14px 10px 28px;
        font-size: 12.5px;
      }
      .body dl {
        display: grid;
        grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
        gap: 4px 12px;
        margin: 0;
      }
      .body dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .body dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Failure behaviours"
      eyebrow="Portfolio Intelligence · Govern · reference"
      lede="What happens when something goes wrong while a change is applied to a live account — one defined, tested response per failure. Read only: nothing here changes an account."
      [kpis]="kpis()"
      kpiLabel="Catalogue"
      [asOf]="readAt()"
      source="engine catalogue (FR-P22)"
      testId="pi-fb-page"
    >
      <app-refresh-button rkActions [refreshing]="loading()" (refresh)="load()" />
      <div rkNotice>
        <ul class="guarantees" aria-label="Common to every failure" data-testid="pi-fb-guarantees">
          @for (g of guarantees; track g) {
            <li><rk-chip tone="ok" [label]="g" size="sm" /></li>
          }
          <li><rk-chip tone="ok" label="Protective management and exits untouched" size="sm" /></li>
        </ul>
      </div>

      <app-pi-state
        [state]="na(state())"
        shape="table"
        unavailableTestId="pi-fb-unavailable"
        emptyText="The engine lists no failure behaviour."
        (retry)="load()"
      />

      @if (rows().length) {
        <div class="pi-stack" data-testid="pi-fb-table">
          @for (g of groups(); track g.outcome) {
            <rk-section
              [title]="'Outcome: ' + g.outcome"
              [count]="g.rows.length"
              countNoun="failure kinds"
              [hint]="groupHint(g.outcome)"
              [flush]="true"
            >
              <ul class="list">
                @for (f of g.rows; track f.kind) {
                  <li class="item" [attr.data-testid]="'pi-fb-' + f.kind">
                    <details>
                      <summary>
                        <span class="kind">{{ kindText(f.kind) }}</span>
                        <rk-chip [state]="outcome(f.outcome)" size="sm" />
                        @if (f.protectiveUnaffected) {
                          <rk-chip tone="ok" label="Protective management unaffected" size="sm" />
                        } @else {
                          <rk-chip
                            tone="bad"
                            label="Protective management AFFECTED"
                            size="sm"
                            [attr.data-testid]="'pi-fb-affected-' + f.kind"
                          />
                        }
                        <span class="resp">{{ f.response }}</span>
                      </summary>
                      <div class="body">
                        <dl>
                          <dt>Failure kind</dt>
                          <dd
                            ><code>{{ f.kind }}</code></dd
                          >
                          <dt>What should happen</dt>
                          <dd>{{ f.vision }}</dd>
                          <dt>Response</dt>
                          <dd>{{ f.response }}</dd>
                          <dt>Application status</dt>
                          <dd>{{ f.status ?? 'unchanged (no status set)' }}</dd>
                          <dt>Proven by</dt>
                          <dd [attr.data-testid]="'pi-fb-test-' + f.kind">
                            <code>{{ f.test || 'not named' }}</code>
                          </dd>
                        </dl>
                      </div>
                    </details>
                  </li>
                }
              </ul>
            </rk-section>
          }
        </div>
      }
    </rk-page-shell>
  `,
})
export class PiFailureBehavioursPageComponent implements OnInit {
  private readonly api = inject(PiGovernApiService);
  readonly guarantees = GUARANTEES;
  readonly outcome = attemptState;
  readonly na = withUnavailableText;
  readonly kindText = failureKindText;
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<FailureResponse[]>>(LOADING);
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data ?? []) : [],
  );
  readonly groups = computed(() => failureGroups(this.rows()));
  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.rows();
    if (!r.length) return [];
    const affected = r.filter((f) => !f.protectiveUnaffected).length;
    return [
      {
        label: 'Failure kinds',
        value: r.length,
        unit: 'kinds',
        caption: 'each with a defined response',
      },
      {
        label: 'Outcomes',
        value: this.groups().length,
        unit: 'outcomes',
        caption: 'the groups below',
      },
      {
        label: 'Protective management affected',
        value: affected,
        unit: `of ${r.length}`,
        caption: affected
          ? 'exits or stops touched — see the red chips'
          : 'exits and stops untouched by every response',
        tone: affected ? 'bad' : 'ok',
        testId: 'pi-fb-affected-count',
      },
      {
        label: 'Proven by a test',
        value: r.filter((f) => !!f.test).length,
        unit: `of ${r.length}`,
        caption: 'a named test per response',
      },
    ];
  });

  ngOnInit(): void {
    this.load();
  }

  groupHint(outcome: string): string {
    switch (outcome) {
      case 'Reverted':
        return 'The change is backed out through the allocation service.';
      case 'Expired':
      case 'Superseded':
        return 'Nothing is applied; a fresh comparison may follow.';
      case 'Refused':
      case 'Failed':
        return 'Nothing is changed.';
      default:
        return 'The engine’s defined response for each failure kind.';
    }
  }

  load(): void {
    this.loading.set(true);
    this.state.set(LOADING);
    this.api.failureBehaviours().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.state.set(
          piEnvelope(r, 'The engine refused the failure behaviours.', (d) => !d?.length),
        );
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the failure behaviours.'));
      },
    });
  }
}
