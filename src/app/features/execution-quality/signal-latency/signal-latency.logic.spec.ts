import {
  fmtLatency,
  inScope,
  pickStat,
  stageLabel,
  waterfall,
  windowOf,
  type SignalLatencyReport,
  type SignalLatencyStats,
} from './signal-latency.logic';

const stat = (
  stage: string,
  p50: number | null,
  p95: number | null,
  max: number | null,
  samples = 3,
): SignalLatencyStats => ({
  stage,
  samples,
  p50Ms: p50,
  p95Ms: p95,
  maxMs: max,
});

const report: SignalLatencyReport = {
  generatedAtUtc: '2026-12-07T12:00:00Z',
  stages: [
    {
      key: 'approval',
      label: 'Generated → approved',
      clock: 'engine',
      description: '',
      inWaterfall: false,
    },
    {
      key: 'push',
      label: 'Approved → pushed',
      clock: 'engine',
      description: '',
      inWaterfall: true,
    },
    {
      key: 'pickup',
      label: 'Pushed → claimed',
      clock: 'engine',
      description: '',
      inWaterfall: true,
    },
    {
      key: 'riskCheck',
      label: 'Claimed → order created',
      clock: 'engine',
      description: '',
      inWaterfall: true,
    },
    {
      key: 'toBroker',
      label: 'Order created → sent to broker',
      clock: 'cross',
      description: '',
      inWaterfall: true,
    },
    {
      key: 'total',
      label: 'Approved → fill recorded',
      clock: 'engine',
      description: '',
      inWaterfall: false,
    },
  ],
  overall: [
    {
      window: '24h',
      orders: 3,
      stages: [
        stat('approval', 900, 1500, 2000),
        stat('push', 20, 40, 60),
        stat('pickup', 300, 800, 900),
        stat('riskCheck', null, null, null, 0),
        stat('toBroker', 100, 160, 200),
        stat('total', 450, 1200, 1400),
      ],
    },
  ],
  accounts: [
    { tradingAccountId: 17, instanceId: null, label: 'Main (5001)', windows: [] },
    { tradingAccountId: 22, instanceId: null, label: '6002', windows: [] },
  ],
  instances: [],
  slowest: [],
};

describe('signal latency logic', () => {
  it('formats ms, seconds and minutes', () => {
    expect(fmtLatency(null)).toBe('—');
    expect(fmtLatency(850.4)).toBe('850 ms');
    expect(fmtLatency(1240)).toBe('1.24 s');
    expect(fmtLatency(12_340)).toBe('12.3 s');
    expect(fmtLatency(125_000)).toBe('2 m 05 s');
    expect(fmtLatency(-5)).toBe('0 ms');
  });

  it('picks the percentile', () => {
    const s = stat('push', 1, 2, 3);
    expect([pickStat(s, 'p50'), pickStat(s, 'p95'), pickStat(s, 'max')]).toEqual([1, 2, 3]);
    expect(pickStat(undefined, 'p95')).toBeNull();
  });

  it('lays the waterfall stages end to end and skips the unmeasured one', () => {
    const w = waterfall(report, windowOf(report.overall, '24h'), 'p95');

    expect(w.bars.map((b) => b.key)).toEqual(['push', 'pickup', 'riskCheck', 'toBroker']);
    expect(w.bars.map((b) => b.startMs)).toEqual([0, 40, 840, 840]);
    expect(w.bars[2].durationMs).toBeNull();
    expect(w.bars[2].widthPct).toBe(0);
    // The stages' own p95s sum to 1000 ms, the end-to-end p95 is 1200 ms: the scale is the longer.
    expect(w.totalMs).toBe(1200);
    expect(w.scaleMs).toBe(1200);
    expect(w.bars[1].leftPct).toBeCloseTo((40 / 1200) * 100);
    expect(w.bars[1].widthPct).toBeCloseTo((800 / 1200) * 100);
  });

  it('has nothing to draw without a report or window', () => {
    expect(waterfall(null, null, 'p50').bars).toEqual([]);
    expect(waterfall(report, windowOf(report.overall, '1h'), 'p50').bars).toEqual([]);
  });

  it('restricts groups to the account scope', () => {
    expect(inScope(report.accounts, null).length).toBe(2);
    expect(inScope(report.accounts, [22]).map((a) => a.label)).toEqual(['6002']);
    expect(inScope(report.accounts, [])).toEqual([]);
    expect(inScope(undefined, [22])).toEqual([]);
  });

  it('names a stage by its key', () => {
    expect(stageLabel(report, 'pickup')).toBe('Pushed → claimed');
    expect(stageLabel(report, 'unknown')).toBe('unknown');
    expect(stageLabel(report, null)).toBe('—');
  });
});
