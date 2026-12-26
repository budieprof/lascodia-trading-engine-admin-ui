// Offline only. Applies the soak rule in docs/chart-impl/heap/SOAK-RULE.md to
// the sample lines of one chart-heap-quiet.spec.ts soak log (plain or .gz).
// The rule is fixed before the run; this tool only evaluates it.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

/** The CH-0.sustained test on one window: three readings must not rise strictly. */
export const monotonic = ([a, b, c]) => a < b && b < c;

export function slope(points) {
  const n = points.length;
  if (n < 2) return null;
  const mx = points.reduce((s, p) => s + p[0], 0) / n;
  const my = points.reduce((s, p) => s + p[1], 0) / n;
  const num = points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0);
  const den = points.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  return num / den;
}

export function evaluate(samples, { pushed = null, finalPassed = null, pollFailures = [] } = {}) {
  const minutes = samples.map((s) => Math.round(s.elapsedMs / 60000));
  const heap = samples.map((s) => s.heap);
  const windows = [];
  for (let i = 0; i + 2 < samples.length; i++)
    windows.push({ minutes: minutes.slice(i, i + 3), heap: heap.slice(i, i + 3), rising: monotonic(heap.slice(i, i + 3)) });
  const lastHour = windows.filter((w) => w.minutes[0] >= minutes.at(-1) - 60);
  // Quotes counted in the page between consecutive samples.
  const quotes = samples.map((s) => s.quoteFrames?.quotes ?? null);
  const perInterval = quotes.slice(1).map((q, i) => (q === null || quotes[i] === null ? null : q - quotes[i]));
  const expected = (i) => (minutes[i + 1] - minutes[i]) * 60;
  const quoteOk = perInterval.every((q, i) => q !== null && Math.abs(q - expected(i)) <= 0.05 * expected(i));
  const subscriptionsOk = samples.every((s) => s.failures === 0 && s.mismatches === 0);
  const documents = new Set(samples.map((s) => s.dom?.documents));
  const valid = {
    samples: samples.length,
    tenMinuteSpacing: minutes.every((m, i) => m === (i + 1) * 10),
    quotesInPagePerInterval: perInterval,
    quotesWithin5Percent: quoteOk,
    quotesPushedByNode: pushed,
    sameDocuments: documents.size === 1,
    pollFailures,
    playwrightPassed: finalPassed,
  };
  const isValid =
    valid.samples >= 24 && valid.tenMinuteSpacing && quoteOk && valid.sameDocuments && pollFailures.length === 0;
  const levelsOff = subscriptionsOk && lastHour.length >= 5 && lastHour.every((w) => !w.rising);
  return {
    rule: 'docs/chart-impl/heap/SOAK-RULE.md',
    valid,
    isValid,
    bar30: { minutes: minutes.slice(0, 3), heap: heap.slice(0, 3), rising: monotonic(heap.slice(0, 3)) },
    lastHourWindows: lastHour,
    subscriptionsOk,
    levelsOff: isValid ? levelsOff : null,
    verdict: !isValid ? 'INVALID' : levelsOff ? 'LEVELS OFF' : 'DOES NOT LEVEL OFF',
    report: {
      deltas: heap.slice(1).map((h, i) => h - heap[i]),
      firstHourSlopeBytesPerMin: slope(minutes.map((m, i) => [m, heap[i]]).filter(([m]) => m <= 60)),
      lastHourSlopeBytesPerMin: slope(minutes.map((m, i) => [m, heap[i]]).filter(([m]) => m >= minutes.at(-1) - 60)),
      net: heap.at(-1) - heap[0],
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [file] = process.argv.slice(2);
  const raw = readFileSync(file);
  const text = (file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8');
  const lines = text.split('\n');
  const samples = lines.filter((l) => l.startsWith('{"elapsedMs":')).map((l) => JSON.parse(l));
  const driver = lines.find((l) => l.startsWith('{"quietDriver":'));
  const pushed = driver ? JSON.parse(driver).ticks : null;
  const finalPassed = /^\s+✓\s+\d+ /m.test(text) ? true : /^\s+✘\s+\d+ /m.test(text) ? false : null;
  const polls = lines.find((l) => l.startsWith('{"pollFailures":'));
  const pollFailures = polls ? JSON.parse(polls).pollFailures : ['(not logged)'];
  console.log(JSON.stringify(evaluate(samples, { pushed, finalPassed, pollFailures }), null, 1));
}
