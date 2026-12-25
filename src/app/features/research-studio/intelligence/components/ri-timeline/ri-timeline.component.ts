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
import { RkSectionComponent, utcStamp } from '@shared/components/research-kit';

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
  imports: [RouterLink, PanelStateComponent, RkSectionComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <rk-section
      title="Timeline"
      testId="ri-timeline"
      [count]="rows().length || null"
      countNoun="entries"
      hint="The whole question chain in the order things happened, with what the system believed at the time. Corrections sit beside what they correct."
    >
      <app-rs-panel-state [state]="state()" (retry)="load()" emptyText="Nothing recorded yet." />
      @if (state().data; as t) {
        @if (t.chain.length > 1) {
          <p class="small chain" data-testid="ri-tl-chain">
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
        <ol class="tl" data-testid="ri-tl-entries">
          @for (r of rows(); track r.entry.ref + r.entry.order + $index) {
            <li
              class="it"
              [class]="'it t-' + r.tone"
              [attr.data-testid]="'ri-tl-' + r.entry.kind + '-' + $index"
              [attr.data-ref]="r.entry.ref"
            >
              <span class="dot" aria-hidden="true"></span>
              <time class="at" [attr.datetime]="r.entry.atUtc">{{ stamp(r.entry.atUtc) }}</time>
              <div class="what">
                <div class="line">
                  <span class="pill" [class]="'pill tone-' + r.tone">{{ r.label }}</span>
                  @if (route(r.entry.ref); as link) {
                    <a [routerLink]="link">{{ r.entry.summary }}</a>
                  } @else {
                    <span>{{ r.entry.summary }}</span>
                  }
                </div>
                @if (r.entry.believedThen) {
                  <div class="sub">Believed then: {{ r.entry.believedThen }}</div>
                }
                @if (r.entry.concerns) {
                  <div class="sub">
                    Concerns <code>{{ r.entry.concerns }}</code>
                  </div>
                }
                @if (r.entry.correctedBy) {
                  <div class="sub warn">
                    Later corrected / resolved by <code>{{ r.entry.correctedBy }}</code>
                  </div>
                }
                @for (c of r.corrections; track c.ref) {
                  <div
                    class="correction"
                    [attr.data-testid]="'ri-tl-correction-' + c.ref"
                    role="note"
                  >
                    <span class="pill tone-bad">Correction</span>
                    <span class="sub">{{ stamp(c.atUtc) }}</span>
                    {{ c.summary }}
                  </div>
                }
              </div>
            </li>
          } @empty {
            <li class="small muted">Nothing recorded yet.</li>
          }
        </ol>
      }
    </rk-section>
  `,
  styles: [
    `
      .chain {
        margin: 0 0 8px;
      }
      .tl {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .it {
        --c: var(--rk-hairline-strong, var(--border));
        position: relative;
        display: grid;
        grid-template-columns: 9.5rem minmax(0, 1fr);
        gap: 2px 12px;
        padding: 5px 0 6px 18px;
        overflow-wrap: anywhere;
      }
      .it::before {
        content: '';
        position: absolute;
        left: 4px;
        top: 0;
        bottom: 0;
        width: 1px;
        background: var(--rk-hairline-strong, var(--border));
      }
      .it:first-child::before {
        top: 11px;
      }
      .it:last-child::before {
        bottom: calc(100% - 11px);
      }
      .dot {
        position: absolute;
        left: 0;
        top: 7px;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: var(--rk-surface, var(--bg-primary));
        border: 2px solid var(--c);
      }
      .t-ok {
        --c: var(--rk-tone-ok);
      }
      .t-warn {
        --c: var(--rk-tone-warn);
      }
      .t-bad {
        --c: var(--rk-tone-bad);
      }
      .t-info {
        --c: var(--rk-tone-info);
      }
      .at {
        font-size: 11.5px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
        padding-top: 2px;
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 8px;
      }
      .sub {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .sub.warn {
        color: var(--rk-tone-warn);
      }
      .correction {
        margin: 4px 0 0;
        padding: 4px 8px;
        border-left: 3px solid var(--rk-tone-bad);
        border-radius: 4px;
        background: color-mix(in srgb, var(--rk-tone-bad) 6%, transparent);
        font-size: 12.5px;
      }
      @media (max-width: 720px) {
        .it {
          grid-template-columns: minmax(0, 1fr);
        }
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
  readonly stamp = utcStamp;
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
