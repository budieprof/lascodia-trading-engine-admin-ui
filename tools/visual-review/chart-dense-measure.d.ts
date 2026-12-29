import type { Page } from '@playwright/test';

/** Installed in the page by addInitScript before the chart paints. */
export function observeChartLabels(): void;
export function measurePan(page: Page): Promise<{ frames: number; p95Ms: number }>;
