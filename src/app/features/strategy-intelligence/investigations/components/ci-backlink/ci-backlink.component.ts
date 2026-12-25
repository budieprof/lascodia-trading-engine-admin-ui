import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RkSectionComponent } from '@shared/components/research-kit';

import { INVESTIGATION_AREA, causeState, strategyWords } from '../../model/investigation-logic';
import { InvestigationApiService } from '../../services/investigation-api.service';
import type { InvestigationQuery, StrategyInvestigation } from '../../types/investigation.types';

/**
 * The back-link from an RI investigation or a PI comparison to the SX-6 cross-capability investigations tied to it (engine
 * 52637aa35: `investigations/list?researchInvestigationId=` — asked from it, opened it or woke it — and `?portfolioComparisonId=` —
 * evidence citing it). One quiet read when the viewer holds smx.read; renders NOTHING when there is none, when the read is
 * refused or fails, or without smx.read (the host page is never blocked by it). The engine applies the viewer's research
 * visibility: an investigation built on hidden research is never listed.
 */
@Component({
  selector: 'ci-backlink',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkSectionComponent],
  template: `
    @if (rows().length) {
      <rk-section
        title="Cross-capability investigations"
        [level]="3"
        [count]="total()"
        countNoun="investigations"
        hint="SMX SX-6 diagnoses tied to this record."
        testId="ci-backlink"
      >
        <ul class="links">
          @for (x of rows(); track x.id) {
            <li>
              <span class="k">{{ cause(x) }}</span>
              <a
                [routerLink]="[area, x.id]"
                [attr.data-testid]="'ci-backlink-' + x.id"
                [attr.aria-label]="'Cross-capability investigation #' + x.id + ' of ' + strategy(x)"
                >#{{ x.id }} · {{ strategy(x) }}</a
              >
            </li>
          }
          @if (total() > rows().length) {
            <li>
              <a [routerLink]="area" [queryParams]="query()" data-testid="ci-backlink-all"
                >All {{ total() }}</a
              >
            </li>
          }
        </ul>
      </rk-section>
    }
  `,
})
export class CiBacklinkComponent {
  private readonly api = inject(InvestigationApiService);
  private readonly auth = inject(AuthService, { optional: true });

  readonly researchInvestigationId = input<number | null>(null);
  readonly portfolioComparisonId = input<number | null>(null);

  readonly area = INVESTIGATION_AREA;
  readonly rows = signal<StrategyInvestigation[]>([]);
  readonly total = signal(0);
  readonly query = signal<Record<string, number>>({});

  constructor() {
    effect(() => {
      const ri = this.researchInvestigationId();
      const pc = this.portfolioComparisonId();
      untracked(() => this.read(ri, pc));
    });
  }

  cause(x: StrategyInvestigation): string {
    return causeState(x.cause).label;
  }

  strategy(x: StrategyInvestigation): string {
    return strategyWords(x);
  }

  private read(ri: number | null, pc: number | null): void {
    this.rows.set([]);
    this.total.set(0);
    if (!ri && !pc) return;
    if (this.auth && !this.auth.hasPermission(Permission.SmxRead)) return;
    const q: InvestigationQuery = ri
      ? { researchInvestigationId: ri }
      : { portfolioComparisonId: pc };
    this.query.set(ri ? { researchInvestigationId: ri } : { portfolioComparisonId: pc! });
    this.api.investigations({ ...q, itemCountPerPage: 5 }).subscribe({
      next: (r) => {
        if (!r?.status || !r.data) return;
        this.rows.set(r.data.data ?? []);
        this.total.set(r.data.pager?.totalItemCount ?? r.data.data?.length ?? 0);
      },
      error: () => undefined,
    });
  }
}
