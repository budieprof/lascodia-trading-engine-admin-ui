import {
  ChangeDetectionStrategy,
  Component,
  OnChanges,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { RkChipComponent } from '@shared/components/research-kit';

import { STAGE_LABEL, policyStatusState, revisionAuthorText } from '../../model/pi-author';
import { utc } from '../../model/pi-logic';
import { PiAuthorApiService } from '../../services/pi-author-api.service';
import type { PolicyDiffDto, PortfolioPolicyRevisionDto } from '../../types/pi-author.types';
import { PiPolicyDiffComponent } from '../pi-policy-diff/pi-policy-diff.component';

/**
 * Every revision of a policy (append-only, newest first) with the stages it changed and the saved comparisons it made
 * stale, a link to open any revision read-only, and the diff of any two (`GET policies/{id}/diff?from&to`). The page
 * re-reads it (`reload()`) on a `policy.saved` / `comparison.invalidated` push.
 */
@Component({
  selector: 'app-pi-policy-revisions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, PiPolicyDiffComponent, RkChipComponent],
  template: `
    <app-rs-panel-state [state]="state()" (retry)="reload()" emptyText="No revision yet." />
    @if (rows().length) {
      <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Revisions table">
        <table class="rk-table" data-testid="pi-rev-table">
          <caption class="sr-only">
            Revisions of policy #{{
              policyId()
            }}, newest first
          </caption>
          <thead>
            <tr>
              <th scope="col">Version</th>
              <th scope="col">Saved (UTC)</th>
              <th scope="col">By</th>
              <th scope="col">Stages changed</th>
              <th scope="col">Made stale</th>
              <th scope="col">Reason</th>
              <th scope="col"><span class="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.version) {
              <tr [attr.data-testid]="'pi-rev-' + r.version">
                <td>
                  v{{ r.version }}
                  @if (r.parentVersion) {
                    <span class="muted small">(from v{{ r.parentVersion }})</span>
                  }
                  <div class="small muted">
                    <code [attr.title]="r.hash">{{ r.hash.slice(0, 12) }}</code>
                    <rk-chip [state]="statusState(r.statusAtSave)" size="sm" />
                  </div>
                </td>
                <td>{{ utc(r.createdAtUtc) }}</td>
                <td [attr.title]="r.author" [attr.data-testid]="'pi-rev-author-' + r.version">
                  {{ who(r) }}
                </td>
                <td class="small">
                  @for (st of r.changedStages; track st) {
                    <rk-chip kind="fact" [label]="stageLabel(st)" size="sm" />
                  } @empty {
                    none
                  }
                </td>
                <td class="small">
                  @for (c of r.invalidated ?? []; track c.comparisonId) {
                    <a [routerLink]="['/portfolio-intelligence/comparisons', c.comparisonId]"
                      >#{{ c.comparisonId }}</a
                    >{{ $last ? '' : ', ' }}
                  } @empty {
                    —
                  }
                </td>
                <td class="small">{{ r.reason ?? '—' }}</td>
                <td>
                  @if (r.version === currentVersion() && viewing() === null) {
                    <span class="small muted">open</span>
                  } @else {
                    <a
                      class="small"
                      [routerLink]="[]"
                      [queryParams]="{ version: r.version === currentVersion() ? null : r.version }"
                      queryParamsHandling="merge"
                      [attr.data-testid]="'pi-rev-open-' + r.version"
                      >{{
                        r.version === currentVersion() ? 'Open current' : 'View v' + r.version
                      }}</a
                    >
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @if (rows().length > 1) {
        <form class="row cmp" (ngSubmit)="compare()" aria-label="Compare two revisions">
          <label>
            From
            <select class="input" name="from" [(ngModel)]="from" data-testid="pi-rev-from">
              @for (r of rows(); track r.version) {
                <option [ngValue]="r.version">v{{ r.version }}</option>
              }
            </select>
          </label>
          <label>
            To
            <select class="input" name="to" [(ngModel)]="to" data-testid="pi-rev-to">
              @for (r of rows(); track r.version) {
                <option [ngValue]="r.version">v{{ r.version }}</option>
              }
            </select>
          </label>
          <button
            type="submit"
            class="btn btn-sm"
            [disabled]="from === to"
            data-testid="pi-rev-compare"
          >
            Compare
          </button>
        </form>
        <app-rs-panel-state [state]="diffState()" (retry)="compare()" />
        @if (diffState().data; as d) {
          <app-pi-policy-diff [diff]="d" />
        }
      }
    }
  `,
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .cmp {
        margin: 8px 0;
        align-items: flex-end;
      }
    `,
  ],
})
export class PiPolicyRevisionsComponent implements OnChanges {
  private readonly api = inject(PiAuthorApiService);

  readonly policyId = input.required<number>();
  readonly currentVersion = input<number>(0);
  /** The revision open read-only on the page (null = the current one). */
  readonly viewing = input<number | null>(null);

  readonly utc = utc;
  readonly state = signal<PanelState<PortfolioPolicyRevisionDto[]>>(LOADING);
  readonly diffState = signal<PanelState<PolicyDiffDto>>(IDLE);
  readonly rows = computed(() => this.state().data ?? []);
  from = 0;
  to = 0;
  private loadedFor: string | null = null;

  ngOnChanges(): void {
    const key = `${this.policyId()}:${this.currentVersion()}`;
    if (key !== this.loadedFor) this.reload();
  }

  reload(): void {
    this.loadedFor = `${this.policyId()}:${this.currentVersion()}`;
    if (this.state().status !== 'ready') this.state.set(LOADING);
    this.api.revisions(this.policyId()).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The engine refused the revisions.');
        this.state.set(s);
        const rows = s.data ?? [];
        if (rows.length > 1 && (this.from === 0 || this.to === 0)) {
          this.to = rows[0].version;
          this.from = rows[1].version;
        }
      },
      error: (e) => this.state.set(failureState(e, 'Could not load the revisions.')),
    });
  }

  compare(): void {
    if (!this.from || !this.to || this.from === this.to) return;
    this.diffState.set(LOADING);
    this.api.diff(this.policyId(), this.from, this.to).subscribe({
      next: (r) => this.diffState.set(envelopeState(r, 'The engine refused the diff.')),
      error: (e) => this.diffState.set(failureState(e, 'Could not load the diff.')),
    });
  }

  readonly statusState = policyStatusState;
  /** `authorDisplayName` (contract §11), else the raw `author`; the raw actor stays in the cell's title. */
  readonly who = revisionAuthorText;
  stageLabel(x: string): string {
    return STAGE_LABEL[x] ?? x;
  }

  stages(s: readonly string[]): string {
    return s.length ? s.map((x) => STAGE_LABEL[x] ?? x).join(', ') : 'none';
  }
}
