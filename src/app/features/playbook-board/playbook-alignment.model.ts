/**
 * The weekly LLM Playbook ↔ Patient Trader alignment report (engine `GET research/playbook-alignment`, one per symbol):
 * the harness posts it as markdown — a table of the alignment measures by window, then an alert line. This reads the
 * table back into rows so the board can show it without a markdown renderer.
 */
export interface PlaybookAlignmentReport {
  symbol: string;
  reportedAtUtc: string;
  markdown: string;
  alerts: string[];
  metricsJson?: string | null;
}

export interface AlignmentTable {
  header: string[];
  rows: string[][];
}

/** The first markdown table in `md` (header row, separator, body rows); null when there is none. */
export function parseAlignmentTable(md: string | null | undefined): AlignmentTable | null {
  if (!md) return null;
  const lines = md.split('\n').map((l) => l.trim());
  const start = lines.findIndex((l) => l.startsWith('|'));
  if (start < 0 || start + 1 >= lines.length || !/^\|[\s|:-]+\|$/.test(lines[start + 1]))
    return null;
  const cells = (l: string) =>
    l
      .slice(1, l.endsWith('|') ? -1 : undefined)
      .split('|')
      .map((c) => c.trim());
  const header = cells(lines[start]);
  const rows: string[][] = [];
  for (let i = start + 2; i < lines.length && lines[i].startsWith('|'); i++)
    rows.push(cells(lines[i]));
  return { header, rows };
}

/** How old a report is, in whole days (a weekly job: older than 8 days means it stopped running). */
export function reportAgeDays(reportedAtUtc: string, now: number = Date.now()): number {
  const t = Date.parse(reportedAtUtc);
  return Number.isFinite(t) ? Math.floor((now - t) / 86_400_000) : NaN;
}
