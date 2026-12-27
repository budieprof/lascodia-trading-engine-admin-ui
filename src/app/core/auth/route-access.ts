import { Permission as P, type PermissionKey } from './permissions.generated';

/**
 * What a console page needs, in one place: the route guards AND the sidebar read this table, so a
 * page the guard would refuse is never offered in the navigation (and vice versa).
 */
export interface RouteRule {
  /** Hold at least ONE of these keys. Empty = any signed-in person. */
  readonly anyOf: readonly PermissionKey[];
  /** Hold EVERY one of these keys as well (a page whose actions need several rights at once). */
  readonly allOf?: readonly PermissionKey[];
  /** Only with `bffAuth` on: the page's API presupposes organisations / console sessions (W3). */
  readonly bffOnly?: boolean;
  /** Only for platform staff (`/bff/session` → `isPlatformStaff`). */
  readonly staffOnly?: boolean;
  /**
   * The page's own rule REPLACES its parents' instead of adding to them: the engine area under that prefix needs only
   * this key (e.g. Research Intelligence lives under `/research-studio/` but needs `intel.read`, not `studio.read`).
   * Its children add to it as usual. The parent route must then use {@link canAccessUrl}, not a fixed-path guard.
   */
  readonly standalone?: boolean;
}

const rule = (...anyOf: PermissionKey[]): RouteRule => ({ anyOf });
const bff = (...anyOf: PermissionKey[]): RouteRule => ({ anyOf, bffOnly: true });
const standalone = (...anyOf: PermissionKey[]): RouteRule => ({ anyOf, standalone: true });

/**
 * Keyed by URL path without the leading slash. A nested path ADDS to its parents: `/positions/deltas`
 * needs what `positions` needs AND what `positions/deltas` needs — exactly what the router's nested
 * guards enforce. A `standalone` rule starts afresh: its parents' rules do not apply below it.
 *
 * Each key is the permission of the engine endpoint the page reads first (evidence:
 * `p0-authz-endpoint-map.csv`). Where the sidebar used to require a role ladder policy, that policy's
 * access-tier key is kept (Operator → `access.operator`, Analyst → `access.analyst`), so nobody gains
 * or loses a page in the move from roles to permissions.
 *
 * Catalog v2 (multi-tenancy W3, engine `EndpointPermissionMoveTests.Moves`) moved some of those reads
 * off the tiers onto specific keys; their pages follow the key the read now needs (marked "A4.1"
 * below). The House ladder roles hold every moved key their tier implied, so they see the same
 * pages; the move lets an organisation role built from specific keys (e.g. RiskManager:
 * `engine.killswitch`, `risk.manage`, `decisions.read`) reach the pages for them. Writes that moved
 * are gated where the page offers them (`*lscCan` / `hasPermission`), not here.
 */
export const ROUTE_ACCESS = {
  dashboard: rule(P.AccessViewer),
  orders: rule(P.OrdersRead),
  positions: rule(P.OrdersRead),
  'positions/deltas': rule(P.AccessOperator), // POST position/lifecycle/list
  'positions/event-exposure': rule(P.AccessOperator), // GET position/event-exposure
  strategies: rule(P.StrategiesRead),
  'strategy-import': rule(P.StrategiesImport),
  'strategies/settings': rule(P.AccessOperator), // GET strategy/promotion-settings
  'strategies/llm-proposals': rule(P.AccessOperator), // GET strategy/llm-proposals
  'strategies/libraries': rule(P.AccessViewer), // GET scripting/libraries
  'strategies/templates': rule(P.StrategiesRead),
  'strategies/rejections': rule(P.StrategiesRead),
  'strategies/compare': rule(P.StrategiesRead),
  'trade-signals': rule(P.SignalsRead),
  'trade-signals/internals': rule(P.AccessTrader), // GET trade-signal/internals
  'trade-signals/feedback': rule(P.SignalsRead),
  rejections: rule(P.AccessTrader), // GET signal-rejection
  'trade-recommendations': rule(P.AccessOperator),
  'pending-signal-recs': rule(P.AccessOperator),
  'trading-accounts': rule(P.AccountsRead),
  'trading-accounts/swap-policy': rule(P.AccountsRead), // POST trading-account/swap-policy/list (changes: accounts.manage)
  brokers: rule(P.AccountsRead),
  'risk-profiles': rule(P.RiskRead),
  'currency-pairs': rule(P.MarketdataRead),
  'market-data': rule(P.MarketdataRead),
  // Market-data entitlements and the exchange usage report (market-data program C6): platform staff.
  'market-data/entitlements': { anyOf: [P.PlatformDataManage], staffOnly: true }, // GET admin/md/entitlements
  'market-data/usage': { anyOf: [P.PlatformUsageRead], staffOnly: true }, // GET admin/md/usage
  'market-data/sources': { anyOf: [P.PlatformDataManage], staffOnly: true }, // GET admin/md/sources
  // Market-data integrity (2026-12-14): live-price fallback + stream reconciliation. Platform keys the engine honours only
  // for platform staff and in House (it strips them elsewhere), so the key alone gates — a House Operator holds it without
  // being "platform staff". Every change is platform.marketdata.integrity.manage, gated on the page.
  'market-data/integrity': rule(P.PlatformMarketdataIntegrityRead), // GET admin/md/live-price-fallback/state
  // Accepted data gaps (2026-12-14): one key for list, add and remove (GET/POST/DELETE admin/md/accepted-gaps).
  'market-data/accepted-gaps': rule(P.PlatformDataGapsManage),
  // Subscriber declarations (multi-asset WS8 8.2): a person's own (marketdata.read) and staff review.
  'market-data/declarations': rule(P.MarketdataRead), // GET md/declarations/me
  // Multi-asset WS7 7.10: the non-FX candle builder's state.
  'market-data/instrument-candles': rule(P.MarketdataRead), // GET instrument-candles/state
  // Multi-asset WS7 7.7: execution accounts + adapter health; drift report. Writes gated on the page
  // (accounts.manage / accounts.connect).
  connections: rule(P.AccountsRead), // GET execution/accounts, execution-console/health
  'connections/drift': rule(P.AccountsRead), // GET execution/reconciliation
  'connections/fx-routing': rule(P.AccountsRead), // GET execution/fx/routing (gaps/routing)
  // Multi-asset WS7 7.10: exchange reference data. A parent with either child's read; writes are platform.data.manage.
  reference: rule(P.MarketdataRead, P.RiskRead),
  'reference/fee-schedules': rule(P.MarketdataRead), // GET reference/fee-schedules
  'reference/margin-requirements': rule(P.RiskRead), // GET reference/margin-requirements
  'market-data/declarations-review': { anyOf: [P.PlatformDataManage], staffOnly: true }, // GET admin/md/declarations
  'chart-analysis': rule(P.MarketdataRead),
  watchlist: rule(P.MarketdataRead),
  'playbook-board': rule(P.AccessAnalyst), // POST scripting/screener (+ GET scripting/indicators/21)
  'spot-analysis': rule(P.AccessOperator),
  conversations: rule(P.AccessOperator),
  assistant: rule(P.AccessOperator), // GET assistant/metrics, assistant/lessons
  'analysis-monitors': rule(P.AccessOperator),
  'algo-engineer/operations': rule(P.AccessOperator),
  'algo-engineer/scorecard': rule(P.AccessOperator),
  'spot-sweep': rule(P.AccessOperator),
  'patient-trader': rule(P.AccessOperator),
  'news-intel': rule(P.AccessOperator),
  'spread-reactive': rule(P.AccessOperator),
  'viability-gates': rule(P.AccessOperator),
  'analyser-comparison': rule(P.AccessOperator),
  'analyser-comparison/audit': rule(P.AccessOperator),
  'signal-sensitivity': rule(P.SignalsRead),
  'llm-backtest': rule(P.LlmbacktestView),
  'prompt-templates': rule(P.PrompttemplateView),
  'ml-models': rule(P.MlRead),
  'research-studio': rule(P.StudioRead),
  // Research Studio W6/W8/W10 console (W11): bindings, research governance, operator switches, usability sessions.
  'research-studio/bindings': rule(P.StudioRead), // GET research-studio/bindings
  'research-studio/governance': rule(P.StudioRead), // GET research-studio/data-policy (changes: studio.manage)
  'research-studio/ops': rule(P.PlatformResearchManage), // GET research-studio/ops (platform key: staff / House)
  'research-studio/usability': rule(P.StudioRead), // GET usability/sessions/{id}/report (marks: studio.edit)
  // Research Intelligence (engine module RI): GET research-intelligence/* reads need intel.read; writes are gated in the
  // pages (intel.review / intel.mandate / intel.admin). Admin reads GET research-intelligence/admin/status (intel.admin).
  // Standalone (ri-pi-api-recheck §7): the engine needs intel.read only, so the Studio's studio.read is NOT also asked
  // for — a custom intel.read-only role reaches every RI view. The `research-studio` route guards by URL for this.
  'research-studio/intelligence': standalone(P.IntelRead),
  'research-studio/intelligence/admin': rule(P.IntelAdmin),
  // RI-8 evaluation sealing: GET research-intelligence/sealing/list (intel.admin). Descriptors, related work and the
  // benchmark read intel.read (the area's own rule).
  'research-studio/intelligence/sealing': rule(P.IntelAdmin),
  // Strategy discovery (engine plan §5.15/§5.19): every GET strategy-discovery/* read needs sd.read only, so the Studio's
  // studio.read is NOT also asked for (standalone, as RI). Writes are gated in the pages: sd.build (designs, isolated
  // evaluations, replay package), sd.campaign (commission, pause, resume, cancel, fork), sd.admin (switches).
  'research-studio/discover': standalone(P.SdRead), // GET strategy-discovery/settings + campaigns
  // Prepared request: sends a grant (intel.admin) or a campaign (sd.campaign) from a file, so it needs BOTH keys.
  'research-studio/discover/prepared-request': { anyOf: [], allOf: [P.IntelAdmin, P.SdCampaign] },
  'research-studio/campaigns': standalone(P.SdRead), // GET strategy-discovery/campaigns[/{id}]
  'research-studio/builder': standalone(P.SdRead), // GET strategy-discovery/designs/{id} + catalogue
  // Alpha Research Laboratory (engine plan §5.9, D-AL2): every GET alpha-lab/* read needs lab.read only (standalone, as
  // SD and RI). Writes are gated in the pages: lab.investigate (cancel an investigation), lab.admin (switches, pause).
  // Investigations, attributions, calibrations and synthetic sets are sub-pages of the one entry.
  'research-studio/lab': standalone(P.LabRead), // GET alpha-lab/settings + investigations
  'composite-ml': rule(P.MlRead),
  llm: rule(P.AccessOperator, P.StrategiesRead), // each child decides
  'llm/invocations': rule(P.AccessOperator),
  'llm/rationales': rule(P.StrategiesRead),
  'llm/settings': rule(P.AccessOperator),
  backtests: rule(P.AccessAnalyst),
  'walk-forward': rule(P.AccessAnalyst),
  'portfolio-backtests': rule(P.AccessAnalyst),
  // Portfolio Intelligence (engine module PI): GET portfolio-intelligence/* reads need portfolio.read; the optional
  // objective edit and queueing a comparison are gated in the pages (portfolio.manage). Admin reads GET
  // portfolio-intelligence/admin/status (portfolio.admin).
  'portfolio-intelligence': rule(P.PortfolioRead),
  'portfolio-intelligence/admin': rule(P.PortfolioAdmin),
  // PI-3 Author (engine PortfolioAuthorController, feat/ri 112c19860): GET policies / stress-runs/list / groups / capacity
  // read portfolio.read; a NEW policy can only be saved with portfolio.manage (POST policies), so the editor for one is
  // gated on it. Saving a revision, freezing, starting a stress run and reproducing are gated in the pages.
  'portfolio-intelligence/policies': rule(P.PortfolioRead),
  'portfolio-intelligence/policies/new': rule(P.PortfolioManage),
  'portfolio-intelligence/stress-runs': rule(P.PortfolioRead),
  // PI-4 Investigate (engine PortfolioCommissionController, feat/pi4 2be6cf64b): every GET is portfolio.read; commissioning
  // (portfolio.manage) and a benchmark run (portfolio.admin) are gated in the pages.
  'portfolio-intelligence/observations': rule(P.PortfolioRead),
  'portfolio-intelligence/commissions': rule(P.PortfolioRead),
  'portfolio-intelligence/proposals': rule(P.PortfolioRead),
  'portfolio-intelligence/benchmark': rule(P.PortfolioRead),
  // PI-5 Observe (decisions, scorecards, authority) and PI-6 Govern (applications, failure behaviours): portfolio.read;
  // halt / revoke (portfolio.manage) and revert / the tighten-only level (portfolio.admin) are gated in the pages.
  'portfolio-intelligence/decisions': rule(P.PortfolioRead),
  'portfolio-intelligence/scorecard': rule(P.PortfolioRead),
  'portfolio-intelligence/authority': rule(P.PortfolioRead),
  'portfolio-intelligence/applications': rule(P.PortfolioRead),
  'portfolio-intelligence/failure-behaviours': rule(P.PortfolioRead),
  // SMX SX-1 discovery queues (engine StrategyIntelligenceController, feat/sx1 83b3a22ae): every GET smx.read; regenerating
  // a monthly report smx.admin (gated in the page). The split is edited on the RI programmes page (intel.mandate).
  'strategy-intelligence/discovery': rule(P.SmxRead),
  // SMX SX-3 feature catalogue: GET strategy-intelligence/features/* (smx.read); declaring is smx.manage.
  'strategy-intelligence/features': rule(P.SmxRead),
  'strategy-intelligence/features/declare': rule(P.SmxManage),
  // SMX SX-5 execution intelligence: GET execution-intelligence/* (smx.read); analyse (smx.admin) is gated in the page.
  'strategy-intelligence/execution': rule(P.SmxRead),
  // SMX SX-2 market intelligence: GET market-intelligence/* (smx.read); queueing a comparison is smx.manage; adding an
  // Operator view on a record (smx.manage) is gated in the page.
  'strategy-intelligence/market': rule(P.SmxRead),
  'strategy-intelligence/market/comparisons/new': rule(P.SmxManage),
  // SMX SX-4 strategy dossier: GET strategy-intelligence/dossier/* (smx.read); proposing a rehabilitation is smx.manage.
  'strategy-intelligence/dossier': rule(P.SmxRead),
  'strategy-intelligence/dossier/rehabilitations/propose': rule(P.SmxManage),
  // SMX SX-6 cross-capability investigations: GET strategy-intelligence/investigations/* (smx.read); asking is smx.manage.
  'strategy-intelligence/investigations': rule(P.SmxRead),
  'strategy-intelligence/investigations/ask': rule(P.SmxManage),
  'pine-screener': rule(P.AccessAnalyst),
  'strategy-ensemble': rule(P.StrategiesRead),
  'strategy-portfolio': rule(P.AccessOperator),
  'strategy-generation': rule(P.AccessOperator),
  'engine-overview': rule(P.AccessOperator),
  'cme-microstructure': rule(P.AccessOperator),
  'fleet-health': rule(P.AccessOperator),
  alerts: rule(P.AccessViewer),
  'execution-quality': rule(P.AccessOperator),
  // Broker dealing desk (enterprise program wave 2): POST dealing/clients etc.; the plan feature gates the data.
  dealing: rule(P.DealingRead),
  'dealing/clients': rule(P.DealingRead),
  sentiment: rule(P.MarketdataRead),
  performance: rule(P.StrategiesRead),
  // Gaps program (risk vertical): GET risk/portfolio/overview; writes inside need risk.manage / config keys.
  risk: rule(P.RiskRead),
  'drawdown-recovery': rule(P.RiskManage), // A4.1: GET drawdown-recovery/latest, /by-account
  martingale: rule(P.AccessOperator),
  'drift-report': rule(P.MlRead),
  'operator-roles': rule(P.IamMembersRead), // A4.1: GET admin/operator-roles
  'paper-trading': rule(P.AccessOperator),
  'engine-config': rule(P.AccessOperator),
  'economic-events': rule(P.MarketdataRead),
  'audit-trail': rule(P.DecisionsRead), // A4.1: POST audit-trail/list
  'system-health': rule(P.AccessViewer),
  // h8-harden: GET system/logs is the whole process's log (every organisation's text) — platform staff / House only.
  'system-logs': rule(P.PlatformInfrastructureManage),
  'kill-switches': rule(P.EngineKillswitch), // A4.1: GET admin/kill-switch/global, /strategy/{id}
  // h8-harden: GET health/workers carries every worker's last error text — platform staff / House only.
  'worker-health': rule(P.PlatformInfrastructureManage),
  // Round 2: every EA instance READ route takes ea.read (Operator, RiskManager; access.operator implies it). Writes keep
  // access.operator (or a platform key) and are gated on the panels (`EaWriteAccess`).
  'ea-instances': rule(P.EaRead, P.AccessOperator), // GET ea-instance, admin/ea/*
  terminals: rule(P.AccessOperator),
  'dead-letter': rule(P.PlatformInfrastructureManage), // A4.1: POST dead-letter/list
  'alert-triage': rule(P.AccessViewer),
  calibration: rule(P.AccessOperator),
  optimizations: rule(P.AccessAnalyst),
  'automation-monitor': rule(P.AccessOperator),
  'auto-tune': rule(P.AccessOperator),
  'admin/users': rule(P.UsersManage),
  'admin/roles': rule(P.RolesManage),
  'admin/audit': rule(P.AuditRead),
  'pine-chart-lab': rule(P.AccessAnalyst),

  // ── Your account (personal: any signed-in person) ──
  account: rule(),
  'account/sessions': bff(),
  'account/tokens': bff(P.IamTokensCreate),

  // ── Organisation administration (U3.4, contract C3.5) ──
  iam: bff(
    P.IamMembersRead,
    P.IamInvitationsManage,
    P.IamGrantsManage,
    P.RolesManage,
    P.IamSecurityManage,
    P.IamSsoManage,
    P.IamApprovalsDecide,
    P.IamAccessReview,
    P.TenantUsageRead,
  ),
  'iam/members': bff(P.IamMembersRead),
  'iam/invitations': bff(P.IamMembersRead, P.IamInvitationsManage),
  'iam/roles': bff(P.IamMembersRead, P.RolesManage),
  'iam/grants': bff(P.IamMembersRead, P.IamGrantsManage),
  'iam/teams': bff(P.IamMembersRead, P.IamGrantsManage),
  'iam/account-groups': bff(P.IamMembersRead, P.IamGrantsManage),
  'iam/security': bff(P.IamSecurityManage),
  'iam/sso': bff(P.IamSsoManage),
  'iam/approvals': bff(P.IamApprovalsDecide),
  'iam/access-review': bff(P.IamAccessReview),
  'iam/plan': bff(P.TenantUsageRead), // GET tenant/usage (multi-tenancy Phase 7)

  // ── Organisation console (multi-tenancy Phase 7, c7-tenant) ──
  // What an organisation administers of its own. Their APIs act in the acting organisation with
  // either sign-in (legacy sessions act in House), so they are not BFF-only.
  organisation: rule(
    P.AccountsRead,
    P.EngineConfig,
    P.EngineKillswitch,
    P.PositionsFlatten,
    P.AccessOperator,
    P.AlertsManage,
    P.LlmUsageRead,
    P.LlmKeysManage,
    // c7-lifecycle pages under /organisation
    P.TenantBrandingRead,
    P.TenantDataExport,
    P.TenantClose,
    P.IamApprovalsDecide,
    P.ApprovalsPolicyManage,
    // Usage & billing (enterprise program billing-metering)
    P.TenantBillingRead,
  ),
  'organisation/terminals': rule(P.AccountsRead), // GET machine/enrollments, machine/credentials
  // The guided connection (enterprise onboarding): GET onboarding/terminal-setup + machine/enrollments/{id}/progress.
  'organisation/terminals/connect': rule(P.AccountsRead),
  'organisation/terminals/add-computer': rule(P.AccountsRead), // GET onboarding/supervisor/setup, machine/enrollments/{id}/progress
  'organisation/settings': rule(P.EngineConfig), // GET config/effective, config/overrides
  // GET admin/kill-switch/tenant + account/{id}; flatten and TenantRisk:* limits are sections by their keys.
  'organisation/risk': rule(P.EngineKillswitch, P.PositionsFlatten, P.EngineConfig),
  // GET strategy/subscriptions and strategy/{id}/account-bindings (the strategy lists need strategies.read).
  'organisation/strategies': rule(P.AccessOperator),
  'organisation/alerts': rule(P.AlertsManage), // GET alerts/channels
  'organisation/llm': rule(P.LlmUsageRead, P.LlmKeysManage), // GET llm/usage, llm/tenant-key
  // Usage & billing (enterprise program billing-metering): GET tenant/billing/usage, tenant/billing/invoices.
  'organisation/billing': rule(P.TenantBillingRead),
  // ── An organisation's life cycle (multi-tenancy Phase 7, c7-lifecycle) ──
  'organisation/branding': rule(P.TenantBrandingRead), // GET tenant/branding
  'organisation/data-export': rule(P.TenantDataExport), // GET tenant/exports
  'organisation/close': rule(P.TenantClose), // GET tenant/closure
  // Four-eyes policies (enterprise program, fund-module): GET iam/approval-policies; changes need approvals.policy.manage.
  'organisation/approval-policies': rule(P.IamApprovalsDecide, P.ApprovalsPolicyManage),

  // ── Fund module (enterprise program, fund-module; plan feature fundModule) ──
  fund: rule(
    P.FundReportsRead,
    P.FundBestexRead,
    P.ComplianceExport,
    P.ComplianceRegulatoryGenerate,
  ),
  'fund/performance': rule(P.FundReportsRead), // GET fund/scope, fund/performance
  'fund/best-execution': rule(P.FundBestexRead), // GET fund/best-execution
  'fund/compliance': rule(P.ComplianceExport), // GET fund/compliance-exports
  // Regulatory report files (gaps program, surveillance): GET fund/regulatory/reference-data — never submitted anywhere.
  'fund/regulatory': rule(P.ComplianceRegulatoryGenerate),
  // ── Trade surveillance (gaps program; observe only) ──
  surveillance: rule(P.SurveillanceView), // GET surveillance/alerts
  'surveillance/settings': rule(P.SurveillanceView), // GET surveillance/detectors (changes: platform.engine.manage via PUT config)
  // ── Execution algorithms + block allocation (gaps program, execution) ──
  execution: rule(P.OrdersRead, P.AccountsRead),
  'execution/algo-orders': rule(P.OrdersRead), // GET execution/algo-orders (cancel: orders.cancel)
  'execution/settings': rule(P.OrdersRead), // GET execution/algo/settings (changes: platform.engine.manage via PUT config)
  'execution/allocation-groups': rule(P.AccountsRead), // GET execution/allocation-groups, execution/blocks (changes: accounts.manage)
  onboarding: rule(P.TenantUsageRead), // GET tenant/onboarding
  // The documentation portal (enterprise onboarding): static guides + the API reference; no engine read.
  docs: rule(),

  // ── Prop-firm module (enterprise program, prop-module; a plan add-on — each page shows the upgrade
  //    notice itself when the organisation's plan lacks it) ──
  prop: rule(P.PropRead, P.PropSelf),
  'prop/console': rule(P.PropRead), // GET prop/breaches, prop/leaderboard
  'prop/programs': rule(P.PropRead), // GET prop/programs
  'prop/traders': rule(P.PropRead), // GET prop/traders
  'prop/enrollments': rule(P.PropRead), // GET prop/enrollments, prop/enrollments/{id}/dashboard
  'prop/payouts': rule(P.PropRead), // GET prop/payouts
  'prop/me': rule(P.PropSelf), // GET prop/me

  // ── Platform console (U3.6) ──
  // Organisations use the tenant API that is live today, so they work in both modes (legacy: House
  // administrators holding platform.tenants.manage). Elevation and impersonation live in the BFF session.
  platform: { anyOf: [], staffOnly: true },
  'platform/organisations': { anyOf: [P.PlatformTenantsManage], staffOnly: true },
  // Plans, quotas and fleet health (multi-tenancy Phase 7): their APIs work with either sign-in.
  'platform/plans': { anyOf: [P.PlatformPlansManage], staffOnly: true },
  'platform/fleet': { anyOf: [P.PlatformFleetRead], staffOnly: true },
  // Billing (enterprise program billing-metering): GET platform/billing/* reads; changes need platform.billing.manage.
  'platform/billing': { anyOf: [P.PlatformUsageRead, P.PlatformBillingManage], staffOnly: true },
  // Self-serve sign-ups and closed organisations (Phase 7, c7-lifecycle): their APIs work with either sign-in.
  'platform/signups': { anyOf: [P.PlatformTenantsManage], staffOnly: true },
  'platform/closures': {
    anyOf: [P.PlatformTenantsManage, P.PlatformTenantsPurge],
    staffOnly: true,
  },
  // GET + POST platform/elevations (approving one also needs platform.elevation.approve, per row).
  'platform/elevations': { anyOf: [P.PlatformElevationRequest], staffOnly: true, bffOnly: true },
  'platform/impersonation': { anyOf: [P.PlatformImpersonate], staffOnly: true, bffOnly: true },
  // Operations → Platform (gaps program, zero-downtime): GET ops/platform + host jobs need platform.infrastructure.manage
  // (deploys additionally platform.deploy, checked on the page).
  'operations/platform': { anyOf: [P.PlatformInfrastructureManage], staffOnly: true },
  // security-controls: GET platform/security/evidence-bundle (works with either sign-in).
  'platform/security-evidence': { anyOf: [P.PlatformSecurityEvidence], staffOnly: true },
  // security-controls: GET release-notes — every console user (Viewer and up, Billing).
  releases: rule(P.ReleasesRead),
} as const satisfies Record<string, RouteRule>;

export type AccessPath = keyof typeof ROUTE_ACCESS;

/** What the checks need to know about the person. */
export interface AccessSubject {
  hasPermission(key: string): boolean;
  readonly bff: boolean;
  readonly platformStaff: boolean;
}

/** One rule against one person. */
export function satisfies(r: RouteRule, who: AccessSubject): boolean {
  if (r.bffOnly && !who.bff) return false;
  if (r.staffOnly && !who.platformStaff) return false;
  if (r.allOf?.some((k) => !who.hasPermission(k))) return false;
  return r.anyOf.length === 0 || r.anyOf.some((k) => who.hasPermission(k));
}

/** A route table: {@link ROUTE_ACCESS}, or another one a spec compares it with. */
export type RouteTable = Readonly<Record<string, RouteRule>>;

/**
 * The rules that apply to a URL: one per table entry that is the path or a parent of it, outermost
 * first. Empty when no entry matches — an unknown page, which {@link canSee} refuses.
 */
export function rulesFor(url: string, table: RouteTable = ROUTE_ACCESS): RouteRule[] {
  const path = url.split(/[?#]/)[0].replace(/^\/+/, '').replace(/\/+$/, '');
  if (!path) return [];
  const segments = path.split('/');
  const out: RouteRule[] = [];
  for (let i = 1; i <= segments.length; i++) {
    const prefix = segments.slice(0, i).join('/');
    const r = table[prefix];
    if (!r) continue;
    if (r.standalone) out.length = 0;
    out.push(r);
  }
  return out;
}

/** Whether the person may open the page at `url` (fails closed for a page not in the table). */
export function canSee(url: string, who: AccessSubject, table: RouteTable = ROUTE_ACCESS): boolean {
  const rules = rulesFor(url, table);
  return rules.length > 0 && rules.every((r) => satisfies(r, who));
}

/** Where to send someone a page refused: the dashboard if they may see it, else their account. */
export function landingFor(who: AccessSubject): string {
  return canSee('/dashboard', who) ? '/dashboard' : '/account/profile';
}
