import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { mockAuthorEngine } from './support/pi-author-engine';
import { AREA, sent } from './support/pi-engine';

/**
 * Portfolio Intelligence PI-3 "Author" workspaces end to end, against a mocked engine (`support/pi-author-engine.ts`;
 * nothing reaches a real engine, the hub socket is refused so the area runs on its polling fallback): the policy
 * workspace (visual ⇄ source round trip with real splices, diagnostics that jump to the source, an unsafe rule refused
 * with the engine's named code, a stale save answered -409 and resolved without overwriting, revisions and diff), the
 * stress laboratory (all seven scenarios, provenance, binding constraint, refusals verbatim), dependencies, unused
 * capacity, comparisons (DiagnoseFirst, reproduce), a permission-refused role, then axe (WCAG 2.1 AA), keyboard reach
 * and 200% zoom. Under load each navigation waits for `commit` and then the page's main landmark.
 */

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

const source = (page: Page) => page.getByTestId('pi-pol-source');

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('policy workspace: visual ⇄ source round trip keeps comments, trailing commas and annotations byte for byte', async ({
  page,
}) => {
  const engine = await mockAuthorEngine(page);
  await open(page, '/policies');
  await expect(page.getByTestId('pi-pols-row-41')).toContainText('Fund the candidate');
  await page.getByTestId('pi-pols-row-41').getByRole('link', { name: /^#41 / }).click();
  await expect(page.getByTestId('pi-pol-never-live')).toContainText(
    'never changes the live account',
  );
  await expect(source(page)).toHaveValue(/"maxConcurrentPositions": 5/);

  // visual → source: one splice, adopted after the round trip is proven
  const slots = page.getByTestId('pi-vis-f-caps-maxConcurrentPositions');
  await slots.fill('4');
  await slots.press('Tab');
  await expect(source(page)).toHaveValue(/"maxConcurrentPositions": 4/);
  const text = await source(page).inputValue();
  expect(text).toContain('// annotation: kept byte for byte');
  expect(text).toContain('"$layout": { "x": 10 }');
  expect(text).toContain('"maxOpenRiskPct": 3, },');
  const visual = sent(engine, 'POST', '/policies/visual');
  expect(visual).toHaveLength(1);
  expect(visual[0].body).toMatchObject({
    edits: [{ op: 'set', nodeId: 'caps', field: 'maxConcurrentPositions', value: 4 }],
  });
  expect((visual[0].body as { registry: unknown }).registry).toBeTruthy();
  await expect(page.getByTestId('pi-pol-dirty')).toContainText('Unsaved changes');

  // source → visual: the engine's model of the edited text drives the form
  await source(page).fill(text.replace('"maxOpenRiskPct": 3', '"maxOpenRiskPct": 2'));
  await expect(page.getByTestId('pi-vis-f-caps-maxOpenRiskPct')).toHaveValue('2');

  // source-only nodes are shown read-only, never rewritten
  const only = page.getByTestId('pi-vis-source-only-source-layout');
  await expect(only).toContainText('annotation');
  await expect(only.locator('input, select, textarea')).toHaveCount(0);

  // undo restores the text before the visual splice
  await page.getByTestId('pi-pol-undo').click();
  await page.getByTestId('pi-pol-undo').click();
  await expect(source(page)).toHaveValue(/"maxConcurrentPositions": 5/);
  expect(
    engine.calls.filter(
      (c) => c.method === 'PUT' || (c.method === 'POST' && c.path === '/policies'),
    ),
  ).toHaveLength(0);
});

test('policy workspace: an unsafe rule is refused with the engine’s named code; a diagnostic jumps to its line and column', async ({
  page,
}) => {
  await mockAuthorEngine(page);
  await open(page, '/policies/41');
  await expect(source(page)).toHaveValue(/schemaVersion/);
  const t = await source(page).inputValue();
  await source(page).fill(t.replace('  "priority"', '  "orderTicket": 1,\n  "priority"'));
  await expect(page.getByTestId('pi-pol-unsafe')).toContainText('policy.forbidden.orderPlacement');
  await expect(page.getByTestId('pi-pol-save')).toBeDisabled();
  const diag = page.getByTestId('pi-diag-policy.forbidden.orderPlacement');
  await expect(diag).toContainText('$.orderTicket');
  await expect(diag).toContainText(/line 8, column 3/);
  await diag.click();
  await expect(source(page)).toBeFocused();
  const caret = await source(page).evaluate((el: HTMLTextAreaElement) => {
    const before = el.value.slice(0, el.selectionStart);
    return { line: before.split('\n').length, column: before.length - before.lastIndexOf('\n') };
  });
  expect(caret).toEqual({ line: 8, column: 3 });
  // a cap looser than the account is a risk-limit refusal, by name
  await source(page).fill(t.replace('"maxConcurrentPositions": 5', '"maxConcurrentPositions": 50'));
  await expect(page.getByTestId('pi-pol-unsafe')).toContainText('policy.forbidden.riskLimit');
});

test('policy workspace: a stale save is refused (-409) and never overwrites; the conflict is resolved by hand', async ({
  page,
}) => {
  const engine = await mockAuthorEngine(page);
  await open(page, '/policies/41');
  await expect(source(page)).toHaveValue(/schemaVersion/);
  const t = await source(page).inputValue();
  const mine = t.replace('"maxOpenRiskPct": 3', '"maxOpenRiskPct": 2');
  await source(page).fill(mine);
  await expect(page.getByTestId('pi-pol-save')).toBeEnabled();

  engine.author.bumpVersion(); // someone else saves v3 meanwhile
  await page.getByTestId('pi-pol-save').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await expect(dialog).toContainText('never changes the live account');
  await dialog.getByTestId('rs-reason').fill('Lower the open-risk budget');
  await dialog.getByTestId('rs-reason-confirm').click();

  const conflict = page.getByTestId('pi-pol-conflict');
  await expect(conflict).toContainText('v2 → v3');
  await expect(page.getByTestId('pi-pol-conflict-mine')).toHaveValue(mine);
  await expect(page.getByTestId('pi-pol-conflict-theirs')).toHaveValue(/Fund the candidate \(v3\)/);
  await expect(source(page)).toHaveValue(mine);
  let puts = sent(engine, 'PUT', '/policies/41');
  expect(puts).toHaveLength(1);
  expect(puts[0].body).toMatchObject({ expectedVersion: 2, source: mine });

  await expect(page.getByTestId('pi-pol-merge')).toContainText('combine cleanly');
  await page.getByTestId('pi-pol-use-merged').click();
  await expect(conflict).toHaveCount(0);
  await expect(source(page)).toHaveValue(/"maxOpenRiskPct": 2/);
  await expect(source(page)).toHaveValue(/Fund the candidate \(v3\)/);
  expect(sent(engine, 'PUT', '/policies/41')).toHaveLength(1); // nothing re-sent on its own

  await page.getByTestId('pi-pol-save').click();
  await dialog.getByTestId('rs-reason').fill('Merged with v3');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('pi-pol-notice')).toContainText('v4');
  await expect(page.getByTestId('pi-pol-notice')).toContainText('live account is unchanged');
  puts = sent(engine, 'PUT', '/policies/41');
  expect(puts).toHaveLength(2);
  expect(puts[1].body).toMatchObject({ expectedVersion: 3 });
});

test('policy workspace: revisions, a diff with what it invalidates, freeze needs the typed word, a comparison from a saved version', async ({
  page,
}) => {
  const engine = await mockAuthorEngine(page);
  await open(page, '/policies/41');
  await expect(page.getByTestId('pi-rev-table')).toContainText('v1');
  await page.getByTestId('pi-rev-compare').click();
  await expect(page.getByTestId('pi-diff-invalidation')).toContainText('caps');
  await expect(page.getByTestId('pi-diff-comparisons')).toContainText('#90');
  await expect(page.getByTestId('pi-diff-hunks')).toContainText('maxConcurrentPositions');

  await page.getByTestId('pi-pol-freeze').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await dialog.getByTestId('rs-reason').fill('Ready for a shadow comparison');
  await expect(dialog.getByTestId('rs-reason-confirm')).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('FREEZE');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('pi-pol-notice')).toContainText('Frozen');
  expect(sent(engine, 'PUT', '/policies/41')[0].body).toMatchObject({
    status: 'Frozen',
    expectedVersion: 2,
  });

  await page.getByTestId('pi-pol-compare').click();
  await page.getByRole('button', { name: 'Run comparison', exact: true }).click();
  await expect(page.getByTestId('pi-pol-notice-link')).toContainText('#95');
  expect(sent(engine, 'POST', '/comparisons')[0].body).toMatchObject({
    kind: 'ExplicitAlternatives',
    policyId: 41,
    policyVersion: 2,
  });
});

test('stress lab: all seven scenarios, confirmed; refusals verbatim; the engine’s freshness, ledger entries, binding constraint and provenance; older runs not recorded', async ({
  page,
}) => {
  const engine = await mockAuthorEngine(page);
  await open(page, '/stress-runs');
  await expect(page.getByTestId('pi-stress-row-62')).toContainText(
    'the frozen start cannot be reproduced',
  );
  // The start form is collapsed until "New stress run"; nothing is flagged before anything is typed.
  await page.getByTestId('pi-stress-new').click();
  await expect(page.getByTestId('pi-stress-start')).not.toContainText('Name the comparison');
  await page.getByTestId('pi-stress-comparison').fill('91');
  await page.getByTestId('pi-stress-review').click();
  await page.getByRole('button', { name: 'Start stress run', exact: true }).click();
  await expect(page.getByTestId('pi-stress-notice')).toContainText('Stress run queued.');
  const post = sent(engine, 'POST', '/stress-runs');
  expect((post[0].body as { scenarios: { kind: string }[] }).scenarios.map((s) => s.kind)).toEqual([
    'CorrelatedLosses',
    'SpreadWidening',
    'DelayedFills',
    'MissingPrices',
    'ReducedCapacity',
    'AccountRuleChange',
    'SimultaneousSignals',
  ]);

  await page.getByTestId('pi-stress-comparison').fill('93');
  await page.getByTestId('pi-stress-review').click();
  await page.getByRole('button', { name: 'Start stress run', exact: true }).click();
  await expect(page.getByTestId('pi-stress-notice')).toContainText(
    "The comparison is Running: a stress run starts from a completed comparison's frozen start.",
  );

  await open(page, '/stress-runs/61');
  await expect(page.getByTestId('pi-sr-instruments')).toContainText('EURUSD H1');
  await expect(page.getByTestId('pi-sr-freshness')).toContainText('DevelopmentUsed');
  await expect(page.getByTestId('pi-sr-freshness')).toContainText('Enforce');
  await page.getByTestId('pi-sr-look-EURUSD-H1').locator('summary').click();
  await expect(page.getByTestId('pi-sr-look-EURUSD-H1')).toContainText('Untouched');
  await expect(page.getByTestId('pi-sr-entry-portfolio-stress:61:EURUSD:H1')).toContainText(
    'Recorded',
  );
  await expect(page.getByTestId('pi-sr-reexec')).toContainText('stored stream');
  const sb = page.getByTestId('pi-sr-sbinding-ReducedCapacity');
  await expect(sb).toContainText('Capacity:MaxConcurrentPositions');
  await expect(sb).toContainText('15 of 24');
  await expect(sb).toContainText('slots 1 of 1');
  await expect(page.getByTestId('pi-sr-binding-ReducedCapacity-1')).toContainText(
    'introduced by the stress',
  );
  // The answer leads (scenario × alternative against Keep); each scenario's detail is collapsed until opened.
  await expect(page.getByTestId('pi-sr-matrix-ReducedCapacity')).toContainText('Keep holds');
  await page.getByTestId('pi-sr-matrix-ReducedCapacity').getByRole('button').first().click();
  await page.getByTestId('pi-sr-prov-ReducedCapacity-1').locator('summary').click();
  await expect(page.getByTestId('pi-sr-prov-ReducedCapacity-1')).toContainText(
    'account (not per trade, not per strategy)',
  );

  await open(page, '/stress-runs/62');
  await expect(page.getByTestId('pi-sr-refusal')).toContainText(
    'the frozen start cannot be reproduced (comparison abc123def456, now 999888777666): a stress runs only from the SAME frozen start',
  );
  await expect(page.getByTestId('pi-sr-exposure')).toContainText('charged nothing');

  await open(page, '/stress-runs/65');
  await expect(page.getByTestId('pi-sr-refusal')).toContainText('policy mode Enforce');
  await expect(page.getByTestId('pi-sr-refused-by')).toContainText('EURUSD H1');

  // an older run: every record reads "not recorded for this run" — nothing derived
  await open(page, '/stress-runs/64');
  await expect(page.getByTestId('pi-sr-freshness-none')).toContainText('not recorded for this run');
  await expect(page.getByTestId('pi-sr-exposure-none')).toContainText('not recorded for this run');
  await expect(page.getByTestId('pi-sr-sbinding-ReducedCapacity')).toContainText(
    'not recorded for this run',
  );
  await expect(page.locator('main')).not.toContainText('portfolio-stress:64');
});

test('dependencies and capacity: four kinds with split conditions and provisional samples; five reasons, never a score', async ({
  page,
}) => {
  const engine = await mockAuthorEngine(page);
  await open(page, '/accounts/7/dependencies');
  await expect(page.getByTestId('pi-dep-kind-RenamedDuplicate')).toContainText(
    'One strategy under 2 names',
  );
  await expect(page.getByTestId('pi-dep-kind-SharedLineage')).toBeVisible();
  await expect(
    page.getByTestId('pi-dep-provisional-SharedEconomicRisk:s1208+s1400+s1500'),
  ).toContainText('n = 3 (fewer than 20)');
  await expect(
    page.getByTestId('pi-dep-episodes-SharedEconomicRisk:s1208+s1400+s1500'),
  ).toContainText('long EUR');
  await expect(page.getByTestId('pi-dep-split-SharedOperational:s1600+s1700')).toContainText(
    'Split when',
  );
  await page.getByTestId('pi-dep-discover').click();
  await expect(page.getByTestId('pi-dep-origin')).toContainText('Computed now, not stored');
  expect(sent(engine, 'GET', '/accounts/7/groups').at(-1)?.query.get('fresh')).toBe('true');

  await page.getByTestId('pi-acct-tab-capacity').click();
  await expect(page.getByTestId('pi-cap-not-score')).toContainText('never scored');
  for (const r of [
    'DeliberateReserve',
    'InsufficientEvidence',
    'Liquidity',
    'ConflictingObjectives',
    'OperationalFailure',
  ])
    await expect(page.getByTestId(`pi-cap-reason-${r}`)).toBeVisible();
  await expect(page.getByTestId('pi-cap-revisit-71')).toContainText('objective horizon');
  await expect(page.getByTestId('pi-cap-expiry-72')).toContainText('expired');
  await expect(page.getByTestId('pi-cap-unclassified-sig:43:acct:7')).toContainText(
    'no reason key',
  );
  await page.getByTestId('pi-cap-analyse').click();
  await expect(page.getByTestId('pi-cap-unclassified-sig:51:acct:7')).toBeVisible();
  await open(page, '/accounts/8/capacity');
  await expect(page.getByTestId('pi-cap-unclassified-none')).toContainText('not recorded');
  expect(engine.calls.every((c) => c.method === 'GET')).toBe(true);
});

test('comparison: DiagnoseFirst with its diagnosis reason; reproduce shows the digest match', async ({
  page,
}) => {
  const engine = await mockAuthorEngine(page);
  await open(page, '/comparisons/91');
  await expect(page.getByTestId('pi-cmp-policy')).toContainText('policy #41 v2');
  await expect(page.getByTestId('pi-cmp-diagnose-first-2')).toContainText('minimum lot rounding');
  await expect(page.getByTestId('pi-cmp-finding-little-capital')).toContainText(
    'Blocks reallocation',
  );
  await page.getByTestId('pi-cmp-reproduce').click();
  await page.getByRole('button', { name: 'Reproduce', exact: true }).click();
  await expect(page.getByTestId('pi-cmp-reproduction')).toContainText('Reproduced: digests match.');
  await expect(page.getByTestId('pi-cmp-repro-result')).toContainText('(match)');
  expect(sent(engine, 'POST', '/comparisons/91/reproduce')).toHaveLength(1);
});

test('permission-refused role: portfolio.read only — no save, freeze, start or reproduce; New policy refused; nothing written', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['portfolio.manage', 'portfolio.admin']);
  const engine = await mockAuthorEngine(page);
  await open(page, '/policies');
  await expect(page.getByTestId('pi-tab-policies')).toBeVisible();
  await expect(page.getByTestId('pi-pol-new')).toHaveCount(0);
  await open(page, '/policies/41');
  await expect(page.getByTestId('pi-pol-readonly-role')).toContainText('portfolio.manage');
  await expect(page.getByTestId('pi-pol-save')).toHaveCount(0);
  await expect(page.getByTestId('pi-pol-freeze')).toHaveCount(0);
  await expect(page.getByTestId('pi-pol-compare')).toHaveCount(0);
  await open(page, '/stress-runs');
  await expect(page.getByTestId('pi-stress-table')).toBeVisible();
  await expect(page.getByTestId('pi-stress-start')).toHaveCount(0);
  await open(page, '/comparisons/91');
  await expect(page.getByTestId('pi-cmp-diagnosis')).toBeVisible();
  await expect(page.getByTestId('pi-cmp-reproduce')).toHaveCount(0);
  await page.goto(`${AREA}/policies/new`, { waitUntil: 'commit' });
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  expect(
    engine.calls.filter(
      (c) => c.method === 'PUT' || (c.method === 'POST' && !c.path.startsWith('/policies/')),
    ),
  ).toHaveLength(0);

  // without portfolio.read: no workspace at all, nothing read
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['portfolio.read', 'portfolio.manage', 'portfolio.admin']);
  const none = await mockAuthorEngine(page);
  await page.goto(`${AREA}/policies`, { waitUntil: 'commit' });
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  expect(none.calls.filter((c) => c.path.startsWith('/policies'))).toHaveLength(0);
});

const VIEWS = [
  '/policies',
  '/policies/41',
  '/policies/new?accountId=7',
  '/stress-runs',
  '/stress-runs/61',
  '/stress-runs/62',
  '/stress-runs/64',
  '/stress-runs/65',
  '/accounts/7/dependencies',
  '/accounts/7/capacity',
  '/comparisons/91',
];

test('every PI-3 view: no WCAG 2.1 AA violations; times labelled UTC', async ({ page }) => {
  test.setTimeout(240_000);
  await mockAuthorEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
    const unlabelled = await page.evaluate(() => {
      const main = document.querySelector('main')?.innerText ?? '';
      return (main.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?! UTC)/g) ?? []).slice(0, 3);
    });
    expect(unlabelled, `${v}: times without UTC`).toEqual([]);
  }
});

test('every PI-3 view at 200% zoom: no horizontal scroll; the keyboard reaches the workspaces with a focus ring', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockAuthorEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '/policies');
  for (const t of ['stress-runs', 'policies']) {
    const tab = page.getByTestId(`pi-tab-${t}`);
    await tab.focus();
    await expect(tab).toBeFocused();
    const ring = await tab.evaluate((el) => {
      const s = getComputedStyle(el);
      return (
        (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
      );
    });
    expect(ring, `${t} focus ring`).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/portfolio-intelligence/${t}$`));
  }
  await context.close();
});

test('keyboard: a visual edit, a diagnostic jump and the save dialog (Escape closes it) without a mouse', async ({
  page,
}) => {
  await mockAuthorEngine(page);
  await open(page, '/policies/41');
  const slots = page.getByTestId('pi-vis-f-caps-maxConcurrentPositions');
  await slots.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('3');
  await page.keyboard.press('Tab');
  await expect(source(page)).toHaveValue(/"maxConcurrentPositions": 3/);
  await expect(page.getByTestId('pi-pol-save')).toBeEnabled();
  await page.getByTestId('pi-pol-save').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('rs-reason-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('rs-reason-dialog')).toHaveCount(0);
});
