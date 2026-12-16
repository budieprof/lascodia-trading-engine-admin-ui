import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { ResearchStudyTrial } from '../../research-studio.types';
import type { SliceMetrics } from '../../types/models.types';
import { num, pctText } from '../../model/models-logic';
import { decayChart, prefersReducedMotion, thresholdsChart } from '../../model/w5-charts';
import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import { StudioFoldPipe, StudioRPipe, StudioUtcPipe } from '../studio-pipes';

const DIMENSIONS = ['instrument', 'volatility', 'regime', 'session'] as const;

/**
 * One trial's W5 report (`TrialMetrics.report`, `.task`, `.stacking`; nothing fetched): precision / recall at
 * thresholds, slices by instrument / volatility / regime / session (with each slice's unavailable reason and the regime
 * source), regression and ranking metrics, the value-task metrics, economics of the model vs take-all with fill
 * assumptions, cost stress, delayed entry, missing bars, threshold sensitivity, decay (per fold and rolling, slope
 * t-stat), the block bootstrap of the trade sequence and the stacking folds. Thresholds and decay are also charted;
 * every figure stays a table (the accessible fallback).
 */
@Component({
  selector: 'app-rs-trial-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, ChartCardComponent, StudioFoldPipe, StudioRPipe],
  styleUrl: '../models-tab/w5-panels.scss',
  templateUrl: './trial-report.component.html',
})
export class TrialReportComponent {
  readonly trial = input.required<ResearchStudyTrial>();

  readonly num = num;
  readonly pct = pctText;
  readonly report = computed(() => this.trial().metrics?.report ?? null);
  readonly task = computed(() => this.trial().metrics?.task ?? null);
  readonly stacking = computed(() => this.trial().metrics?.stacking ?? null);
  private readonly animate = !prefersReducedMotion();
  readonly thresholdOptions = computed(() => {
    const r = this.report();
    return r ? thresholdsChart(r.thresholds, { animate: this.animate }) : null;
  });
  readonly decayOptions = computed(() => {
    const r = this.report();
    return r ? decayChart(r.decay, { animate: this.animate }) : null;
  });
  readonly slicesByDimension = computed(() => {
    const out: { dimension: string; rows: SliceMetrics[] }[] = [];
    const slices = this.report()?.slices ?? [];
    const dims = [...DIMENSIONS, ...new Set(slices.map((s) => s.dimension))].filter(
      (d, i, a) => a.indexOf(d) === i,
    );
    for (const d of dims) {
      const rows = slices.filter((s) => s.dimension === d);
      if (rows.length) out.push({ dimension: d, rows });
    }
    return out;
  });
  readonly isValueTask = computed(() => {
    const t = this.report()?.task ?? this.task()?.taskType ?? 'binary';
    return t !== 'binary';
  });

  /** A bar width (0–100 %) for a value against the largest magnitude in its column (decorative; the table has the numbers). */
  barWidth(v: number | null | undefined, max: number): number {
    if (v == null || !Number.isFinite(v) || max <= 0) return 0;
    return Math.round((Math.abs(v) / max) * 100);
  }

  maxSkillOf(rows: readonly SliceMetrics[]): number {
    return this.maxAbs(rows.map((x) => x.brierSkill));
  }

  weightsText(w: readonly number[]): string {
    return w.map((x) => num(x)).join(', ');
  }

  maxAbs(values: readonly (number | null | undefined)[]): number {
    return values.reduce<number>(
      (m, v) => (v != null && Number.isFinite(v) ? Math.max(m, Math.abs(v)) : m),
      0,
    );
  }
}
