/**
 * Every word on the public landing page. Kept apart from the templates so copy can change without touching layout.
 *
 * Rule for this file: claim only what the platform does today. No prices the engine does not publish, no customer
 * names, no testimonials, no performance figures. Capabilities that ship disabled (CME, FIX venues, exchange-traded
 * venues) are not sold here as available. Each capability below is described in the console's own guides
 * (`public/docs-content/*.md`) — check there before adding one.
 */

export type IconName =
  | 'chart'
  | 'code'
  | 'spark'
  | 'fleet'
  | 'shield'
  | 'team'
  | 'lock'
  | 'key'
  | 'approve'
  | 'audit'
  | 'doc'
  | 'isolate'
  | 'user'
  | 'trophy'
  | 'bank'
  | 'fund'
  | 'stepup'
  | 'review'
  | 'bell'
  | 'replay'
  | 'layers'
  | 'ticket'
  | 'layout'
  | 'flow'
  | 'api';

/** The proof strip; `viz` picks the small drawing beside each number. */
export interface Stat {
  value: string;
  label: string;
  viz: 'gates' | 'beat' | 'latency' | 'model';
}

export const STATS: Stat[] = [
  { value: '7', label: 'independent risk gates checked before every order', viz: 'gates' },
  { value: '1 s', label: 'heartbeat between every terminal and the engine', viz: 'beat' },
  { value: '< 3 s', label: 'target from signal to order at the broker', viz: 'latency' },
  { value: '5', label: 'coordination protocols formally model-checked', viz: 'model' },
];

/** The hero ticker: shipped capabilities only, two rows that scroll opposite ways. */
export const TICKER: string[][] = [
  [
    'Order-book ladder',
    'Footprint charts',
    'Cumulative volume delta',
    'Volume profiles',
    'Multibook',
    'Bar replay',
    'Pine v6',
    'Backtests with real costs',
    'Walk-forward tests',
    'Paper trading',
    'Plain-language AI analysis',
    'Self-arming watches',
  ],
  [
    'Kill switches',
    'News blackouts',
    'Dead-man switch',
    'Exactly-once signals',
    'Ticket dry runs',
    'Four-eyes approvals',
    'SSO & SCIM',
    'Signed exports',
    'Signed webhooks',
    'Telegram alerts',
    'Broker reconciliation',
    'Any MetaTrader 5 broker',
  ],
];

/** The order-flow showcase: one tab per way of seeing the book. */
export interface Lens {
  id: 'heatmap' | 'footprint' | 'profile' | 'cvd' | 'ladder';
  label: string;
  title: string;
  body: string;
  chips: string[];
}

export const LENSES: Lens[] = [
  {
    id: 'heatmap',
    label: 'Heatmap',
    title: 'See where size has been resting',
    body: 'The order book drawn over time: bright bands are prices where size waited, so you can see support build and walls pull before the candle shows it.',
    chips: ['Live book', 'History replays on load'],
  },
  {
    id: 'footprint',
    label: 'Footprint',
    title: 'What traded inside each candle',
    body: 'Every price level of every bar split into selling and buying, with the busiest level boxed and lopsided levels coloured.',
    chips: ['Bid × ask per level', 'Imbalances'],
  },
  {
    id: 'profile',
    label: 'Volume profile',
    title: 'Where the session did its business',
    body: 'Activity stacked by price instead of time: the point of control and the value area, fixed to a session or anchored where you choose.',
    chips: ['POC', 'Value area'],
  },
  {
    id: 'cvd',
    label: 'CVD',
    title: 'Who was more aggressive',
    body: 'Cumulative volume delta in its own pane, running under the candles, so a rally on weakening buying stands out.',
    chips: ['Own pane', 'Divergences'],
  },
  {
    id: 'ladder',
    label: 'Ladder',
    title: 'Trade straight from the book',
    body: 'A fixed price grid around the market with your working orders and position on it. Click to place, drag to move, OCO pairs and one-click when you want them.',
    chips: ['One-click', 'OCO pairs', 'Paper or live'],
  },
];

export interface Feature {
  icon: IconName;
  title: string;
  body: string;
  /** Which illustration the tile carries. */
  art:
    | 'pine'
    | 'ai'
    | 'dryrun'
    | 'multibook'
    | 'fleet'
    | 'replay'
    | 'alerts'
    | 'risk'
    | 'team'
    | 'layout';
  /** Columns spanned in the four-column bento. */
  span?: 2;
  /** A wide tile whose row neighbours are tall: text above, illustration full width below. */
  stack?: boolean;
}

export const FEATURES: Feature[] = [
  {
    icon: 'code',
    title: 'Pine v6, tested honestly',
    body: 'Write, import and version scripts in a real editor. Backtests price in spread and commission, and a script that rewrites its own past is flagged “Repaints”.',
    art: 'pine',
    span: 2,
  },
  {
    icon: 'spark',
    title: 'An analyst that explains itself',
    body: 'AI market analysis in plain language — trade now, watch or stand aside — with its reasoning kept, even for the ideas it rejected.',
    art: 'ai',
    span: 2,
  },
  {
    icon: 'ticket',
    title: 'A dry run on every ticket',
    body: 'Size, risk, reward, spread and swap — and every check marked — before anything is sent.',
    art: 'dryrun',
  },
  {
    icon: 'layers',
    title: 'Multibook',
    body: 'Several brokers’ books in one ladder, coloured by source, with each source’s age, lag and spread beside it — so an outlier is obvious.',
    art: 'multibook',
    span: 2,
    stack: true,
  },
  {
    icon: 'fleet',
    title: 'Your MT5 fleet',
    body: 'Any MetaTrader 5 terminal becomes a governed execution venue, reconciled against the broker.',
    art: 'fleet',
  },
  {
    icon: 'replay',
    title: 'Bar replay',
    body: 'Hide the future and trade the past candle by candle — paper fills at the recorded spread.',
    art: 'replay',
  },
  {
    icon: 'bell',
    title: 'Alerts that reach you',
    body: 'On prices, drawings and scripts — checked on every tick, even with your browser closed.',
    art: 'alerts',
  },
  {
    icon: 'shield',
    title: 'Risk you can see — and stop',
    body: 'Daily-loss, exposure and drawdown limits per symbol, account and organisation, with kill switches one press away.',
    art: 'risk',
    span: 2,
    stack: true,
  },
  {
    icon: 'team',
    title: 'Built for the whole desk',
    body: 'Owners, traders, analysts and risk managers — each with exactly the access they need, or a role of your own.',
    art: 'team',
    span: 2,
  },
  {
    icon: 'layout',
    title: 'Layouts that follow you',
    body: 'Charts, studies, scripts and drawings saved to your account and opened as you left them, on any computer.',
    art: 'layout',
    span: 2,
  },
];

/** The strategy lifecycle: idea to live account, with the evidence each step adds. */
export interface Stage {
  tag: string;
  title: string;
  body: string;
}

export const LIFECYCLE: Stage[] = [
  {
    tag: 'Draft',
    title: 'Write or pick',
    body: 'Pine v6 in the editor, an imported open-source script, or a platform strategy.',
  },
  {
    tag: 'Evidence',
    title: 'Backtest with costs',
    body: 'Spread and commission priced in. Every trade listed, every input recorded.',
  },
  {
    tag: 'Out of sample',
    title: 'Walk forward',
    body: 'Optimise on one window, test on the next — and see whether the edge survives.',
  },
  {
    tag: 'Paper',
    title: 'Paper trade',
    body: 'Live prices, paper fills. Nothing reaches an account or a broker.',
  },
  {
    tag: 'Checked',
    title: 'Submit for approval',
    body: 'The engine checks it again before it may go live. A refusal says why.',
  },
  {
    tag: 'Live',
    title: 'Subscribe accounts',
    body: 'Each account opts in, and every order still passes the seven gates.',
  },
];

/** One trade's trace, as the correlation id sees it. Timings are illustrative. */
export interface Span {
  name: string;
  where: 'Engine' | 'Your MT5' | 'Your broker';
  detail: string;
  /** Start and duration in ms from the signal. */
  start: number;
  dur: number;
  /** Nesting under the span above. */
  child?: boolean;
}

export const TRACE: Span[] = [
  {
    name: 'Signal',
    where: 'Engine',
    detail: 'A strategy, a script, the analyst or your ticket',
    start: 0,
    dur: 60,
  },
  {
    name: 'Engine checks',
    where: 'Engine',
    detail: 'Risk profile, exposure and viability',
    start: 60,
    dur: 420,
  },
  {
    name: 'Risk profile',
    where: 'Engine',
    detail: 'Size from the account’s risk settings',
    start: 70,
    dur: 140,
    child: true,
  },
  {
    name: 'Exposure & viability',
    where: 'Engine',
    detail: 'Limits on the account as it is now',
    start: 220,
    dur: 250,
    child: true,
  },
  {
    name: 'Picked up once',
    where: 'Your MT5',
    detail: 'De-duplicated — a retry never doubles a position',
    start: 520,
    dur: 380,
  },
  {
    name: 'Seven gates',
    where: 'Your MT5',
    detail: 'The terminal re-checks every limit itself',
    start: 900,
    dur: 160,
  },
  {
    name: 'Order at your broker',
    where: 'Your broker',
    detail: 'Placed on your own account',
    start: 1060,
    dur: 640,
  },
  {
    name: 'Fill reported & reconciled',
    where: 'Engine',
    detail: 'Matched against the broker, traced end to end',
    start: 1700,
    dur: 520,
  },
];

export interface Gate {
  name: string;
  detail: string;
}

/** CSafetyGateGuard's gates, in the order the EA checks them. */
export const GATES: Gate[] = [
  { name: 'Terminal state', detail: 'Only a healthy, running terminal may open trades.' },
  { name: 'Kill switch', detail: 'Account, organisation or global — one press stops new entries.' },
  { name: 'Global safety stop', detail: 'Fleet-wide stop shared by every terminal.' },
  {
    name: 'Fleet circuit breaker',
    detail: 'Total positions, lots, daily loss and orders per minute.',
  },
  {
    name: 'Symbol circuit breaker',
    detail: 'Spread, lot size, position count and losing streaks.',
  },
  { name: 'Rate limiter', detail: 'Order slots claimed atomically across terminals.' },
  { name: 'News blackout', detail: 'Stands aside around scheduled high-impact releases.' },
];

/** The safety simulator: what a visitor can break, the gate that catches it, and the refusal it gives. */
export interface Fault {
  id: 'silent' | 'kill' | 'spread' | 'news';
  label: string;
  /** Index into GATES of the gate that refuses. */
  gate: number;
  refusal: string;
}

export const FAULTS: Fault[] = [
  {
    id: 'silent',
    label: 'Engine goes quiet',
    gate: 0,
    refusal: 'Safety stop: no word from the engine for five minutes. Open trades stay protected.',
  },
  {
    id: 'kill',
    label: 'Kill switch on',
    gate: 1,
    refusal: 'The organisation kill switch is on. No new entries until it is released.',
  },
  {
    id: 'spread',
    label: 'Spread blows out',
    gate: 4,
    refusal: 'EURUSD spread is wider than this symbol’s limit. Waiting for it to settle.',
  },
  {
    id: 'news',
    label: 'News due',
    gate: 6,
    refusal: 'High-impact release due. Standing aside until the blackout window ends.',
  },
];

export const SAFEGUARDS: { title: string; body: string }[] = [
  {
    title: 'Dead-man switch',
    body: 'If a terminal hears nothing from the engine for five minutes, it stops opening trades on its own.',
  },
  {
    title: 'Exactly once',
    body: 'Every signal is de-duplicated in a way that survives a restart — a retry never doubles a position.',
  },
  {
    title: 'Protection keeps running',
    body: 'Trailing stops keep working even while new entries are stopped.',
  },
  {
    title: 'One thread, end to end',
    body: 'A correlation id follows each trade from signal to broker deal to report, so every fill can be traced.',
  },
];

export interface Audience {
  id: string;
  icon: IconName;
  label: string;
  headline: string;
  body: string;
  points: string[];
}

export const AUDIENCES: Audience[] = [
  {
    id: 'traders',
    icon: 'user',
    label: 'Traders',
    headline: 'Systematic trading without the plumbing.',
    body: 'Subscribe to platform strategies or bring your own scripts. Lascodia handles execution, monitoring and the guardrails, so you can focus on the ideas.',
    points: [
      'Strategy subscriptions per account',
      'Pine editor, backtests and paper trading',
      'Alerts by e-mail, Telegram or signed webhook',
    ],
  },
  {
    id: 'prop',
    icon: 'trophy',
    label: 'Prop firms',
    headline: 'Run evaluation programmes on rails.',
    body: 'Define your programme rules once and let the platform enforce them on every account, with presets for FX, futures and crypto contract sizes.',
    points: [
      'Programme rules enforced at execution',
      'Per-account limits and kill switches',
      'Fleet health across every trader terminal',
    ],
  },
  {
    id: 'brokers',
    icon: 'bank',
    label: 'Brokers',
    headline: 'A dealing desk that shows its working.',
    body: 'See client risk, markouts and liquidity in one place. A/B suggestions are advisory only — the decision always stays with your desk.',
    points: [
      'Client risk table and markout curves',
      'Liquidity-provider statistics per symbol',
      'Alerts computed from your own trade feeds',
    ],
  },
  {
    id: 'funds',
    icon: 'fund',
    label: 'Funds',
    headline: 'Reporting your investors and auditors can verify.',
    body: 'Performance statements, best-execution analysis and compliance exports — each download signed so a copy can be checked later.',
    points: [
      'Statements per account or account group',
      'Four-eyes approval on sensitive changes',
      'Investor role that sees only performance',
    ],
  },
];

/** The developers section: what a script or a receiver can rely on. Mirrors the API overview guide. */
export const DEV_POINTS: { title: string; body: string }[] = [
  {
    title: 'Tokens that never outrank you',
    body: 'Personal access tokens carry only permissions you hold, for 7 to 365 days. Lose a permission and so does the token.',
  },
  {
    title: 'One envelope, every answer',
    body: 'data, status, message and a responseCode — so “waiting for approval” is never mistaken for “failed”.',
  },
  {
    title: 'Real-time hubs',
    body: 'Orders, positions, signals and alerts — and ticks and books per source — pushed as they happen.',
  },
  {
    title: 'Webhooks you can verify',
    body: 'Every delivery is timestamped and signed with HMAC-SHA256. Redirects and private addresses are never followed.',
  },
];

export interface Step {
  title: string;
  body: string;
  detail: string;
}

/** Mirrors the console's Get started checklist (`/onboarding`) and the getting-started guide. */
export const STEPS: Step[] = [
  {
    title: 'Create your organisation',
    body: 'Sign up with your work e-mail. We verify the address and you set a password and an authenticator app.',
    detail: 'You become its Owner',
  },
  {
    title: 'Invite your team',
    body: 'Give each person exactly the role they need — Trader, Analyst, RiskManager, Billing or your own.',
    detail: 'Second factor can be made compulsory',
  },
  {
    title: 'Connect a terminal',
    body: 'The guided wizard gives you a one-time token and a ready-made MT5 preset, then turns green on the first heartbeat.',
    detail: 'Tells you why if it does not connect',
  },
  {
    title: 'Open a live chart',
    body: 'Pick a symbol: prices, the order book and your positions appear live. Subscribe to strategies when you are ready.',
    detail: 'Demo accounts to start',
  },
];

export const SECURITY: { icon: IconName; title: string; body: string }[] = [
  {
    icon: 'lock',
    title: 'Second factor & single sign-on',
    body: 'Authenticator-app sign-in for everyone; OpenID Connect or SAML 2.0 and SCIM provisioning for larger teams.',
  },
  {
    icon: 'key',
    title: 'Permission by key, not by title',
    body: 'Every page and action is gated by a specific permission. Nobody can grant more than they hold.',
  },
  {
    icon: 'approve',
    title: 'Four-eyes approvals',
    body: 'Risk-loosening changes can require a second person — and a fresh second-factor check.',
  },
  {
    icon: 'stepup',
    title: 'Step-up when it matters',
    body: 'Sensitive actions ask for your second factor again, then offer to finish what you started.',
  },
  {
    icon: 'review',
    title: 'Quarterly access reviews',
    body: 'Snapshot who can do what, review it and sign it off. A signed-off quarter is frozen.',
  },
  {
    icon: 'isolate',
    title: 'Organisations kept apart',
    body: 'Each organisation sees only its own data. Another organisation’s records simply do not exist to you.',
  },
  {
    icon: 'doc',
    title: 'Credentials that never come back',
    body: 'Connection secrets are write-only: stored, used, and never shown again — only a fingerprint.',
  },
  {
    icon: 'audit',
    title: 'A complete audit trail',
    body: 'Who changed what, when, and from where — kept for every organisation.',
  },
];

/** "Everything in the box": the whole platform on one sheet, grouped the way the console is. */
export const CAPABILITIES: { icon: IconName; group: string; items: string[] }[] = [
  {
    icon: 'chart',
    group: 'Chart & order flow',
    items: [
      'Live prices from your own broker',
      'Indicators, profiles, patterns & fundamentals',
      'Drawing tools with magnet mode',
      'Order-book ladder, one-click & OCO',
      'Order-flow heatmap',
      'Footprint & cumulative volume delta',
      'Volume profiles',
      'Multibook source comparison',
      'Bar replay with 1-minute steps',
      'Price, drawing & script alerts',
    ],
  },
  {
    icon: 'code',
    group: 'Research',
    items: [
      'Pine v6 editor with autocomplete',
      'Import open-source scripts',
      'Version history & compare',
      'Strategy Tester report & trade list',
      'Backtests priced with costs',
      'Walk-forward & optimisation runs',
      '“Repaints” warnings',
      'Paper-trading stage',
      'Plain-language AI analysis',
      'Self-arming watches',
    ],
  },
  {
    icon: 'shield',
    group: 'Execution & risk',
    items: [
      'Any MetaTrader 5 broker',
      'Guided terminal connection',
      'Broker symbol names mapped',
      'Ticket dry run with every check',
      'Seven gates at the terminal',
      'Kill switches: account, organisation, global',
      'Typed-confirmation flatten',
      'Daily-loss, exposure & drawdown limits',
      'News blackouts & dead-man switch',
      'Exactly-once signals, reconciled fills',
    ],
  },
  {
    icon: 'key',
    group: 'Governance & business',
    items: [
      'Roles built from permission keys',
      'SSO (OIDC, SAML 2.0) & SCIM',
      'Four-eyes approval policies',
      'Audit log & access reviews',
      'Prop programmes',
      'Dealing desk: markouts & LP stats',
      'Fund statements & best execution',
      'Signed, verifiable exports',
      'Plan, usage & billing in the console',
      'Your branding; your own LLM key',
    ],
  },
];

/** Where "Talk to us" goes on the Team and Enterprise plans (empty: those plans offer the main button instead). */
export { SALES_EMAIL } from '@core/branding/contact';

export interface Plan {
  /** The engine plan this card stands for — a paid offer from `GET billing/plans/public` with this slug fills its price. */
  slug: string;
  name: string;
  price: string;
  priceNote: string;
  blurb: string;
  points: string[];
  /** `upgrade`: a real paid offer — the main button ("Start free"). */
  cta: 'primary' | 'contact' | 'upgrade';
  featured?: boolean;
}

/**
 * Plan limits are set per organisation by Lascodia; only the Trial shows a price here. Real prices come only from
 * the engine's public offers (`mergePlanOffers` in `landing.logic.ts`) — never typed into this file.
 */
export const PLANS: Plan[] = [
  {
    slug: 'trial',
    name: 'Trial',
    price: 'Free',
    priceNote: 'No card required',
    blurb: 'Everything you need to see Lascodia work on your own terminal.',
    points: [
      'MetaTrader 5 demo accounts',
      'Live chart, order book and order flow',
      'Platform strategies and Pine scripts',
      'Guided terminal connection',
    ],
    cta: 'primary',
  },
  {
    slug: 'team',
    name: 'Team',
    price: 'Tailored',
    priceNote: 'Limits sized to your desk',
    blurb: 'For desks running several accounts and people.',
    points: [
      'More accounts, terminals and members',
      'More concurrent research jobs',
      'Personal access tokens for scripts',
      'Usage and billing in the console',
    ],
    cta: 'contact',
    featured: true,
  },
  {
    slug: 'enterprise',
    name: 'Enterprise',
    price: 'Tailored',
    priceNote: 'For firms, brokers and funds',
    blurb: 'Governance, modules and data entitlements for regulated teams.',
    points: [
      'SSO and SCIM provisioning',
      'Prop, dealing-desk and fund modules',
      'Four-eyes approval policies',
      'Your branding across the console',
    ],
    cta: 'contact',
  },
];

export const FAQS: { q: string; a: string }[] = [
  {
    q: 'Which brokers does Lascodia work with?',
    a: 'Any broker that offers MetaTrader 5. The Lascodia EA runs on your own terminal and acts as the connection to the engine, and it maps your broker’s symbol names (for example “EURUSDm”) to standard ones for you.',
  },
  {
    q: 'Does Lascodia hold my money?',
    a: 'No. Your funds stay with your broker. Lascodia sends instructions to your terminal, which places the orders on your account.',
  },
  {
    q: 'Can I trade a real account?',
    a: 'New organisations start with MetaTrader 5 demo accounts, so you can see everything working before any real money is involved. Real accounts are enabled by Lascodia for an organisation.',
  },
  {
    q: 'What happens if my connection drops?',
    a: 'The terminal keeps protecting open positions — trailing stops keep running — and stops opening new ones. If the engine stays silent for five minutes it moves to a safety stop, and positions are reconciled with the broker when it reconnects.',
  },
  {
    q: 'Do I need to write code?',
    a: 'No. You can subscribe your accounts to platform strategies. Pine scripting is there when you want to build your own.',
  },
  {
    q: 'Can I bring my own Pine scripts?',
    a: 'Yes. Lascodia runs Pine version 6 on its own servers. Paste a script or import an open-source one, compile it to see any mistakes by line, and keep every saved version.',
  },
  {
    q: 'What does the AI analyst do — and not do?',
    a: 'It explains a market in plain language — trade now, watch or stand aside — and keeps its reasoning. Anything it proposes travels the same path as every other signal: through your limits and the seven gates.',
  },
  {
    q: 'Will a strategy make money?',
    a: 'Nobody can promise that, and we do not. What we can do is show you honest evidence: backtests priced with real costs, walk-forward tests, and a paper-trading stage before a strategy reaches an account.',
  },
  {
    q: 'Is there an API?',
    a: 'Yes. Scripts sign in with personal access tokens that can never do more than you can, call the same endpoints the console uses, and can receive alerts on a signed webhook.',
  },
  {
    q: 'Can I take my data with me?',
    a: 'Yes. An Owner can export the organisation’s data at any time, and close the organisation when it is no longer needed.',
  },
];
