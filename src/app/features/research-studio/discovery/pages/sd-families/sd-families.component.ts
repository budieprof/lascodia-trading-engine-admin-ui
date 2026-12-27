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
import { forkJoin } from 'rxjs';

import {
  RkChipComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  num,
  utcStamp,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { SdTradesComponent } from '../../components/sd-trades/sd-trades.component';
import {
  COMPARE_COST,
  KIND_LABELS,
  attemptState,
  designDifference,
  familyState,
  familyTree,
  methodLabel,
  windowQuery,
  type BlockDifference,
} from '../../model/sd-logic';
import { SdActivityService } from '../../services/sd-activity.service';
import { SdApiService } from '../../services/sd-api.service';
import { SdCampaignContext } from '../../services/sd-campaign-context';
import { SdContextService } from '../../services/sd-context.service';
import type {
  DiscoveryFamilyDetail,
  DiscoveryFamilyDto,
  TradeComparison,
} from '../../types/sd.types';

/**
 * Families (vision §3.3, plan §5.19 `rk-split-view`): the behavioural family tree — failed branches (rejected, pruned)
 * kept and searchable —; a family opens its parents, its members, the rule difference from its parent, the closest
 * existing strategy and, when the person asks for them, side-by-side trades against the parent (it uses up looks at price
 * history, so it never runs by itself; it needs sd.build).
 */
@Component({
  selector: 'app-sd-families',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkChipComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    SdTradesComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  template: `
    <rk-split-view
      [open]="!!selectedId()"
      [title]="detailTitle()"
      eyebrow="Family"
      testId="sd-family-detail"
      (closed)="select(null)"
    >
      <rk-section
        title="Family tree"
        [count]="visible().length"
        countNoun="families"
        [flush]="visible().length > 0"
        testId="sd-families"
      >
        <div rkToolbar class="toolbar">
          <label class="small"
            >Search
            <input
              class="input"
              style="width: 180px"
              placeholder="mechanism, id…"
              [(ngModel)]="query"
              (ngModelChange)="tick.set(tick() + 1)"
              data-testid="sd-f-search"
          /></label>
          <label class="small chips"
            ><input
              type="checkbox"
              [(ngModel)]="failedOnly"
              (ngModelChange)="tick.set(tick() + 1)"
              data-testid="sd-f-failed"
            />
            Failed branches only</label
          >
        </div>
        @if (families().status === 'loading') {
          <rk-skeleton shape="table" [count]="6" label="Loading families…" />
        } @else if (visible().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Family tree table">
            <table class="rk-table" data-testid="sd-family-table">
              <caption class="sr-only"> Behavioural families </caption>
              <thead>
                <tr>
                  <th scope="col">Family</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="num">Members</th>
                  <th scope="col" class="num">Trials</th>
                  <th scope="col">Closest existing strategy</th>
                </tr>
              </thead>
              <tbody>
                @for (node of visible(); track node.family.id) {
                  @let f = node.family;
                  <tr [attr.data-testid]="'sd-family-' + f.id" [class.sel]="selectedId() === f.id">
                    <th scope="row" class="wrap" [style.padding-left.px]="10 + node.depth * 16">
                      @if (node.depth) {
                        <span aria-hidden="true" class="muted">└ </span>
                      }
                      <button type="button" class="link-btn" (click)="select(f.id)">
                        #{{ f.id }} {{ f.mechanismLabel || 'unlabelled' }}
                      </button>
                      @if (node.parentId) {
                        <div class="cell-sub">from family #{{ node.parentId }}</div>
                      }
                    </th>
                    <td><rk-chip [state]="fState(f.status)" size="sm" /></td>
                    <td class="num">{{ f.memberCount }}</td>
                    <td class="num">{{ f.trialCount }}</td>
                    <td>
                      @if (f.closestExistingStrategyId) {
                        <a [routerLink]="['/strategies', f.closestExistingStrategyId]"
                          >#{{ f.closestExistingStrategyId }}</a
                        >
                        <span class="cell-sub">
                          · similarity
                          {{
                            f.closestSimilarity === null ? 'unknown' : n(f.closestSimilarity, 2)
                          }}</span
                        >
                      } @else {
                        <span class="muted">none of your strategies is close</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="side" style="padding: 0 14px 10px">
            Families group attempts with the same economic behaviour (entry times, direction,
            holding period, exposure and stressed-period losses, development data only). Every
            member counts as a trial.
          </p>
        } @else {
          <rk-state [panel]="families()" [emptyText]="emptyText()" (retry)="load()" />
        }
      </rk-section>

      <div rkDetail>
        @if (detail().status === 'loading') {
          <rk-skeleton shape="facts" [count]="6" label="Loading the family…" />
        } @else if (detail().data; as d) {
          <div class="chips">
            <rk-chip [state]="fState(d.family.status)" />
            <rk-chip
              kind="count"
              [label]="d.family.memberCount + ' members · ' + d.family.trialCount + ' trials'"
            />
          </div>

          <h4 class="lbl" style="margin-top: 10px">Parents</h4>
          <ul class="list" data-testid="sd-fd-parents">
            @for (p of d.parents; track p.id) {
              <li>
                Attempt #{{ p.id }} · {{ mLabel(p.method) }} ·
                <rk-chip [state]="aState(p.outcome)" size="sm" />
                @if (p.familyId) {
                  <button type="button" class="link-btn" (click)="select(p.familyId)">
                    family #{{ p.familyId }}
                  </button>
                }
                @if (p.designId) {
                  <a [routerLink]="['/research-studio/builder', p.designId]"
                    >design #{{ p.designId }}</a
                  >
                }
              </li>
            } @empty {
              <li class="muted">
                No parent: a root of the search (a baseline or a random structure).
              </li>
            }
          </ul>

          <h4 class="lbl" style="margin-top: 10px">Rule difference from the parent</h4>
          @if (diff(); as df) {
            <ul class="list" data-testid="sd-fd-diff">
              @for (x of df; track $index) {
                <li>
                  <strong>{{ kindLabel(x.kind) }}</strong> <code>{{ x.blockId }}</code> —
                  {{ diffText(x) }}
                </li>
              } @empty {
                <li class="muted">The designs are identical in structure, parameters and locks.</li>
              }
            </ul>
          } @else {
            <p class="side">{{ diffNote() }}</p>
          }

          <h4 class="lbl" style="margin-top: 10px">Closest existing strategy</h4>
          @if (d.family.closestExistingStrategyId) {
            <p class="m0" data-testid="sd-fd-closest">
              <a [routerLink]="['/strategies', d.family.closestExistingStrategyId]"
                >{{ d.closestExistingStrategyName ?? 'Strategy' }} #{{
                  d.family.closestExistingStrategyId
                }}</a
              >
              · similarity
              {{
                d.family.closestSimilarity === null ? 'unknown' : n(d.family.closestSimilarity, 2)
              }}
              (same family at ≥ 0.70)
            </p>
          } @else {
            <p class="m0 muted">None of your organisation's strategies is close.</p>
          }

          <h4 class="lbl" style="margin-top: 10px">Side-by-side trades with the parent</h4>
          @if (compareTarget(); as target) {
            @if (ctx.canBuild()) {
              <p class="side" data-testid="sd-fd-window">
                Both stored sources run on the representative's development window
                {{ fullStamp(target.window.fromUtc) }} →
                {{ fullStamp(target.window.toUtc) }} (development data only). {{ cost }}
              </p>
              @if (!trades()?.data && trades()?.status !== 'loading') {
                <button
                  type="button"
                  class="btn btn-sm"
                  data-testid="sd-fd-compare"
                  (click)="compareTrades()"
                >
                  {{ trades() ? 'Compare again' : 'Compare trades' }}
                </button>
              }
            } @else {
              <p class="side" data-testid="sd-fd-no-permission">
                Comparing the trades runs both designs, so it needs the permission
                <code>sd.build</code>.
              </p>
            }
          }
          @if (trades(); as t) {
            @if (t.data; as cmp) {
              <app-sd-trades
                [comparison]="cmp"
                [leftLabel]="'Family #' + d.family.id"
                rightLabel="Parent"
              />
              <p class="side">
                <a
                  [routerLink]="[
                    '/research-studio/builder',
                    cmp.designId,
                    'compare',
                    cmp.otherDesignId,
                  ]"
                  [queryParams]="compareQuery()"
                  >Open the full comparison</a
                >
              </p>
            } @else if (t.status !== 'idle') {
              <rk-state [panel]="t" [compact]="true" [showRetry]="false" />
            }
          } @else if (!compareTarget()) {
            <p class="side">{{ tradesNote() }}</p>
          }

          <h4 class="lbl" style="margin-top: 10px">Members</h4>
          @if (d.membersShown < d.family.memberCount) {
            <p class="side" data-testid="sd-fd-members-shown">
              The first {{ d.membersShown }} of {{ d.family.memberCount }} members are listed; every
              one is counted.
            </p>
          }
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Family members table">
            <table class="rk-table" data-testid="sd-fd-members">
              <caption class="sr-only"> Members </caption>
              <thead>
                <tr>
                  <th scope="col">Attempt</th>
                  <th scope="col">Method</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Why</th>
                </tr>
              </thead>
              <tbody>
                @for (m of d.members; track m.id) {
                  <tr>
                    <th scope="row">
                      #{{ m.id }}
                      @if (m.id === d.family.representativeAttemptId) {
                        <div class="cell-sub">representative</div>
                      }
                    </th>
                    <td>{{ mLabel(m.method) }}</td>
                    <td><rk-chip [state]="aState(m.outcome)" size="sm" /></td>
                    <td class="wrap">{{ m.rejectionCode ?? '' }} {{ m.rejectionDetail ?? '' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="side">
            <a
              [routerLink]="['/research-studio/campaigns', c.id(), 'search']"
              [queryParams]="{ family: d.family.id }"
              >Search this family's attempts</a
            >
          </p>
        } @else if (detail().status !== 'idle') {
          <rk-state [panel]="detail()" (retry)="loadDetail()" />
        }
      </div>
    </rk-split-view>
  `,
})
export class SdFamiliesTabComponent implements OnInit {
  readonly c = inject(SdCampaignContext);
  readonly ctx = inject(SdContextService);
  readonly cost = COMPARE_COST;
  private readonly api = inject(SdApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(SdActivityService);
  private readonly destroyRef = inject(DestroyRef);

  query = '';
  failedOnly = false;
  readonly tick = signal(0);
  readonly families = signal<PanelState<DiscoveryFamilyDto[]>>(LOADING);
  readonly selectedId = signal<number | null>(null);
  readonly detail = signal<PanelState<DiscoveryFamilyDetail>>(IDLE);
  readonly diff = signal<BlockDifference[] | null>(null);
  readonly diffNote = signal('No parent design to compare with.');
  readonly trades = signal<PanelState<TradeComparison> | null>(null);
  readonly tradesNote = signal('No parent design to compare with.');
  /** What a comparison would run: the representative's design against its parent's, on this window. */
  readonly compareTarget = signal<{
    design: number;
    parent: number;
    window: { fromUtc: string; toUtc: string };
  } | null>(null);
  readonly compareQuery = computed(() => {
    return windowQuery(this.compareTarget()?.window);
  });

  readonly visible = computed(() => {
    this.tick();
    const q = this.query.trim().toLowerCase();
    const all = familyTree(this.families().data ?? []);
    return all.filter((n) => {
      const f = n.family;
      if (this.failedOnly && !['Rejected', 'Pruned'].includes(f.status)) return false;
      return !q || `#${f.id} ${f.mechanismLabel} ${f.status}`.toLowerCase().includes(q);
    });
  });

  readonly emptyText = computed(() =>
    this.families().data?.length
      ? 'No family matches the search.'
      : 'No family yet: families form as the Develop stage evaluates attempts.',
  );

  readonly detailTitle = computed(() => {
    const d = this.detail().data;
    return d
      ? `#${d.family.id} ${d.family.mechanismLabel || 'unlabelled'}`
      : `Family #${this.selectedId() ?? ''}`;
  });

  ngOnInit(): void {
    this.load();
    const fam = Number(this.route.snapshot.queryParamMap.get('family'));
    if (Number.isSafeInteger(fam) && fam > 0) this.select(fam);
    const sub = this.activity.changes('families').subscribe(() => this.load());
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  load(): void {
    const id = this.c.id();
    if (!id) return;
    this.families.update((s) => (s.data ? s : LOADING));
    this.api.families(id).subscribe({
      next: (r) => this.families.set(envelopeState(r, 'The engine refused the families.')),
      error: (e) => this.families.set(failureState(e, 'The families could not be read.')),
    });
  }

  select(id: number | null): void {
    this.selectedId.set(id);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { family: id },
      replaceUrl: true,
    });
    if (id) this.loadDetail();
    else this.detail.set(IDLE);
  }

  loadDetail(): void {
    const id = this.selectedId();
    if (!id) return;
    this.detail.set(LOADING);
    this.diff.set(null);
    this.trades.set(null);
    this.compareTarget.set(null);
    this.tradesNote.set('No parent design to compare with.');
    this.api.family(id).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The engine refused the family.', () => false);
        this.detail.set(s);
        if (s.data) this.loadDifference(s.data);
      },
      error: (e) => this.detail.set(failureState(e, 'The family could not be read.')),
    });
  }

  /** Rule difference: the representative's design against its first parent's design. It runs nothing. */
  private loadDifference(d: DiscoveryFamilyDetail): void {
    const rep = d.members.find((m) => m.id === d.family.representativeAttemptId);
    const repDesign = d.family.representativeDesignId ?? rep?.designId ?? null;
    const parentDesign = d.parents.find((p) => p.designId)?.designId ?? null;
    if (!repDesign || !parentDesign) {
      this.diffNote.set(
        repDesign
          ? 'No parent design to compare with (a root of the search).'
          : 'The representative attempt has no design (refused before emission).',
      );
      return;
    }
    forkJoin([this.api.design(repDesign), this.api.design(parentDesign)]).subscribe({
      next: ([a, b]) => {
        if (a.status && a.data && b.status && b.data)
          this.diff.set(designDifference(b.data.design, a.data.design));
        else this.diffNote.set('A design could not be read; the difference is not shown.');
      },
      error: () => this.diffNote.set('A design could not be read; the difference is not shown.'),
    });
    // A comparison would run both designs on a window: the representative's own development folds (sd-dev/1).
    const window = rep?.development?.window ?? null;
    if (!window) {
      this.tradesNote.set(
        'The representative attempt recorded no development window; open the full comparison to choose one.',
      );
      return;
    }
    this.compareTarget.set({ design: repDesign, parent: parentDesign, window });
  }

  /** Runs both designs, only when the person asks. An answer for a family that is no longer open is dropped. */
  compareTrades(): void {
    const t = this.compareTarget();
    if (!t || !this.ctx.canBuild() || this.trades()?.status === 'loading') return;
    this.trades.set(LOADING);
    const show = (state: PanelState<TradeComparison>) => {
      if (this.compareTarget() === t) this.trades.set(state);
    };
    this.api.compare(t.design, t.parent, t.window).subscribe({
      next: (r) => show(envelopeState(r, 'The engine refused the comparison.', () => false)),
      error: (e) => show(failureState(e, 'The comparison could not be read.')),
    });
  }

  fState(s: string) {
    return familyState(s);
  }
  aState(s: string) {
    return attemptState(s);
  }
  mLabel(m: string): string {
    return methodLabel(m);
  }
  kindLabel(k: string): string {
    return KIND_LABELS[k] ?? k;
  }
  n(v: number, d: number): string {
    return num(v, d);
  }
  fullStamp(iso: string): string {
    return utcStamp(iso);
  }
  stamp(iso: string): string {
    return utcStamp(iso, false);
  }
  diffText(x: BlockDifference): string {
    switch (x.change) {
      case 'added':
        return `added ${x.after}`;
      case 'removed':
        return `removed ${x.before}`;
      case 'replaced':
        return `${x.before} → ${x.after}`;
      case 'parameters':
        return `parameters ${x.before} → ${x.after}`;
      default:
        return `lock ${x.before} → ${x.after}`;
    }
  }
}
