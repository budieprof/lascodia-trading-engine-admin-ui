import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { of, type Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import {
  RI_BASE,
  RiAgentsApiService,
  RiExposureApiService,
  RiGovernanceApiService,
  RiMemoryApiService,
  riQuery,
} from './ri-api.service';

interface Case {
  name: string;
  call: () => Observable<unknown>;
  method: 'GET' | 'POST' | 'PUT';
  url: string;
  body?: unknown;
}

describe('riQuery', () => {
  it('drops null, undefined and empty values and encodes the rest', () => {
    expect(riQuery({ a: null, b: undefined, c: '' })).toBe('');
    expect(riQuery({ q: 'study:7 & more', n: 0, f: false })).toBe(
      '?q=study%3A7%20%26%20more&n=0&f=false',
    );
  });
});

describe('Research Intelligence API services (routes, verbs, bodies)', () => {
  const okEnv = { data: null, status: true, message: null, responseCode: '00' };
  const api = {
    get: vi.fn(() => of(okEnv)),
    post: vi.fn(() => of(okEnv)),
    put: vi.fn(() => of(okEnv)),
  };
  const injector = Injector.create({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: RiGovernanceApiService, useClass: RiGovernanceApiService },
      { provide: RiExposureApiService, useClass: RiExposureApiService },
      { provide: RiMemoryApiService, useClass: RiMemoryApiService },
      { provide: RiAgentsApiService, useClass: RiAgentsApiService },
    ],
  });
  const get = <T>(t: new (...a: never[]) => T): T =>
    runInInjectionContext(injector, () => injector.get(t));
  const gov = get(RiGovernanceApiService);
  const exp = get(RiExposureApiService);
  const mem = get(RiMemoryApiService);
  const ag = get(RiAgentsApiService);

  const spec = {
    title: 'T',
    level: 'L1' as const,
    budgetComputeSeconds: 1,
    budgetLlmTokens: 2,
    budgetTrials: 3,
    budgetExposureBuckets: 4,
    expiresAtUtc: '2027-01-01T00:00:00Z',
  };

  const cases = (): Case[] => [
    // ── A3 governance ──
    { name: 'policy', call: () => gov.policy(), method: 'GET', url: '/policy' },
    {
      name: 'updatePolicy',
      call: () => gov.updatePolicy({ expectedVersion: 5, reason: 'r', maxLevel: 'L2' }),
      method: 'PUT',
      url: '/policy',
      body: { expectedVersion: 5, reason: 'r', maxLevel: 'L2' },
    },
    {
      name: 'mandates default',
      call: () => gov.mandates(),
      method: 'GET',
      url: '/mandates/list?currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'mandates filtered',
      call: () =>
        gov.mandates({ status: 'Active', programmeId: 3, currentPage: 2, itemCountPerPage: 10 }),
      method: 'GET',
      url: '/mandates/list?status=Active&programmeId=3&currentPage=2&itemCountPerPage=10',
    },
    { name: 'mandate', call: () => gov.mandate(12), method: 'GET', url: '/mandates/12' },
    {
      name: 'issueMandate',
      call: () => gov.issueMandate({ spec }),
      method: 'POST',
      url: '/mandates',
      body: { spec },
    },
    {
      name: 'updateMandate',
      call: () => gov.updateMandate(12, { expectedVersion: 4, mode: 'narrow', spec }),
      method: 'PUT',
      url: '/mandates/12',
      body: { expectedVersion: 4, mode: 'narrow', spec },
    },
    {
      name: 'revoke mandate',
      call: () => gov.changeMandate(12, 'revoke', { expectedVersion: 4, reason: 'done' }),
      method: 'POST',
      url: '/mandates/12/revoke',
      body: { expectedVersion: 4, reason: 'done' },
    },
    ...(['pause', 'resume'] as const).map((a): Case => ({
      name: `${a} mandate`,
      call: () => gov.changeMandate(12, a, { expectedVersion: 4, reason: 'r' }),
      method: 'POST',
      url: `/mandates/12/${a}`,
      body: { expectedVersion: 4, reason: 'r' },
    })),
    {
      name: 'programmes',
      call: () => gov.programmes({ status: 'Dormant' }),
      method: 'GET',
      url: '/programmes/list?status=Dormant&currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'programmes (search, a page of 200)',
      call: () => gov.programmes({ search: '#3', currentPage: 2, itemCountPerPage: 200 }),
      method: 'GET',
      url: '/programmes/list?search=%233&currentPage=2&itemCountPerPage=200',
    },
    { name: 'programme', call: () => gov.programme(3), method: 'GET', url: '/programmes/3' },
    {
      name: 'createProgramme',
      call: () => gov.createProgramme({ name: 'n', question: 'q' }),
      method: 'POST',
      url: '/programmes',
      body: { name: 'n', question: 'q' },
    },
    {
      name: 'updateProgramme',
      call: () =>
        gov.updateProgramme(3, { expectedVersion: 2, name: 'n', question: 'q', mandateId: 12 }),
      method: 'PUT',
      url: '/programmes/3',
      body: { expectedVersion: 2, name: 'n', question: 'q', mandateId: 12 },
    },
    {
      name: 'pause programme',
      call: () => gov.changeProgramme(3, 'pause', { reason: 'r' }),
      method: 'POST',
      url: '/programmes/3/pause',
      body: { reason: 'r' },
    },
    ...(['resume', 'revoke'] as const).map((a): Case => ({
      name: `${a} programme`,
      call: () => gov.changeProgramme(3, a, { reason: 'r' }),
      method: 'POST',
      url: `/programmes/3/${a}`,
      body: { reason: 'r' },
    })),
    {
      name: 'agentRuns',
      call: () => gov.agentRuns({ status: 'Running', role: 'Critic', mandateId: null }),
      method: 'GET',
      url: '/agent-runs/list?status=Running&role=Critic&currentPage=1&itemCountPerPage=20',
    },
    { name: 'agentRun', call: () => gov.agentRun(77), method: 'GET', url: '/agent-runs/77' },
    {
      name: 'agentSteps',
      call: () => gov.agentSteps(77),
      method: 'GET',
      url: '/agent-runs/77/steps',
    },
    {
      name: 'stopAgentRun',
      call: () => gov.stopAgentRun(77, 'loop'),
      method: 'POST',
      url: '/agent-runs/77/stop',
      body: { reason: 'loop' },
    },
    {
      name: 'agentActions',
      call: () => gov.agentActions({ runId: 77, decision: 'RefusedBudget', tool: 'memory.search' }),
      method: 'GET',
      url: '/agent-actions/list?runId=77&decision=RefusedBudget&tool=memory.search&currentPage=1&itemCountPerPage=50',
    },
    { name: 'identities', call: () => gov.identities(), method: 'GET', url: '/agent-identities' },
    {
      name: 'performance',
      call: () => gov.performance({ subject: 'Programme', subjectKey: '3', window: 7 }),
      method: 'GET',
      url: '/performance?subject=Programme&subjectKey=3&window=7',
    },
    {
      name: 'performance default',
      call: () => gov.performance(),
      method: 'GET',
      url: '/performance?window=30',
    },
    {
      name: 'autonomyChanges',
      call: () => gov.autonomyChanges(),
      method: 'GET',
      url: '/autonomy/changes?take=100',
    },
    { name: 'adminStatus', call: () => gov.adminStatus(), method: 'GET', url: '/admin/status' },
    {
      name: 'pause',
      call: () => gov.setPause(true, { scope: 'global', reason: 'r' }),
      method: 'POST',
      url: '/admin/pause',
      body: { scope: 'global', reason: 'r' },
    },
    {
      name: 'resume',
      call: () => gov.setPause(false, { scope: 'tenant', reason: 'r' }),
      method: 'POST',
      url: '/admin/resume',
      body: { scope: 'tenant', reason: 'r' },
    },
    {
      name: 'setTool (encoded name)',
      call: () => gov.setTool('studio/x y', { enabled: false, scope: 'tenant', reason: 'r' }),
      method: 'PUT',
      url: '/admin/tools/studio%2Fx%20y',
      body: { enabled: false, scope: 'tenant', reason: 'r' },
    },
    // ── A1 exposure ──
    {
      name: 'freshness',
      call: () =>
        exp.freshness({
          symbol: 'EURUSD',
          from: '2024-01-01T00:00:00Z',
          to: '2024-02-01T00:00:00Z',
          timeframe: null,
          family: 'execution',
        }),
      method: 'GET',
      url: '/freshness?symbol=EURUSD&from=2024-01-01T00%3A00%3A00Z&to=2024-02-01T00%3A00%3A00Z&family=execution',
    },
    {
      name: 'exposure',
      call: () => exp.exposure({ symbol: 'EURUSD', registered: false, registrationId: null }),
      method: 'GET',
      url: '/exposure/list?symbol=EURUSD&registered=false&currentPage=1&itemCountPerPage=50',
    },
    {
      name: 'registration',
      call: () => exp.registration(9),
      method: 'GET',
      url: '/registrations/9',
    },
    {
      name: 'register (POST registrations, intel.register)',
      call: () =>
        exp.register({
          hypothesis: 'h',
          family: 'direction:intraday',
          symbol: 'EURUSD',
          timeframe: 'H1',
          fromUtc: '2024-01-01T00:00:00.000Z',
          toUtc: '2024-02-01T00:00:00.000Z',
          purpose: 'Development',
          plannedTrials: 20,
          idempotencyKey: 'k1',
        }),
      method: 'POST',
      url: '/registrations',
      body: {
        hypothesis: 'h',
        family: 'direction:intraday',
        symbol: 'EURUSD',
        timeframe: 'H1',
        fromUtc: '2024-01-01T00:00:00.000Z',
        toUtc: '2024-02-01T00:00:00.000Z',
        purpose: 'Development',
        plannedTrials: 20,
        idempotencyKey: 'k1',
      },
    },
    {
      name: 'declareExposure (POST exposure, intel.register)',
      call: () =>
        exp.declareExposure({
          producerKey: 'nb:alice',
          symbol: 'EURUSD',
          timeframe: 'H1',
          fromUtc: '2024-01-01T00:00:00.000Z',
          toUtc: '2024-01-31T00:00:00.000Z',
          family: 'direction:intraday',
          trialCount: 3,
          outcomesVisible: true,
          purpose: 'Development',
          linkedRunKind: 'backtest',
          linkedRunId: 12,
        }),
      method: 'POST',
      url: '/exposure',
      body: {
        producerKey: 'nb:alice',
        symbol: 'EURUSD',
        timeframe: 'H1',
        fromUtc: '2024-01-01T00:00:00.000Z',
        toUtc: '2024-01-31T00:00:00.000Z',
        family: 'direction:intraday',
        trialCount: 3,
        outcomesVisible: true,
        purpose: 'Development',
        linkedRunKind: 'backtest',
        linkedRunId: 12,
      },
    },
    {
      name: 'createQuestion (POST questions, intel.review)',
      call: () =>
        mem.createQuestion({
          title: 'T',
          decision: 'D',
          priority: 0,
          decisionRule: {
            criteria: [{ label: 'brier', op: '>=', threshold: 0.01 }],
            combine: 'all',
          },
        }),
      method: 'POST',
      url: '/questions',
      body: {
        title: 'T',
        decision: 'D',
        priority: 0,
        decisionRule: { criteria: [{ label: 'brier', op: '>=', threshold: 0.01 }], combine: 'all' },
      },
    },
    // ── A2 memory ──
    {
      name: 'questions',
      call: () => mem.questions({ search: 'T19' }),
      method: 'GET',
      url: '/questions/list?search=T19&currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'questions (by programme, a page of 200)',
      call: () => mem.questions({ search: 'momentum', programmeId: 3, itemCountPerPage: 200 }),
      method: 'GET',
      url: '/questions/list?search=momentum&programmeId=3&currentPage=1&itemCountPerPage=200',
    },
    { name: 'question', call: () => mem.question(41), method: 'GET', url: '/questions/41' },
    {
      name: 'closeQuestion',
      call: () => mem.closeQuestion(41, 'answered'),
      method: 'POST',
      url: '/questions/41/close',
      body: { id: 41, reason: 'answered' },
    },
    {
      name: 'findings',
      call: () => mem.findings({ evidenceState: 'Inconclusive', flagged: true }),
      method: 'GET',
      url: '/findings/list?evidenceState=Inconclusive&currentOnly=true&flagged=true&currentPage=1&itemCountPerPage=20',
    },
    { name: 'finding', call: () => mem.finding(101), method: 'GET', url: '/findings/101' },
    {
      name: 'disposeFinding',
      call: () => mem.disposeFinding(101, { action: 'dispute', reason: 'r' }),
      method: 'POST',
      url: '/findings/101/dispose',
      body: { action: 'dispute', reason: 'r' },
    },
    {
      name: 'supersedeFinding',
      call: () => mem.supersedeFinding(101, { statement: 's', numbers: [], reason: 'r' }),
      method: 'POST',
      url: '/findings/101/supersede',
      body: { statement: 's', numbers: [], reason: 'r' },
    },
    {
      name: 'dependents',
      call: () => mem.dependents({ kind: 'Feed', id: 3 }),
      method: 'GET',
      url: '/dependents?kind=Feed&id=3&maxDepth=10&currentPage=1&itemCountPerPage=50',
    },
    {
      name: 'dependents deeper, page 2',
      call: () =>
        mem.dependents({
          kind: 'Strategy',
          id: 901,
          maxDepth: 25,
          currentPage: 2,
          itemCountPerPage: 20,
        }),
      method: 'GET',
      url: '/dependents?kind=Strategy&id=901&maxDepth=25&currentPage=2&itemCountPerPage=20',
    },
    {
      name: 'links',
      call: () => mem.links('Study', 7),
      method: 'GET',
      url: '/links?kind=Study&id=7',
    },
    {
      name: 'search',
      call: () => mem.search('dataset:eurusd/h1'),
      method: 'GET',
      url: '/search?q=dataset%3Aeurusd%2Fh1&take=20',
    },
    {
      name: 'computation',
      call: () => mem.computation(7001),
      method: 'GET',
      url: '/computations/7001',
    },
    {
      name: 'verifierReport',
      call: () => mem.verifierReport(61),
      method: 'GET',
      url: '/verifier-reports/61',
    },
    {
      name: 'imports',
      call: () => mem.imports({ status: 'Ambiguous' }),
      method: 'GET',
      url: '/imports/list?status=Ambiguous&currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'overrideImport',
      call: () => mem.overrideImport(31, { action: 'reject', note: 'n' }),
      method: 'POST',
      url: '/imports/31/override',
      body: { action: 'reject', note: 'n' },
    },
    {
      name: 'scanImports',
      call: () => mem.scanImports(),
      method: 'POST',
      url: '/imports/scan',
      body: {},
    },
    // ── B1 agents ──
    {
      name: 'latestBriefing',
      call: () => ag.latestBriefing(),
      method: 'GET',
      url: '/briefings/latest',
    },
    {
      name: 'briefings',
      call: () => ag.briefings({ kind: 'Daily', unacknowledged: true }),
      method: 'GET',
      url: '/briefings/list?kind=Daily&unacknowledged=true&currentPage=1&itemCountPerPage=20',
    },
    { name: 'briefing', call: () => ag.briefing(15), method: 'GET', url: '/briefings/15' },
    {
      name: 'requestBriefing',
      call: () => ag.requestBriefing(),
      method: 'POST',
      url: '/briefings/request',
      body: {},
    },
    {
      name: 'acknowledgeBriefing',
      call: () => ag.acknowledgeBriefing(15),
      method: 'POST',
      url: '/briefings/15/acknowledge',
      body: {},
    },
    {
      name: 'investigations',
      call: () => ag.investigations({ stage: 'Analysing', open: true, programmeId: 3 }),
      method: 'GET',
      url: '/investigations/list?stage=Analysing&open=true&programmeId=3&currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'investigation',
      call: () => ag.investigation(21),
      method: 'GET',
      url: '/investigations/21',
    },
    {
      name: 'loopStatus',
      call: () => ag.loopStatus(),
      method: 'GET',
      url: '/investigations/status',
    },
    {
      name: 'ask',
      call: () => ag.ask({ question: 'Why?', programmeId: 3 }),
      method: 'POST',
      url: '/investigations/ask',
      body: { question: 'Why?', programmeId: 3 },
    },
    {
      name: 'critiques',
      call: () => ag.critiques({ investigationId: 21, blocking: true }),
      method: 'GET',
      url: '/critiques/list?investigationId=21&blocking=true&currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'triggers',
      call: () => ag.triggers({ programmeId: 3 }),
      method: 'GET',
      url: '/triggers/list?programmeId=3&currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'confirmationRequests',
      call: () => ag.confirmationRequests({ status: 'Requested' }),
      method: 'GET',
      url: '/confirmation-requests/list?status=Requested&currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'forecasts',
      call: () => ag.forecasts({ scored: true }),
      method: 'GET',
      url: '/director/forecasts?scored=true&currentPage=1&itemCountPerPage=20',
    },
    { name: 'roles', call: () => ag.roles(), method: 'GET', url: '/agent-roles' },
    { name: 'evalCases', call: () => ag.evalCases(), method: 'GET', url: '/evals/cases' },
    {
      name: 'programmeDefinitions',
      call: () => ag.programmeDefinitions(),
      method: 'GET',
      url: '/programme-definitions',
    },
    {
      name: 'installProgramme',
      call: () => ag.installProgramme('eurusd h1'),
      method: 'POST',
      url: '/programme-definitions/eurusd%20h1/install',
      body: {},
    },
    {
      name: 'agentProposals',
      call: () => ag.agentProposals(),
      method: 'GET',
      url: '/proposals/list?source=agent&currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'agentProposals filtered',
      call: () => ag.agentProposals({ status: 'Accepted', studyId: 7, currentPage: 2 }),
      method: 'GET',
      url: '/proposals/list?source=agent&status=Accepted&studyId=7&currentPage=2&itemCountPerPage=20',
    },
    {
      name: 'forecastHistory',
      call: () => ag.forecastHistory(),
      method: 'GET',
      url: '/director/forecast-history?currentPage=1&itemCountPerPage=50',
    },
    {
      name: 'forecastHistory filtered',
      call: () =>
        ag.forecastHistory({ investigationId: 21, phase: 'Closure', awaitingEvidence: true }),
      method: 'GET',
      url: '/director/forecast-history?investigationId=21&phase=Closure&awaitingEvidence=true&currentPage=1&itemCountPerPage=50',
    },
  ];

  it('every call hits its route with its verb and body, silently', () => {
    for (const c of cases()) {
      api.get.mockClear();
      api.post.mockClear();
      api.put.mockClear();
      c.call();
      const fn = c.method === 'GET' ? api.get : c.method === 'POST' ? api.post : api.put;
      expect(fn, c.name).toHaveBeenCalledTimes(1);
      const args = fn.mock.calls[0] as unknown[];
      expect(args[0], c.name).toBe(`${RI_BASE}${c.url}`);
      if (c.method === 'GET') expect(args[1], c.name).toEqual({ silent: true });
      else {
        if (c.body !== undefined) expect(args[1], c.name).toEqual(c.body);
        expect(args[2], c.name).toEqual({ silent: true });
      }
    }
  });
});
