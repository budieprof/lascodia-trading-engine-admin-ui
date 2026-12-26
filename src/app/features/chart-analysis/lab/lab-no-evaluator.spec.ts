import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * P2 static guard (plan §9 "Research computed in the browser"; P2-PLAN §2). The chart captures, links and renders:
 * every evaluation is the laboratory's and goes through its gateway as a recorded trial. This spec fails when code
 * under `chart-analysis/lab/**` looks like it evaluates, or reaches a route the chart must not use.
 */
const ROOT = join(process.cwd(), 'src/app/features/chart-analysis/lab');

function sources(dir: string): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (name.endsWith('.ts') && !name.endsWith('.spec.ts'))
      out.push({ path, text: readFileSync(path, 'utf8') });
  }
  return out;
}

/** Words of an evaluator: a similarity search, an event study, an attribution or a backtest computed here. */
const EVALUATOR =
  /\b(cosine|euclid\w*|dynamicTimeWarp\w*|dtw\w*|pearson\w*|correlat\w*|similarity\w*Score|eventStudy\w*|abnormalReturn\w*|shapley\w*|coalitionValue\w*|backtest(Engine|Run)\w*|bootstrap\w*|monteCarlo\w*|zScore\w*|sharpe\w*)\s*\(/i;

/** Routes the chart never calls: lab.admin settings, synthetic sets and calibrations, RI mandate writes. */
const FORBIDDEN_ROUTE =
  /['`](\/?alpha-lab\/(settings|synthetic-sets|calibrations)|\/?research-intelligence\/(mandates(?!\/list|\/\$\{|\/[0-9])|admin|policy|programmes))/;

describe('chart-lab: no evaluation in the browser', () => {
  const files = sources(ROOT);

  it('finds the lab sources', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('contains no evaluator code', () => {
    const hits = files.filter((f) => EVALUATOR.test(f.text)).map((f) => f.path);
    expect(hits).toEqual([]);
  });

  it('never requests lab.admin and calls no admin, synthetic or mandate-writing route', () => {
    const admin = files.filter((f) => /['"]lab\.admin['"]/.test(f.text)).map((f) => f.path);
    expect(admin).toEqual([]);
    const routes = files.filter((f) => FORBIDDEN_ROUTE.test(f.text)).map((f) => f.path);
    expect(routes).toEqual([]);
  });

  it('never touches an order, position or account write path', () => {
    const trading = files
      .filter((f) => /['`]\/?(order|position|trade-signal|trading-account)\/(?!list)/.test(f.text))
      .map((f) => f.path);
    expect(trading).toEqual([]);
  });
});
