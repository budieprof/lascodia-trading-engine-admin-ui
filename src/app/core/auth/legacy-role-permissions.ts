import { HOUSE_TENANT_ID } from '../storage/app-storage';
import { Permission as P, type PermissionKey } from './permissions.generated';

/**
 * Permissions of a legacy ROLE-ONLY session — the trading-account web login (the Operator tab,
 * `POST /auth/login`), whose token carries role claims but which has no `/admin/auth/me` to ask.
 *
 * Mirrors the engine's `DefaultRoles` bundles for the six ladder roles (engine master,
 * `Application/Common/Security/DefaultRoles.cs`, catalog v2) so such a session sees the pages its
 * roles reach and nothing else. Admin-user sessions never use this: the engine reports their
 * permissions. A session with no roles gets nothing (no "roleless = full access" fallback).
 *
 * The engine bundles list every key their deprecated tier key implies (`PermissionCatalog.Implies`)
 * explicitly, so the union below is already what the engine's expansion produces.
 *
 * Retire with the trading-account web login (`Auth:LegacyWebAccountLogin:Enabled`, i3-engine I3.10);
 * with `bffAuth` on that login is not offered at all.
 */
const READS: readonly PermissionKey[] = [
  P.OrdersRead,
  P.SignalsRead,
  P.StrategiesRead,
  P.MlRead,
  P.MarketdataRead,
  P.RiskRead,
  P.AccountsRead,
  // Broker module (enterprise program wave 2): the dealing desk's reads (the plan feature still gates it).
  P.DealingRead,
  // Research Studio: reading the organisation's private studies and their results.
  P.StudioRead,
];

const VIEWER: readonly PermissionKey[] = [
  P.AccessViewer,
  ...READS,
  // Multi-tenancy Phase 7 (c7-lifecycle): every member's console shows the organisation's look.
  P.TenantBrandingRead,
  // Prop module: the person's (or account session's) own challenge dashboard.
  P.PropSelf,
  // security-controls: the platform's release notes.
  P.ReleasesRead,
];

const TRADER: readonly PermissionKey[] = [
  ...VIEWER,
  P.AccessTrader,
  P.OrdersCreate,
  P.OrdersModify,
  P.OrdersCancel,
  P.OrdersApprove,
  P.SignalsApprove,
  P.SignalsReject,
  P.StrategiesLifecycle,
  P.PositionsManage,
];

const ANALYST: readonly PermissionKey[] = [
  ...VIEWER,
  P.AccessAnalyst,
  P.MlTrain,
  P.MlEvaluate,
  P.LlmbacktestView,
  P.LlmbacktestLaunch,
  P.PrompttemplateView,
  P.PrompttemplateEdit,
  P.PlatformResearchRun,
  // Research Studio: author studies and run private research (bounded by each study's trial budget).
  P.StudioEdit,
  P.StudioRun,
  P.StudioEvaluate,
  P.StudioExport,
  P.StudioNotebook,
  // Research Studio governance (W8/W9): share your own studies read-only, propose experiments, import models.
  P.StudioShare,
  P.StudioPropose,
  P.StudioImport,
  // Research Intelligence (plan §17.2): analysts read the organisation's research memory, freshness and agent activity.
  P.IntelRead,
  // Portfolio Intelligence (plan §17.2): analysts read objectives, timelines, statistics and reconciliations.
  P.PortfolioRead,
  // SMX (plan §6): analysts read the discovery queues, outcomes and monthly reports.
  P.SmxRead,
  // Strategy discovery (engine plan §5.15): analysts read designs, campaigns, families and reports.
  P.SdRead,
  // Alpha Research Laboratory (engine plan D-AL2): analysts read investigations, trials, attributions and calibrations.
  P.LabRead,
];

const OPERATOR: readonly PermissionKey[] = [
  ...TRADER,
  ...ANALYST,
  P.AccessOperator,
  P.StrategiesImport,
  P.ResearchSessionsRead,
  P.OrdersCancelBatch,
  P.MlRollback,
  P.EngineConfig,
  P.EngineKillswitch,
  P.EnginePaper,
  // Gaps round 2 (engine de9288c8e): the read-only EA instance views (the controls keep their own keys).
  P.EaRead,
  // Broker module: the organisation's own trade-feed registrations.
  P.DealingManage,
  P.RiskManage,
  P.AccountsManage,
  P.StrategiesEdit,
  P.LlmbacktestCancel,
  P.PrompttemplatePromote,
  P.PositionsFlatten,
  P.EngineKillswitchRelease,
  P.RiskLoosen,
  P.AccountsConnect,
  P.DecisionsRead,
  P.DecisionsWrite,
  P.PlatformEngineManage,
  P.PlatformResearchManage,
  P.PlatformDataManage,
  P.PlatformInfrastructureManage,
  // 2026-12-14: accepting verified broker data holes (narrow; held wherever platform.data.manage is).
  P.PlatformDataGapsManage,
  // 2026-12-14: market-data integrity — the live-price fallback and the stream reconciliation.
  P.PlatformMarketdataIntegrityRead,
  P.PlatformMarketdataIntegrityManage,
  // Multi-tenancy Phase 7: the organisation's plan and usage.
  P.TenantUsageRead,
  // Billing (enterprise program billing-metering): metered usage, estimate and invoices.
  P.TenantBillingRead,
  // Prop module: run the organisation's programs.
  P.PropRead,
  P.PropManage,
  // Research Studio releases (S7) and W6 model bindings.
  P.StudioRelease,
  P.StudioBind,
];

const ADMIN: readonly PermissionKey[] = [
  ...OPERATOR,
  P.AccessAdmin,
  P.UsersManage,
  P.RolesManage,
  P.AuditRead,
  P.PlatformEngineSecrets,
  P.PlatformTenantsManage,
  P.TenantMembersManage,
  P.IamMembersRead,
  P.IamInvitationsManage,
  P.IamGrantsManage,
  P.IamSecurityManage,
  P.IamSsoManage,
  P.IamSessionsManage,
  P.IamTokensCreate,
  P.IamApprovalsDecide,
  P.IamAccessReview,
  P.PlatformElevationRequest,
  P.PlatformElevationApprove,
  P.PlatformImpersonate,
  // Plans, usage, fleet health (Phase 7; platform keys — House only, as above).
  P.PlatformPlansManage,
  P.PlatformUsageRead,
  P.PlatformFleetRead,
  // Billing (enterprise program billing-metering): price books and invoices (platform key — House only).
  P.PlatformBillingManage,
  // An organisation's life cycle (Phase 7, c7-lifecycle): its console look; deleting closed organisations is a
  // platform key (House only, as above).
  P.TenantBrandingManage,
  P.PlatformTenantsPurge,
  // Prop module: approve payout statements.
  P.PropPayoutsApprove,
  // Research Studio governance (W8): research manager — data-use consent, dataset rights, quarantine review.
  P.StudioManage,
  // Research Intelligence (plan §17.2: Owner/Admin get every intel.* key): optional review, the standing policy and
  // mandates, the kill switches and tool catalogue, and trial registration.
  P.IntelRead,
  P.IntelReview,
  P.IntelMandate,
  P.IntelAdmin,
  P.IntelRegister,
  // Portfolio Intelligence (plan §17.2: Owner/Admin get every portfolio.* key): optional objective edits and
  // comparisons (portfolio.manage), capture / stream status and later the kill switches (portfolio.admin).
  P.PortfolioRead,
  P.PortfolioManage,
  P.PortfolioAdmin,
  // SMX (plan §6: Owner/Admin get every smx.* key; engine feat/sx1 83b3a22ae DefaultRoles).
  P.SmxRead,
  P.SmxManage,
  P.SmxAdmin,
  // Strategy discovery (engine plan §5.15: Owner/Admin get every sd.* key). No sd.* key grants a mandate, a budget,
  // data rights or a protocol step.
  P.SdRead,
  P.SdBuild,
  P.SdCampaign,
  P.SdAdmin,
  // Alpha Research Laboratory (engine plan D-AL2: Owner/Admin get every lab.* key). No lab.* key grants a mandate, a
  // budget, data rights or a protocol step.
  P.LabRead,
  P.LabInvestigate,
  P.LabAdmin,
];

const EA: readonly PermissionKey[] = [
  P.AccessViewer,
  P.AccessEaingest,
  P.OrdersIngest,
  P.MarketdataIngest,
  P.OrdersRead,
  P.MarketdataRead,
];

const BUNDLES: Readonly<Record<string, readonly PermissionKey[]>> = {
  Viewer: VIEWER,
  Trader: TRADER,
  Analyst: ANALYST,
  Operator: OPERATOR,
  Admin: ADMIN,
  EA: EA,
};

/**
 * Union of the bundles of the given role names; unknown role names contribute nothing.
 *
 * `tenantId` is the organisation the token belongs to (its `tid` claim). Like the engine's access
 * evaluator, platform keys (`platform.*`) from role claims count only in House: another
 * organisation's account session holds its ladder role's organisation keys and no platform keys.
 * A token without `tid` predates organisations and belongs to House.
 */
export function permissionsForLegacyRoles(
  roles: readonly string[],
  tenantId: number | null = null,
): PermissionKey[] {
  const platformKeysCount = tenantId === null || tenantId === HOUSE_TENANT_ID;
  const out = new Set<PermissionKey>();
  for (const r of roles) {
    for (const k of BUNDLES[r] ?? []) {
      if (platformKeysCount || !k.startsWith('platform.')) out.add(k);
    }
  }
  return [...out].sort();
}

/** The ladder roles a person is usually given, in ascending order (EA is a machine role, never named to a person). */
const LADDER = ['Viewer', 'Trader', 'Analyst', 'Operator', 'Admin'] as const;

/**
 * The engine's built-in ladder roles whose default bundle holds `key` (lowest first) — for "who normally holds this"
 * on the no-access page. Organisation roles built from specific keys are not known here; the page says so.
 */
export function defaultRolesHolding(key: string): string[] {
  return LADDER.filter((r) => (BUNDLES[r] ?? []).some((k) => k === key));
}
