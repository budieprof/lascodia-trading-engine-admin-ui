import { captionText } from './results-model';

/**
 * The redacted snapshot (P2-C, C34): the chart's own canvas (`port.snapshotCanvas`) on top, a caption footer below
 * built ONLY from `snapshotCaption` fields (symbol, timeframe, window, ids, UTC time, "development data"). Downloaded
 * locally as a PNG; nothing is uploaded.
 */
export function withCaption(
  doc: Document,
  chart: HTMLCanvasElement,
  fields: readonly [string, string][],
  colours: { background: string; text: string } = { background: '#ffffff', text: '#1f2328' },
): HTMLCanvasElement | null {
  const FOOTER = 30;
  const out = doc.createElement('canvas');
  out.width = chart.width;
  out.height = chart.height + FOOTER;
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = colours.background;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(chart, 0, 0);
  ctx.fillStyle = colours.text;
  ctx.font = '12px sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(captionText(fields), 10, chart.height + FOOTER / 2, Math.max(10, out.width - 20));
  return out;
}

/** Save `canvas` as `name` through an anchor download (a data URL: no request leaves the browser). */
export function downloadPng(doc: Document, canvas: HTMLCanvasElement, name: string): boolean {
  let url: string;
  try {
    url = canvas.toDataURL('image/png');
  } catch {
    return false;
  }
  const a = doc.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  doc.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}
