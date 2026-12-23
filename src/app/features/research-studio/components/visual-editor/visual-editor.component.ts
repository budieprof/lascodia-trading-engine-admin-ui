import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import type { LearnerSpec, StudyDiagnostic, StudyPlan } from '../../research-studio.types';
import type { AdapterCapability } from '../../types/models.types';
import { fromEnginePath } from '../../model/json-source';
import {
  type EnsembleState,
  type EventStudyState,
  type FeatureSetState,
  type FieldState,
  type LearnerState,
  type SearchState,
  type StudyModel,
  nodeIdForDiagnostic,
} from '../../model/study-model';
import {
  FALLBACK_LEARNERS,
  type FieldSpec,
  LEARNER_PARAMS,
  LIMITS,
  MISSING_MEMBER_RULES,
  SEARCH_MODES,
  type SearchMode,
  STUDY_SECTIONS,
  isAdaptiveMode,
  type SectionSpec,
  TIMEFRAMES,
  checkFieldValue,
  isIdentifier,
  isIsoDate,
  isoToUtcMillis,
} from '../../model/study-schema';
import {
  addEnsemble,
  addEventStudy,
  addFeatureSet,
  addLearner,
  changeLearnerType,
  moveLearner,
  parseNumberList,
  parseStringList,
  removeEnsemble,
  removeEventStudy,
  removeFeatureSet,
  removeLearner,
  renameFeatureSet,
  renameLearner,
  setEnsembleField,
  setEventStudyField,
  setFeatureSetOutputs,
  setField,
  setLearnerParam,
  setEnsembleMethod,
  setLearnerSearch,
  uniqueId,
} from '../../model/study-edits';
import {
  preprocessSummary,
  searchCandidates,
  searchProblems,
  searchWithMode,
  learnerTaskWarning,
  learnerTypeOptions,
  studyTaskType,
} from '../../model/models-logic';
import { FoldTimelineComponent } from '../fold-timeline/fold-timeline.component';
import { targetSummary } from '../../model/target-fields';

export interface VisualEdit {
  text: string;
  label: string;
}

type LearnerParam = (typeof LEARNER_PARAMS)[number];

/**
 * The visual study editor (plan §1 "Visual editor"; §9 "Dataset and target panels", "Model and run panels"): forms
 * for the dataset, feature sets, target, learners, validation and evaluation over the SAME text the source editor
 * edits. Every change is a byte-preserving edit of that text (emitted, never applied here), so comments, layout
 * and any node the forms cannot represent survive — those are listed as source-only, verbatim, with a link to
 * them in the source. Each value shows whether it is explicit or inherited from the engine default; learners
 * offer only the parameters their type takes.
 */
@Component({
  selector: 'app-rs-visual-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FoldTimelineComponent],
  templateUrl: './visual-editor.component.html',
  styleUrl: './visual-editor.component.scss',
})
export class VisualEditorComponent {
  readonly model = input.required<StudyModel>();
  readonly learnerSpecs = input<readonly LearnerSpec[] | null>(null);
  readonly timeframes = input<readonly string[] | null>(null);
  /** Titled plots of the feature program (validation `featureOutputs`). */
  readonly featureOutputs = input<readonly string[]>([]);
  readonly diagnostics = input<readonly StudyDiagnostic[]>([]);
  readonly plan = input<StudyPlan | null>(null);
  readonly readOnly = input(false);
  /** W11: the adapter catalogue (capabilities `adapters`): the pickers offer only types that serve the study's task. */
  readonly adapters = input<readonly AdapterCapability[] | null>(null);

  readonly edit = output<VisualEdit>();
  readonly revealSource = output<number>();
  readonly openFeature = output<string>();
  /** Build › Target (2026-12-23): the target is edited on its own tab; this form shows its summary. */
  readonly openTarget = output<void>();
  readonly targetRows = computed(() => targetSummary(this.model()));

  readonly sections = STUDY_SECTIONS;
  readonly limits = LIMITS;
  /** Local, not-yet-applied form errors (a value the form refused to write). */
  readonly formErrors = signal<Record<string, string>>({});
  readonly newSetName = signal('');
  readonly newLearnerType = signal('Gbm');

  readonly specs = computed(() =>
    this.learnerSpecs()?.length ? this.learnerSpecs()! : FALLBACK_LEARNERS,
  );
  /** The study's task type (declared `target.taskType`, else implied by the target type). */
  readonly taskType = computed(() => studyTaskType(this.docValue()));
  /** Learner types offered for this task (available adapters that serve it; every spec without a catalogue). */
  readonly offered = computed(() =>
    learnerTypeOptions(this.specs(), this.adapters(), this.taskType()),
  );
  /** The type "Add learner" uses: the chosen one while offered, else the first offered. */
  readonly newType = computed(() => {
    const o = this.offered();
    return o.some((s) => s.type === this.newLearnerType())
      ? this.newLearnerType()
      : (o[0]?.type ?? '');
  });
  readonly specTypes = computed(() =>
    this.offered()
      .map((s) => s.type)
      .join(', '),
  );
  readonly tfOptions = computed(() =>
    this.timeframes()?.length ? this.timeframes()! : TIMEFRAMES,
  );
  readonly docValue = computed(() => this.model().value ?? {});

  /** Diagnostics grouped by node id; the rest are shown at the top. */
  readonly diagByNode = computed(() => {
    const out: Record<string, StudyDiagnostic[]> = {};
    for (const d of this.diagnostics()) {
      const id = nodeIdForDiagnostic(this.model(), d.path) ?? '__doc';
      (out[id] ??= []).push(d);
    }
    return out;
  });

  readonly allOutputs = computed(() => {
    const listed = this.model().featureSets.flatMap((s) => s.outputs ?? []);
    return [...new Set([...this.featureOutputs(), ...listed])];
  });

  readonly learnerIds = computed(() =>
    this.model()
      .learners.map((l) => l.learnerId)
      .filter(Boolean),
  );
  readonly setNames = computed(() => this.model().featureSets.map((s) => s.name));

  readonly validationFolds = computed(() => this.plan()?.folds ?? []);
  readonly datasetRange = computed(() => {
    const ds = (this.docValue()['dataset'] ?? {}) as Record<string, unknown>;
    const from =
      typeof ds['fromUtc'] === 'string' && isIsoDate(ds['fromUtc'])
        ? new Date(isoToUtcMillis(ds['fromUtc'])).toISOString()
        : null;
    const to =
      typeof ds['toExclusiveUtc'] === 'string' && isIsoDate(ds['toExclusiveUtc'])
        ? new Date(isoToUtcMillis(ds['toExclusiveUtc'])).toISOString()
        : null;
    const v = (this.docValue()['validation'] ?? {}) as Record<string, unknown>;
    const holdout =
      typeof v['holdoutFromUtc'] === 'string' && isIsoDate(v['holdoutFromUtc'])
        ? new Date(isoToUtcMillis(v['holdoutFromUtc'])).toISOString()
        : null;
    return { from, to, holdout };
  });

  readonly effectivePurge = computed(() => {
    const v = this.fieldsByPath()['validation.purgeBars']?.effective as number | undefined;
    const h = this.fieldsByPath()['target.horizonBars']?.effective as number | undefined;
    return v != null && h != null ? Math.max(v, h) : null;
  });

  readonly candidateCount = computed(() => {
    const sets = this.model().featureSets.length;
    const configs = this.model().learners.reduce((n, l) => n + (l.search ? searchSize(l) : 1), 0);
    return { sets, configs, total: sets * configs };
  });

  readonly fieldsByPath = computed(() => {
    const out: Record<string, FieldState> = {};
    for (const f of this.model().fields) out[f.path.join('.')] = f;
    return out;
  });

  // ── Template helpers ─────────────────────────────────────────────────────

  field(spec: FieldSpec): FieldState | undefined {
    return this.fieldsByPath()[spec.path.join('.')];
  }

  fieldId(spec: FieldSpec): string {
    return `rs-f-${spec.path.join('-')}`;
  }

  options(spec: FieldSpec): readonly string[] {
    return spec.path.join('.') === 'dataset.timeframe' ? this.tfOptions() : (spec.options ?? []);
  }

  applies(spec: FieldSpec): boolean {
    return !spec.appliesWhen || spec.appliesWhen(this.docValue());
  }

  inheritedText(spec: FieldSpec): string | null {
    if (spec.derivedDefault) return spec.derivedDefault(this.docValue());
    if (spec.default === undefined || spec.default === null) return spec.nullable ? 'none' : null;
    return String(spec.default);
  }

  diagsFor(id: string): StudyDiagnostic[] {
    return this.diagByNode()[id] ?? [];
  }

  inputValue(f: FieldState): string {
    const v = f.value;
    if (v === undefined || v === null) return '';
    if (f.spec.kind === 'date' && typeof v === 'string') return toLocalInput(v);
    if (f.spec.kind === 'stringList' && Array.isArray(v)) return v.join(', ');
    return String(v);
  }

  sectionHasProblems(s: SectionSpec): boolean {
    return s.fields.some(
      (f) =>
        this.diagsFor(`field:${f.path.join('.')}`).some((d) => d.severity === 'Error') ||
        !!this.formErrors()[f.path.join('.')],
    );
  }

  // ── Scalar fields ────────────────────────────────────────────────────────

  /** Commits a form value (on change, not per keystroke). Empty = back to the inherited default. */
  commitField(spec: FieldSpec, raw: string): void {
    if (this.readOnly() || spec.locked) return;
    const key = spec.path.join('.');
    const text = raw.trim();
    let value: unknown;
    if (text === '') {
      value = spec.required ? '' : undefined;
    } else if (spec.kind === 'integer' || spec.kind === 'number') {
      value = Number(text);
    } else if (spec.kind === 'date') {
      value = fromLocalInput(text);
    } else if (spec.kind === 'stringList') {
      value = parseStringList(text);
      if ((value as string[]).length === 0) value = undefined;
    } else {
      value = text;
    }
    const problem = value === undefined ? null : checkFieldValue(spec, value);
    if (problem) {
      this.formErrors.update((e) => ({ ...e, [key]: problem }));
      return;
    }
    this.formErrors.update((e) => {
      const { [key]: _, ...rest } = e;
      return rest;
    });
    const before = this.field(spec)?.effective;
    this.emit(
      setField(this.model().text, spec, value),
      `${spec.label}: ${show(before)} → ${value === undefined ? `default (${this.inheritedText(spec) ?? '—'})` : show(value)}`,
    );
  }

  resetField(spec: FieldSpec): void {
    if (this.readOnly() || spec.locked || spec.required) return;
    this.emit(setField(this.model().text, spec, undefined), `${spec.label}: back to the default`);
  }

  // ── Feature sets ─────────────────────────────────────────────────────────

  addSet(): void {
    const name = this.newSetName().trim() || uniqueId('set', this.setNames());
    if (!isIdentifier(name))
      return this.formError(
        'features.new',
        'A set name is a short identifier (letters, digits, _ or -).',
      );
    if (this.setNames().includes(name))
      return this.formError('features.new', `'${name}' already exists.`);
    if (this.setNames().length >= LIMITS.featureSets)
      return this.formError('features.new', `At most ${LIMITS.featureSets} feature sets.`);
    const first = this.featureOutputs()[0];
    this.newSetName.set('');
    this.clearError('features.new');
    this.emit(
      addFeatureSet(this.model().text, name, first ? [first] : []),
      `Add feature set ${name}`,
    );
  }

  renameSet(s: FeatureSetState, raw: string): void {
    const to = raw.trim();
    if (to === s.name) return;
    if (!isIdentifier(to))
      return this.formError(s.id, 'A set name is a short identifier (letters, digits, _ or -).');
    if (this.setNames().includes(to)) return this.formError(s.id, `'${to}' already exists.`);
    this.clearError(s.id);
    this.emit(
      renameFeatureSet(this.model().text, s.name, to, this.model()),
      `Rename set ${s.name} → ${to}`,
    );
  }

  toggleOutput(s: FeatureSetState, output: string, on: boolean): void {
    const cur = s.outputs ?? [];
    const next = on ? [...cur, output] : cur.filter((o) => o !== output);
    if (next.length > LIMITS.featuresPerSet)
      return this.formError(s.id, `At most ${LIMITS.featuresPerSet} outputs per set.`);
    this.clearError(s.id);
    this.emit(
      setFeatureSetOutputs(this.model().text, s.name, next),
      `${on ? 'Add' : 'Remove'} ${output} ${on ? 'to' : 'from'} ${s.name}`,
    );
  }

  removeSet(s: FeatureSetState): void {
    this.emit(removeFeatureSet(this.model().text, s.name), `Remove feature set ${s.name}`);
  }

  // ── Learners ─────────────────────────────────────────────────────────────

  spec(type: string): LearnerSpec | undefined {
    return this.specs().find((s) => s.type === type);
  }

  paramValue(l: LearnerState, p: string): string {
    const v = l.params[p as LearnerParam];
    return v === undefined ? '' : String(v);
  }

  /** Why a learner in the document does not fit the task (never changed for it), or null. */
  taskWarning(type: string): string | null {
    return learnerTaskWarning(type, this.adapters(), this.taskType());
  }

  isOffered(type: string): boolean {
    return this.offered().some((s) => s.type === type);
  }

  addLearnerOfType(): void {
    if (this.model().learners.length >= LIMITS.learners)
      return this.formError('learners.new', `At most ${LIMITS.learners} learners.`);
    const type = this.newType();
    if (!type)
      return this.formError(
        'learners.new',
        `No learner serves ${this.taskType()} targets on this engine.`,
      );
    const id = uniqueId(type.toLowerCase(), this.learnerIds());
    this.clearError('learners.new');
    this.emit(addLearner(this.model().text, { id, type }), `Add learner ${id} (${type})`);
  }

  renameLearnerTo(l: LearnerState, raw: string): void {
    const to = raw.trim();
    if (to === l.learnerId) return;
    if (!to || to.length > 40) return this.formError(l.id, 'A learner id is 1–40 characters.');
    if (this.learnerIds().includes(to))
      return this.formError(l.id, `'${to}' is already a learner id.`);
    this.clearError(l.id);
    this.emit(
      renameLearner(this.model().text, l.index, to, this.model()),
      `Rename learner ${l.learnerId} → ${to}`,
    );
  }

  changeType(l: LearnerState, type: string): void {
    if (type === l.type) return;
    const r = changeLearnerType(this.model().text, l.index, type, this.specs());
    this.emit(
      r.text,
      `${l.learnerId}: ${l.type || '?'} → ${type}${r.dropped.length ? ` (removed ${r.dropped.join(', ')}: not used by ${type})` : ''}`,
    );
  }

  commitParam(
    l: LearnerState,
    p: { name: string; type: string; min: number; max: number; default: number },
    raw: string,
  ): void {
    const key = `${l.id}.${p.name}`;
    const text = raw.trim();
    if (text === '') {
      this.clearError(key);
      this.emit(
        setLearnerParam(this.model().text, l.index, p.name as LearnerParam, undefined),
        `${l.learnerId}.${p.name}: back to the default (${p.default})`,
      );
      return;
    }
    const v = Number(text);
    if (
      !Number.isFinite(v) ||
      (p.type === 'integer' && !Number.isInteger(v)) ||
      v < p.min ||
      v > p.max
    ) {
      return this.formError(
        key,
        `${p.name} is ${p.type === 'integer' ? 'a whole number' : 'a number'} between ${p.min} and ${p.max}.`,
      );
    }
    this.clearError(key);
    this.emit(
      setLearnerParam(this.model().text, l.index, p.name as LearnerParam, v),
      `${l.learnerId}.${p.name} → ${v}`,
    );
  }

  removeIncompatible(l: LearnerState, p: string): void {
    this.emit(
      setLearnerParam(this.model().text, l.index, p as LearnerParam, undefined),
      `${l.learnerId}: remove ${p} (not used by ${l.type})`,
    );
  }

  move(l: LearnerState, dir: -1 | 1): void {
    this.emit(
      moveLearner(this.model().text, l.index, dir),
      `Move ${l.learnerId} ${dir < 0 ? 'up' : 'down'}`,
    );
  }

  removeLearnerAt(l: LearnerState): void {
    this.emit(removeLearner(this.model().text, l.index), `Remove learner ${l.learnerId}`);
  }

  toggleSearch(l: LearnerState, on: boolean): void {
    const spec = this.spec(l.type);
    const first = spec?.parameters[0];
    this.emit(
      setLearnerSearch(
        this.model().text,
        l.index,
        on && first
          ? { mode: 'grid', budget: null, space: { [first.name]: [first.default] } }
          : null,
      ),
      on ? `${l.learnerId}: add a parameter search` : `${l.learnerId}: remove the search`,
    );
  }

  commitSearchMode(l: LearnerState, mode: string): void {
    if (!l.search || !(SEARCH_MODES as readonly string[]).includes(mode)) return;
    this.clearError(`${l.id}.search.budget`);
    this.emit(
      setLearnerSearch(this.model().text, l.index, searchWithMode(l.search, mode as SearchMode)),
      `${l.learnerId}: search mode ${mode}`,
    );
  }

  /** Adaptive searches (halving / tpe) stay ONE candidate scored on inner folds; grid / random expand into variants. */
  isAdaptive(l: LearnerState): boolean {
    return !!l.search && isAdaptiveMode(l.search.mode);
  }

  budgetMin(l: LearnerState): number {
    return this.isAdaptive(l) ? LIMITS.adaptiveSearchBudgetMin : 1;
  }

  budgetMax(l: LearnerState): number {
    return this.isAdaptive(l) ? LIMITS.adaptiveSearchBudget : LIMITS.searchBudget;
  }

  commitSearchBudget(l: LearnerState, raw: string): void {
    if (!l.search) return;
    const key = `${l.id}.search.budget`;
    const text = raw.trim();
    const budget = text === '' ? null : Number(text);
    const adaptive = this.isAdaptive(l);
    if (
      budget !== null &&
      (!Number.isInteger(budget) || budget < this.budgetMin(l) || budget > this.budgetMax(l))
    ) {
      return this.formError(
        key,
        adaptive
          ? `An adaptive search's budget is ${LIMITS.adaptiveSearchBudgetMin}–${LIMITS.adaptiveSearchBudget} proposals per fold.`
          : `The budget is a whole number of variants, 1–${LIMITS.searchBudget}.`,
      );
    }
    if (budget === null && (l.search.mode === 'random' || adaptive))
      return this.formError(key, `A ${l.search.mode} search needs a budget.`);
    this.clearError(key);
    this.emit(
      setLearnerSearch(this.model().text, l.index, { ...l.search, budget }),
      `${l.learnerId}: search budget ${budget ?? 'none'}`,
    );
  }

  searchValues(l: LearnerState, p: string): string {
    return l.search?.space[p]?.join(', ') ?? '';
  }

  commitSearchValues(
    l: LearnerState,
    p: { name: string; type: string; min: number; max: number },
    raw: string,
  ): void {
    if (!l.search) return;
    const key = `${l.id}.search.${p.name}`;
    const space = { ...l.search.space };
    if (raw.trim() === '') {
      delete space[p.name];
    } else {
      const values = parseNumberList(raw);
      const max = this.isAdaptive(l) ? LIMITS.adaptiveSearchValues : LIMITS.searchValues;
      if (!values || values.length > max)
        return this.formError(key, `1–${max} numbers, separated by commas.`);
      if (
        values.some((v) => v < p.min || v > p.max || (p.type === 'integer' && !Number.isInteger(v)))
      )
        return this.formError(
          key,
          `Values of ${p.name} are ${p.type === 'integer' ? 'whole numbers' : 'numbers'} between ${p.min} and ${p.max}.`,
        );
      if (new Set(values).size !== values.length)
        return this.formError(key, 'A value is listed twice.');
      space[p.name] = values;
    }
    if (!Object.keys(space).length)
      return this.formError(
        key,
        'A search needs at least one parameter with values (or remove the search).',
      );
    this.clearError(key);
    this.emit(
      setLearnerSearch(this.model().text, l.index, { ...l.search, space }),
      `${l.learnerId}: search ${p.name} = [${space[p.name]?.join(', ') ?? ''}]`,
    );
  }

  /** One adaptive-search setting (`''` = remove it; the engine default applies). */
  commitSearchExtra(
    l: LearnerState,
    key: 'innerFolds' | 'seeds' | 'eta' | 'patience' | 'minImprovement',
    raw: string,
  ): void {
    if (!l.search) return;
    const errKey = `${l.id}.search.${key}`;
    const text = raw.trim();
    const v = text === '' ? null : Number(text);
    if (v !== null && !Number.isFinite(v)) return this.formError(errKey, 'Enter a number.');
    const next: SearchState = { ...l.search, [key]: v };
    const problems = searchProblems(next).filter((p) => p.toLowerCase().includes(EXTRA_WORD[key]));
    if (v !== null && problems.length) return this.formError(errKey, problems[0]);
    this.clearError(errKey);
    this.emit(
      setLearnerSearch(this.model().text, l.index, next),
      `${l.learnerId}: search ${key} ${v ?? 'default'}`,
    );
  }

  // ── Ensembles and event studies ───────────────────────────────────────────

  addEnsembleNow(): void {
    if (this.model().ensembles.length >= LIMITS.ensembles)
      return this.formError('ensembles.new', `At most ${LIMITS.ensembles} ensembles.`);
    const set = this.setNames()[0];
    if (!set || this.learnerIds().length < 2)
      return this.formError(
        'ensembles.new',
        'An ensemble needs a feature set and at least two learners.',
      );
    this.clearError('ensembles.new');
    const id = uniqueId(
      'blend',
      this.model().ensembles.map((e) => e.ensembleId),
    );
    this.emit(
      addEnsemble(this.model().text, {
        id,
        featureSet: set,
        members: this.learnerIds().slice(0, 2),
      }),
      `Add ensemble ${id}`,
    );
  }

  commitEnsemble(e: EnsembleState, key: 'id' | 'featureSet', raw: string): void {
    const v = raw.trim();
    if (!v || v === (key === 'id' ? e.ensembleId : e.featureSet)) return;
    if (key === 'id' && (v.length > 36 || v.includes('/')))
      return this.formError(e.id, 'An ensemble id is 1–36 characters, no “/”.');
    this.clearError(e.id);
    this.emit(
      setEnsembleField(this.model().text, e.index, key, v),
      `Ensemble ${e.ensembleId}: ${key} → ${v}`,
    );
  }

  toggleMember(e: EnsembleState, member: string, on: boolean): void {
    const members = on ? [...e.members, member] : e.members.filter((m) => m !== member);
    if (members.length > LIMITS.ensembleMembers)
      return this.formError(e.id, `At most ${LIMITS.ensembleMembers} members.`);
    let text = setEnsembleField(this.model().text, e.index, 'members', members);
    if (e.weights) text = setEnsembleField(text, e.index, 'weights', null); // weights pair with members: re-enter them
    this.emit(
      text,
      `Ensemble ${e.ensembleId}: ${on ? 'add' : 'remove'} ${member}${e.weights ? ' (weights reset to equal)' : ''}`,
    );
  }

  /** Fixed-weight blend ⇄ stacking (W5: meta-logistic on inner out-of-fold predictions; weights are learned). */
  commitEnsembleMethod(e: EnsembleState, method: string): void {
    if (method !== 'fixed' && method !== 'stacking') return;
    if ((e.method ?? 'fixed') === method) return;
    this.emit(
      setEnsembleMethod(this.model().text, e.index, method),
      `Ensemble ${e.ensembleId}: ${method === 'stacking' ? 'stacking (weights learned)' : 'fixed weights'}`,
    );
  }

  commitStacking(e: EnsembleState, key: 'innerFolds' | 'missingMember', raw: string): void {
    const errKey = `${e.id}.${key}`;
    const text = raw.trim();
    let value: string | number | null = text === '' ? null : text;
    if (key === 'innerFolds' && value !== null) {
      value = Number(text);
      if (
        !Number.isInteger(value) ||
        value < LIMITS.stackingInnerFoldsMin ||
        value > LIMITS.stackingInnerFoldsMax
      )
        return this.formError(
          errKey,
          `Inner folds are ${LIMITS.stackingInnerFoldsMin}–${LIMITS.stackingInnerFoldsMax}.`,
        );
    }
    if (
      key === 'missingMember' &&
      value !== null &&
      !(MISSING_MEMBER_RULES as readonly string[]).includes(String(value))
    )
      return this.formError(errKey, 'Missing member is exclude or fail.');
    this.clearError(errKey);
    this.emit(
      setEnsembleField(this.model().text, e.index, key, value),
      `Ensemble ${e.ensembleId}: ${key} ${value ?? 'default'}`,
    );
  }

  preprocessText(l: LearnerState): string {
    return preprocessSummary(l.preprocess);
  }

  commitWeights(e: EnsembleState, raw: string): void {
    const key = `${e.id}.weights`;
    if (raw.trim() === '') {
      this.clearError(key);
      this.emit(
        setEnsembleField(this.model().text, e.index, 'weights', null),
        `Ensemble ${e.ensembleId}: equal weights`,
      );
      return;
    }
    const w = parseNumberList(raw);
    if (!w || w.length !== e.members.length || w.some((x) => x < 0) || w.every((x) => x === 0))
      return this.formError(
        key,
        `${e.members.length} non-negative weights (not all zero), one per member, in member order.`,
      );
    this.clearError(key);
    this.emit(
      setEnsembleField(this.model().text, e.index, 'weights', w),
      `Ensemble ${e.ensembleId}: weights [${w.join(', ')}]`,
    );
  }

  removeEnsembleAt(e: EnsembleState): void {
    this.emit(removeEnsemble(this.model().text, e.index), `Remove ensemble ${e.ensembleId}`);
  }

  ensembleCandidates(): string[] {
    const variants: string[] = [];
    for (const l of this.model().learners) {
      variants.push(l.learnerId);
      // Adaptive searches stay ONE candidate (the learner id); grid / random add variants `<id>.<k>`.
      if (l.search && !isAdaptiveMode(l.search.mode))
        for (let k = 1; k <= searchSize(l); k++) variants.push(`${l.learnerId}.${k}`);
    }
    return variants.filter(Boolean);
  }

  addEventStudyNow(): void {
    if (this.model().eventStudies.length >= LIMITS.eventStudies)
      return this.formError('events.new', `At most ${LIMITS.eventStudies} event studies.`);
    const event = this.featureOutputs()[0];
    if (!event)
      return this.formError(
        'events.new',
        'An event study marks events with a feature-program output; add a titled plot first.',
      );
    this.clearError('events.new');
    const id = uniqueId(
      'event',
      this.model().eventStudies.map((e) => e.eventStudyId),
    );
    this.emit(
      addEventStudy(this.model().text, { id, event, side: 'long', horizons: [6, 24] }),
      `Add event study ${id}`,
    );
  }

  commitEvent(e: EventStudyState, key: 'id' | 'event' | 'side', raw: string): void {
    const v = raw.trim();
    if (!v) return;
    this.emit(
      setEventStudyField(this.model().text, e.index, key, v),
      `Event study ${e.eventStudyId}: ${key} → ${v}`,
    );
  }

  commitHorizons(e: EventStudyState, raw: string): void {
    const key = `${e.id}.horizons`;
    const h = parseNumberList(raw);
    if (
      !h ||
      !h.length ||
      h.length > LIMITS.eventHorizons ||
      h.some((x) => !Number.isInteger(x) || x < 1 || x > 500) ||
      new Set(h).size !== h.length
    )
      return this.formError(
        key,
        `1–${LIMITS.eventHorizons} distinct whole numbers of bars between 1 and 500.`,
      );
    this.clearError(key);
    this.emit(
      setEventStudyField(this.model().text, e.index, 'horizons', h),
      `Event study ${e.eventStudyId}: horizons [${h.join(', ')}]`,
    );
  }

  commitOnset(e: EventStudyState, value: string): void {
    const v = value === 'default' ? null : value === 'true';
    this.emit(
      setEventStudyField(this.model().text, e.index, 'onset', v),
      `Event study ${e.eventStudyId}: ${v === null ? 'onset default' : v ? 'onset only' : 'every marked bar'}`,
    );
  }

  removeEventStudyAt(e: EventStudyState): void {
    this.emit(removeEventStudy(this.model().text, e.index), `Remove event study ${e.eventStudyId}`);
  }

  // ── Internals ────────────────────────────────────────────────────────────

  pathOf(id: string): string {
    return fromEnginePath(id).join('.');
  }

  /** The line of the source-only node at `path` (for "show in the source"). */
  sourceLine(path: readonly (string | number)[]): number {
    const key = path.join('.');
    return this.model().sourceOnly.find((n) => n.path.join('.') === key)?.line ?? 1;
  }

  private emit(text: string, label: string): void {
    if (this.readOnly() || text === this.model().text) return;
    this.edit.emit({ text, label });
  }

  formError(key: string, message: string): void {
    this.formErrors.update((e) => ({ ...e, [key]: message }));
  }

  clearError(key: string): void {
    this.formErrors.update((e) => {
      if (!(key in e)) return e;
      const { [key]: _, ...rest } = e;
      return rest;
    });
  }
}

function searchSize(l: LearnerState): number {
  return searchCandidates(l.search);
}

/** The word a `searchProblems` sentence uses for each adaptive setting. */
const EXTRA_WORD: Record<'innerFolds' | 'seeds' | 'eta' | 'patience' | 'minImprovement', string> = {
  innerFolds: 'inner folds',
  seeds: 'seeds',
  eta: 'eta',
  patience: 'patience',
  minImprovement: 'improvement',
};

function show(v: unknown): string {
  if (v === undefined || v === null) return '—';
  return typeof v === 'string' ? v : JSON.stringify(v);
}

/** ISO UTC → the `datetime-local` value showing the same UTC wall time. */
export function toLocalInput(iso: string): string {
  if (!isIsoDate(iso)) return '';
  return new Date(isoToUtcMillis(iso)).toISOString().slice(0, 16);
}

/** `datetime-local` value (read as UTC) → canonical ISO UTC. */
export function fromLocalInput(v: string): string {
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(v)
    ? `${v}T00:00:00Z`
    : /T\d{2}:\d{2}$/.test(v)
      ? `${v}:00Z`
      : `${v}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString().replace('.000Z', 'Z') : v;
}
