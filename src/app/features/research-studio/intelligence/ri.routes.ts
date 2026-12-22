import type { Routes } from '@angular/router';

import { canAccessPath } from '@core/auth/can-access.guard';

/**
 * Research Intelligence (engine module RI) inside Research Studio: `/research-studio/intelligence/*`. The area needs
 * `intel.read` only — the engine's key (route table `research-studio/intelligence` is `standalone`: the Studio's
 * `studio.read` is NOT also required, ri-pi-api-recheck §7); Sealing and Admin need `intel.admin`. Writes inside each page are gated on their own keys (`intel.review`, `intel.mandate`, `intel.admin`).
 * Static paths come before `:id` ones.
 */
export const RI_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/ri-shell/ri-shell.component').then((m) => m.RiShellComponent),
    children: [
      {
        path: '',
        data: { breadcrumb: 'Briefing' },
        loadComponent: () =>
          import('./pages/ri-briefing/ri-briefing.component').then(
            (m) => m.RiBriefingPageComponent,
          ),
      },
      {
        path: 'programmes',
        data: { breadcrumb: 'Programmes & mandates' },
        loadComponent: () =>
          import('./pages/ri-programmes/ri-programmes.component').then(
            (m) => m.RiProgrammesPageComponent,
          ),
      },
      {
        path: 'programmes/:id',
        data: { breadcrumb: 'Programme' },
        loadComponent: () =>
          import('./pages/ri-programme-detail/ri-programme-detail.component').then(
            (m) => m.RiProgrammeDetailPageComponent,
          ),
      },
      {
        path: 'mandates/:id',
        data: { breadcrumb: 'Mandate' },
        loadComponent: () =>
          import('./pages/ri-mandate-detail/ri-mandate-detail.component').then(
            (m) => m.RiMandateDetailPageComponent,
          ),
      },
      {
        path: 'agents',
        data: { breadcrumb: 'Agent activity' },
        loadComponent: () =>
          import('./pages/ri-agents/ri-agents.component').then((m) => m.RiAgentsPageComponent),
      },
      {
        path: 'agents/:id',
        data: { breadcrumb: 'Agent run' },
        loadComponent: () =>
          import('./pages/ri-agent-run/ri-agent-run.component').then(
            (m) => m.RiAgentRunPageComponent,
          ),
      },
      {
        path: 'investigations/:id',
        data: { breadcrumb: 'Investigation' },
        loadComponent: () =>
          import('./pages/ri-investigation/ri-investigation.component').then(
            (m) => m.RiInvestigationPageComponent,
          ),
      },
      {
        path: 'findings',
        data: { breadcrumb: 'Findings' },
        loadComponent: () =>
          import('./pages/ri-findings/ri-findings.component').then(
            (m) => m.RiFindingsPageComponent,
          ),
      },
      {
        path: 'findings/:id',
        data: { breadcrumb: 'Finding' },
        loadComponent: () =>
          import('./pages/ri-finding-detail/ri-finding-detail.component').then(
            (m) => m.RiFindingDetailPageComponent,
          ),
      },
      {
        path: 'questions/:id',
        data: { breadcrumb: 'Question' },
        loadComponent: () =>
          import('./pages/ri-question-detail/ri-question-detail.component').then(
            (m) => m.RiQuestionDetailPageComponent,
          ),
      },
      {
        path: 'freshness',
        data: { breadcrumb: 'Freshness' },
        loadComponent: () =>
          import('./pages/ri-freshness/ri-freshness.component').then(
            (m) => m.RiFreshnessPageComponent,
          ),
      },
      {
        path: 'dependencies',
        data: { breadcrumb: 'Dependencies' },
        loadComponent: () =>
          import('./pages/ri-dependencies/ri-dependencies.component').then(
            (m) => m.RiDependenciesPageComponent,
          ),
      },
      {
        path: 'proposals',
        data: { breadcrumb: 'Agent proposals' },
        loadComponent: () =>
          import('./pages/ri-proposals/ri-proposals.component').then(
            (m) => m.RiProposalsPageComponent,
          ),
      },
      {
        path: 'performance',
        data: { breadcrumb: 'Research performance' },
        loadComponent: () =>
          import('./pages/ri-performance/ri-performance.component').then(
            (m) => m.RiPerformancePageComponent,
          ),
      },
      {
        path: 'deployment',
        data: { breadcrumb: 'Autonomous deployment' },
        loadComponent: () =>
          import('./pages/ri-deployment/ri-deployment.component').then(
            (m) => m.RiDeploymentPageComponent,
          ),
      },
      {
        path: 'imports',
        data: { breadcrumb: 'Imports' },
        loadComponent: () =>
          import('./pages/ri-imports/ri-imports.component').then((m) => m.RiImportsPageComponent),
      },
      {
        path: 'descriptors',
        data: { breadcrumb: 'Descriptors' },
        loadComponent: () =>
          import('./pages/ri-descriptors/ri-descriptors.component').then(
            (m) => m.RiDescriptorsPageComponent,
          ),
      },
      {
        path: 'descriptors/:id',
        data: { breadcrumb: 'Descriptor' },
        loadComponent: () =>
          import('./pages/ri-descriptor-detail/ri-descriptor-detail.component').then(
            (m) => m.RiDescriptorDetailPageComponent,
          ),
      },
      {
        path: 'related',
        data: { breadcrumb: 'Related work' },
        loadComponent: () =>
          import('./pages/ri-related/ri-related.component').then((m) => m.RiRelatedPageComponent),
      },
      {
        path: 'benchmark',
        data: { breadcrumb: 'Decision benchmark' },
        loadComponent: () =>
          import('./pages/ri-benchmark/ri-benchmark.component').then(
            (m) => m.RiBenchmarkPageComponent,
          ),
      },
      {
        path: 'benchmark/runs/:id',
        data: { breadcrumb: 'Benchmark run' },
        loadComponent: () =>
          import('./pages/ri-benchmark-run/ri-benchmark-run.component').then(
            (m) => m.RiBenchmarkRunPageComponent,
          ),
      },
      {
        path: 'design',
        data: { breadcrumb: 'Design & critique' },
        loadComponent: () =>
          import('./pages/ri-design/ri-design.component').then((m) => m.RiDesignPageComponent),
      },
      {
        path: 'designs/:id',
        data: { breadcrumb: 'Design record' },
        loadComponent: () =>
          import('./pages/ri-design-detail/ri-design-detail.component').then(
            (m) => m.RiDesignDetailPageComponent,
          ),
      },
      {
        path: 'critic-passes/:id',
        data: { breadcrumb: 'Critic pass' },
        loadComponent: () =>
          import('./pages/ri-critic-pass/ri-critic-pass.component').then(
            (m) => m.RiCriticPassPageComponent,
          ),
      },
      {
        path: 'critic-resolutions/:id',
        data: { breadcrumb: 'Critique resolution' },
        loadComponent: () =>
          import('./pages/ri-critic-resolution/ri-critic-resolution.component').then(
            (m) => m.RiCriticResolutionPageComponent,
          ),
      },
      {
        path: 'stops',
        data: { breadcrumb: 'Stops & reopening' },
        loadComponent: () =>
          import('./pages/ri-stops/ri-stops.component').then((m) => m.RiStopsPageComponent),
      },
      {
        path: 'stops/:id',
        data: { breadcrumb: 'Stop' },
        loadComponent: () =>
          import('./pages/ri-stop/ri-stop.component').then((m) => m.RiStopPageComponent),
      },
      {
        path: 'decisions',
        data: { breadcrumb: 'Decision summaries' },
        loadComponent: () =>
          import('./pages/ri-decisions/ri-decisions.component').then(
            (m) => m.RiDecisionsPageComponent,
          ),
      },
      {
        path: 'decisions/:subject',
        data: { breadcrumb: 'Decision' },
        loadComponent: () =>
          import('./pages/ri-decisions/ri-decisions.component').then(
            (m) => m.RiDecisionsPageComponent,
          ),
      },
      {
        path: 'method',
        data: { breadcrumb: 'Method learning' },
        loadComponent: () =>
          import('./pages/ri-method/ri-method.component').then((m) => m.RiMethodPageComponent),
      },
      {
        path: 'method/decisions',
        data: { breadcrumb: 'Decision population' },
        loadComponent: () =>
          import('./pages/ri-method-decisions/ri-method-decisions.component').then(
            (m) => m.RiMethodDecisionsPageComponent,
          ),
      },
      {
        path: 'method/decisions/:id',
        data: { breadcrumb: 'Recorded decision' },
        loadComponent: () =>
          import('./pages/ri-method-decision/ri-method-decision.component').then(
            (m) => m.RiMethodDecisionPageComponent,
          ),
      },
      {
        path: 'method/comparisons/:id',
        data: { breadcrumb: 'Director comparison' },
        loadComponent: () =>
          import('./pages/ri-method-comparison/ri-method-comparison.component').then(
            (m) => m.RiMethodComparisonPageComponent,
          ),
      },
      {
        path: 'method/scorecards/:id',
        data: { breadcrumb: 'Published scorecard' },
        loadComponent: () =>
          import('./pages/ri-method-scorecard/ri-method-scorecard.component').then(
            (m) => m.RiMethodScorecardPageComponent,
          ),
      },
      {
        path: 'boundary-checks',
        data: { breadcrumb: 'Decision boundary' },
        loadComponent: () =>
          import('./pages/ri-boundary-checks/ri-boundary-checks.component').then(
            (m) => m.RiBoundaryChecksPageComponent,
          ),
      },
      {
        path: 'boundary-checks/:id',
        data: { breadcrumb: 'Boundary check' },
        loadComponent: () =>
          import('./pages/ri-boundary-check/ri-boundary-check.component').then(
            (m) => m.RiBoundaryCheckPageComponent,
          ),
      },
      {
        path: 'sealing',
        data: { breadcrumb: 'Evaluation sealing' },
        canActivate: [canAccessPath('research-studio/intelligence/sealing')],
        loadComponent: () =>
          import('./pages/ri-sealing/ri-sealing.component').then((m) => m.RiSealingPageComponent),
      },
      {
        path: 'admin',
        data: { breadcrumb: 'Admin' },
        canActivate: [canAccessPath('research-studio/intelligence/admin')],
        loadComponent: () =>
          import('./pages/ri-admin/ri-admin.component').then((m) => m.RiAdminPageComponent),
      },
    ],
  },
];
