import {
  ChangeDetectionStrategy,
  Component,
  OnChanges,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import { LOADING, envelopeState, failureState, type PanelState } from '../../../model/panel-state';

import { refRoute, timelineRows } from '../../model/ri-stopping';
import { RiStoppingApiService } from '../../services/ri-stopping-api.service';
import type { ResearchTimeline } from '../../types/ri-stopping.types';

/**
 * The investigation timeline (FR-30, `GET investigations/{id}/timeline`, intel.read): the whole question chain (parents
 * and reopened / amended children) in the order things happened — the amendment before the execution it changed, the
 * objection before its resolution — with each finding's corrections BESIDE it, every stop, stop event and decision
 * summary version, and what the system believed AT THE TIME. Nothing is recomputed into the past. `-14` = hidden.
 */
@Component({
  selector: 'app-ri-timeline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <section class="panel" aria-labelledby="ri-tl-h" data-testid="ri-timeline">
      <h3 id="ri-tl-h">Timeline</h3>
      <app-rs-panel-state [state]="state()" (retry)="load()" emptyText="Nothing recorded yet." />
      @if (state().data; as t) {
        @if (t.chain.length > 1) {
          <p class="small" data-testid="ri-tl-chain">
            Question chain:
            @for (c of t.chain; track c) {
              <a [routerLink]="['/research-studio/intelligence/investigations', c]">#{{ c }}</a
              >{{ ' ' }}
            }
          </p>
        }
        @if (t.currentSummary; as s) {
          <p class="notice notice--info" role="note" data-testid="ri-tl-summary">
            <span>
              Current decision (v{{ s.version }}): {{ s.decision }} —
              <strong>what would change it:</strong> {{ s.whatWouldChange }}
              <a [routerLink]="['/research-studio/intelligence/decisions', s.subjectKey]"
                >all versions</a
              >
            </span>
          </p>
        }
        <ol class="plain timeline" data-testid="ri-tl-entries">
          @for (r of rows(); track r.entry.ref + r.entry.order + $index) {
            <li
              [attr.data-testid]="'ri-tl-' + r.entry.kind + '-' + $index"
              [attr.data-ref]="r.entry.ref"
            >
              <span class="pill" [class]="'pill tone-' + r.tone">{{ r.label }}</span>
              <span class="small muted">{{ r.entry.atUtc }} UTC</span>
              @if (route(r.entry.ref); as link) {
                <a [routerLink]="link">{{ r.entry.summary }}</a>
              } @else {
                {{ r.entry.summary }}
              }
              @if (r.entry.believedThen) {
                <div class="small">Believed then: {{ r.entry.believedThen }}</div>
              }
              @if (r.entry.concerns) {
                <div class="small muted">
                  Concerns <code>{{ r.entry.concerns }}</code>
                </div>
              }
              @if (r.entry.correctedBy) {
                <div class="small warn">
                  Later corrected / resolved by <code>{{ r.entry.correctedBy }}</code>
                </div>
              }
              @for (c of r.corrections; track c.ref) {
                <div
                  class="panel correction"
                  [attr.data-testid]="'ri-tl-correction-' + c.ref"
                  role="note"
                >
                  <span class="pill tone-bad">Correction</span>
                  <span class="small muted">{{ c.atUtc }} UTC</span>
                  {{ c.summary }}
                </div>
              }
            </li>
          } @empty {
            <li class="small">Nothing recorded yet.</li>
          }
        </ol>
      }
    </section>
  `,
  styles: [
    `
      .timeline li {
        border-left: 2px solid var(--border, #ccc);
        padding: 0.25rem 0 0.5rem 0.75rem;
        overflow-wrap: anywhere;
      }
      .correction {
        margin: 0.25rem 0 0 0.5rem;
      }
    `,
  ],
})
export class RiTimelineComponent implements OnChanges {
  private readonly api = inject(RiStoppingApiService);

  readonly investigationId = input.required<number>();
  /** Bumped by the host on every re-read so the timeline re-reads with it. */
  readonly refresh = input(0);

  readonly route = refRoute;
  readonly state = signal<PanelState<ResearchTimeline>>(LOADING);
  readonly rows = computed(() => timelineRows(this.state().data?.entries ?? []));
  private lastFor: number | null = null;

  ngOnChanges(): void {
    const quiet = this.lastFor === this.investigationId();
    this.lastFor = this.investigationId();
    if (!quiet) this.state.set(LOADING);
    this.load();
  }

  load(): void {
    this.api.timeline(this.investigationId()).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The engine refused the timeline.', () => false);
        this.state.set(
          s.status === 'notFound'
            ? { ...s, message: 'This investigation is hidden from you or does not exist.' }
            : s,
        );
      },
      error: (e) => this.state.set(failureState(e, 'Could not load the timeline.')),
    });
  }
}
