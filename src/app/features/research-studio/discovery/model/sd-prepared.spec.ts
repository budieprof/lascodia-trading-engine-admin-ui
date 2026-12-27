import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  FUTURE,
  commissionBody,
  designBody,
  designFacts,
  designRow,
  grantBody,
  grantRow,
  mandateRow,
  policyBody,
  policyRow,
  policySwitched,
  questionRow,
} from '../testing/sd-prepared-fixtures';
import {
  AUTHORSHIP,
  REFUSE,
  UNKNOWN_OUTCOME,
  aftermath,
  blocks,
  buttonOf,
  finalTestPeriod,
  hashGroups,
  lengthText,
  loadPrepared,
  outcomeOf,
  policyReadBack,
  revokeOutcome,
  summaryOf,
  type Facts,
  type JsonObject,
  type PreparedKind,
  type Read,
} from './sd-prepared';

const NOW = Date.parse('2031-01-01T00:00:00Z');
const bytes = (text: string) => new TextEncoder().encode(text);
const load = (body: unknown, now = NOW) =>
  loadPrepared('made-up.json', bytes(typeof body === 'string' ? body : JSON.stringify(body)), now);
const refusal = (body: unknown) => load(body).refusal;
const read = <T>(data: T): Read<T> => ({ ok: true, data });
const failed: Read<never> = { ok: false, why: null, noRoute: false };

const BODIES: Record<PreparedKind, (edit?: (b: any) => void) => JsonObject> = {
  design: designBody,
  grant: grantBody,
  commission: commissionBody,
  policy: policyBody,
};

/** Every object inside a body, with its path. */
function objects(v: unknown, path = ''): { path: string; at: (root: any) => any }[] {
  const out: { path: string; at: (root: any) => any }[] = [];
  const walk = (x: any, p: string, at: (root: any) => any) => {
    if (Array.isArray(x)) x.forEach((y, i) => walk(y, `${p}[${i}]`, (r) => at(r)[i]));
    else if (x && typeof x === 'object') {
      out.push({ path: p, at });
      for (const k of Object.keys(x)) walk(x[k], p ? `${p}.${k}` : k, (r) => at(r)[k]);
    }
  };
  walk(v, path, (r) => r);
  return out;
}

describe('prepared request: reading the file', () => {
  it('hashes the bytes, keeps the text as it is and finds the kind', () => {
    const text = ' {"mandateId":5 ,\n\t"x":1.0}';
    const f = load(text);
    expect(f.hash).toBe(createHash('sha256').update(text).digest('hex'));
    expect(loadPrepared('a', bytes('abc'), NOW).hash).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(hashGroups(f.hash)).toHaveLength(16);
    expect(hashGroups(f.hash).every((g) => g.length === 4)).toBe(true);
    expect(hashGroups(f.hash).join('')).toBe(f.hash);
    for (const kind of Object.keys(BODIES) as PreparedKind[]) {
      const loaded = load(BODIES[kind]());
      expect(loaded.refusal, kind).toBeNull();
      expect(loaded.request?.kind).toBe(kind);
      expect(loaded.request?.text).toBe(JSON.stringify(BODIES[kind]()));
    }
  });

  it('refuses what cannot be read safely', () => {
    const good = JSON.stringify(grantBody());
    expect(loadPrepared('a', new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(good)]), NOW).refusal).toBe(
      REFUSE.unsafe,
    );
    expect(loadPrepared('a', new Uint8Array([0x7b, 0xff, 0x7d]), NOW).refusal).toBe(REFUSE.unsafe);
    for (const bad of [
      '',
      '[]',
      '7',
      'null',
      `${good}${good}`,
      '{"mandateId":5,"mandateId":6}',
      '{"mandateId":5,"MandateId":6}',
      '{"mandateId":5,"mandate\\u0049d":6}',
      '{"evidence":{"recall":{"found":1,"found":2}}}',
    ])
      expect(refusal(bad), bad).toBe(REFUSE.unsafe);
    // The same name in two different objects is not a repeat; nor is a value that looks like a name.
    expect(refusal('{"a":{"b":"c"},"d":[{"b":"a"},{"b":"\\"a\\":"}]}')).toBe(REFUSE.kind);
    expect(loadPrepared('a', new Uint8Array(256 * 1024 + 1), NOW).refusal).toBe(REFUSE.size);
  });

  it('refuses a file of no kind or of two kinds', () => {
    expect(refusal({ mandateId: 5 })).toBe(REFUSE.kind);
    expect(refusal({ ...grantBody(), design: {} })).toBe(REFUSE.kind);
    expect(refusal({ ...grantBody(), enabled: true })).toBe(REFUSE.kind);
  });

  it.each(Object.keys(BODIES) as PreparedKind[])(
    'refuses an unknown name at every level of a %s, and names its place',
    (kind) => {
      const places = objects(BODIES[kind]());
      expect(places.length).toBeGreaterThan(kind === 'policy' ? 0 : 5);
      for (const { path, at } of places) {
        const body = BODIES[kind]((b) => (at(b)['madeUp'] = 1));
        const where = path ? `${path}.madeUp` : 'madeUp';
        expect(refusal(body), where).toBe(REFUSE.unknown(where));
      }
    },
  );

  it('compares names exactly, except the building blocks the engine reads without capitals', () => {
    expect(
      refusal(
        commissionBody((b) => {
          b.designSpace.caps.MaxAttempts = b.designSpace.caps.maxAttempts;
          delete b.designSpace.caps.maxAttempts;
        }),
      ),
    ).toBe(REFUSE.unknown('designSpace.caps.MaxAttempts'));
    expect(refusal(commissionBody((b) => (b.designSpace.allowed = { EXIT: [] })))).toBeNull();
  });

  it('names a field that is missing or cannot be read', () => {
    expect(refusal(grantBody((b) => delete b.evidence.recall.floor))).toBe(
      REFUSE.missing('evidence.recall.floor'),
    );
    expect(refusal(grantBody((b) => delete b.versions.sampler))).toBe(
      REFUSE.missing('versions.sampler'),
    );
    expect(refusal(designBody((b) => delete b.design.scope))).toBe(REFUSE.missing('design.scope'));
    expect(refusal(designBody((b) => (b.design.scope.studyId = 3)))).toBe(
      REFUSE.unknown('design.scope.studyId'),
    );
    expect(refusal(grantBody((b) => (b.mandateId = '5')))).toBe(REFUSE.wrong('mandateId'));
    expect(refusal(grantBody((b) => (b.expiresAtUtc = 'soon')))).toBe(REFUSE.wrong('expiresAtUtc'));
  });

  it('has its own words for each rule of a kind', () => {
    expect(refusal(designBody((b) => (b.design.title = 'Made-up test')))).toBe(REFUSE.author);
    const fill = 300 - AUTHORSHIP.length;
    const titled = (n: number) =>
      refusal(designBody((b) => (b.design.title = 'x'.repeat(n) + AUTHORSHIP)));
    expect(titled(fill)).toBeNull();
    expect(titled(fill + 1)).toBe(REFUSE.title);
    expect(refusal(grantBody((b) => (b.versions.fillPath = 'other')))).toBe(REFUSE.fillPath);
    expect(load(grantBody(), Date.parse(FUTURE)).refusal).toBe(REFUSE.expired);
    expect(refusal(commissionBody((b) => delete b.confirmationGrantId))).toBe(REFUSE.noGrant);
    expect(refusal(commissionBody((b) => (b.confirmationGrantId = null)))).toBe(REFUSE.noGrant);
    for (const edit of [
      (b: any) => delete b.fillPath,
      (b: any) => (b.fillPath = null),
      (b: any) => (b.fillPath = 'H1-only'),
    ])
      expect(refusal(commissionBody(edit))).toBe(REFUSE.fillPath);
    for (const edit of [
      (b: any) => (b.parentStrategyId = 3),
      (b: any) => (b.designSpace.parentStrategyId = 3),
      (b: any) => (b.designSpace.parentDesignId = 3),
      (b: any) => (b.startingPoint = 'Improve'),
    ])
      expect(refusal(commissionBody(edit))).toBe(REFUSE.otherCampaign);
  });

  it('three fields of the search space are there and empty; no other field is', () => {
    expect(refusal(commissionBody())).toBeNull();
    for (const name of ['template', 'parentStrategyId', 'parentDesignId'])
      expect(refusal(commissionBody((b) => delete b.designSpace[name])), name).toBe(
        REFUSE.space(`designSpace.${name}`),
      );
    for (const value of ['made-up', '', 0, false])
      expect(refusal(commissionBody((b) => (b.designSpace.template = value)))).toBe(
        REFUSE.space('designSpace.template'),
      );
    for (const name of ['parentStrategyId', 'parentDesignId'])
      for (const value of [0, 3, '3', false])
        expect(refusal(commissionBody((b) => (b.designSpace[name] = value)))).toBe(
          REFUSE.otherCampaign,
        );
    expect(refusal(commissionBody((b) => (b.parentStrategyId = null)))).toBe(REFUSE.otherCampaign);
    for (const name of ['locks', 'extraTimeframes', 'evaluationProtocol', 'catalogue', 'barSource'])
      expect(refusal(commissionBody((b) => (b.designSpace[name] = null))), name).toBe(
        REFUSE.wrong(`designSpace.${name}`),
      );
  });

  it.each(Object.keys(BODIES) as PreparedKind[])(
    'refuses any other empty value in a %s',
    (kind) => {
      let tried = 0;
      for (const { path, at } of objects(BODIES[kind]()))
        for (const [name, value] of Object.entries(at(BODIES[kind]()))) {
          if (value === null) continue;
          tried++;
          const body = BODIES[kind]((b) => (at(b)[name] = null));
          expect(refusal(body), `${path}.${name}`).not.toBeNull();
        }
      expect(tried).toBeGreaterThan(2);
    },
  );

  it('a switch holds the state, the version and a reason, and no other setting', () => {
    for (const name of ['maxLevel', 'paused', 'mandateMaxTrials', 'liveEvalOptIn'])
      expect(refusal(policyBody((b) => (b[name] = 1)))).toBe(REFUSE.unknown(name));
    for (const name of ['enabled', 'expectedVersion', 'reason'])
      expect(refusal(policyBody((b) => delete b[name]))).toBe(REFUSE.missing(name));
    expect(refusal(policyBody((b) => (b.enabled = null)))).toBe(REFUSE.wrong('enabled'));
    expect(refusal(policyBody((b) => (b.expectedVersion = 5.5)))).toBe(
      REFUSE.wrong('expectedVersion'),
    );
    expect(refusal(policyBody((b) => (b.reason = ' ')))).toBe(REFUSE.reason);
    expect(refusal(policyBody((b) => (b.reason = 'x'.repeat(1000))))).toBeNull();
    expect(refusal(policyBody((b) => (b.reason = 'x'.repeat(1001))))).toBe(REFUSE.reason);
  });
});

const request = (kind: PreparedKind, edit?: (b: any) => void) => load(BODIES[kind](edit)).request!;
const rows = <T>(...r: T[]) => read({ rows: r, complete: true });

describe('prepared request: what keeps the button off', () => {
  const commissionFacts = (p: Facts = {}): Facts => ({
    question: read(questionRow),
    design: read(designFacts()),
    mandate: read(mandateRow),
    grant: read(grantRow()),
    paused: read(false),
    ...p,
  });

  it('nothing, when every read is in order', () => {
    expect(blocks(request('commission'), commissionFacts(), NOW)).toEqual([]);
    expect(blocks(request('grant'), { mandate: read(mandateRow), grants: rows() }, NOW)).toEqual(
      [],
    );
    expect(
      blocks(request('design'), { question: read(questionRow), designs: rows() }, NOW),
    ).toEqual([]);
  });

  it('a read that failed, with the engine’s reason', () => {
    const why = blocks(
      request('commission'),
      commissionFacts({ mandate: { ok: false, why: 'made-up reason', noRoute: false } }),
      NOW,
    );
    expect(why).toEqual(['Could not read the work order. The engine says: made-up reason']);
  });

  it('a grant that is held, used, over, for another mandate or for one waiting campaign', () => {
    const said = (p: Record<string, unknown>) =>
      blocks(request('commission'), commissionFacts({ grant: read(grantRow(p)) }), NOW).join(' ');
    expect(said({ status: 'Held', heldCampaignId: 34 })).toBe(
      'Campaign 34 already holds permission 12.',
    );
    expect(said({ status: 'Revoked' })).toBe('Permission 12 cannot be used: withdrawn.');
    expect(said({ expiresAtUtc: '2030-06-01T00:00:00Z' })).toBe('Permission 12 has expired.');
    expect(said({ mandateId: 6 })).toBe('Permission 12 is for work order 6, not for work order 5.');
    expect(said({ forCampaignId: 9 })).toBe('Permission 12 is only for campaign 9, which waits.');
  });

  it('a pause, an open grant, a recorded design, a closed question, a list that is not complete', () => {
    expect(blocks(request('commission'), commissionFacts({ paused: read(true) }), NOW)).toEqual([
      'Discovery is paused. The pause is lifted as the last step.',
    ]);
    const grants = (...g: ReturnType<typeof grantRow>[]) =>
      blocks(request('grant'), { mandate: read(mandateRow), grants: rows(...g) }, NOW);
    expect(grants(grantRow())).toEqual(['Permission 12 for this work order is already open.']);
    expect(grants(grantRow({ status: 'Consumed' }))).toEqual([]);
    // One whose time is over does not count as open.
    expect(grants(grantRow({ expiresAtUtc: '2030-06-01T00:00:00Z' }))).toEqual([]);
    const designs = (...d: ReturnType<typeof designRow>[]) =>
      blocks(request('design'), { question: read(questionRow), designs: rows(...d) }, NOW);
    expect(designs(designRow())).toEqual(['Design 81 for this question is already recorded.']);
    expect(designs(designRow({ title: `Made-up test. ${AUTHORSHIP}` }))).toEqual([
      'A design with this title is already recorded: design 81.',
    ]);
    expect(
      blocks(
        request('design'),
        {
          question: read({ ...questionRow, status: 'Closed' }),
          designs: read({ rows: [], complete: false }),
        },
        NOW,
      ),
    ).toEqual(['Question 71 is closed.', 'The list could not be read in full.']);
  });

  it('a switch: another version, the same state, a level that is not the lowest', () => {
    const said = (row: Record<string, unknown>, edit?: (b: any) => void) =>
      blocks(request('policy', edit), { policy: read(row) }, NOW);
    const off = (b: any) => (b.enabled = false);
    expect(said(policyRow())).toEqual([]);
    expect(said(policyRow({ version: 6 }))).toEqual([
      'The research settings are at version 6, but this file was made for version 5. Ask for a new file.',
    ]);
    expect(said(policyRow({ enabled: true }))).toEqual(['AI research is already on.']);
    expect(said(policyRow(), off)).toEqual(['AI research is already off.']);
    // The level in force counts, not the organisation's own ceiling.
    expect(said(policyRow({}, { maxLevel: 'L1' }))).toEqual([
      'The level set today is L1, not the lowest (L0). AI agents could start work on their own.',
    ]);
    expect(said(policyRow({}, { maxLevel: null }))).toEqual([
      'The level of the AI agents could not be read.',
    ]);
    expect(said(policyRow({ paused: true }))).toEqual([
      'AI research is paused. The pause must be lifted before it is switched on here.',
    ]);
    expect(said(policyRow({ paused: null }))).toEqual([
      'Whether AI research is paused could not be read.',
    ]);
    // Switching off is never held back by a pause or by the level.
    expect(said(policyRow({ enabled: true, paused: true }), off)).toEqual([]);
    expect(said(policyRow({ enabled: true }, { maxLevel: 'L4' }), off)).toEqual([]);
    expect(said({})).toEqual(['The research settings could not be read in full.']);
    expect(blocks(request('policy'), { policy: failed }, NOW)).toEqual([
      'Could not read the research settings.',
    ]);
  });
});

describe('prepared request: the summary', () => {
  const textOf = (kind: PreparedKind, facts: Facts = {}, edit?: (b: any) => void) => {
    const s = summaryOf(request(kind, edit), facts, NOW);
    return s.rows.map((r) => `${r.label}: ${r.lines.join(' | ')}`).join('\n');
  };

  it('of a design holds every text of the file', () => {
    const text = textOf('design', { question: read(questionRow) });
    const walk = (v: unknown): string[] =>
      Array.isArray(v)
        ? v.flatMap(walk)
        : v && typeof v === 'object'
          ? Object.values(v).flatMap(walk)
          : typeof v === 'string'
            ? [v]
            : [];
    const { scope, ...answers } = designBody()['design'] as JsonObject;
    for (const t of walk(answers)) expect(text).toContain(t);
    expect((scope as JsonObject)['symbol']).toBe('AAABBB');
    expect(text.startsWith(`Who made it: ${AUTHORSHIP}`)).toBe(true);
    expect(text).toContain('Question 71: Made-up question');
    expect(text).toContain('1 Jan 2001, 00:00 UTC');
    // 24 whole months: the last 5 are kept, as for the campaign that uses this design.
    expect(text).toContain(
      'Part kept for the final test: from 1 Aug 2002, 00:00 UTC | to 1 Jan 2003, 00:00 UTC',
    );
    const short = textOf('design', {}, (b) => (b.design.scope.toUtc = '2001-03-01T00:00:00Z'));
    expect(short).toContain('This page cannot work it out. The engine decides.');
  });

  it('of a grant says how often it can be used, the evidence and two different commits', () => {
    const text = textOf('grant', { mandate: read(mandateRow) });
    expect(summaryOf(request('grant'), {}, NOW).intro).toContain('It can be used once');
    expect(text).toContain('Work order for the AI agents (mandate 5): Made-up mandate');
    expect(text).toContain('2 of 300 candidates were wrongly let through. At most 6 may be.');
    expect(text).toContain('19 of 21 were found. At least 17 must be.');
    expect(text).toContain('8 of the 8 cases that must fail did fail.');
    const other = textOf('grant', {}, (b) => (b.evidenceCommit = 'cd'.repeat(20)));
    expect(other).toContain('The engine will refuse this permission.');
  });

  it('of a campaign gives the limits, the rule and the part kept for the final test', () => {
    const text = textOf('commission', { design: read(designFacts()), grant: read(grantRow()) });
    expect(text).toContain('at most 40 attempts');
    expect(text).toContain('at most 1 hour 30 minutes of computing');
    expect(text).toContain('15 % of the attempts');
    expect(text).toContain('number of trades: at least 33');
    expect(text).toContain('must still earn when trading costs more');
    expect(text).toContain('no words for: somethingNew > 2');
    expect(text).toContain('fall from a peak: as low as possible');
    // 24 whole months: the last 5 are kept.
    expect(text).toContain('from 1 Aug 2002, 00:00 UTC | to 1 Jan 2003, 00:00 UTC');
    expect(text).toContain('This part can be used only once.');
    expect(textOf('commission', { design: failed })).toContain(
      'Could not be read from the engine.',
    );
  });

  it('of a switch says what changes and what the level allows, in words that fit it', () => {
    const facts = (level: string): Facts => ({ policy: read(policyRow({}, { maxLevel: level })) });
    const intro = (f: Facts, edit?: (b: any) => void) =>
      summaryOf(request('policy', edit), f, NOW).intro;
    const may = 'While this is on, AI research agents may work for your organisation.';
    const alone = ' They cannot start work on their own at the level set today.';
    expect(intro(facts('L0'))).toBe(may + alone);
    // Not said before the level was read, nor at another level.
    expect(intro({})).toBe(may);
    expect(intro(facts('L2'))).toBe(may);
    expect(intro(facts('L0'), (b) => (b.enabled = false))).toContain('may not work');
    const text = textOf('policy', facts('L0'));
    expect(text).toContain('AI research is off. | Version of the settings: 5');
    expect(text).toContain('Reason: Made-up reason');
    // The switch also lets the engine's own jobs run: said when it goes on, not when it goes off.
    const jobs = 'It may sort the waiting research questions and write records about research.';
    expect(text).toContain(jobs);
    expect(textOf('policy', facts('L0'), (b) => (b.enabled = false))).not.toContain(jobs);
    // Another process may answer than the one the agents run in: the platform's switch is never stated.
    for (const platformEnabled of [true, false])
      expect(textOf('policy', { policy: read(policyRow({}, { platformEnabled })) })).toContain(
        'This page cannot see whether the platform’s own switch for AI agents is on.',
      );
    expect(buttonOf(request('policy'))).toBe('Switch AI research on');
    expect(buttonOf(request('policy', (b) => (b.enabled = false)))).toBe('Switch AI research off');
  });

  it('uses none of the internal words outside the details', () => {
    const facts: Record<PreparedKind, Facts> = {
      design: { question: read(questionRow) },
      grant: { mandate: read({ ...mandateRow, title: 'Made-up title' }) },
      commission: { design: read(designFacts()), grant: read(grantRow()) },
      policy: { policy: read(policyRow()) },
    };
    for (const kind of Object.keys(BODIES) as PreparedKind[]) {
      const s = summaryOf(request(kind), facts[kind], NOW);
      const shown = [s.heading, s.intro, buttonOf(request(kind)), textOf(kind, facts[kind])];
      expect(shown.join(' '), kind).not.toMatch(
        /\bgrant|revok|commission|\bhash|sha-256|the team/i,
      );
      expect(JSON.stringify(s.details), kind).toContain('SHA-256');
    }
  });

  // The engine's rule: whole months only, the last fifth of them (rounded, at least three) kept, and at least one month
  // left for each part of the search period.
  it.each<[string, string, string, string | null, string]>([
    ['144 months: 28.8 is 29', '1994-06-01', '2006-06-01', '2004-01-01', '2006-06-01'],
    ['120 months', '1996-06-01', '2006-06-01', '2004-06-01', '2006-06-01'],
    ['60 months', '2001-06-01', '2006-06-01', '2005-06-01', '2006-06-01'],
    ['59 months: 11.8 is 12', '2001-07-01', '2006-06-01', '2005-06-01', '2006-06-01'],
    ['57 months: 11.4 is 11', '2001-09-01', '2006-06-01', '2005-07-01', '2006-06-01'],
    ['a start and an end within a month', '2001-01-10', '2006-01-20', '2005-01-01', '2006-01-01'],
    ['the last day of a month', '2001-01-31', '2002-12-31', '2002-08-01', '2002-12-01'],
    ['18 months: 3.6 is 4', '2001-01-01', '2002-07-01', '2002-03-01', '2002-07-01'],
    ['17 months: 3.4 is 3', '2001-01-01', '2002-06-01', '2002-03-01', '2002-06-01'],
    ['13 months: 2.6 is 3', '2001-01-01', '2002-02-01', '2001-11-01', '2002-02-01'],
    ['12 months: 2.4 becomes 3', '2001-01-01', '2002-01-01', '2001-10-01', '2002-01-01'],
    ['8 months: 5 are left', '2001-01-01', '2001-09-01', '2001-06-01', '2001-09-01'],
    ['7 months: too short', '2001-01-01', '2001-08-01', null, ''],
  ])('keeps the same part as the engine: %s', (_name, from, to, keptFrom, keptTo) => {
    const p = finalTestPeriod(`${from}T00:00:00Z`, `${to}T00:00:00Z`, 5);
    const day = (ms: number) => new Date(ms).toISOString();
    expect(p && [day(p.from), day(p.to)]).toEqual(
      keptFrom && [`${keptFrom}T00:00:00.000Z`, `${keptTo}T00:00:00.000Z`],
    );
  });

  it('works out the kept part from whole months, at least three', () => {
    const p = finalTestPeriod('2001-01-15T00:00:00Z', '2001-12-20T00:00:00Z', 5)!;
    expect(new Date(p.from).toISOString()).toBe('2001-09-01T00:00:00.000Z');
    expect(new Date(p.to).toISOString()).toBe('2001-12-01T00:00:00.000Z');
    expect(finalTestPeriod('2001-01-01T00:00:00Z', '2001-06-01T00:00:00Z', 5)).toBeNull();
    expect(finalTestPeriod(null, null, 5)).toBeNull();
    expect(lengthText(0)).toBe('0 seconds');
    expect(lengthText(90_061)).toBe('1 day 1 hour 1 minute 1 second');
  });
});

const envelope = (data: unknown, status = true, message = '', responseCode = '00') => ({
  data,
  status,
  message,
  responseCode,
});
const no = (message: string, code: string) => envelope(null, false, message, code);

describe('prepared request: what an answer means', () => {
  it('a success needs the engine’s yes and the number', () => {
    expect(outcomeOf('grant', { status: 200, body: envelope(12) })).toMatchObject({
      kind: 'done',
      headline: 'Permission 12 was given.',
    });
    expect(
      outcomeOf('commission', { status: 200, body: envelope({ campaignId: 34, created: true }) }),
    ).toMatchObject({
      kind: 'done',
      headline: 'Campaign 34 was created and starts by itself.',
      problem: false,
    });
    for (const data of [null, 0, 'x', {}])
      for (const kind of Object.keys(BODIES) as PreparedKind[])
        expect(outcomeOf(kind, { status: 200, body: envelope(data) }).kind).toBe('unknown');
  });

  it('a campaign’s warning is shown in full', () => {
    const o = outcomeOf('commission', {
      status: 200,
      body: envelope({
        campaignId: 34,
        created: true,
        warning: 'made-up warning',
        confirmationWindow: { exploratory: true, reason: 'made-up reason' },
      }),
    });
    expect(o.problem).toBe(true);
    expect(o.engine).toEqual(['made-up warning', 'made-up reason']);
  });

  it('a campaign that is there already, and one that was recorded and stopped', () => {
    expect(
      outcomeOf('commission', {
        status: 200,
        body: envelope({ campaignId: 34, created: false, refusal: null }, false, 'm', '-11'),
      }).headline,
    ).toBe('Campaign 34 already exists. Nothing new was created.');
    const stopped = outcomeOf('commission', {
      status: 200,
      body: envelope({ campaignId: 35, created: false, refusal: 'why' }, false, 'why', '-11'),
    });
    expect(stopped).toMatchObject({ kind: 'stopped', engine: ['why'] });
    expect(stopped.headline).toContain('campaign 35');
    // An outcome of its own means it has ended, also when the engine gives no reason: never "already exists".
    expect(
      outcomeOf('commission', {
        status: 200,
        body: envelope({ campaignId: 36, created: false, refusal: null, immediateOutcome: 'x' }),
      }).kind,
    ).toBe('stopped');
  });

  it('a design: its state, the engine’s checks as returned, and a repeat', () => {
    const answer = (status: string, message: string) => ({
      status: 200,
      body: envelope(
        {
          summary: { id: 81, status, statusReason: status === 'Frozen' ? null : 'made-up reason' },
          checks: [
            { key: 'a', passed: true, detail: 'made-up check' },
            { key: 'b', passed: false, detail: 'not performed: made-up review' },
          ],
        },
        true,
        message,
      ),
    });
    const good = outcomeOf('design', answer('Frozen', 'made-up message'));
    expect(good).toMatchObject({ kind: 'done', problem: false });
    expect(good.headline).toBe('Design 81 was recorded. State: complete and fixed.');
    expect(good.checks).toEqual([
      'Passed: made-up check',
      'Not passed: not performed: made-up review',
    ]);
    const waiting = outcomeOf('design', answer('Waiting', 'made-up message'));
    expect(waiting.problem).toBe(true);
    expect(waiting.engine).toContain('made-up reason');
    expect(
      outcomeOf('design', answer('Frozen', 'Design #81 already records exactly this (Frozen).')),
    ).toMatchObject({ kind: 'exists' });
  });

  it('a switch is done only when the engine shows the state that was asked for', () => {
    const on = policyBody();
    const answer = { status: 200, body: envelope(policySwitched()) };
    expect(outcomeOf('policy', answer, on)).toMatchObject({
      kind: 'done',
      headline: 'AI research is now on. The settings are at version 6.',
    });
    expect(outcomeOf('policy', answer, { ...on, enabled: false }).kind).toBe('unknown');
    const old = outcomeOf('policy', { status: 200, body: no('made-up conflict', '-409') }, on);
    expect(old).toMatchObject({ kind: 'refused', engine: ['made-up conflict'] });
    expect(old.headline).toBe('The engine refused. Nothing was changed.');
  });

  it('reads the settings back: every other value the same, or each difference by name', () => {
    const back = (after: Read<Record<string, unknown>>) =>
      policyReadBack(policyRow(), after, policyBody())!;
    expect(policyReadBack(policyRow(), undefined, policyBody())).toBeNull();
    const good = back(read(policySwitched({ allowedInstruments: ['CCCDDD', 'AAABBB'] })));
    expect(good.good).toBe(true);
    // paused, pausedReason, maxLevel, trials, instruments; and three in force.
    expect(good.lines).toEqual([
      'Read again: AI research is on. All 8 other values are the same as before.',
    ]);
    const bad = back(read(policySwitched({ mandateMaxTrials: 78 }, { maxLevel: 'L1' })));
    expect(bad.good).toBe(false);
    expect(bad.lines).toContain('mandateMaxTrials was 77 and is now 78.');
    expect(bad.lines).toContain('effective.maxLevel was "L0" and is now "L1".');
    expect(back(read(policySwitched({ version: 7 }))).lines[1]).toContain('changed once more');
    expect(back(read(policySwitched({ enabled: false }))).good).toBe(false);
    expect(back(read(policySwitched({ madeUp: 1 }))).lines).toContain(
      'madeUp was not there and is now 1.',
    );
    expect(back(failed).good).toBe(false);
  });

  it('a refusal in the engine’s envelope', () => {
    const o = outcomeOf('grant', { status: 200, body: no('made-up reason', '-11') });
    expect(o).toMatchObject({
      kind: 'refused',
      headline: 'The engine refused. Nothing was created.',
      engine: ['made-up reason'],
    });
    expect(outcomeOf('grant', { status: 403, body: no('m', '-403') }).advice).toEqual([
      'Sign in as yourself and try again.',
    ]);
    const off = outcomeOf('grant', { status: 503, body: no('switched off', '-503') });
    expect(off.kind).toBe('refused');
    expect(off.advice).toEqual([
      'The request may have reached the wrong process. Stop here. Tell the person who gave you this file.',
    ]);
    expect(outcomeOf('grant', { status: 401, body: null }).headline).toContain(
      'Nothing was created',
    );
    expect(outcomeOf('grant', { status: 404, body: '' }).headline).toContain('does not know');
    expect(outcomeOf('grant', { status: 202, body: no('m', '-202-approval') }).kind).toBe(
      'waiting',
    );
  });

  it('everything else is unknown: never a success, never a failure', () => {
    for (const answer of [
      { status: 0, body: null },
      { status: 200, body: null },
      { status: 200, body: { error: 'x', text: '<html>' } },
      { status: 400, body: { title: 'x', status: 400 } },
      { status: 403, body: '<html>' },
      { status: 500, body: no('m', '-99') },
      { status: 500, body: envelope(12) },
      { status: 502, body: '<html>' },
      { status: 503, body: '<html>' },
      { status: 503, body: no('m', '-11') },
      { status: 504, body: null },
      { status: 524, body: null },
    ]) {
      for (const kind of Object.keys(BODIES) as PreparedKind[]) {
        const o = outcomeOf(kind, answer);
        expect(o, `${kind} ${answer.status}`).toMatchObject({
          kind: 'unknown',
          headline: UNKNOWN_OUTCOME,
        });
      }
      expect(revokeOutcome(12, answer).kind).toBe('unknown');
    }
  });

  it('after an unknown outcome it tells what the list shows, never that nothing happened', () => {
    const grants = (...g: ReturnType<typeof grantRow>[]) =>
      aftermath(request('grant'), { grants: rows(...g) }, NOW);
    expect(grants(grantRow())).toContain('permission 12: open, not used yet');
    expect(grants()).toContain('It may still appear.');
    expect(aftermath(request('grant'), { grants: failed }, NOW)).toContain('still not known');
    expect(
      aftermath(
        request('commission'),
        { grant: read(grantRow({ status: 'Held', heldCampaignId: 34 })) },
        NOW,
      ),
    ).toBe('Permission 12 is now held by campaign 34.');
    expect(aftermath(request('design'), { designs: rows(designRow()) }, NOW)).toContain(
      'design 81',
    );
    const policy = (row: Record<string, unknown>) =>
      aftermath(request('policy'), { policy: read(row) }, NOW);
    expect(policy(policySwitched())).toContain('AI research is now on (version 6');
    expect(policy(policyRow())).toContain('still off (version 5 of the settings). That may still');
    expect(aftermath(request('policy'), { policy: failed }, NOW)).toContain('still not known');
  });

  it('a revoke has its own words', () => {
    expect(revokeOutcome(12, { status: 200, body: envelope(true) }).headline).toBe(
      'Permission 12 was withdrawn.',
    );
    const o = revokeOutcome(12, { status: 200, body: no('made-up', '-11') });
    expect(o.headline).toBe('The engine refused. Nothing was withdrawn.');
    expect(o.advice).toEqual([]);
    expect(revokeOutcome(12, { status: 200, body: envelope(false) }).kind).toBe('unknown');
  });
});
