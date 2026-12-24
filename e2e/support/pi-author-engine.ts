import type { Page } from '@playwright/test';

import {
  listPage,
  ok,
  paged,
  piComparison,
} from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  POLICY_SOURCE,
  fixtureApplyVisual,
  fixtureValidate,
  piAuthorComparison,
  piCapacity,
  piFreshCapacity,
  piFreshGroups,
  piGroups,
  piPolicy,
  piPolicyDiff,
  piPolicyListRow,
  piFreshnessRefusedStressRun,
  piLegacyCapacity,
  piLegacyStressRun,
  piRefusedStressRun,
  piReproduction,
  piRevisions,
  piSaveResult,
  piStressRun,
} from '../../src/app/features/portfolio-intelligence/testing/pi-author-fixtures';
import type {
  PolicyVisualApplyRequest,
  PolicyValidationRequest,
} from '../../src/app/features/portfolio-intelligence/types/pi-author.types';
import { type Call, type Engine, type Reply, mockEngine } from './pi-engine';
import {
  P2_NO_BAR_SIM,
  p2CapacityRun,
  p2StressRun,
} from '../../src/app/features/portfolio-intelligence/testing/pi-p2-fixtures';

/**
 * The PI-3 "Author" half of the mocked Portfolio Intelligence engine: policies (with a version that another editor can
 * move — `bumpVersion` — so a save answers `-409` like the engine), the stateless validate / visual routes answered by the
 * fixtures' deterministic stand-in (real splices), groups, capacity, stress runs and reproduction. Unknown routes fall
 * through to the PI-1/PI-2 defaults of `pi-engine.ts`.
 */
export interface AuthorEngine extends Engine {
  author: {
    version: number;
    source: string;
    status: string;
    /** Simulate another editor saving the next version (the console's next save is stale). */
    bumpVersion: (source?: string) => void;
  };
}

export async function mockAuthorEngine(
  page: Page,
  init: Partial<Engine> = {},
): Promise<AuthorEngine> {
  const author = {
    version: 2,
    source: POLICY_SOURCE,
    status: 'Draft',
    bumpVersion(source?: string) {
      this.version++;
      this.source =
        source ??
        this.source.replace('"name": "Fund the candidate"', '"name": "Fund the candidate (v3)"');
    },
  };
  const userExtra = init.extra;
  const engine = (await mockEngine(page, {
    ...init,
    extra: (c: Call): Reply | undefined => userExtra?.(c) ?? answer(c, author),
  })) as AuthorEngine;
  engine.author = author;
  return engine;
}

function answer(c: Call, a: AuthorEngine['author']): Reply | undefined {
  const { method, path } = c;
  const body = c.body as Record<string, unknown> | null;
  if (method === 'GET' && path === '/policies')
    return {
      json: ok(
        listPage([piPolicyListRow({ version: a.version, status: a.status })], {
          // contract §11: counted over the whole filtered list
          byStatus: { Draft: a.status === 'Draft' ? 1 : 0, Frozen: a.status === 'Frozen' ? 1 : 0, Shadow: 0, Applied: 0, Retired: a.status === 'Retired' ? 1 : 0 },
          flags: { withStaleComparisons: 0 },
        }),
      ),
    };
  if (method === 'GET' && path === '/policies/41') {
    const v = c.query.get('version');
    if (v && Number(v) !== a.version)
      return { json: ok(piPolicy({ version: Number(v), sourceText: POLICY_SOURCE })) };
    return { json: ok(piPolicy({ version: a.version, sourceText: a.source, status: a.status })) };
  }
  if (method === 'GET' && path === '/policies/41/revisions') return { json: ok(piRevisions()) };
  if (method === 'GET' && path === '/policies/41/diff') return { json: ok(piPolicyDiff()) };
  if (method === 'POST' && path === '/policies/validate') {
    const b = body as unknown as PolicyValidationRequest;
    return { json: ok(fixtureValidate(b.source, b.registry ?? null, b.againstPolicyId ?? null)) };
  }
  if (method === 'POST' && path === '/policies/visual') {
    const b = body as unknown as PolicyVisualApplyRequest;
    const r = fixtureApplyVisual(b.source, b.edits, b.registry ?? null);
    return {
      json: r.applied
        ? ok(r)
        : {
            status: false,
            data: r,
            message: 'Some edits were refused: ' + r.problems.join('; '),
            responseCode: '-11',
          },
    };
  }
  if (method === 'POST' && path === '/policies') {
    const src = String(body?.['source'] ?? '');
    const v = fixtureValidate(src, null, null);
    if (!v.valid)
      return {
        json: {
          status: false,
          data: piSaveResult({
            policyId: 0,
            version: 0,
            diagnostics: v.diagnostics,
            revisionWritten: false,
          }),
          message:
            'The policy is not valid: ' +
            v.diagnostics.map((d) => `${d.code} ${d.path}`).join('; '),
          responseCode: '-11',
        },
      };
    return {
      json: ok(
        piSaveResult({ policyId: 41, version: 1, invalidatedComparisons: [] }),
        'Policy created.',
      ),
    };
  }
  if (method === 'PUT' && path === '/policies/41') {
    if (Number(body?.['expectedVersion']) !== a.version)
      return {
        json: {
          status: false,
          data: null,
          message: `The policy changed since version ${body?.['expectedVersion']} (now v${a.version}): reload and re-apply your edit.`,
          responseCode: '-409',
        },
      };
    if (body?.['status']) {
      a.status = String(body['status']);
      return {
        json: ok(
          piSaveResult({ version: a.version, status: a.status, revisionWritten: false }),
          'Status changed.',
        ),
      };
    }
    a.version++;
    a.source = String(body?.['source'] ?? a.source);
    return { json: ok(piSaveResult({ version: a.version }), `Saved v${a.version}.`) };
  }
  if (method === 'GET' && path === '/accounts/7/groups')
    return { json: ok(c.query.get('fresh') ? piFreshGroups() : piGroups()) };
  if (method === 'GET' && path === '/accounts/7/capacity')
    return { json: ok(c.query.get('fresh') ? piFreshCapacity() : piCapacity()) };
  if (method === 'GET' && path === '/stress-runs/list')
    return {
      json: ok(
        paged([
          piStressRun(),
          piRefusedStressRun(),
          piLegacyStressRun(),
          piFreshnessRefusedStressRun(),
        ]),
      ),
    };
  if (method === 'GET' && path === '/stress-runs/61') return { json: ok(piStressRun()) };
  // Roadmap P2 / PI-3: a run with its simulation mode and reason per scenario; stressed fills hypothetical.
  if (method === 'GET' && path === '/stress-runs/66') return { json: ok(p2StressRun({ id: 66 })) };
  // feat/ri 2da30212e: a delayed-fill stress without a bar source; a reduced-capacity run bound by open risk / margin.
  if (method === 'GET' && path === '/stress-runs/68')
    return { json: ok(p2StressRun({ id: 68, simulation: [P2_NO_BAR_SIM] })) };
  if (method === 'GET' && path === '/stress-runs/67') return { json: ok(p2CapacityRun()) };
  if (method === 'GET' && path === '/stress-runs/62') return { json: ok(piRefusedStressRun()) };
  if (method === 'GET' && path === '/stress-runs/64') return { json: ok(piLegacyStressRun()) };
  if (method === 'GET' && path === '/stress-runs/65')
    return { json: ok(piFreshnessRefusedStressRun()) };
  if (method === 'GET' && path === '/accounts/8/capacity')
    return { json: ok({ ...piLegacyCapacity(), tradingAccountId: 8 }) };
  if (method === 'POST' && path === '/stress-runs') {
    if (Number(body?.['comparisonId']) === 93)
      return {
        json: {
          status: false,
          data: null,
          message:
            "The comparison is Running: a stress run starts from a completed comparison's frozen start.",
          responseCode: '-11',
        },
      };
    return { json: ok(63, 'Stress run queued.') };
  }
  if (method === 'GET' && path === '/comparisons/91')
    return {
      json: ok({
        ...piAuthorComparison(piComparison()),
        freshnessJson: JSON.stringify({
          looks: [{ symbol: 'EURUSD', timeframe: 'H1', allowed: true, purpose: 'Development' }],
        }),
        startStateDigest: 'abc123def4567890',
      }),
    };
  if (method === 'POST' && path === '/comparisons/91/reproduce')
    return { json: ok(piReproduction()) };
  if (method === 'POST' && path === '/comparisons' && body?.['policyId'])
    return { json: ok(95, 'Comparison queued.') };
  return undefined;
}
