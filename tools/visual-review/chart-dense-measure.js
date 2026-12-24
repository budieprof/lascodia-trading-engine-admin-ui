// Loaded only by the mocked chart spec. Read the actual canvas text calls, including
// labels outside the pane, before the first pan. Restore fillText before timing frames.
function observeChartLabels() {
  const prototype = CanvasRenderingContext2D.prototype;
  const paint = prototype.fillText;
  const lineTo = prototype.lineTo;
  const external = new WeakMap();
  prototype.lineTo = function (x, y) {
    if (this.strokeStyle === '#7651ac' && this.getLineDash().join() === '1,3') {
      const t = this.getTransform();
      external.set(this.canvas, y * t.d + t.f);
    }
    lineTo.call(this, x, y);
  };
  const frames = new WeakMap();
  let frame = 0;
  let raf;
  function tick() {
    frame++;
    raf = requestAnimationFrame(tick);
  }
  tick();
  prototype.fillText = function (value, x, y, ...rest) {
    paint.call(this, value, x, y, ...rest);
    if (
      !/^(LONG |SHORT |LIMIT |TP$|SL$|paper #|Plan A|ACCT |EXT |[▲▼] (?:ACCT|EXT) |\d+[▲▼●])/.test(
        value,
      )
    )
      return;
    let latest = frames.get(this.canvas);
    if (!latest || latest.frame !== frame) {
      latest = { frame, labels: [] };
      frames.set(this.canvas, latest);
    }
    const transform = this.getTransform();
    const width = this.measureText(value).width;
    const start = this.textAlign === 'center' ? x - width / 2 : x;
    latest.labels.push({
      text: value,
      x: start * transform.a + transform.e,
      y: y * transform.d + transform.f,
      width: width * transform.a,
      height: 16 * transform.d,
    });
  };
  window.readChartLabels = () => {
    cancelAnimationFrame(raf);
    prototype.fillText = paint;
    prototype.lineTo = lineTo;
    const labels = [];
    for (const canvas of document.querySelectorAll('app-chart-host canvas')) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.height || !rect.width) continue;
      const sx = rect.width / canvas.width,
        sy = rect.height / canvas.height;
      const line = external.get(canvas);
      if (line !== undefined) {
        labels.push({
          text: 'external entry line',
          clientX: rect.x + rect.width * 0.37,
          clientY: rect.y + line * sy,
          visible: line >= 0 && line < canvas.height,
        });
      }
      for (const label of frames.get(canvas)?.labels ?? []) {
        const y = label.y * sy;
        labels.push({
          text: label.text,
          x: label.x * sx,
          clientX: rect.x + (label.x + label.width / 2) * sx,
          clientY: rect.y + y,
          y,
          width: label.width * sx,
          height: label.height * sy,
          visible: y >= 0 && y < rect.height,
        });
      }
    }
    return labels;
  };
}

async function measurePan(page) {
  const bounds = await page.locator('app-chart-host').first().boundingBox();
  if (!bounds) throw new Error('The chart pane has no bounding box');
  const x = bounds.x + bounds.width * 0.4;
  const y = bounds.y + bounds.height * 0.45;
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Record every animation frame during the drag. A driver round-trip per
  // sample would fold protocol overhead and skipped samples into the p95.
  await page.evaluate(() => {
    const timestamps = [];
    let raf;
    const tick = (now) => {
      timestamps.push(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.finishPanMeasurement = () => {
      cancelAnimationFrame(raf);
      delete window.finishPanMeasurement;
      return timestamps;
    };
  });
  try {
    await page.mouse.move(x + 120, y, { steps: 60 });
    await page.mouse.move(x, y, { steps: 60 });
  } finally {
    await page.mouse.up();
  }
  const timestamps = await page.evaluate(() => window.finishPanMeasurement());
  if (timestamps.length < 2) throw new Error('No frames recorded during the drag');
  const times = timestamps
    .slice(1)
    .map((t, i) => t - timestamps[i])
    .sort((a, b) => a - b);
  return { frames: times.length, p95Ms: times[Math.ceil(0.95 * times.length) - 1] };
}

module.exports = { observeChartLabels, measurePan };
