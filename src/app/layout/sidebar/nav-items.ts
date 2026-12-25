import type { LucideIconData } from '@lucide/angular';

import { navIcon } from './nav-icons';

/**
 * The sidebar's navigation. Whether an item shows is decided by the route table
 * (`core/auth/route-access.ts`) — the same rule the route guard applies — so the sidebar never
 * offers a page the guard would refuse. An item whose route is not in the table never shows (the
 * spec checks there are none).
 */
export interface NavItem {
  label: string;
  route: string;
  /**
   * A Lucide line icon (`navIcon.<Name>`; run scripts/generate-nav-icons.mjs after adding one), drawn
   * in the item's text colour (grey, accent when active). One icon per item across the whole menu:
   * on the collapsed rail the icon is all there is to tell items apart.
   */
  icon: LucideIconData;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Trading',
    items: [
      { label: 'Orders', route: '/orders', icon: navIcon.ClipboardList },
      { label: 'Positions', route: '/positions', icon: navIcon.Wallet },
      { label: 'Position Deltas', route: '/positions/deltas', icon: navIcon.ArrowLeftRight },
      // Directly under Positions: it answers a question about the open book that the
      // positions list cannot, because nothing there knows the economic calendar.
      { label: 'Event Exposure', route: '/positions/event-exposure', icon: navIcon.CalendarClock },
      { label: 'Trade Signals', route: '/trade-signals', icon: navIcon.Zap },
      // Sibling entry, not a sub-item: 'what signals exist' and 'why did nothing
      // happen' are different jobs, and the second is the one reached for under
      // time pressure. It is also the only screen that shows generation-stage
      // rejections, which never reach the signals list at all.
      { label: 'Signal Internals', route: '/trade-signals/internals', icon: navIcon.Microscope },
      {
        label: 'Signal Sensitivity',
        route: '/signal-sensitivity',
        icon: navIcon.SlidersHorizontal,
      },
      { label: 'Signal Exits', route: '/trade-signals/feedback', icon: navIcon.LogOut },
      { label: 'Signal Rejections', route: '/rejections', icon: navIcon.Ban },
      // Every trade card an analysis wrote, with what became of it — the cards the chat,
      // Patient Trader and monitor reviews produce, one page each.
      { label: 'Recommendations', route: '/trade-recommendations', icon: navIcon.SquareStack },
      { label: 'Pending Recs', route: '/pending-signal-recs', icon: navIcon.CirclePause },
      { label: 'Market Data', route: '/market-data', icon: navIcon.ChartCandlestick },
      // A person's exchange subscriber declarations (multi-asset WS8 8.2).
      { label: 'Data declarations', route: '/market-data/declarations', icon: navIcon.ScrollText },
      {
        label: 'Instrument Candles',
        route: '/market-data/instrument-candles',
        icon: navIcon.Layers,
      },
      { label: 'Watchlist', route: '/watchlist', icon: navIcon.Eye },
      // The LLM Playbook indicator's reading on every pair of a watchlist (research tool, no proven edge).
      { label: 'Playbook Board', route: '/playbook-board', icon: navIcon.Compass },
    ],
  },
  {
    label: 'Configuration',
    items: [
      { label: 'Strategies', route: '/strategies', icon: navIcon.Target },
      { label: 'Import Pine', route: '/strategy-import', icon: navIcon.FileUp },
      { label: 'Strategy Settings', route: '/strategies/settings', icon: navIcon.Settings2 },
      { label: 'Pine Libraries', route: '/strategies/libraries', icon: navIcon.Library },
      { label: 'Accounts', route: '/trading-accounts', icon: navIcon.Landmark },
      // Multi-asset WS7 7.7 / 7.10: venue connections and exchange reference data.
      { label: 'Connections', route: '/connections', icon: navIcon.Plug },
      { label: 'Fee Schedules', route: '/reference/fee-schedules', icon: navIcon.Ticket },
      {
        label: 'Margin Requirements',
        route: '/reference/margin-requirements',
        icon: navIcon.Scale,
      },
      { label: 'Brokers', route: '/brokers', icon: navIcon.Handshake },
      { label: 'Portfolio Risk', route: '/risk', icon: navIcon.Gauge },
      { label: 'Risk Profiles', route: '/risk-profiles', icon: navIcon.ShieldCheck },
      { label: 'Spread-Reactive', route: '/spread-reactive', icon: navIcon.Activity },
      { label: 'Currency Pairs', route: '/currency-pairs', icon: navIcon.Coins },
      { label: 'Alerts', route: '/alerts', icon: navIcon.Bell },
    ],
  },
  {
    label: 'ML & Optimization',
    items: [
      { label: 'ML Models', route: '/ml-models', icon: navIcon.Brain },
      { label: 'Research Studio', route: '/research-studio', icon: navIcon.FlaskConical },
      { label: 'Model bindings', route: '/research-studio/bindings', icon: navIcon.Plug },
      // Console UX 2026-12-22: governance and usability were reachable only from the studies page.
      { label: 'Research governance', route: '/research-studio/governance', icon: navIcon.Scale },
      {
        label: 'Usability sessions',
        route: '/research-studio/usability',
        icon: navIcon.ClipboardCheck,
      },
      {
        label: 'Research Intelligence',
        route: '/research-studio/intelligence',
        icon: navIcon.BrainCircuit,
      },
      // Strategy discovery (engine plan §5.19): rule builder and campaigns, sd.read.
      { label: 'Strategy discovery', route: '/research-studio/discover', icon: navIcon.Dna },
      // Alpha Research Laboratory (engine plan §5.12): investigations, attributions, calibrations, lab.read.
      {
        label: 'Alpha Research Laboratory',
        route: '/research-studio/lab',
        icon: navIcon.Telescope,
      },
      { label: 'Training Queue', route: '/ml-models/training-queue', icon: navIcon.Hourglass },
      { label: 'CompositeML', route: '/composite-ml', icon: navIcon.Puzzle },
      { label: 'Drift Report', route: '/drift-report', icon: navIcon.ChartSpline },
      { label: 'Optimizations', route: '/optimizations', icon: navIcon.TestTubeDiagonal },
      { label: 'Backtesting', route: '/backtests', icon: navIcon.RotateCcwClock },
      { label: 'Walk-Forward', route: '/walk-forward', icon: navIcon.StepForward },
      { label: 'Portfolio Backtests', route: '/portfolio-backtests', icon: navIcon.Briefcase },
    ],
  },
  {
    label: 'LLM',
    items: [
      { label: 'Proposals', route: '/strategies/llm-proposals', icon: navIcon.Lightbulb },
      { label: 'Conversations', route: '/conversations', icon: navIcon.MessagesSquare },
      { label: 'Assistant', route: '/assistant', icon: navIcon.BotMessageSquare },
      { label: 'Monitors', route: '/analysis-monitors', icon: navIcon.Telescope },
      { label: 'Agent Operations', route: '/algo-engineer/operations', icon: navIcon.Wrench },
      {
        label: 'Change Scorecard',
        route: '/algo-engineer/scorecard',
        icon: navIcon.ClipboardCheck,
      },
      { label: 'Spot Analysis', route: '/spot-analysis', icon: navIcon.ScanSearch },
      { label: 'Spot Sweep', route: '/spot-sweep', icon: navIcon.Radar },
      { label: 'Patient Trader', route: '/patient-trader', icon: navIcon.Crosshair },
      { label: 'News Intel', route: '/news-intel', icon: navIcon.Newspaper },
      { label: 'Viability Gates', route: '/viability-gates', icon: navIcon.Funnel },
      { label: 'Analyser Comparison', route: '/analyser-comparison', icon: navIcon.GitCompare },
      { label: 'Look-ahead Audit', route: '/analyser-comparison/audit', icon: navIcon.SearchCheck },
      { label: 'Invocations', route: '/llm/invocations', icon: navIcon.Sparkles },
      { label: 'Rationales', route: '/llm/rationales', icon: navIcon.StickyNote },
      { label: 'Settings', route: '/llm/settings', icon: navIcon.KeyRound },
    ],
  },
  {
    label: 'Analysis',
    items: [
      { label: 'LLM Backtest', route: '/llm-backtest', icon: navIcon.Repeat2 },
      { label: 'Prompt templates', route: '/prompt-templates', icon: navIcon.FileText },
      { label: 'Performance', route: '/performance', icon: navIcon.TrendingUp },
      { label: 'Execution Quality', route: '/execution-quality', icon: navIcon.Timer },
      { label: 'Dealing Desk', route: '/dealing', icon: navIcon.Briefcase },
      { label: 'Sentiment', route: '/sentiment', icon: navIcon.Thermometer },
      { label: 'Ensemble', route: '/strategy-ensemble', icon: navIcon.Scale },
      { label: 'Portfolio', route: '/strategy-portfolio', icon: navIcon.ChartPie },
      {
        label: 'Portfolio Intelligence',
        route: '/portfolio-intelligence',
        icon: navIcon.BrainCircuit,
      },
      {
        label: 'Discovery queues',
        route: '/strategy-intelligence/discovery',
        icon: navIcon.Binoculars,
      },
      {
        label: 'Feature catalogue',
        route: '/strategy-intelligence/features',
        icon: navIcon.Library,
      },
      {
        label: 'Market intelligence',
        route: '/strategy-intelligence/market',
        icon: navIcon.Radar,
      },
      {
        label: 'Execution intelligence',
        route: '/strategy-intelligence/execution',
        icon: navIcon.Gauge,
      },
      {
        label: 'Strategy dossier',
        route: '/strategy-intelligence/dossier',
        icon: navIcon.FolderOpen,
      },
      {
        label: 'Strategy investigations',
        route: '/strategy-intelligence/investigations',
        icon: navIcon.SearchCheck,
      },
      { label: 'Compare', route: '/strategies/compare', icon: navIcon.Columns2 },
      { label: 'Generation', route: '/strategy-generation', icon: navIcon.Dna },
      { label: 'Pine Screener', route: '/pine-screener', icon: navIcon.ListFilter },
    ],
  },
  {
    label: 'System',
    items: [
      { label: 'Engine Overview', route: '/engine-overview', icon: navIcon.Gauge },
      { label: 'Fleet Health', route: '/fleet-health', icon: navIcon.HeartPulse },
      { label: 'Health', route: '/system-health', icon: navIcon.Stethoscope },
      { label: 'Logs', route: '/system-logs', icon: navIcon.ScrollText },
      { label: 'Worker Health', route: '/worker-health', icon: navIcon.Cpu },
      { label: 'EA Instances', route: '/ea-instances', icon: navIcon.Satellite },
      { label: 'Terminals', route: '/terminals', icon: navIcon.Monitor },
      { label: 'Platform Ops', route: '/operations/platform', icon: navIcon.Activity },
      { label: 'Config', route: '/engine-config', icon: navIcon.FileCog },
      { label: 'Audit Trail', route: '/audit-trail', icon: navIcon.Footprints },
      { label: 'Drawdown', route: '/drawdown-recovery', icon: navIcon.TrendingDown },
      { label: 'Martingale', route: '/martingale', icon: navIcon.ChartBarIncreasing },
      // Separate entry rather than a sub-item: configuring the ladder and investigating
      // what it did are different jobs, and the investigation is the one an operator
      // reaches for under time pressure. Burying it one click inside the config screen
      // made it findable only by someone who already knew it existed.
      { label: 'Martingale Internals', route: '/martingale/internals', icon: navIcon.ScanEye },
      { label: 'Paper Trading', route: '/paper-trading', icon: navIcon.FlaskConical },
      {
        label: 'CME Microstructure',
        route: '/cme-microstructure',
        icon: navIcon.ChartColumnStacked,
      },
      { label: 'Economic Events', route: '/economic-events', icon: navIcon.Calendar },
    ],
  },
  {
    label: 'Ops',
    items: [
      { label: 'Alert Triage', route: '/alert-triage', icon: navIcon.Siren },
      { label: 'Automation Monitor', route: '/automation-monitor', icon: navIcon.Bot },
      { label: 'Kill Switches', route: '/kill-switches', icon: navIcon.Power },
      { label: 'Dead Letters', route: '/dead-letter', icon: navIcon.MailX },
      { label: 'Tuning', route: '/calibration', icon: navIcon.SlidersVertical },
      { label: 'Operator Roles', route: '/operator-roles', icon: navIcon.LockKeyhole },
    ],
  },
  {
    // Organisation administration (U3.4): self-service identity and access for the active organisation.
    label: 'Organisation',
    items: [
      { label: 'Members', route: '/iam/members', icon: navIcon.Users },
      { label: 'Invitations', route: '/iam/invitations', icon: navIcon.MailPlus },
      { label: 'Roles', route: '/iam/roles', icon: navIcon.UserCog },
      { label: 'Access grants', route: '/iam/grants', icon: navIcon.KeySquare },
      { label: 'Teams', route: '/iam/teams', icon: navIcon.Group },
      { label: 'Account groups', route: '/iam/account-groups', icon: navIcon.Folders },
      { label: 'Security policy', route: '/iam/security', icon: navIcon.Shield },
      { label: 'Single sign-on', route: '/iam/sso', icon: navIcon.FingerprintPattern },
      { label: 'Approvals', route: '/iam/approvals', icon: navIcon.CircleCheckBig },
      { label: 'Access review', route: '/iam/access-review', icon: navIcon.UserSearch },
      { label: 'Plan & usage', route: '/iam/plan', icon: navIcon.Package },
      // The organisation console (multi-tenancy Phase 7, c7-tenant).
      { label: 'Connect a terminal', route: '/organisation/terminals', icon: navIcon.Plug },
      { label: 'Settings', route: '/organisation/settings', icon: navIcon.Settings },
      { label: 'Risk & kill switches', route: '/organisation/risk', icon: navIcon.ShieldAlert },
      { label: 'Strategy subscriptions', route: '/organisation/strategies', icon: navIcon.Rss },
      { label: 'Alert channels', route: '/organisation/alerts', icon: navIcon.BellRing },
      { label: 'LLM usage & key', route: '/organisation/llm', icon: navIcon.BrainCircuit },
      { label: 'Usage & billing', route: '/organisation/billing', icon: navIcon.Coins },
      // An organisation's life cycle (multi-tenancy Phase 7, c7-lifecycle).
      { label: 'Get started', route: '/onboarding', icon: navIcon.Rocket },
      { label: 'Branding', route: '/organisation/branding', icon: navIcon.Palette },
      { label: 'Export your data', route: '/organisation/data-export', icon: navIcon.Download },
      { label: 'Close the organisation', route: '/organisation/close', icon: navIcon.DoorClosed },
      // Four-eyes policies (enterprise program, fund-module).
      {
        label: 'Approval policies',
        route: '/organisation/approval-policies',
        icon: navIcon.UsersRound,
      },
    ],
  },
  {
    // The fund module (enterprise program): reporting and evidence for funds and their investors.
    label: 'Fund',
    items: [
      {
        label: 'Performance statements',
        route: '/fund/performance',
        icon: navIcon.ChartNoAxesCombined,
      },
      { label: 'Best execution', route: '/fund/best-execution', icon: navIcon.BadgeCheck },
      { label: 'Compliance exports', route: '/fund/compliance', icon: navIcon.FileArchive },
      { label: 'Regulatory reports', route: '/fund/regulatory', icon: navIcon.FileArchive },
    ],
  },
  {
    // Execution algorithms + block allocation (gaps program, execution).
    label: 'Execution',
    items: [
      { label: 'Algorithmic orders', route: '/execution/algo-orders', icon: navIcon.Timer },
      { label: 'Allocation groups', route: '/execution/allocation-groups', icon: navIcon.Group },
      { label: 'Execution settings', route: '/execution/settings', icon: navIcon.Settings },
    ],
  },
  {
    // Trade surveillance (gaps program): market-abuse pattern alerts for review — observe only.
    label: 'Surveillance',
    items: [
      { label: 'Surveillance alerts', route: '/surveillance', icon: navIcon.ScanEye },
      { label: 'Surveillance settings', route: '/surveillance/settings', icon: navIcon.Settings },
    ],
  },
  {
    // Prop-firm module (enterprise program, prop-module): a plan add-on.
    label: 'Prop firm',
    items: [
      { label: 'Firm console', route: '/prop/console', icon: navIcon.Siren },
      { label: 'Programs', route: '/prop/programs', icon: navIcon.Target },
      { label: 'Traders', route: '/prop/traders', icon: navIcon.Users },
      { label: 'Enrolments', route: '/prop/enrollments', icon: navIcon.ClipboardList },
      { label: 'Payouts', route: '/prop/payouts', icon: navIcon.Wallet },
      { label: 'My challenge', route: '/prop/me', icon: navIcon.TrendingUp },
    ],
  },
  {
    // Platform console (U3.6): platform staff only.
    label: 'Platform',
    items: [
      { label: 'Organisations', route: '/platform/organisations', icon: navIcon.BuildingComplex },
      { label: 'Plans', route: '/platform/plans', icon: navIcon.Layers },
      { label: 'Fleet health', route: '/platform/fleet', icon: navIcon.Globe },
      { label: 'Billing', route: '/platform/billing', icon: navIcon.ClipboardList },
      // Market-data entitlements (C6): staff pages that live under /market-data.
      { label: 'Data entitlements', route: '/market-data/entitlements', icon: navIcon.KeyRound },
      { label: 'Data usage', route: '/market-data/usage', icon: navIcon.ChartColumnStacked },
      { label: 'Data sources', route: '/market-data/sources', icon: navIcon.RadioTower },
      // Live-price fallback + stream reconciliation (2026-12-14).
      { label: 'Data integrity', route: '/market-data/integrity', icon: navIcon.ShieldCheck },
      // Research Studio W10: admission kill switch, capability and notebook switches.
      { label: 'Studio operations', route: '/research-studio/ops', icon: navIcon.Power },
      // Verified broker holes validation treats as known closures (2026-12-14).
      {
        label: 'Accepted data gaps',
        route: '/market-data/accepted-gaps',
        icon: navIcon.SearchCheck,
      },
      // Subscriber declarations review (multi-asset WS8 8.2).
      {
        label: 'Data declarations',
        route: '/market-data/declarations-review',
        icon: navIcon.ClipboardCheck,
      },
      { label: 'Sign-ups', route: '/platform/signups', icon: navIcon.UserPlus },
      { label: 'Closed organisations', route: '/platform/closures', icon: navIcon.Archive },
      { label: 'Elevated access', route: '/platform/elevations', icon: navIcon.ChevronsUp },
      { label: 'Impersonation', route: '/platform/impersonation', icon: navIcon.VenetianMask },
      // security-controls: the evidence bundle for the operator's auditor.
      {
        label: 'Security evidence',
        route: '/platform/security-evidence',
        icon: navIcon.FileArchive,
      },
    ],
  },
  {
    label: 'Administration',
    items: [
      { label: 'Users', route: '/admin/users', icon: navIcon.User },
      { label: 'Roles & Permissions', route: '/admin/roles', icon: navIcon.ListChecks },
      { label: 'Audit Log', route: '/admin/audit', icon: navIcon.FileClock },
      { label: 'My Account', route: '/account/profile', icon: navIcon.CircleUser },
      { label: 'Sessions & devices', route: '/account/sessions', icon: navIcon.Laptop },
      { label: 'Access tokens', route: '/account/tokens', icon: navIcon.Ticket },
      // The documentation portal (enterprise onboarding).
      { label: 'Help & guides', route: '/docs', icon: navIcon.BookOpen },
      // Release notes (security-controls).
      { label: 'Release notes', route: '/releases', icon: navIcon.ListChecks },
    ],
  },
];
