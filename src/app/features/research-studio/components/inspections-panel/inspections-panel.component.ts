import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';

import type { PagedData } from '@core/api/api.types';

import { PanelStateComponent } from '../panel-state/panel-state.component';
import { FeatureDiagnosticsComponent } from '../feature-diagnostics/feature-diagnostics.component';
import { TargetPreviewViewComponent } from '../target-preview-view/target-preview-view.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../model/panel-state';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import type {
  InspectionKind,
  ResearchInspection,
  ResearchInspectionSummary,
} from '../../types/data.types';
import { StudioUtcPipe } from '../studio-pipes';

const PAGE_SIZE = 10;

/**
 * Past diagnostics and target previews of the study (W11c `GET studies/{id}/inspections`, `GET inspections/{id}`): every
 * successful answer is stored by the engine with a SHA-256 it verifies on each read, kept for a limited time and a
 * limited count per kind. Paged summaries (no bytes); opening one shows it with the same report UI as a fresh run.
 * A share without the whole study + Source (previews: also LicensedInputs) and a quarantined study are refused.
 */
@Component({
  selector: 'app-rs-inspections-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    DecimalPipe,
    FormsModule,
    PanelStateComponent,
    FeatureDiagnosticsComponent,
    TargetPreviewViewComponent,
  ],
  template: `
    <section class="panel" aria-labelledby="rs-ins-title" data-testid="rs-inspections">
      <header class="panel__head">
        <!-- The heading says what its Feature studio button says (brief §10). -->
        <h3 id="rs-ins-title">Past inspections</h3>
        <span class="row">
          <label class="field"
            ><span>Kind</span>
            <select
              class="input"
              [ngModel]="kind()"
              (ngModelChange)="setKind($event)"
              data-testid="rs-ins-kind"
            >
              <option [ngValue]="null">Both</option>
              <option value="FeatureDiagnostics">Feature diagnostics</option>
              <option value="TargetPreview">Target previews</option>
            </select>
          </label>
          <button type="button" class="btn btn-sm" (click)="load()" data-testid="rs-ins-refresh">
            Refresh
          </button>
        </span>
      </header>
      <p class="hint">
        Past feature diagnostics and target previews, stored by the engine for a limited time and
        verified by SHA-256 on every read. Development data only.
      </p>
      <app-rs-panel-state
        [state]="list()"
        loadingText="Reading the stored inspections…"
        emptyText="No stored diagnostics or previews yet (or they expired)."
        (retry)="load()"
      />
      @if (list().data; as page) {
        @if (page.data.length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Stored inspections table">
            <table class="tbl" data-testid="rs-ins-table">
              <caption>
                {{
                  rangeText()
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">When (UTC)</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Summary</th>
                  <th scope="col">Symbol</th>
                  <th scope="col">Draft</th>
                  <th scope="col" class="num">Rows</th>
                  <th scope="col" class="num">Server time (ms)</th>
                  <th scope="col">By</th>
                  <th scope="col">Expires (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (r of page.data; track r.id) {
                  <tr [class.sel]="openId() === r.id">
                    <th scope="row">
                      <button
                        type="button"
                        class="link"
                        (click)="open(r)"
                        [attr.aria-pressed]="openId() === r.id"
                        [attr.data-testid]="'rs-ins-open-' + r.id"
                      >
                        {{ r.createdAtUtc | rsUtc: 'd MMM y HH:mm' }}
                      </button>
                    </th>
                    <td>{{ kindText(r.kind) }}</td>
                    <td>{{ r.summary }}</td>
                    <td>{{ r.symbol }}</td>
                    <td>{{ r.draftVersion === null ? '—' : 'v' + r.draftVersion }}</td>
                    <td class="num">{{ r.rowCount }}</td>
                    <td class="num">{{ r.serverMilliseconds | number: '1.0-0' }}</td>
                    <td>{{ r.createdBy }}</td>
                    <td>{{ r.expiresAtUtc | rsUtc: 'd MMM y' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <nav class="row pager" aria-label="Pages of stored inspections">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="pageNo() <= 1"
              (click)="goto(pageNo() - 1)"
              data-testid="rs-ins-prev"
            >
              Previous
            </button>
            <span class="small" role="status">Page {{ pageNo() }} of {{ pages() }}</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="pageNo() >= pages()"
              (click)="goto(pageNo() + 1)"
              data-testid="rs-ins-next"
            >
              Next
            </button>
          </nav>
        }
      }
      @if (openId() !== null) {
        <app-rs-panel-state
          [state]="detail()"
          loadingText="Reading the stored answer…"
          (retry)="reopen()"
        />
        @if (detail().data; as d) {
          <article class="item" aria-label="Stored inspection" data-testid="rs-ins-detail">
            <p class="small">
              {{ kindText(d.inspection.kind) }} of
              {{ d.inspection.createdAtUtc | rsUtc: 'd MMM y HH:mm' }} · input
              <code>{{ d.inspection.inputDigest.slice(0, 12) }}</code> · data
              <code>{{ d.inspection.dataDigest.slice(0, 12) }}</code> · answer SHA-256
              <code>{{ d.inspection.resultDigest.slice(0, 16) }}</code> (verified by the engine)
            </p>
            @if (d.featureDiagnostics; as fd) {
              <app-rs-feature-diagnostics [stored]="fd" [studyId]="studyId()" />
            } @else if (d.targetPreview; as tp) {
              <app-rs-target-preview-view [preview]="tp" />
            } @else {
              <p class="small warn" role="status">The stored answer carries no report.</p>
            }
          </article>
        }
      }
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class InspectionsPanelComponent {
  private readonly api = inject(StudioDataApiService);
  readonly studyId = input(0);
  /** An inspection to open on arrival ("stored as inspection #N" elsewhere in Feature studio). */
  readonly focusId = input<number | null>(null);

  readonly kind = signal<InspectionKind | null>(null);
  readonly pageNo = signal(1);
  readonly list = signal<PanelState<PagedData<ResearchInspectionSummary>>>(IDLE);
  readonly openId = signal<number | null>(null);
  readonly detail = signal<PanelState<ResearchInspection>>(IDLE);
  private listSub: Subscription | null = null;
  private detailSub: Subscription | null = null;

  readonly pages = computed(() => {
    const p = this.list().data?.pager;
    return p ? Math.max(1, Math.ceil(p.totalItemCount / Math.max(1, p.itemCountPerPage))) : 1;
  });
  readonly rangeText = computed(() => {
    const p = this.list().data?.pager;
    const n = this.list().data?.data.length ?? 0;
    if (!p || !n) return '';
    const from = (this.pageNo() - 1) * p.itemCountPerPage + 1;
    return `Stored inspections ${from}–${from + n - 1} of ${p.totalItemCount}, newest first`;
  });

  constructor() {
    // Read when the study is known (and again if it changes).
    effect(() => {
      this.studyId();
      untracked(() => this.load());
    });
    // A link from a diagnosis or a preview opens that stored inspection (its read is independent of the page).
    effect(() => {
      const id = this.focusId();
      if (id === null) return;
      untracked(() => {
        if (this.openId() === id) return;
        this.openId.set(id);
        this.reopen();
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.listSub?.unsubscribe();
      this.detailSub?.unsubscribe();
    });
  }

  kindText(k: string): string {
    return k === 'FeatureDiagnostics'
      ? 'Feature diagnostics'
      : k === 'TargetPreview'
        ? 'Target preview'
        : k;
  }

  setKind(k: InspectionKind | null): void {
    this.kind.set(k);
    this.pageNo.set(1);
    this.load();
  }

  goto(n: number): void {
    this.pageNo.set(Math.max(1, Math.min(this.pages(), n)));
    this.load();
  }

  load(): void {
    const id = this.studyId();
    this.listSub?.unsubscribe();
    if (id <= 0) {
      this.list.set(IDLE);
      return;
    }
    this.list.set(LOADING);
    this.listSub = this.api
      .inspections(id, {
        kind: this.kind(),
        currentPage: this.pageNo(),
        itemCountPerPage: PAGE_SIZE,
      })
      .subscribe({
        next: (r) =>
          this.list.set(
            envelopeState(r, 'The stored inspections could not be read.', (d) => !d.data?.length),
          ),
        error: (e: unknown) =>
          this.list.set(failureState(e, 'The stored inspections could not be read.')),
      });
  }

  open(r: ResearchInspectionSummary): void {
    if (this.openId() === r.id) {
      this.openId.set(null);
      this.detail.set(IDLE);
      return;
    }
    this.openId.set(r.id);
    this.reopen();
  }

  reopen(): void {
    const id = this.openId();
    if (id === null) return;
    this.detailSub?.unsubscribe();
    this.detail.set(LOADING);
    this.detailSub = this.api.inspection(id).subscribe({
      next: (r) => this.detail.set(envelopeState(r, 'The stored answer could not be read.')),
      error: (e: unknown) =>
        this.detail.set(failureState(e, 'The stored answer could not be read.')),
    });
  }
}
