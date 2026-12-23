/**
 * The research kit (docs/design/research-ui-kit.md): the shared design language of Research Studio, Research
 * Intelligence, Portfolio Intelligence and SMX. Import components from here.
 */
export { RkPageShellComponent, type RkCrumb } from './rk-page-shell.component';
export { RkKpiStripComponent, type RkKpi } from './rk-kpi-strip.component';
export { RkFactGridComponent, type RkFact } from './rk-fact-grid.component';
export { RkChipComponent } from './rk-chip.component';
export { RkSectionComponent } from './rk-section.component';
export { RkSplitViewComponent } from './rk-split-view.component';
export {
  RkTimelineComponent,
  type RkTimelineAction,
  type RkTimelineActionEvent,
  type RkTimelineItem,
  type RkTimelineLink,
} from './rk-timeline.component';
export { RkMiniChartComponent, type RkChartTable } from './rk-mini-chart.component';
export { RkStateComponent, type RkStatus } from './rk-state.component';
export { RkSkeletonComponent } from './rk-skeleton.component';
export {
  RkConfirmActionComponent,
  type RkConfirmation,
  type RkReasonSpec,
} from './rk-confirm-action.component';
export { RkConsequencesComponent } from './rk-consequences.component';
export { RkTabListComponent, type RkTabItem } from './rk-tab-list.component';
export {
  RkNoticeComponent,
  RkPagerComponent,
  RkSegmentedComponent,
  RkSwitchComponent,
  type RkSegment,
} from './rk-controls.component';
export { RkStackedBarComponent, type RkStackPart } from './rk-stacked-bar.component';
export { RkLinkCellComponent, type RkLinkCellParams } from './rk-link-cell.component';
export * from './rk-states';
export * from './rk-format';
export * from './rk-chart';
export * from './rk-table';
export { RkTabNavComponent, type RkTab } from './rk-tab-nav.component';
export {
  RkComboboxComponent,
  rkComboFilter,
  rkPositiveId,
  type RkComboOption,
  type RkComboResult,
  type RkComboSource,
} from './rk-combobox.component';
export * from './rk-state-alias';
