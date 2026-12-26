import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Replay stays in the browser: no file under replay/ (but the engine replay sessions of the chart's scripts, which
 * only run indicators) may reach the HTTP client, an order / position / account service or the trading API.
 */
describe('replay isolation', () => {
  const root = __dirname;
  const EXEMPT = new Set(['replay-script-sessions.ts']);
  const FORBIDDEN =
    /HttpClient|ApiService|OrdersService|PositionsService|TradingAccount\w*Service|order-ticket|trade-signal|\bfetch\(|XMLHttpRequest|\/order\/|\/position\//;

  function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (p.endsWith('.ts') && !p.endsWith('.spec.ts')) out.push(p);
    }
    return out;
  }

  it('finds no order path or HTTP use', () => {
    const offenders: string[] = [];
    for (const file of walk(root)) {
      const rel = relative(root, file);
      if (EXEMPT.has(rel)) continue;
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (FORBIDDEN.test(line) && !line.trim().startsWith('*') && !line.trim().startsWith('//'))
            offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
