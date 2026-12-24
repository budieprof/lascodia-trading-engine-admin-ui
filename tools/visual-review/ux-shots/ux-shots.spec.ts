import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { type Page, expect, test } from '@playwright/test';

import { signIn } from '../../../e2e/support/console-session';
import { mockDiscoveryEngine } from '../../../e2e/support/discovery-engine';
import { mockSdEngine, sdSettingsOn } from '../../../e2e/support/sd-engine';
import { mockDossierEngine } from '../../../e2e/support/strategy-dossier-engine';
import { mockExecutionEngine } from '../../../e2e/support/execution-intelligence-engine';
import { mockInvestigationEngine } from '../../../e2e/support/cross-investigations-engine';
import { mockMarketEngine } from '../../../e2e/support/market-intelligence-engine';
import { mockAuthorEngine } from '../../../e2e/support/pi-author-engine';
import { mockObserveEngine } from '../../../e2e/support/pi-observe-engine';
import { mockEngine as mockPi } from '../../../e2e/support/pi-engine';
import { mockEngine as mockRi } from '../../../e2e/support/ri-engine';
import {
  ok,
  piDay,
  piTimeline,
} from '../../../src/app/features/portfolio-intelligence/testing/pi-fixtures';

import {
  ok as riOk,
  riCritique,
  riInvestigationDetail,
} from '../../../src/app/features/research-studio/intelligence/testing/ri-fixtures';

import { mockStudioList } from './studio-engine';

/** Investigation 21 as a busy record: several deliverables, objections, scored forecasts, triggers and follow-ups. */
function richInvestigation() {
  const base = riInvestigationDetail();
  const at = (d: number, h = 9) => `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:12:00Z`;
  return riInvestigationDetail({
    investigation: {
      ...base.investigation,
      parentInvestigationId: 17,
      createdAtUtc: at(14),
      updatedAtUtc: at(21, 16),
      iteration: 3,
    },
    deliverables: [
      base.deliverables[0],
      {
        ...base.deliverables[0],
        id: 2,
        agentRunId: 79,
        role: 'Designer',
        kind: 'DesignPlan',
        summary: 'Paired comparison on 8 development folds; rival: volatility regime filter.',
        claims: 5,
        suppressedClaims: 0,
        promptVersion: 'ri-designer-v2',
        atUtc: at(19, 11),
      },
      {
        ...base.deliverables[0],
        id: 3,
        agentRunId: 81,
        role: 'Critic',
        kind: 'CriticReview',
        summary: 'Two objections: the interval crosses the minimum effect; costs omit the Asian session swap.',
        claims: 4,
        suppressedClaims: 2,
        promptVersion: 'ri-critic-v3',
        atUtc: at(20, 15),
      },
    ],
    critiques: [
      riCritique({ createdAtUtc: at(20, 15) }),
      riCritique({
        id: 9,
        kind: 'Execution',
        objection: 'Costs omit the Asian-session swap on Wednesday rollovers.',
        evidence: 'run:41 cost model',
        cheapestTest: 'Re-price with the account swap policy.',
        blocking: false,
        severity: 1,
        status: 'Resolved',
        agreesWithRule: true,
        disagreesWith: null,
        resolution: 'Re-priced: effect unchanged within 0.1 bp.',
        createdAtUtc: at(20, 15),
        resolvedAtUtc: at(21, 9),
      }),
      riCritique({
        id: 10,
        kind: 'Portfolio',
        objection: 'Overlaps with strategy #1208 exposure on EURUSD.',
        evidence: null,
        cheapestTest: null,
        blocking: false,
        severity: 1,
        status: 'Open',
        agreesWithRule: null,
        disagreesWith: null,
        createdAtUtc: at(21, 10),
      }),
    ],
    forecasts: [
      {
        id: 1,
        investigationId: 21,
        forecastComputeSeconds: 600,
        forecastLlmTokens: 50_000,
        forecastExposureBuckets: 2,
        forecastDecisionChangeProbability: 0.3,
        decisionValue: 0.4,
        exploration: false,
        rank: 1,
        actualComputeSeconds: 742,
        actualLlmTokens: 61_200,
        actualExposureBuckets: 2,
        decisionChanged: false,
        computeLogError: 0.211,
        decisionBrier: 0.09,
        createdAtUtc: at(15),
        scoredAtUtc: at(19),
      },
      {
        id: 2,
        investigationId: 21,
        forecastComputeSeconds: 900,
        forecastLlmTokens: 80_000,
        forecastExposureBuckets: 3,
        forecastDecisionChangeProbability: 0.42,
        decisionValue: 0.42,
        exploration: false,
        rank: 2,
        actualComputeSeconds: null,
        actualLlmTokens: null,
        actualExposureBuckets: null,
        decisionChanged: null,
        computeLogError: null,
        decisionBrier: null,
        createdAtUtc: at(20),
        scoredAtUtc: null,
      },
    ],
    triggers: [
      {
        id: 31,
        programmeId: 3,
        kind: 'NewEvidence',
        subjectRef: 'finding:96',
        summary: 'A sibling finding rejected momentum alone on GBPUSD H1.',
        status: 'Consumed',
        statusReason: null,
        investigationId: 21,
        detectedAtUtc: at(14, 7),
        consumedAtUtc: at(14, 8),
      },
      {
        id: 34,
        programmeId: 3,
        kind: 'DataCorrection',
        subjectRef: 'feed:EURUSD:H1',
        summary: 'Broker corrected 3 H1 bars on 2026-12-18.',
        status: 'Pending',
        statusReason: 'waiting for the next iteration',
        investigationId: 21,
        detectedAtUtc: at(19, 6),
        consumedAtUtc: null,
      },
    ],
    childInvestigationIds: [24, 26],
  });
}

/**
 * Screenshot driver for the research UI rework (docs/design/research-ui-kit.md). Every engine call is answered by the
 * e2e mocks (`signIn` answers everything else at the engine origin with 404 and refuses the hub socket); on top of that
 * a guard aborts every request that leaves localhost, so nothing here can reach a live engine.
 */

const OUT = process.env['UX_OUT'] ?? join(process.cwd(), 'tmp-ux-shots');
const ONLY = process.env['UX_ONLY'] ?? '';

type Variant = { theme: 'light' | 'dark'; width: number; height: number };
const VARIANTS: Variant[] = [
  { theme: 'light', width: 1440, height: 900 },
  { theme: 'dark', width: 1440, height: 900 },
  // The 200 % zoom proxy: a 1440 px window at 200 % lays out a 720 px CSS viewport.
  { theme: 'light', width: 720, height: 900 },
  // Opt-in (integration gate): the 200 % proxy in the dark theme too.
  ...(process.env['UX_DARK_720'] ? [{ theme: 'dark' as const, width: 720, height: 900 }] : []),
];

/** A 45-trading-day timeline (equity drift, one feed gap) so the charts and strip read like a real account. */
function richTimeline() {
  const days = [];
  let equity = 10_000;
  for (let k = 0; k < 45; k++) {
    const d = new Date(Date.UTC(2026, 10, 3) + k * 86_400_000);
    const iso = d.toISOString().slice(0, 10);
    const net = Math.round((Math.sin(k / 4) * 60 + (k % 7) * 9 - 22) * 100) / 100;
    equity += net;
    const gap = k === 18;
    days.push(
      piDay({
        day: `${iso}T00:00:00Z`,
        fromUtc: `${iso}T00:00:00Z`,
        toUtc: `${iso}T22:00:00Z`,
        equity: gap ? null : Math.round(equity * 100) / 100,
        balance: gap ? null : Math.round((equity - 40 + (k % 5) * 12) * 100) / 100,
        marginUsed: gap ? null : 300 + ((k * 37) % 400),
        netResult: net,
        commission: -(4 + (k % 4)),
        swap: -((k % 3) * 0.6),
        opportunities: {
          eligible: 3 + (k % 5),
          rejected: k % 6 === 0 ? 1 : 0,
          blocked: k % 4 === 0 ? 2 : k % 3 === 0 ? 1 : 0,
          submitted: 1 + (k % 3),
          filled: 1 + (k % 2),
        },
        allocation: {
          intendedLots: 1 + (k % 3) * 0.5,
          permittedLots: 0.8 + (k % 3) * 0.4,
          realisedLots: 0.6 + (k % 3) * 0.3,
        },
        exposure: [
          { currency: 'EUR', net: 40_000 + ((k * 3_000) % 30_000) },
          { currency: 'USD', net: -(40_000 + ((k * 3_000) % 30_000)) + 12_000 },
          { currency: 'GBP', net: -12_000 + (k % 5) * 2_000 },
        ],
        refusals:
          k % 4 === 0
            ? { 'capacity.max_open': 2, ...(k % 6 === 0 ? { 'tier1.spread': 1 } : {}) }
            : k % 6 === 0
              ? { 'tier1.spread': 1 }
              : k % 3 === 0
                ? { 'risk.daily_loss': 1 }
                : {},
        availability: gap
          ? {
              balances: 'FeedUnavailable',
              riskSnapshots: 'FeedUnavailable',
              opportunities: 'Observed',
              members: {},
            }
          : {
              balances: 'Observed',
              riskSnapshots: 'Observed',
              opportunities: 'Observed',
              members: { '31': 'Observed', '32': 'Observed' },
            },
      }),
    );
  }
  const base = piTimeline();
  return piTimeline({
    fromUtc: days[0].fromUtc,
    toUtc: days[days.length - 1].toUtc,
    days,
    members: [
      ...base.members,
      {
        ...base.members[0],
        id: 32,
        strategyId: 1215,
        bindingId: 6,
        revision: 'r1',
        lotMultiplier: 0.5,
        symbol: 'GBPUSD',
        timeframe: 'H4',
        modelId: 88,
        validFromUtc: '2026-11-10T00:00:00Z',
      },
    ],
  });
}

interface Shot {
  name: string;
  url: string;
  pilot?: boolean;
  mock: (page: Page) => Promise<unknown>;
  /** Something that proves the page painted its data. */
  ready?: string;
  /** A UI action before the shot (open a dialog). Never confirms anything. */
  act?: (page: Page) => Promise<void>;
}

const RI = '/research-studio/intelligence';
const PI = '/portfolio-intelligence';

const SHOTS: Shot[] = [
  // ── Pilots ──
  { name: 'pilot1-rs-studies', url: '/research-studio', pilot: true, mock: mockStudioList },
  {
    name: 'pilot2-ri-investigation',
    url: `${RI}/investigations/21`,
    pilot: true,
    mock: (p) =>
      mockRi(p, {
        extra: (c) =>
          c.method === 'GET' && c.path === '/investigations/21'
            ? { json: riOk(richInvestigation()) }
            : undefined,
      }),
  },
  {
    name: 'pilot3-pi-account',
    url: `${PI}/accounts/7`,
    pilot: true,
    mock: (p) =>
      mockPi(p, {
        extra: (c) =>
          c.path === '/accounts/7/timeline' ? { json: ok(richTimeline()) } : undefined,
      }),
  },
  // ── RI area (feat/ux-ri): every Research Intelligence route on the mocked engine (before shots: ux-prep/ri) ──
  { name: 'ri-01-briefing', url: `${RI}`, mock: (p) => mockRi(p) },
  { name: 'ri-02-programmes', url: `${RI}/programmes`, mock: (p) => mockRi(p) },
  { name: 'ri-03-programme-detail', url: `${RI}/programmes/3`, mock: (p) => mockRi(p) },
  { name: 'ri-04-mandate-detail', url: `${RI}/mandates/12`, mock: (p) => mockRi(p) },
  { name: 'ri-05-agents', url: `${RI}/agents`, mock: (p) => mockRi(p) },
  { name: 'ri-06-agent-run', url: `${RI}/agents/77`, mock: (p) => mockRi(p) },
  { name: 'ri-08-findings', url: `${RI}/findings`, mock: (p) => mockRi(p) },
  { name: 'ri-09-finding-detail', url: `${RI}/findings/101`, mock: (p) => mockRi(p) },
  { name: 'ri-09b-finding-detail-flagged', url: `${RI}/findings/102`, mock: (p) => mockRi(p) },
  { name: 'ri-10-question-detail', url: `${RI}/questions/41`, mock: (p) => mockRi(p) },
  { name: 'ri-11-freshness', url: `${RI}/freshness`, mock: (p) => mockRi(p) },
  { name: 'ri-12-dependencies', url: `${RI}/dependencies`, mock: (p) => mockRi(p) },
  { name: 'ri-12b-dependencies-result', url: `${RI}/dependencies?kind=Feed&id=3`, mock: (p) => mockRi(p) },
  { name: 'ri-13-proposals', url: `${RI}/proposals`, mock: (p) => mockRi(p) },
  { name: 'ri-14-performance', url: `${RI}/performance`, mock: (p) => mockRi(p) },
  { name: 'ri-15-deployment', url: `${RI}/deployment`, mock: (p) => mockRi(p) },
  { name: 'ri-16-imports', url: `${RI}/imports`, mock: (p) => mockRi(p) },
  { name: 'ri-17-descriptors', url: `${RI}/descriptors`, mock: (p) => mockRi(p) },
  { name: 'ri-18-descriptor-detail', url: `${RI}/descriptors/31`, mock: (p) => mockRi(p) },
  { name: 'ri-19-related', url: `${RI}/related`, mock: (p) => mockRi(p) },
  { name: 'ri-19b-related-result', url: `${RI}/related?q=compression%20EURUSD`, mock: (p) => mockRi(p) },
  { name: 'ri-20-benchmark', url: `${RI}/benchmark`, mock: (p) => mockRi(p) },
  { name: 'ri-21-benchmark-run', url: `${RI}/benchmark/runs/4`, mock: (p) => mockRi(p) },
  { name: 'ri-22-design', url: `${RI}/design`, mock: (p) => mockRi(p) },
  { name: 'ri-23-design-detail', url: `${RI}/designs/3`, mock: (p) => mockRi(p) },
  { name: 'ri-24-critic-pass', url: `${RI}/critic-passes/52`, mock: (p) => mockRi(p) },
  { name: 'ri-25-critic-resolution', url: `${RI}/critic-resolutions/61`, mock: (p) => mockRi(p) },
  { name: 'ri-26-stops', url: `${RI}/stops`, mock: (p) => mockRi(p) },
  { name: 'ri-27-stop-detail', url: `${RI}/stops/7`, mock: (p) => mockRi(p) },
  { name: 'ri-27b-stop-detail-operational', url: `${RI}/stops/8`, mock: (p) => mockRi(p) },
  { name: 'ri-28-decisions', url: `${RI}/decisions`, mock: (p) => mockRi(p) },
  { name: 'ri-29-decision-subject', url: `${RI}/decisions/investigation%3A21`, mock: (p) => mockRi(p) },
  { name: 'ri-30-method', url: `${RI}/method`, mock: (p) => mockRi(p) },
  { name: 'ri-31-method-decisions', url: `${RI}/method/decisions`, mock: (p) => mockRi(p) },
  { name: 'ri-32-method-decision', url: `${RI}/method/decisions/301`, mock: (p) => mockRi(p) },
  { name: 'ri-33-method-comparison', url: `${RI}/method/comparisons/5`, mock: (p) => mockRi(p) },
  { name: 'ri-34-method-scorecard', url: `${RI}/method/scorecards/9`, mock: (p) => mockRi(p) },
  { name: 'ri-35-boundary-checks', url: `${RI}/boundary-checks`, mock: (p) => mockRi(p) },
  { name: 'ri-36-boundary-check', url: `${RI}/boundary-checks/71`, mock: (p) => mockRi(p) },
  { name: 'ri-36b-boundary-check-hidden', url: `${RI}/boundary-checks/999`, mock: (p) => mockRi(p) },
  { name: 'ri-37-sealing', url: `${RI}/sealing`, mock: (p) => mockRi(p) },
  { name: 'ri-38-admin', url: `${RI}/admin`, mock: (p) => mockRi(p) },
  // ── Audit: representative pages across the four areas ──
  { name: 'audit01-ri-briefing-dashboard', url: RI, mock: (p) => mockRi(p) },
  { name: 'audit02-ri-findings-list', url: `${RI}/findings`, mock: (p) => mockRi(p) },
  { name: 'audit03-ri-finding-detail', url: `${RI}/findings/101`, mock: (p) => mockRi(p) },
  { name: 'audit04-ri-programmes-list', url: `${RI}/programmes`, mock: (p) => mockRi(p) },
  { name: 'audit05-pi-landing', url: PI, mock: (p) => mockPi(p) },
  { name: 'audit06-pi-comparison-detail', url: `${PI}/comparisons/95`, mock: (p) => mockPi(p) },
  { name: 'audit07-pi-policy-form', url: `${PI}/policies/41`, mock: (p) => mockAuthorEngine(p) },
  { name: 'audit08-pi-decisions-list', url: `${PI}/decisions`, mock: (p) => mockObserveEngine(p) },
  {
    name: 'audit09-pi-pause-dialog',
    url: `${PI}/admin`,
    mock: (p) => mockPi(p),
    act: async (p) => {
      await p.getByTestId('pi-admin-tenant-toggle').click({ timeout: 8000 });
      await p.waitForTimeout(400);
    },
  },
  {
    name: 'audit10-smx-discovery-dashboard',
    url: '/strategy-intelligence/discovery',
    mock: (p) => mockDiscoveryEngine(p),
  },
  {
    name: 'audit11-smx-dossier-detail',
    url: '/strategy-intelligence/dossier/strategies/42',
    mock: (p) => mockDossierEngine(p),
  },
  {
    name: 'audit12-smx-execution-chain',
    url: '/strategy-intelligence/execution/chains/9002',
    mock: (p) => mockExecutionEngine(p),
  },
  {
    name: 'audit13-smx-investigations-list',
    url: '/strategy-intelligence/investigations',
    mock: (p) => mockInvestigationEngine(p),
  },
  {
    name: 'audit14-smx-ask-form',
    url: '/strategy-intelligence/investigations/ask?strategyId=1209',
    mock: (p) => mockInvestigationEngine(p),
  },
  // ── SMX SX-2 market intelligence (new area): off (production) first, then every view on ──
  { name: 'mi01-overview-off', url: '/strategy-intelligence/market', mock: (p) => mockMarketEngine(p, { enabled: false }) },
  { name: 'mi02-overview', url: '/strategy-intelligence/market', mock: (p) => mockMarketEngine(p) },
  { name: 'mi03-records', url: '/strategy-intelligence/market/records?symbol=EURUSD&timeframe=H1', mock: (p) => mockMarketEngine(p) },
  { name: 'mi04-record', url: '/strategy-intelligence/market/records/9', mock: (p) => mockMarketEngine(p) },
  { name: 'mi05-classifiers', url: '/strategy-intelligence/market/classifiers', mock: (p) => mockMarketEngine(p) },
  {
    name: 'mi06-detector-errors',
    url: '/strategy-intelligence/market/classifiers/errors?version=Configurable%2F3%23a1b2c3d4&symbol=EURUSD',
    mock: (p) => mockMarketEngine(p),
  },
  { name: 'mi07-declines', url: '/strategy-intelligence/market/declines', mock: (p) => mockMarketEngine(p) },
  { name: 'mi08-decline', url: '/strategy-intelligence/market/declines/3', mock: (p) => mockMarketEngine(p) },
  { name: 'mi09-comparisons', url: '/strategy-intelligence/market/comparisons', mock: (p) => mockMarketEngine(p) },
  { name: 'mi10-comparison', url: '/strategy-intelligence/market/comparisons/4', mock: (p) => mockMarketEngine(p) },
  { name: 'mi11-queue-off', url: '/strategy-intelligence/market/comparisons/new', mock: (p) => mockMarketEngine(p, { enabled: false }) },
  // SX-2 gaps (2026-12-23): as-of on declines (G2), records of one classification (G3).
  { name: 'mi12-declines-asof', url: '/strategy-intelligence/market/declines?asOf=2026-12-23T00%3A00%3A00.000Z', mock: (p) => mockMarketEngine(p) },
  { name: 'mi13-records-classification', url: '/strategy-intelligence/market/records?classificationKey=EURUSD%7CH1%7C7781', mock: (p) => mockMarketEngine(p) },
  // ── Strategy discovery (WS-G, new pages; module-off first because everything ships off) ──
  { name: 'sd01-start-off', url: '/research-studio/discover', mock: (p) => mockSdEngine(p), ready: '[data-testid="sd-module-off"]' },
  { name: 'sd02-start-on', url: '/research-studio/discover', mock: (p) => mockSdEngine(p, { settings: sdSettingsOn() }) },
  { name: 'sd03-campaigns', url: '/research-studio/campaigns', mock: (p) => mockSdEngine(p, { settings: sdSettingsOn() }) },
  { name: 'sd04-brief', url: '/research-studio/campaigns/7', mock: (p) => mockSdEngine(p, { settings: sdSettingsOn() }) },
  { name: 'sd05-search', url: '/research-studio/campaigns/7/search', mock: (p) => mockSdEngine(p, { settings: sdSettingsOn() }) },
  { name: 'sd06-families', url: '/research-studio/campaigns/7/families?family=2', mock: (p) => mockSdEngine(p, { settings: sdSettingsOn() }) },
  { name: 'sd07-result', url: '/research-studio/campaigns/7/result', mock: (p) => mockSdEngine(p, { settings: sdSettingsOn() }) },
  { name: 'sd08-forecast', url: '/research-studio/campaigns/7/forecast', mock: (p) => mockSdEngine(p, { settings: sdSettingsOn() }) },
  { name: 'sd09-builder', url: '/research-studio/builder/31', mock: (p) => mockSdEngine(p, { settings: sdSettingsOn() }) },
  { name: 'sd10-compare', url: '/research-studio/builder/31/compare/30?from=2024-01-01&to=2025-12-31', mock: (p) => mockSdEngine(p, { settings: sdSettingsOn() }) },
];

/** Aborts anything that leaves localhost (registered first, so it only sees what no mock answered). */
async function guard(page: Page): Promise<void> {
  await page.route(
    (url) => !/^(http:\/\/localhost(:\d+)?|data:|blob:)/.test(url.toString()),
    (route) => route.abort(),
  );
}

const selected = SHOTS.filter((s) =>
  !ONLY
    ? true
    : ONLY === 'pilot'
      ? s.pilot
      : ONLY === 'audit'
        ? !s.pilot && !s.name.startsWith('ri-')
        : ONLY === 'ri'
          ? s.name.startsWith('ri-')
          : s.name === ONLY,
);

for (const shot of selected) {
  for (const v of VARIANTS) {
    const file = `${shot.name}--${v.theme}-${v.width}.png`;
    test(file, async ({ page }) => {
      mkdirSync(OUT, { recursive: true });
      await page.setViewportSize({ width: v.width, height: v.height });
      await page.addInitScript((theme) => {
        try {
          localStorage.setItem('lascodia.theme', theme);
        } catch {
          /* ignore */
        }
      }, v.theme);
      await guard(page);
      await signIn(page);
      await shot.mock(page);
      await page.goto(shot.url, { waitUntil: 'commit' });
      await expect(page.locator('main#main-content')).toBeVisible({ timeout: 60_000 });
      await page.waitForLoadState('networkidle');
      if (shot.ready) await page.locator(shot.ready).first().waitFor({ timeout: 15_000 });
      await page.waitForTimeout(1200);
      if (shot.act) await shot.act(page).catch(() => undefined);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (overflow > 1) console.log(`[overflow] ${file}: ${overflow}px sideways`);
      const clipped = await page.evaluate(() => {
        // Clipped text: an element that hides its own overflow while its text is wider (or taller) than its box. ag-grid
        // cells are left out (the grid truncates with a tooltip and the full value in the DOM, kit §6) and so is .sr-only.
        const out: string[] = [];
        document.querySelectorAll<HTMLElement>('main *').forEach((el) => {
          if (el.closest('.ag-cell, .ag-header-cell, .sr-only, [aria-hidden="true"]')) return;
          const cs = getComputedStyle(el);
          const hides = (v: string) => v === 'hidden' || v === 'clip';
          const wide = hides(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
          const tall = hides(cs.overflowY) && el.scrollHeight > el.clientHeight + 2 && cs.webkitLineClamp === 'none';
          if (!(wide || tall) || !el.clientWidth) return;
          const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim());
          if (!own) return;
          const id = el.getAttribute('data-testid') ?? el.tagName.toLowerCase() + '.' + [...el.classList].slice(0, 2).join('.');
          out.push(`${id} "${(el.textContent ?? '').trim().slice(0, 40)}"`);
        });
        return out;
      });
      if (clipped.length) console.log(`[clipped] ${file}: ${clipped.length} — ${clipped.slice(0, 6).join(' | ')}`);
      await page.screenshot({ path: join(OUT, file), fullPage: true, animations: 'disabled' });
    });
  }
}
