import type { DensityChoice, FitMode } from './display/display-state';
import { MARK_SOURCES, type MarkSource } from './display/mark-model';
import { FIT_CHOICES } from './display/scale-fit';
import type { UiCommand, UiCommandOutcome } from '@core/assistant/ui-command.types';
import { INDICATORS, indicatorById, indicatorLabel } from './indicators/registry';
import { SUPPORTED_RESOLUTIONS } from './datafeed/resolution';
import { TOOLS, type DrawingKind } from './drawings/model';
import type { ActiveIndicator, ChartStyle } from './chart/chart-host.component';

/**
 * What the assistant can do to the chart.
 *
 * <p>Defined against a narrow surface rather than the page component so the vocabulary can
 * be read — and tested — without standing up a chart. Everything here is a view change the
 * operator could make from the toolbar; the one command that destroys work
 * (`chart.clearDrawings`) is marked `confirm`.</p>
 */
export interface ChartCommandHost {
  display?: {
    fit(mode: FitMode): void;
    density(source: MarkSource, choice: DensityChoice): void;
    fade(on: boolean): void;
    isolate(id: number): boolean;
    showAll(): void;
    searchDrawingTools(): void;
    undoHistory(): void;
  };
  symbol: { (): string; set(v: string): void };
  resolution: { (): string; set(v: string): void };
  style: { (): ChartStyle; set(v: ChartStyle): void };
  showVolume: { (): boolean; set(v: boolean): void };
  /** All trade layers together (reads true when any is on). */
  showOverlays: { (): boolean; set(v: boolean): void };
  showPositions?: { (): boolean; set(v: boolean): void };
  showOrders?: { (): boolean; set(v: boolean): void };
  showSignals?: { (): boolean; set(v: boolean): void };
  showEvents: { (): boolean; set(v: boolean): void };
  magnet: { (): boolean; set(v: boolean): void };
  scaleMode: { (): string; set(v: 'normal' | 'log' | 'percent' | 'indexed'): void };
  timezone: { (): string; set(v: string): void };
  splitLayout: { (): string };
  active: { (): readonly ActiveIndicator[] };
  boxSizeAtr: { (): number; set(v: number): void };
  drawingCount: () => number;

  selectSymbol(symbol: string): void;
  selectResolution(r: string): void;
  addIndicator(defId: string): void;
  removeIndicator(uid: string): void;
  toggleIndicator(uid: string): void;
  setIndicatorParam(uid: string, key: string, value: number): void;
  setSplitLayout(id: '1' | '2h' | '2v' | '4' | '6' | '8'): void;
  selectTool(kind: DrawingKind | null): void;
  clearDrawings(): void;
  /** Save a PNG of the chart; whether it could, and what happened. */
  takeSnapshot(): { ok: boolean; message: string } | void;
  knownSymbols(): readonly string[];
  timezones(): readonly { id: string; label: string }[];

  /** Loaded bars, for resolving dates and for "last N bars". */
  bars(): readonly { time: number; high: number; low: number; close: number }[];
  /** Drawings on the current symbol + timeframe. */
  drawings(): readonly {
    id: string;
    kind: DrawingKind;
    points: { time: number; price: number }[];
  }[];
  addDrawing(kind: DrawingKind, points: { time: number; price: number }[], color?: string): string;
  removeDrawing(id: string): void;
  styleDrawing(id: string, patch: { color?: string; width?: number; text?: string }): void;
  /** Show a time window, in ms. False when the chart cannot honour it. */
  setVisibleRange(fromMs: number, toMs: number): boolean;
  showLastBars(count: number): boolean;
  fitContent(): void;
  scrollToRealtime(): void;
  resetScales(): void;

  // ── Workspace ──────────────────────────────────────────────────────────
  layouts(): readonly { id: string; name: string; symbol: string; resolution: string }[];
  saveLayout(name: string): string;
  applyLayout(id: string): void;
  removeLayout(id: string): void;
  studyTemplates(): readonly { id: string; name: string; count: number }[];
  saveStudyTemplate(name: string): boolean;
  applyStudyTemplate(id: string): void;
  removeStudyTemplate(id: string): void;

  // ── Replay ─────────────────────────────────────────────────────────────
  replay(): { active: boolean; index: number; total: number; playing: boolean; speed: number };
  startReplay(): void;
  exitReplay(): void;
  stepReplay(delta: number): string | void;
  toggleReplayPlay(): void;
  setReplaySpeed(x: number): void;
  setReplayIndex(i: number): void;

  // ── History, panes and chrome ──────────────────────────────────────────
  /** Fetch an older page of candles. `chart.navigate` only moves what is SHOWN. */
  loadOlder(): Promise<void>;
  eventImpact(): string;
  setEventImpact(v: 'High' | 'Medium' | 'Low'): void;
  sidePane(): string;
  setSidePane(v: 'none' | 'details' | 'news' | 'calendar' | 'datawindow'): void;
  watchlistOpen: { (): boolean; set(v: boolean): void };
  objectTreeOpen: { (): boolean; set(v: boolean): void };
  toggleFullscreen(): Promise<void>;
  isFullscreen(): boolean;

  // ── Analysis overlays ──────────────────────────────────────────────────
  showVolumeProfile: { (): boolean; set(v: boolean): void };
  showSupportResistance: { (): boolean; set(v: boolean): void };
  showStructure: { (): boolean; set(v: boolean): void };
  /** One line describing the current balance, or null when price is not balancing. */
  structureSummary(): string | null;
  /** Support/resistance as currently computed, so the model can cite the levels. */
  srLevels(): readonly { price: number; kind: string; touches: number; strength: number }[];
  /** Volume profile POC and value area for the loaded window, or null. */
  volumeProfile(): { poc: number; valueAreaLow: number; valueAreaHigh: number } | null;
}

const ok = (message: string, data?: unknown): UiCommandOutcome => ({ ok: true, message, data });
const fail = (message: string): UiCommandOutcome => ({ ok: false, message });

const str = (a: Record<string, unknown>, k: string): string => String(a[k] ?? '').trim();
const bool = (a: Record<string, unknown>, k: string): boolean => a[k] === true;

/**
 * Find an indicator DEFINITION from whatever the operator called it.
 *
 * <p>A model asked to add "RSI" will say `rsi`, `RSI`, or "Relative Strength Index"
 * depending on the sentence it came from. Matching only on the registry id would refuse two
 * of those three and make the assistant look broken at the one thing it was asked to do.</p>
 *
 * <p>Ambiguity is reported rather than resolved: "moving average" matches ten entries, and
 * silently picking the first would load a study nobody asked for.</p>
 */
function resolveDefinition(query: string): { id: string; name: string } | string {
  const q = query.trim().toLowerCase();
  if (!q) return 'No indicator named.';
  const all = INDICATORS.map((d) => ({ id: d.id, name: d.name }));

  const exact = all.filter((d) => d.id.toLowerCase() === q || d.name.toLowerCase() === q);
  if (exact.length === 1) return exact[0];

  const partial = all.filter(
    (d) => d.id.toLowerCase().includes(q) || d.name.toLowerCase().includes(q),
  );
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    return `"${query}" matches ${partial.length} indicators: ${partial
      .slice(0, 8)
      .map((d) => d.name)
      .join(', ')}${partial.length > 8 ? '…' : ''}. Be more specific.`;
  }
  return `No indicator matches "${query}".`;
}

/** Find a LOADED indicator by id, name or the label shown in the studies strip. */
function resolveActive(
  host: ChartCommandHost,
  query: string,
): { item: ActiveIndicator; label: string } | string {
  const q = query.trim().toLowerCase();
  if (!q) return 'No indicator named.';

  const withLabels = host.active().map((item) => {
    const def = indicatorById(item.defId);
    return { item, label: def ? indicatorLabel(def, item.params) : item.defId, def };
  });
  if (withLabels.length === 0) return 'No indicators are loaded on the chart.';

  // uid is exact and unambiguous — prefer it when the model echoes one back.
  const byUid = withLabels.find((w) => w.item.uid.toLowerCase() === q);
  if (byUid) return byUid;

  const hits = withLabels.filter(
    (w) =>
      w.label.toLowerCase() === q ||
      w.item.defId.toLowerCase() === q ||
      w.def?.name.toLowerCase() === q ||
      w.label.toLowerCase().includes(q) ||
      w.def?.name.toLowerCase().includes(q) ||
      w.item.defId.toLowerCase().includes(q),
  );
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    return `"${query}" matches ${hits.length} loaded studies: ${hits
      .map((h) => h.label)
      .join(', ')}. Name one exactly.`;
  }
  return `No loaded indicator matches "${query}". Loaded: ${withLabels
    .map((w) => w.label)
    .join(', ')}.`;
}

const STYLES: readonly ChartStyle[] = [
  'candles',
  'hollow',
  'bars',
  'hlc-bars',
  'hilo',
  'vol-candle',
  'line',
  'line-markers',
  'stepline',
  'area',
  'hlc-area',
  'baseline',
  'column',
  'heikin-ashi',
  'renko',
  'kagi',
  'pnf',
  'line-break',
];

/**
 * Case, spaces, hyphens and underscores removed: "horizontalLine", "horizontal_line",
 * "Horizontal Line" and "horizontal-line" are one tool. A model names tools in whatever casing
 * the sentence it came from used — camelCase most of all — and matching on the raw string
 * refused the most common drawing there is (conversation #33534).
 */
const toolKey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Short names an operator or model reaches for that no label contains. */
const TOOL_ALIASES: Record<string, DrawingKind> = {
  hline: 'horizontal-line',
  horizontal: 'horizontal-line',
  level: 'horizontal-line',
  pricelevel: 'horizontal-line',
  vline: 'vertical-line',
  vertical: 'vertical-line',
  trend: 'trend-line',
  line: 'trend-line',
  box: 'rectangle',
  rect: 'rectangle',
  zone: 'rectangle',
  fib: 'fib-retracement',
  fibonacci: 'fib-retracement',
  label: 'text',
  note: 'text',
};

/** Resolve a tool by kind or label, reporting ambiguity rather than picking. */
function findTool(query: string): (typeof TOOLS)[number] | string {
  const q = toolKey(query);
  if (!q) return 'No tool named.';
  const exact = TOOLS.find((t) => toolKey(t.kind) === q || toolKey(t.label) === q);
  if (exact) return exact;
  const alias = TOOL_ALIASES[q];
  if (alias) {
    const hit = TOOLS.find((t) => t.kind === alias);
    if (hit) return hit;
  }
  const partial = TOOLS.filter((t) => toolKey(t.label).includes(q) || toolKey(t.kind).includes(q));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    return `"${query}" matches ${partial.length} tools: ${partial
      .slice(0, 8)
      .map((t) => t.label)
      .join(', ')}. Name one exactly.`;
  }
  return `No drawing tool matches "${query}".`;
}

/** Match a saved layout or template by name, reporting ambiguity rather than guessing. */
function matchByName<T extends { id: string; name: string }>(
  all: readonly T[],
  query: string,
): T | string {
  const q = query.trim().toLowerCase();
  if (all.length === 0) return 'There are none saved.';
  const exact = all.filter((x) => x.name.toLowerCase() === q);
  if (exact.length === 1) return exact[0];
  const partial = all.filter((x) => x.name.toLowerCase().includes(q));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    return `"${query}" matches ${partial.length}: ${partial.map((x) => x.name).join(', ')}. Name one exactly.`;
  }
  return `Nothing matches "${query}". Available: ${all.map((x) => x.name).join(', ')}.`;
}

function displayCommands(display: NonNullable<ChartCommandHost['display']>): UiCommand[] {
  const levels: DensityChoice[] = ['full', 'compact', 'markers', 'auto', 'off'];
  return [
    {
      id: 'chart.searchDrawingTools',
      description: 'Search drawing tools and browse recently used tools.',
      run: () => {
        display.searchDrawingTools();
        return ok('Drawing tool search opened.');
      },
    },
    {
      id: 'chart.undoHistory',
      description: 'Open the history of chart edits and undo steps.',
      run: () => {
        display.undoHistory();
        return ok('Undo history opened.');
      },
    },
    {
      id: 'chart.fit',
      description: 'Choose which visible layers set the price range.',
      params: [
        {
          name: 'mode',
          type: 'enum',
          required: true,
          values: FIT_CHOICES.map((c) => c.id),
          description: 'Fit mode.',
        },
      ],
      run: (args) => {
        const fit = FIT_CHOICES.find((c) => c.id === args['mode']);
        if (!fit) return fail('Unknown price fit.');
        display.fit(fit.id);
        return ok(fit.label);
      },
    },
    {
      id: 'chart.density',
      description:
        'Set the label density for one chart source. Account and external exposure always remain visible.',
      params: [
        {
          name: 'source',
          type: 'enum',
          required: true,
          values: [...MARK_SOURCES],
          description: 'Label source.',
        },
        { name: 'level', type: 'enum', required: true, values: levels, description: 'Density.' },
      ],
      run: (args) => {
        const source = MARK_SOURCES.find((s) => s === args['source']);
        const level = levels.find((l) => l === args['level']);
        if (!source || !level) return fail('Unknown source or density.');
        if ((source === 'account' || source === 'external') && level === 'off')
          return fail('Exposure cannot be switched off.');
        display.density(source, level);
        return ok(source + ' labels set to ' + level + '.');
      },
    },
    {
      id: 'chart.fade',
      description: 'Fade older historical marks.',
      params: [
        { name: 'enabled', type: 'boolean', required: true, description: 'Fade historical marks.' },
      ],
      run: (args) => {
        if (typeof args['enabled'] !== 'boolean') return fail('Choose whether to fade history.');
        display.fade(args['enabled']);
        return ok(args['enabled'] ? 'History fading on.' : 'History fading off.');
      },
    },
    {
      id: 'chart.isolate',
      description:
        'Filter selected sources to one strategy on this chart. An unknown ID shows no matching fills.',
      params: [{ name: 'id', type: 'number', required: true, description: 'Strategy ID.' }],
      run: (args) => {
        const id = args['id'];
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0)
          return fail('Choose a positive strategy ID.');
        return display.isolate(id)
          ? ok('Filtering fills to strategy #' + id + '.')
          : fail('Strategy filtering needs strategies.read.');
      },
    },
    {
      id: 'chart.showAll',
      description: 'Clear the chart strategy filter.',
      run: () => {
        display.showAll();
        return ok('Strategy filter cleared.');
      },
    },
  ];
}

/** Every command the chart page offers the assistant. */
export function chartCommands(host: ChartCommandHost): UiCommand[] {
  return [
    ...(host.display ? displayCommands(host.display) : []),
    {
      id: 'chart.describe',
      description:
        'Read the chart’s current state: symbol, timeframe, style, loaded studies, drawing count and toggles. Call this before changing something you were asked to change relative to "current".',
      run: () => {
        const studies = host.active().map((item) => {
          const def = indicatorById(item.defId);
          return {
            uid: item.uid,
            id: item.defId,
            label: def ? indicatorLabel(def, item.params) : item.defId,
            visible: item.visible,
            params: item.params,
          };
        });
        return ok(
          `${host.symbol()} ${host.resolution()} ${host.style()}, ${studies.length} stud${
            studies.length === 1 ? 'y' : 'ies'
          }, ${host.drawingCount()} drawing(s).`,
          {
            symbol: host.symbol(),
            timeframe: host.resolution(),
            style: host.style(),
            scaleMode: host.scaleMode(),
            timezone: host.timezone(),
            splitLayout: host.splitLayout(),
            volume: host.showVolume(),
            trades: host.showOverlays(),
            positions: host.showPositions?.() ?? host.showOverlays(),
            pendingOrders: host.showOrders?.() ?? host.showOverlays(),
            signals: host.showSignals?.() ?? host.showOverlays(),
            events: host.showEvents(),
            magnet: host.magnet(),
            boxSizeAtr: host.boxSizeAtr(),
            drawings: host.drawingCount(),
            studies,
          },
        );
      },
    },
    {
      id: 'chart.setSymbol',
      description: 'Change which instrument the chart shows.',
      params: [
        {
          name: 'symbol',
          type: 'string',
          required: true,
          description: 'Engine symbol, e.g. EURUSD.',
        },
      ],
      run: (a) => {
        const wanted = str(a, 'symbol').toUpperCase().replace(/\//g, '');
        const known = host.knownSymbols();
        const hit = known.find((s) => s.toUpperCase() === wanted);
        if (!hit) {
          return fail(
            `"${wanted}" is not a tracked pair. Known: ${known.slice(0, 12).join(', ')}${
              known.length > 12 ? '…' : ''
            }`,
          );
        }
        host.selectSymbol(hit);
        return ok(`Chart switched to ${hit}.`);
      },
    },
    {
      id: 'chart.setTimeframe',
      description: 'Change the chart timeframe.',
      params: [
        {
          name: 'timeframe',
          type: 'enum',
          required: true,
          values: SUPPORTED_RESOLUTIONS as readonly string[],
          description: 'TradingView resolution: 1, 5, 15, 30, 60, 240, 1D, 1W, 1M.',
        },
      ],
      run: (a) => {
        const tf = str(a, 'timeframe');
        host.selectResolution(tf);
        return ok(`Timeframe set to ${tf}.`);
      },
    },
    {
      id: 'chart.setStyle',
      description: 'Change how bars are drawn (candles, Heikin Ashi, Renko, Point & Figure, …).',
      params: [
        {
          name: 'style',
          type: 'enum',
          required: true,
          values: STYLES,
          description: 'Chart style.',
        },
      ],
      run: (a) => {
        host.style.set(str(a, 'style') as ChartStyle);
        return ok(`Chart style set to ${str(a, 'style')}.`);
      },
    },
    {
      id: 'chart.listIndicators',
      description:
        'List studies currently loaded on the chart, with their instance ids and parameters.',
      run: () => {
        const items = host.active().map((item) => {
          const def = indicatorById(item.defId);
          return {
            uid: item.uid,
            label: def ? indicatorLabel(def, item.params) : item.defId,
            visible: item.visible,
          };
        });
        return ok(
          items.length ? `Loaded: ${items.map((i) => i.label).join(', ')}.` : 'No studies loaded.',
          items,
        );
      },
    },
    {
      id: 'chart.addIndicator',
      description:
        'Add a study to the chart. Accepts the registry id or the display name ("rsi", "Relative Strength Index").',
      params: [
        { name: 'indicator', type: 'string', required: true, description: 'Which study to add.' },
      ],
      run: (a) => {
        const found = resolveDefinition(str(a, 'indicator'));
        if (typeof found === 'string') return fail(found);
        host.addIndicator(found.id);
        return ok(`Added ${found.name}.`);
      },
    },
    {
      id: 'chart.removeIndicator',
      description: 'Remove one loaded study, by name, id or the label shown in the studies strip.',
      params: [
        {
          name: 'indicator',
          type: 'string',
          required: true,
          description: 'Which study to remove.',
        },
      ],
      run: (a) => {
        const found = resolveActive(host, str(a, 'indicator'));
        if (typeof found === 'string') return fail(found);
        host.removeIndicator(found.item.uid);
        return ok(`Removed ${found.label}.`);
      },
    },
    {
      id: 'chart.removeAllIndicators',
      description: 'Remove every study from the chart. Drawings are not affected.',
      run: () => {
        const n = host.active().length;
        if (n === 0) return ok('No studies were loaded.');
        for (const item of [...host.active()]) host.removeIndicator(item.uid);
        return ok(`Removed ${n} stud${n === 1 ? 'y' : 'ies'}.`);
      },
    },
    {
      id: 'chart.setIndicatorVisible',
      description:
        'Hide or show a loaded study without removing it — the eye toggle in the studies strip.',
      params: [
        { name: 'indicator', type: 'string', required: true, description: 'Which study.' },
        { name: 'visible', type: 'boolean', required: true, description: 'true to show.' },
      ],
      run: (a) => {
        const found = resolveActive(host, str(a, 'indicator'));
        if (typeof found === 'string') return fail(found);
        const want = bool(a, 'visible');
        if (found.item.visible === want)
          return ok(`${found.label} is already ${want ? 'visible' : 'hidden'}.`);
        host.toggleIndicator(found.item.uid);
        return ok(`${want ? 'Showing' : 'Hid'} ${found.label}.`);
      },
    },
    {
      id: 'chart.setIndicatorParam',
      description: 'Change one numeric input of a loaded study, e.g. RSI length to 21.',
      params: [
        { name: 'indicator', type: 'string', required: true, description: 'Which study.' },
        {
          name: 'name',
          type: 'string',
          required: true,
          description: 'Parameter key, e.g. length.',
        },
        { name: 'value', type: 'number', required: true, description: 'New value.' },
      ],
      run: (a) => {
        const found = resolveActive(host, str(a, 'indicator'));
        if (typeof found === 'string') return fail(found);
        const def = indicatorById(found.item.defId);
        const key = str(a, 'name').toLowerCase();
        const input = def?.inputs.find((i) => i.key.toLowerCase() === key && i.type === 'number');
        if (!input) {
          const keys = def?.inputs.filter((i) => i.type === 'number').map((i) => i.key) ?? [];
          return fail(
            `${found.label} has no numeric input "${str(a, 'name')}". It has: ${
              keys.length ? keys.join(', ') : 'none'
            }.`,
          );
        }
        const value = Number(a['value']);
        // The studies strip clamps with min/max attributes; the assistant must not be able
        // to set a period the UI itself would refuse.
        const min = input.min ?? 1;
        const max = input.max ?? 500;
        if (value < min || value > max)
          return fail(`${input.key} must be between ${min} and ${max}.`);
        host.setIndicatorParam(found.item.uid, input.key, value);
        return ok(`${found.label}: ${input.key} → ${value}.`);
      },
    },
    {
      id: 'chart.setVolume',
      description: 'Show or hide the volume histogram.',
      params: [{ name: 'visible', type: 'boolean', required: true, description: 'true to show.' }],
      run: (a) => {
        host.showVolume.set(bool(a, 'visible'));
        return ok(`Volume ${bool(a, 'visible') ? 'shown' : 'hidden'}.`);
      },
    },
    {
      id: 'chart.setTrades',
      description: 'Show or hide open positions, order lines and trade-signal markers.',
      params: [{ name: 'visible', type: 'boolean', required: true, description: 'true to show.' }],
      run: (a) => {
        host.showOverlays.set(bool(a, 'visible'));
        return ok(`Trade overlays ${bool(a, 'visible') ? 'shown' : 'hidden'}.`);
      },
    },
    ...(
      [
        [
          'chart.setPositions',
          'open-position lines (entry, SL, TP)',
          'showPositions',
          'Open positions',
        ],
        [
          'chart.setPendingOrders',
          'pending-order lines (limit/stop price, O·SL, O·TP)',
          'showOrders',
          'Pending orders',
        ],
        ['chart.setSignals', 'trade-signal markers and martingale rungs', 'showSignals', 'Signals'],
      ] as const
    )
      .filter(([, , key]) => host[key])
      .map(([id, what, key, label]) => ({
        id,
        description: `Show or hide ${what} for the selected account, independently of the other trade layers.`,
        params: [
          {
            name: 'visible',
            type: 'boolean' as const,
            required: true,
            description: 'true to show.',
          },
        ],
        run: (a: Record<string, unknown>) => {
          host[key]!.set(bool(a, 'visible'));
          return ok(`${label} ${bool(a, 'visible') ? 'shown' : 'hidden'}.`);
        },
      })),
    {
      id: 'chart.setEvents',
      description: 'Show or hide economic-event marks on the time axis.',
      params: [{ name: 'visible', type: 'boolean', required: true, description: 'true to show.' }],
      run: (a) => {
        host.showEvents.set(bool(a, 'visible'));
        return ok(`Economic events ${bool(a, 'visible') ? 'shown' : 'hidden'}.`);
      },
    },
    {
      id: 'chart.setMagnet',
      description: 'Turn magnet mode on or off — drawings snap to nearby OHLC values.',
      params: [
        { name: 'enabled', type: 'boolean', required: true, description: 'true to enable.' },
      ],
      run: (a) => {
        host.magnet.set(bool(a, 'enabled'));
        return ok(`Magnet ${bool(a, 'enabled') ? 'on' : 'off'}.`);
      },
    },
    {
      id: 'chart.setScaleMode',
      description:
        'Switch the price scale between normal, logarithmic, percentage and indexed to 100.',
      params: [
        {
          name: 'mode',
          type: 'enum',
          required: true,
          values: ['normal', 'log', 'percent', 'indexed'],
          description: 'Price scale mode.',
        },
      ],
      run: (a) => {
        host.scaleMode.set(str(a, 'mode') as 'normal' | 'log' | 'percent' | 'indexed');
        return ok(`Price scale: ${str(a, 'mode')}.`);
      },
    },
    {
      id: 'chart.setSplit',
      description:
        'Change the multi-chart layout: 1 chart, 2 side by side (2h) or stacked (2v), 4, 6 or 8.',
      params: [
        {
          name: 'layout',
          type: 'enum',
          required: true,
          values: ['1', '2h', '2v', '4', '6', '8'],
          description: 'Layout id.',
        },
      ],
      run: (a) => {
        host.setSplitLayout(str(a, 'layout') as '1' | '2h' | '2v' | '4' | '6' | '8');
        return ok(`Layout: ${str(a, 'layout')}.`);
      },
    },
    {
      id: 'chart.setTimezone',
      description: 'Change the timezone the time axis is drawn in.',
      params: [
        {
          name: 'timezone',
          type: 'string',
          required: true,
          description: 'e.g. UTC, London, New York.',
        },
      ],
      run: (a) => {
        const q = str(a, 'timezone').toLowerCase();
        const zones = host.timezones();
        // Match the LABEL as well as the id: an operator says "New York", not
        // "America/New_York", and so will the model quoting them.
        const hit =
          zones.find((z) => z.id.toLowerCase() === q || z.label.toLowerCase() === q) ??
          zones.find((z) => z.label.toLowerCase().includes(q) || z.id.toLowerCase().includes(q));
        if (!hit)
          return fail(`Unknown timezone. Available: ${zones.map((z) => z.label).join(', ')}.`);
        host.timezone.set(hit.id);
        return ok(`Time axis in ${hit.label}.`);
      },
    },
    {
      id: 'chart.setBoxSize',
      description:
        'Set the box size for the price-based styles (Renko, Kagi, Point & Figure) as a multiple of ATR.',
      params: [
        {
          name: 'multiple',
          type: 'number',
          required: true,
          description: 'ATR multiple, 0.1 to 20.',
        },
      ],
      run: (a) => {
        const v = Number(a['multiple']);
        if (v < 0.1 || v > 20) return fail('Box size must be between 0.1 and 20 × ATR.');
        host.boxSizeAtr.set(v);
        return ok(`Box size: ${v} × ATR.`);
      },
    },
    {
      id: 'chart.selectTool',
      description:
        'Arm a drawing tool so the operator’s next clicks place it. Pass "none" to go back to the cursor.',
      params: [
        {
          name: 'tool',
          type: 'string',
          required: true,
          description: 'Tool name as shown in the drawing rail, e.g. "Trend Line", or "none".',
        },
      ],
      run: (a) => {
        const q = str(a, 'tool').toLowerCase();
        if (q === 'none' || q === 'cursor') {
          host.selectTool(null);
          return ok('Back to the cursor.');
        }
        const spec = findTool(str(a, 'tool'));
        if (typeof spec === 'string') return fail(spec);
        host.selectTool(spec.kind);
        // Deliberately explicit: arming a tool changes nothing until the operator clicks.
        // `chart.placeDrawing` is the one that does not need them.
        return ok(
          `${spec.label} armed — click on the chart to place it. (Use chart.placeDrawing to put one at exact coordinates instead.)`,
        );
      },
    },
    {
      id: 'chart.clearDrawings',
      // The one destructive command here. Drawings persist server-side and the delete has
      // no undo once it reaches the engine, so this asks first.
      confirm: true,
      description:
        'Delete every drawing on the current symbol and timeframe. This cannot be undone.',
      run: () => {
        const n = host.drawingCount();
        if (n === 0) return ok('There were no drawings to clear.');
        host.clearDrawings();
        return ok(`Cleared ${n} drawing(s).`);
      },
    },
    {
      id: 'chart.navigate',
      description:
        'Move the visible time window: fit everything, jump to the latest bar, show the last N bars, or show a date range.',
      params: [
        {
          name: 'mode',
          type: 'enum',
          required: true,
          values: ['fit', 'latest', 'lastBars', 'range', 'resetScales'],
          description: 'What kind of move.',
        },
        { name: 'bars', type: 'number', description: 'How many bars, for mode=lastBars.' },
        { name: 'from', type: 'string', description: 'ISO date/time, for mode=range.' },
        { name: 'to', type: 'string', description: 'ISO date/time, for mode=range.' },
      ],
      run: (a) => {
        const mode = str(a, 'mode');
        if (mode === 'fit') {
          host.fitContent();
          return ok('Zoomed to fit all loaded bars.');
        }
        if (mode === 'latest') {
          host.scrollToRealtime();
          return ok('Scrolled to the latest bar.');
        }
        if (mode === 'resetScales') {
          host.resetScales();
          return ok('Price and time scales reset.');
        }
        if (mode === 'lastBars') {
          const n = Math.round(Number(a['bars'] ?? 0));
          if (!Number.isFinite(n) || n < 2) return fail('bars must be 2 or more.');
          return host.showLastBars(n)
            ? ok(`Showing the last ${n} bars.`)
            : fail('No bars are loaded.');
        }
        const from = Date.parse(str(a, 'from'));
        const to = Date.parse(str(a, 'to'));
        if (!Number.isFinite(from) || !Number.isFinite(to)) {
          return fail('from and to must be ISO dates, e.g. 2026-09-15T00:00:00Z.');
        }
        // Say which way it failed: an out-of-range window and a chart that is not up yet
        // are different problems for the operator.
        const loaded = host.bars();
        if (loaded.length === 0) return fail('No bars are loaded.');
        const first = loaded[0].time;
        const last = loaded[loaded.length - 1].time;
        if (Math.max(from, to) < first || Math.min(from, to) > last) {
          return fail(
            `That window is outside the loaded data (${new Date(first).toISOString().slice(0, 10)} to ${new Date(last).toISOString().slice(0, 10)}). Scroll back to load more first.`,
          );
        }
        return host.setVisibleRange(from, to)
          ? ok(`Showing ${str(a, 'from')} → ${str(a, 'to')}.`)
          : fail('The chart could not show that range.');
      },
    },
    {
      id: 'chart.listDrawings',
      description: 'List the drawings on the current symbol and timeframe, with their ids.',
      run: () => {
        const items = host.drawings().map((d) => ({
          id: d.id,
          kind: d.kind,
          points: d.points.map((p) => ({ time: new Date(p.time).toISOString(), price: p.price })),
        }));
        return ok(items.length ? `${items.length} drawing(s).` : 'No drawings.', items);
      },
    },
    {
      id: 'chart.placeDrawing',
      description:
        'Place a drawing at exact coordinates — no clicking needed. Give price/time pairs: one point for a horizontal line, two for a trend line or box, more for multi-point tools.',
      params: [
        {
          name: 'tool',
          type: 'string',
          required: true,
          description: 'Tool name or kind, e.g. "Trend Line", "horizontal-line", "Rectangle".',
        },
        {
          name: 'points',
          type: 'string',
          required: true,
          description:
            'JSON array of {price, time?} — time is an ISO string; omit it on a horizontal line. Example: [{"price":1.1490,"time":"2026-09-15T00:00:00Z"},{"price":1.1520,"time":"2026-09-18T00:00:00Z"}]',
        },
        { name: 'color', type: 'string', description: 'Hex colour, e.g. #FF6D00.' },
        { name: 'text', type: 'string', description: 'Label shown on the drawing.' },
      ],
      run: (a) => {
        const spec = findTool(str(a, 'tool'));
        if (typeof spec === 'string') return fail(spec);

        let raw: unknown;
        try {
          raw = JSON.parse(str(a, 'points'));
        } catch {
          return fail('points must be a JSON array.');
        }
        if (!Array.isArray(raw) || raw.length === 0)
          return fail('points must be a non-empty array.');

        const loaded = host.bars();
        if (loaded.length === 0) return fail('No bars are loaded to place a drawing on.');
        const lastTime = loaded[loaded.length - 1].time;
        const midTime = loaded[Math.floor(loaded.length / 2)].time;

        const points: { time: number; price: number }[] = [];
        for (const [i, entry] of raw.entries()) {
          const o = entry as Record<string, unknown>;
          const price = Number(o['price']);
          if (!Number.isFinite(price)) return fail(`points[${i}].price must be a number.`);
          // A horizontal line has a price and no meaningful time, but the model still has to
          // put the anchor SOMEWHERE — default it rather than refusing over a coordinate
          // that does not affect what is drawn.
          const timeRaw = o['time'];
          let time: number;
          if (timeRaw === undefined || timeRaw === null || timeRaw === '') {
            time = spec.axis === 'price' ? midTime : lastTime;
          } else {
            time = Date.parse(String(timeRaw));
            if (!Number.isFinite(time)) return fail(`points[${i}].time is not an ISO date.`);
          }
          points.push({ time, price });
        }

        const needed = typeof spec.points === 'number' ? spec.points : 2;
        if (points.length < needed) {
          return fail(`${spec.label} needs ${needed} point(s); ${points.length} given.`);
        }

        const id = host.addDrawing(
          spec.kind,
          points.slice(0, Math.max(needed, points.length)),
          str(a, 'color') || undefined,
        );
        // `label` is what models reach for; `text` is the documented name. Honour both rather
        // than drop the one the operator will actually read.
        const label = str(a, 'text') || str(a, 'label');
        if (label) host.styleDrawing(id, { text: label });
        return ok(`Placed ${spec.label}.`, { id });
      },
    },
    {
      id: 'chart.removeDrawing',
      description: 'Remove one drawing by its id (from chart.listDrawings).',
      params: [{ name: 'id', type: 'string', required: true, description: 'Drawing id.' }],
      run: (a) => {
        const id = str(a, 'id');
        if (!host.drawings().some((d) => d.id === id)) return fail(`No drawing with id "${id}".`);
        host.removeDrawing(id);
        return ok('Drawing removed.');
      },
    },
    {
      id: 'chart.styleDrawing',
      description: 'Change one drawing’s colour, line width or label.',
      params: [
        { name: 'id', type: 'string', required: true, description: 'Drawing id.' },
        { name: 'color', type: 'string', description: 'Hex colour.' },
        { name: 'width', type: 'number', description: 'Line width, 1-6.' },
        { name: 'text', type: 'string', description: 'Label.' },
      ],
      run: (a) => {
        const id = str(a, 'id');
        if (!host.drawings().some((d) => d.id === id)) return fail(`No drawing with id "${id}".`);
        const patch: { color?: string; width?: number; text?: string } = {};
        const color = str(a, 'color');
        if (color) {
          if (!/^#[0-9a-f]{3,8}$/i.test(color))
            return fail('color must be a hex value like #FF6D00.');
          patch.color = color;
        }
        if (a['width'] !== undefined) {
          const w = Number(a['width']);
          if (!(w >= 1 && w <= 6)) return fail('width must be between 1 and 6.');
          patch.width = w;
        }
        if (a['text'] !== undefined) patch.text = str(a, 'text');
        if (Object.keys(patch).length === 0) return fail('Nothing to change.');
        host.styleDrawing(id, patch);
        return ok('Drawing restyled.');
      },
    },
    {
      id: 'chart.layouts',
      description:
        'Saved chart layouts: list them, save the current chart as one, apply one, or delete one. A layout carries symbol, timeframe, style, studies, scale and timezone.',
      params: [
        {
          name: 'action',
          type: 'enum',
          required: true,
          values: ['list', 'save', 'apply', 'delete'],
          description: 'What to do.',
        },
        { name: 'name', type: 'string', description: 'Layout name, for save / apply / delete.' },
      ],
      run: (a) => {
        const action = str(a, 'action');
        const all = host.layouts();
        if (action === 'list') {
          return ok(
            all.length ? `${all.length} saved layout(s).` : 'No saved layouts.',
            all.map((l) => ({ name: l.name, symbol: l.symbol, resolution: l.resolution })),
          );
        }
        const name = str(a, 'name');
        if (!name) return fail(`"name" is required to ${action} a layout.`);
        if (action === 'save') {
          // The toolbar's own Save asks for the name in a dialog, which nothing here can
          // answer — hence a name-taking path rather than reusing that handler.
          host.saveLayout(name);
          return ok(`Saved layout "${name}".`);
        }
        const hit = matchByName(all, name);
        if (typeof hit === 'string') return fail(hit);
        if (action === 'apply') {
          host.applyLayout(hit.id);
          return ok(`Applied layout "${hit.name}".`);
        }
        host.removeLayout(hit.id);
        return ok(`Deleted layout "${hit.name}".`);
      },
    },
    {
      id: 'chart.studyTemplates',
      description:
        'Study templates — a named set of indicators, without the symbol or timeframe. List, save the loaded studies as one, apply one, or delete one.',
      params: [
        {
          name: 'action',
          type: 'enum',
          required: true,
          values: ['list', 'save', 'apply', 'delete'],
          description: 'What to do.',
        },
        { name: 'name', type: 'string', description: 'Template name, for save / apply / delete.' },
      ],
      run: (a) => {
        const action = str(a, 'action');
        const all = host.studyTemplates();
        if (action === 'list') {
          return ok(
            all.length ? `${all.length} template(s).` : 'No study templates.',
            all.map((t) => ({ name: t.name, studies: t.count })),
          );
        }
        const name = str(a, 'name');
        if (!name) return fail(`"name" is required to ${action} a template.`);
        if (action === 'save') {
          return host.saveStudyTemplate(name)
            ? ok(`Saved template "${name}".`)
            : fail('There are no studies loaded to save.');
        }
        const hit = matchByName(all, name);
        if (typeof hit === 'string') return fail(hit);
        if (action === 'apply') {
          host.applyStudyTemplate(hit.id);
          return ok(`Applied template "${hit.name}".`);
        }
        host.removeStudyTemplate(hit.id);
        return ok(`Deleted template "${hit.name}".`);
      },
    },
    {
      id: 'chart.replay',
      description:
        'Bar replay: start, stop, step forward or back, play/pause, set the speed, or jump to a bar index.',
      params: [
        {
          name: 'action',
          type: 'enum',
          required: true,
          values: ['status', 'start', 'stop', 'step', 'play', 'pause', 'speed', 'goto'],
          description: 'What to do.',
        },
        { name: 'bars', type: 'number', description: 'Bars to step (may be negative), for step.' },
        { name: 'speed', type: 'number', description: 'Playback speed 1-30, for speed.' },
        { name: 'index', type: 'number', description: 'Bar index, for goto.' },
      ],
      run: (a) => {
        const action = str(a, 'action');
        const st = host.replay();
        if (action === 'status') {
          return ok(
            st.active
              ? `Replay at bar ${st.index} of ${st.total}, ${st.playing ? 'playing' : 'paused'} at ${st.speed}×.`
              : 'Replay is off.',
            st,
          );
        }
        if (action === 'start') {
          if (st.active) return ok('Replay was already running.');
          host.startReplay();
          return host.replay().active ? ok('Replay started.') : fail('No bars are loaded.');
        }
        // Everything below acts ON a running replay; saying so beats doing nothing.
        if (!st.active && action !== 'stop') return fail('Replay is not running — start it first.');
        if (action === 'stop') {
          if (!st.active) return ok('Replay was already off.');
          host.exitReplay();
          return ok('Replay stopped.');
        }
        if (action === 'step') {
          const n = Math.round(Number(a['bars'] ?? 1));
          if (!Number.isFinite(n) || n === 0) return fail('bars must be a non-zero whole number.');
          const refusal = host.stepReplay(n);
          if (refusal) return fail(refusal);
          return ok(`Stepped ${n > 0 ? 'forward' : 'back'} ${Math.abs(n)} bar(s).`);
        }
        if (action === 'play' || action === 'pause') {
          const want = action === 'play';
          if (st.playing === want) return ok(`Replay is already ${want ? 'playing' : 'paused'}.`);
          host.toggleReplayPlay();
          return ok(want ? 'Playing.' : 'Paused.');
        }
        if (action === 'speed') {
          const x = Number(a['speed']);
          if (!(x >= 1 && x <= 30)) return fail('speed must be between 1 and 30.');
          host.setReplaySpeed(x);
          return ok(`Replay speed ${x}×.`);
        }
        const i = Math.round(Number(a['index']));
        if (!Number.isFinite(i) || i < 1 || i > st.total) {
          return fail(`index must be between 1 and ${st.total}.`);
        }
        host.setReplayIndex(i);
        return ok(`Replay at bar ${i}.`);
      },
    },
    {
      id: 'chart.loadMoreHistory',
      description:
        'Fetch an older page of candles. Use when a date range is outside the loaded data — chart.navigate only moves what is SHOWN, it does not fetch.',
      run: async () => {
        const before = host.bars().length;
        await host.loadOlder();
        const after = host.bars().length;
        return after > before
          ? ok(`Loaded ${after - before} older bars (${after} total).`)
          : ok(`No older bars were returned; ${after} loaded. The history may start here.`);
      },
    },
    {
      id: 'chart.setEventImpact',
      description:
        'Minimum economic-event impact shown on the time axis — the "Medium+" filter in the toolbar.',
      params: [
        {
          name: 'impact',
          type: 'enum',
          required: true,
          values: ['High', 'Medium', 'Low'],
          description: 'Lowest impact to show.',
        },
      ],
      run: (a) => {
        const v = str(a, 'impact') as 'High' | 'Medium' | 'Low';
        host.setEventImpact(v);
        return ok(`Showing ${v}+ impact events.`);
      },
    },
    {
      id: 'chart.setSidePane',
      description:
        'Open the Details pane (symbol facts), the News pane (headlines and pair bias), the economic Calendar pane (upcoming releases) or the Data window (every value — bar, studies, scripts — at the crosshair), or close whichever is open.',
      params: [
        {
          name: 'pane',
          type: 'enum',
          required: true,
          values: ['none', 'details', 'news', 'calendar', 'datawindow'],
          description: 'Which pane.',
        },
      ],
      run: (a) => {
        const v = str(a, 'pane') as 'none' | 'details' | 'news' | 'calendar' | 'datawindow';
        host.setSidePane(v);
        return ok(v === 'none' ? 'Side pane closed.' : `${v} pane open.`);
      },
    },
    {
      id: 'chart.setPanel',
      description:
        'Show or hide the watchlist and the drawings list — the toggles to the right of the split-layout buttons.',
      params: [
        {
          name: 'panel',
          type: 'enum',
          required: true,
          values: ['watchlist', 'objects'],
          description: 'Which panel.',
        },
        { name: 'visible', type: 'boolean', required: true, description: 'true to show.' },
      ],
      run: (a) => {
        const want = bool(a, 'visible');
        if (str(a, 'panel') === 'watchlist') host.watchlistOpen.set(want);
        else host.objectTreeOpen.set(want);
        return ok(`${str(a, 'panel')} ${want ? 'shown' : 'hidden'}.`);
      },
    },
    {
      id: 'chart.setFullscreen',
      description: 'Put the chart into fullscreen, or leave it.',
      params: [
        { name: 'on', type: 'boolean', required: true, description: 'true for fullscreen.' },
      ],
      run: async (a) => {
        const want = bool(a, 'on');
        if (host.isFullscreen() === want) return ok(`Already ${want ? 'fullscreen' : 'windowed'}.`);
        await host.toggleFullscreen();
        return ok(want ? 'Fullscreen.' : 'Left fullscreen.');
      },
    },
    {
      id: 'chart.setOverlay',
      description:
        'Turn an analysis overlay on or off: the volume profile (volume by price, with POC and value area), auto-detected support/resistance, or market structure (balance range, value area, estimated stop pools, climax / spring / upthrust bars).',
      params: [
        {
          name: 'overlay',
          type: 'enum',
          required: true,
          values: ['volumeProfile', 'supportResistance', 'structure'],
          description: 'Which overlay.',
        },
        { name: 'visible', type: 'boolean', required: true, description: 'true to show.' },
      ],
      run: (a) => {
        const want = bool(a, 'visible');
        const which = str(a, 'overlay');
        if (which === 'volumeProfile') host.showVolumeProfile.set(want);
        else if (which === 'structure') host.showStructure.set(want);
        else host.showSupportResistance.set(want);
        return ok(`${which} ${want ? 'on' : 'off'}.`);
      },
    },
    {
      id: 'chart.readLevels',
      description:
        'Read the auto-detected support/resistance levels and the volume profile POC / value area as numbers — so they can be quoted or drawn on without guessing from the picture.',
      run: () => {
        const levels = host.srLevels();
        const vp = host.volumeProfile();
        const structure = host.structureSummary();
        const parts: string[] = [];
        if (levels.length) parts.push(`${levels.length} level(s)`);
        if (vp) parts.push(`POC ${vp.poc}`);
        if (structure) parts.push(structure);
        return ok(parts.length ? parts.join(', ') : 'No levels detected on the loaded bars.', {
          levels,
          volumeProfile: vp,
          structure,
        });
      },
    },
    {
      id: 'chart.snapshot',
      description: 'Save a PNG of the chart as it currently looks.',
      run: () => {
        // Honest about a failure (CC-22): it used to report success with no image.
        const r = host.takeSnapshot();
        if (r && !r.ok) return fail(r.message);
        return ok(r?.message ?? 'Snapshot saved.');
      },
    },
  ];
}
