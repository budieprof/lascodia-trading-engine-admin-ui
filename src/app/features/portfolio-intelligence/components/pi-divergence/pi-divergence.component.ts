import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  DIVERGENCE_KIND_LABEL,
  divergenceCsv,
  divergenceView,
  fillLabel,
  type DivergenceView,
} from '../../model/pi-compare';
import { money, signedMoney, utc } from '../../model/pi-logic';
import { PiCompareApiService } from '../../services/pi-api.service';
import {
  DIVERGENCE_KINDS,
  type PortfolioAlternativeDto,
  type PortfolioDivergenceDto,
} from '../../types/pi-compare.types';

const PAGE_SIZE = 50;

/**
 * First-divergence inspector (FR-P07): for an alternative against its baseline (Keep, or its reduce control), the first
 * decision taken differently — its timestamp, the competing orders at that instant with each one's rank and verdict, the
 * capacity available in BOTH paths and who held it, the binding constraint, both paths from there on — and the chain of
 * displaced trades followed into later decisions. Every other divergence is listed (by kind, 50 a page); unmatched events
 * and the unexplained residual are labelled as such, never folded into a decision. Decisions match by stable
 * opportunity id.
 */
@Component({
  selector: 'app-pi-divergence',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-div-title">
      <h3 id="pi-div-title">First divergence</h3>
      <form class="filters" (submit)="$event.preventDefault()">
        <label>
          Alternative
          <select
            name="alt"
            [ngModel]="alternativeId()"
            (ngModelChange)="pickAlternative(+$event)"
            data-testid="pi-div-alt"
          >
            @for (a of candidates(); track a.id) {
              <option [ngValue]="a.id">{{ a.label }}</option>
            }
          </select>
        </label>
      </form>

      <app-rs-panel-state
        [state]="firsts()"
        emptyText="No divergence: this alternative decided every opportunity exactly as its baseline."
        (retry)="loadFirsts()"
      />
      @for (d of firstViews(); track d.dto.id) {
        <article
          class="panel"
          [attr.data-testid]="d.dto.isFirst ? 'pi-div-first' : 'pi-div-first-collision'"
        >
          <h4>
            {{ d.dto.isFirst ? 'First divergence' : 'First collision' }} vs
            {{ baselineLabel(d.dto.baselineAlternativeId) }} · {{ utc(d.dto.atUtc) }}
          </h4>
          <dl class="kv">
            <dt>Kind</dt>
            <dd>{{ d.kindLabel }}</dd>
            <dt>Opportunity</dt>
            <dd>
              <code>{{ d.dto.opportunityId ?? '—' }}</code>
              @if (d.dto.strategyId) {
                ·
                <a [routerLink]="['/strategies', d.dto.strategyId]"
                  >Strategy #{{ d.dto.strategyId }}</a
                >
              }
            </dd>
            <dt>Binding constraint</dt>
            <dd data-testid="pi-div-binding">
              {{ d.dto.bindingConstraint ?? 'none (not a capacity refusal)' }}
            </dd>
            <dt>Fills</dt>
            <dd data-testid="pi-div-fills">
              baseline: {{ fill(d.dto.baselineFill) }} · alternative:
              {{ fill(d.dto.alternativeFill) }}
              @if (d.dto.alternativeFillBasis) {
                <span class="small muted">— {{ d.dto.alternativeFillBasis }}</span>
              }
            </dd>
            <dt>Effect on the account</dt>
            <dd>{{ signedMoney(d.dto.netEffect) }}</dd>
            <dt>What happened</dt>
            <dd>{{ d.dto.label ?? '—' }}</dd>
          </dl>
          @if (d.competing.length) {
            <div
              class="tbl-wrap"
              tabindex="0"
              role="region"
              aria-label="Table — scrolls sideways when narrow"
            >
              <table class="tbl" data-testid="pi-div-competing">
                <caption class="small muted">
                  Orders competing at that instant (rank = priority in this alternative)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Rank</th>
                    <th scope="col">Opportunity</th>
                    <th scope="col">Member</th>
                    <th scope="col">This alternative</th>
                    <th scope="col">Baseline</th>
                    <th scope="col">Binding</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of d.competing; track c.opportunityId) {
                    <tr>
                      <td>{{ c.priorityRankInAlternative }}</td>
                      <td>
                        <code>{{ c.opportunityId }}</code>
                      </td>
                      <td>{{ c.memberKey }}</td>
                      <td>{{ c.alternativeVerdict }}</td>
                      <td>{{ c.baselineVerdict ?? '—' }}</td>
                      <td>{{ c.binding ?? '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @if (d.capacity; as cap) {
            <div
              class="tbl-wrap"
              tabindex="0"
              role="region"
              aria-label="Table — scrolls sideways when narrow"
            >
              <table class="tbl" data-testid="pi-div-capacity">
                <caption class="small muted">
                  Capacity available at the decision, in each path
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Path</th>
                    <th scope="col">Open positions / slots</th>
                    <th scope="col">Open risk / limit</th>
                    <th scope="col">Margin / limit</th>
                    <th scope="col">Equity</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of capRows(cap); track p.name) {
                    <tr>
                      <th scope="row">{{ p.name }}</th>
                      <td>
                        {{ p.snap?.openPositions ?? '—' }} /
                        {{ p.snap?.maxPositions ?? 'no limit' }}
                      </td>
                      <td>
                        {{ money(p.snap?.openRisk) }} /
                        {{
                          p.snap?.openRiskLimit === undefined
                            ? 'no limit'
                            : money(p.snap?.openRiskLimit)
                        }}
                      </td>
                      <td>
                        {{ money(p.snap?.marginUsed) }} /
                        {{
                          p.snap?.marginLimit === undefined
                            ? 'no limit'
                            : money(p.snap?.marginLimit)
                        }}
                      </td>
                      <td>{{ money(p.snap?.equity) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (cap.holders?.length) {
              <p class="small">Held by: {{ cap.holders!.join(', ') }}</p>
            }
          }
          @if (d.paths; as p) {
            <p class="small" data-testid="pi-div-paths">
              Paths: baseline equity {{ money(p.baselineEquityAt) }} vs this alternative
              {{ money(p.alternativeEquityAt) }} at the decision; at the end
              {{ money(p.baselineEnd) }} vs {{ money(p.alternativeEnd) }} ({{
                signedMoney(p.endDifference)
              }}).
            </p>
          }
          @if (d.chain.length) {
            <h5>Displaced-trade chain</h5>
            <ol class="chain" data-testid="pi-div-chain">
              @for (c of d.chain; track c.sequence) {
                <li>
                  #{{ c.sequence }} {{ utc(c.atUtc) }} · {{ kindLabel(c.kind) }} · {{ c.memberKey }}
                  <code>{{ c.opportunityId ?? '' }}</code> · {{ signedMoney(c.netEffect) }} —
                  {{ c.mechanism }}
                </li>
              }
            </ol>
          }
        </article>
      }
    </section>

    <section class="panel" aria-labelledby="pi-div-all">
      <h3 id="pi-div-all">Every divergence of this alternative</h3>
      <form class="filters" (submit)="$event.preventDefault()">
        <label>
          Kind
          <select
            name="kind"
            [ngModel]="kind()"
            (ngModelChange)="pickKind($event)"
            data-testid="pi-div-kind"
          >
            <option value="">Every kind</option>
            @for (k of kinds; track k) {
              <option [value]="k">{{ kindLabel(k) }}</option>
            }
          </select>
        </label>
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="!all().data?.data?.length"
          (click)="exportCsv()"
          data-testid="pi-div-export"
        >
          Export this page (CSV, with fill origin)
        </button>
      </form>
      <app-rs-panel-state
        [state]="all()"
        emptyText="No divergence of this kind."
        (retry)="loadAll()"
      />
      @if (all().data; as page) {
        @if (page.data.length) {
          <div
            class="tbl-wrap"
            tabindex="0"
            role="region"
            aria-label="Table — scrolls sideways when narrow"
          >
            <table class="tbl" data-testid="pi-div-table">
              <caption class="small muted">
                In sequence · times in UTC
              </caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">At (UTC)</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Opportunity</th>
                  <th scope="col">Binding constraint</th>
                  <th scope="col">Effect</th>
                  <th scope="col">Fill (baseline · alternative)</th>
                  <th scope="col">Caused by</th>
                  <th scope="col">Label</th>
                </tr>
              </thead>
              <tbody>
                @for (r of page.data; track r.id) {
                  <tr>
                    <td>{{ r.sequence }}</td>
                    <td>{{ utc(r.atUtc) }}</td>
                    <td>
                      {{ kindLabel(r.kind) }}
                      @if (r.isFirst) {
                        <span class="pill tone-info">first</span>
                      }
                    </td>
                    <td>
                      <code>{{ r.opportunityId ?? '—' }}</code>
                    </td>
                    <td>{{ r.bindingConstraint ?? '—' }}</td>
                    <td>{{ signedMoney(r.netEffect) }}</td>
                    <td
                      class="small"
                      [attr.data-testid]="'pi-div-fill-' + r.sequence"
                      [attr.title]="r.alternativeFillBasis ?? null"
                    >
                      {{ fill(r.baselineFill) }} · {{ fill(r.alternativeFill) }}
                    </td>
                    <td>{{ r.causeSequence ? '#' + r.causeSequence : '—' }}</td>
                    <td class="small clip">{{ r.label ?? '' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <nav class="pager" aria-label="Divergence pages">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="pageNo() <= 1"
              (click)="go(pageNo() - 1)"
            >
              Previous
            </button>
            <span class="small" aria-live="polite" data-testid="pi-div-page">
              Page {{ pageNo() }} of {{ pages() }} ({{ page.pager.totalItemCount }} divergences)
            </span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="pageNo() >= pages()"
              (click)="go(pageNo() + 1)"
              data-testid="pi-div-next"
            >
              Next
            </button>
          </nav>
        }
      }
    </section>
  `,
})
export class PiDivergenceComponent implements OnInit {
  readonly comparisonId = input.required<number>();
  readonly alternatives = input.required<readonly PortfolioAlternativeDto[]>();

  private readonly api = inject(PiCompareApiService);

  readonly utc = utc;
  readonly money = money;
  readonly signedMoney = signedMoney;
  readonly kinds = DIVERGENCE_KINDS;

  /** Roadmap P2: "recorded" / "hypothetical" / "not filled" — a hypothetical fill is never shown as a recorded one. */
  fill(origin: string | null | undefined): string {
    return fillLabel(origin) ?? 'not filled';
  }

  /** The shown page as CSV, with both paths' fill origin and the basis (nothing leaves the browser). */
  exportCsv(): void {
    const rows = this.all().data?.data ?? [];
    if (!rows.length || typeof document === 'undefined') return;
    const blob = new Blob([divergenceCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `comparison-${this.comparisonId()}-divergences-p${this.pageNo()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  readonly candidates = computed(() =>
    [...this.alternatives()]
      .filter((a) => a.kind !== 'Keep' && a.role !== 'Incumbent')
      .sort((a, b) => a.ordinal - b.ordinal),
  );
  readonly alternativeId = signal<number | null>(null);
  readonly kind = signal('');
  readonly pageNo = signal(1);

  readonly firsts = signal<PanelState<PagedData<PortfolioDivergenceDto>>>(IDLE);
  readonly all = signal<PanelState<PagedData<PortfolioDivergenceDto>>>(IDLE);
  readonly firstViews = computed<DivergenceView[]>(() =>
    (this.firsts().data?.data ?? [])
      .filter((d) => d.isFirst || d.isFirstCollision)
      .map(divergenceView),
  );
  readonly pages = computed(() => {
    const p = this.all().data?.pager;
    return p
      ? Math.max(1, Math.ceil(p.totalItemCount / Math.max(1, p.itemCountPerPage || PAGE_SIZE)))
      : 1;
  });

  ngOnInit(): void {
    const first = this.candidates()[0];
    if (first) this.pickAlternative(first.id);
  }

  pickAlternative(id: number): void {
    this.alternativeId.set(id);
    this.pageNo.set(1);
    this.loadFirsts();
    this.loadAll();
  }

  pickKind(k: string): void {
    this.kind.set(k);
    this.pageNo.set(1);
    this.loadAll();
  }

  go(p: number): void {
    this.pageNo.set(p);
    this.loadAll();
  }

  loadFirsts(): void {
    const alt = this.alternativeId();
    if (alt === null) return;
    this.firsts.set(LOADING);
    this.api
      .divergences(this.comparisonId(), {
        alternativeId: alt,
        firstOnly: true,
        itemCountPerPage: 20,
      })
      .subscribe({
        next: (r) =>
          this.firsts.set(
            envelopeState(r, 'The engine refused the divergences.', (d) => !d?.data?.length),
          ),
        error: (e) => this.firsts.set(failureState(e, 'Could not load the first divergence.')),
      });
  }

  loadAll(): void {
    const alt = this.alternativeId();
    if (alt === null) return;
    this.all.set(LOADING);
    this.api
      .divergences(this.comparisonId(), {
        alternativeId: alt,
        kind: this.kind() || null,
        currentPage: this.pageNo(),
        itemCountPerPage: PAGE_SIZE,
      })
      .subscribe({
        next: (r) =>
          this.all.set(
            envelopeState(r, 'The engine refused the divergences.', (d) => !d?.data?.length),
          ),
        error: (e) => this.all.set(failureState(e, 'Could not load the divergences.')),
      });
  }

  kindLabel(k: string): string {
    return DIVERGENCE_KIND_LABEL[k] ?? k;
  }

  baselineLabel(id: number): string {
    return this.alternatives().find((a) => a.id === id)?.label ?? `alternative #${id}`;
  }

  capRows(cap: NonNullable<DivergenceView['capacity']>) {
    return [
      { name: 'Baseline', snap: cap.baseline },
      { name: 'This alternative', snap: cap.alternative },
    ];
  }
}
