/**
 * ONE typed representation of a study document shared by the visual and source editors (plan §1).
 *
 * The model is built from the source TEXT, never the other way round: the text is the single source of
 * truth, the visual editor reads typed views of it and writes through byte-preserving edits
 * (`study-edits.ts`). Consequences:
 *   - every node has a STABLE id (keyed collections by their key, so reordering or editing another entry
 *     never renames a node; a renamed entry keeps its id through `IdRegistry`);
 *   - a node the visual editor cannot represent (unknown key, wrong type, duplicate key, a shape this
 *     schema version does not model) is SOURCE-ONLY: listed with its exact bytes, never rewritten;
 *   - the normalized plan (defaults resolved, keys sorted, dates canonical) is what "the same study" means
 *     when a round trip is checked (acceptance T02).
 */
import {
  type JsonArrayNode,
  type JsonMember,
  type JsonNode,
  type JsonObjectNode,
  type JsonPath,
  type JsonSyntaxError,
  nodeValue,
  parseJsonSource,
  toEnginePath,
} from './json-source';
import {
  ALL_FIELDS,
  FALLBACK_LEARNERS,
  isOptionalParam,
  type FieldSpec,
  KNOWN_KEYS,
  LEARNER_PARAMS,
  canonicalUtc,
  checkFieldValue,
  isIsoDate,
  isoToUtcMillis,
} from './study-schema';
import type { LearnerSpec } from '../research-studio.types';

// ── Stable node ids ─────────────────────────────────────────────────────────

export type CollectionName = 'featureSet' | 'learner' | 'ensemble' | 'eventStudy';

interface RegistryEntry {
  uid: string;
  key: string | null;
  index: number;
}

/**
 * Assigns stable ids to entries of keyed collections across successive parses: an entry keeps its id while
 * its key is unchanged (wherever it moves); an entry whose key changed in place keeps the id of the entry
 * that was at its index (a rename); anything else gets a new id. Immutable: `assign` returns the next state.
 */
export class IdRegistry {
  private constructor(
    private readonly counter: number,
    private readonly entries: Readonly<Record<CollectionName, readonly RegistryEntry[]>>,
  ) {}

  static empty(): IdRegistry {
    return new IdRegistry(0, { featureSet: [], learner: [], ensemble: [], eventStudy: [] });
  }

  /** Ids for `keys` (in order) and the registry to use for the next parse. */
  assign(
    collection: CollectionName,
    keys: readonly (string | null)[],
  ): { ids: string[]; next: IdRegistry } {
    const prev = this.entries[collection];
    const used = new Set<string>();
    const ids: (string | null)[] = keys.map(() => null);
    // 1. Same key → same id (first unused match).
    keys.forEach((k, i) => {
      if (k == null) return;
      const hit = prev.find((e) => e.key === k && !used.has(e.uid));
      if (hit) {
        ids[i] = hit.uid;
        used.add(hit.uid);
      }
    });
    // 2. Renamed in place → the id that sat at this index, if its key is gone.
    keys.forEach((k, i) => {
      if (ids[i]) return;
      const atIndex = prev.find((e) => e.index === i && !used.has(e.uid) && !keys.includes(e.key));
      if (atIndex) {
        ids[i] = atIndex.uid;
        used.add(atIndex.uid);
      }
    });
    // 3. New.
    let counter = this.counter;
    const final = ids.map((id) => id ?? `${collection}-${++counter}`);
    const nextEntries = {
      ...this.entries,
      [collection]: final.map((uid, index) => ({ uid, key: keys[index], index })),
    };
    return { ids: final, next: new IdRegistry(counter, nextEntries) };
  }
}

// ── Model ───────────────────────────────────────────────────────────────────

export interface SourceOnlyNode {
  /** Stable id (`source:learner-2.custom`, `source:$.experimental`). */
  id: string;
  path: JsonPath;
  enginePath: string;
  /** Why the visual editor shows it as source. */
  reason: string;
  /** The node's exact source text (key and value), preserved byte for byte. */
  text: string;
  /** 1-based line of the node, for "reveal in source". */
  line: number;
}

export interface FieldState {
  id: string;
  spec: FieldSpec;
  path: JsonPath;
  /** Written in the document (explicit) or not (the engine default applies). */
  present: boolean;
  /** The written value when representable. */
  value: unknown;
  /** The value that applies: explicit, else the default. */
  effective: unknown;
  /** False when the written value cannot be edited in a form (wrong type…): source-only. */
  representable: boolean;
  /** Visual-side check of the written value (the engine has the final say). */
  problem: string | null;
}

export interface FeatureSetState {
  id: string;
  name: string;
  path: JsonPath;
  outputs: string[] | null;
  representable: boolean;
}

export interface SearchState {
  /** grid / random expand into variants `<id>.<k>`; halving / tpe (W5 adaptive) stay ONE candidate. */
  mode: 'grid' | 'random' | 'halving' | 'tpe';
  budget: number | null;
  space: Record<string, number[]>;
  /** Adaptive only (W5): inner chronological folds (1–5), seeds (1–5), eta (halving, 2–4), patience (tpe), minImprovement (0–1). */
  innerFolds?: number | null;
  seeds?: number | null;
  eta?: number | null;
  patience?: number | null;
  minImprovement?: number | null;
}

/** W5 fitted-on-fit-rows preprocessing of one learner (`learners[i].preprocess`). */
export interface PreprocessState {
  impute: string | null;
  winsorize: number | null;
  scale: string | null;
  selectTopK: number | null;
}

export interface LearnerState {
  id: string;
  index: number;
  path: JsonPath;
  learnerId: string;
  type: string;
  /** Explicit parameter values (undefined = inherited from the learner's default). */
  params: Partial<Record<(typeof LEARNER_PARAMS)[number], number>>;
  /** Explicit parameters the learner type does not take (the engine refuses them). */
  incompatible: string[];
  search: SearchState | null;
  /** Search written in a shape the form cannot represent (kept source-only). */
  searchSourceOnly: boolean;
  /** W5 preprocessing (null = none written). */
  preprocess: PreprocessState | null;
  /** Preprocessing written in a shape the form cannot represent (kept source-only). */
  preprocessSourceOnly: boolean;
  representable: boolean;
}

export interface EnsembleState {
  id: string;
  index: number;
  path: JsonPath;
  ensembleId: string;
  featureSet: string;
  members: string[];
  weights: number[] | null;
  /** W5: `fixed` (default, weights) or `stacking` (meta-logistic on inner out-of-fold predictions). */
  method: string | null;
  innerFolds: number | null;
  missingMember: string | null;
  representable: boolean;
}

export interface EventStudyState {
  id: string;
  index: number;
  path: JsonPath;
  eventStudyId: string;
  event: string;
  side: string;
  horizons: number[];
  onset: boolean | null;
  representable: boolean;
}

export interface StudyModel {
  text: string;
  error: JsonSyntaxError | null;
  /** The document as plain data (null when it does not parse or is not an object). */
  value: Record<string, unknown> | null;
  /** True when the visual editor can open the document (it parses and is an object). */
  visualAvailable: boolean;
  fields: FieldState[];
  featureSets: FeatureSetState[];
  /** Null when `features.sets` itself is not representable. */
  featureSetsRepresentable: boolean;
  learners: LearnerState[];
  learnersRepresentable: boolean;
  ensembles: EnsembleState[];
  ensemblesRepresentable: boolean;
  eventStudies: EventStudyState[];
  eventStudiesRepresentable: boolean;
  sourceOnly: SourceOnlyNode[];
  registry: IdRegistry;
}

function lineOf(text: string, offset: number): number {
  let n = 1;
  for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

function asObject(node: JsonNode | undefined): JsonObjectNode | undefined {
  return node?.kind === 'object' ? node : undefined;
}

function asArray(node: JsonNode | undefined): JsonArrayNode | undefined {
  return node?.kind === 'array' ? node : undefined;
}

function member(obj: JsonObjectNode | undefined, key: string): JsonMember | undefined {
  if (!obj) return undefined;
  for (let i = obj.members.length - 1; i >= 0; i--)
    if (obj.members[i].key === key) return obj.members[i];
  return undefined;
}

function scalarKindOk(spec: FieldSpec, v: unknown): boolean {
  switch (spec.kind) {
    case 'integer':
      return typeof v === 'number' && Number.isInteger(v);
    case 'number':
      return typeof v === 'number';
    case 'string':
    case 'enum':
      return typeof v === 'string';
    case 'date':
      return typeof v === 'string' && isIsoDate(v);
    case 'stringList':
      return Array.isArray(v) && v.every((x) => typeof x === 'string');
  }
}

export interface BuildOptions {
  learners?: readonly LearnerSpec[] | null;
  timeframes?: readonly string[] | null;
}

class ModelBuilder {
  readonly sourceOnly: SourceOnlyNode[] = [];
  constructor(
    private readonly text: string,
    private readonly specs: readonly LearnerSpec[],
  ) {}

  addSourceOnly(
    idBase: string,
    path: JsonPath,
    m: JsonMember | null,
    node: JsonNode,
    reason: string,
  ): void {
    const start = m ? m.keyStart : node.start;
    this.sourceOnly.push({
      id: `source:${idBase}`,
      path,
      enginePath: toEnginePath(path),
      reason,
      text: this.text.slice(start, node.end),
      line: lineOf(this.text, start),
    });
  }

  /** Unknown and duplicated keys of an object become source-only nodes. */
  checkKeys(
    obj: JsonObjectNode,
    known: readonly string[],
    path: JsonPath,
    idBase: string,
  ): Set<string> {
    const duplicated = new Set<string>();
    const seen = new Map<string, number>();
    for (const m of obj.members) seen.set(m.key, (seen.get(m.key) ?? 0) + 1);
    for (const m of obj.members) {
      const p = [...path, m.key];
      const id = `${idBase}${idBase ? '.' : ''}${m.key}`;
      if (!known.includes(m.key)) {
        this.addSourceOnly(
          id,
          p,
          m,
          m.value,
          `Not part of study schema v1 (the engine refuses unknown keys); kept as written.`,
        );
      } else if ((seen.get(m.key) ?? 0) > 1 && !duplicated.has(m.key)) {
        duplicated.add(m.key);
        this.addSourceOnly(
          id,
          p,
          m,
          m.value,
          `'${m.key}' is written more than once; the last one applies. Resolve it in the source.`,
        );
      }
    }
    return duplicated;
  }

  learnerSpec(type: string): LearnerSpec | undefined {
    return this.specs.find((s) => s.type === type);
  }
}

/** Builds the typed view of `text`. Pass the previous model to keep node ids stable across edits. */
export function buildStudyModel(
  text: string,
  previous?: StudyModel | null,
  opts: BuildOptions = {},
): StudyModel {
  const specs = opts.learners?.length ? opts.learners : FALLBACK_LEARNERS;
  const parsed = parseJsonSource(text);
  let registry = previous?.registry ?? IdRegistry.empty();
  const empty: StudyModel = {
    text,
    error: parsed.error,
    value: null,
    visualAvailable: false,
    fields: [],
    featureSets: [],
    featureSetsRepresentable: false,
    learners: [],
    learnersRepresentable: false,
    ensembles: [],
    ensemblesRepresentable: false,
    eventStudies: [],
    eventStudiesRepresentable: false,
    sourceOnly: [],
    registry,
  };
  const root = asObject(parsed.root ?? undefined);
  if (!parsed.root || !root) {
    if (parsed.root && !root) {
      return {
        ...empty,
        error: {
          message: 'The study document must be a JSON object.',
          offset: 0,
          line: 1,
          column: 1,
        },
      };
    }
    return empty;
  }
  const b = new ModelBuilder(text, specs);
  const value = nodeValue(root) as Record<string, unknown>;

  // Object sections: unknown keys, and a section written as something other than an object.
  const dupRoot = b.checkKeys(root, KNOWN_KEYS.root, [], '');
  const sectionDup: Record<string, Set<string>> = { '': dupRoot };
  const sectionOk: Record<string, boolean> = {};
  const section = (
    key: string,
    known: readonly string[],
    parentPath: JsonPath = [],
  ): JsonObjectNode | undefined => {
    const parent = parentPath.length ? asObject(nodeAtObj(root, parentPath)) : root;
    const m = member(parent, key);
    const path = [...parentPath, key];
    const id = path.join('.');
    if (!m) {
      sectionOk[id] = true;
      return undefined;
    }
    const obj = asObject(m.value);
    if (!obj) {
      sectionOk[id] = false;
      b.addSourceOnly(
        id,
        path,
        m,
        m.value,
        `${toEnginePath(path)} must be an object; kept as written.`,
      );
      return undefined;
    }
    sectionOk[id] = !(sectionDup[parentPath.join('.')]?.has(key) ?? false);
    sectionDup[id] = b.checkKeys(obj, known, path, id);
    return obj;
  };
  section('dataset', KNOWN_KEYS.dataset);
  const features = section('features', KNOWN_KEYS.features);
  section('target', KNOWN_KEYS.target);
  section('validation', KNOWN_KEYS.validation);
  section('evaluation', KNOWN_KEYS.evaluation);
  section('costs', KNOWN_KEYS.costs, ['evaluation']);

  // Scalar fields.
  const fields: FieldState[] = [];
  for (const spec of ALL_FIELDS) {
    const parentKey = spec.path.slice(0, -1).join('.');
    const key = spec.path[spec.path.length - 1] as string;
    const parentOk =
      parentKey === '' ? true : sectionOk[parentKey] !== false && ancestorsOk(sectionOk, spec.path);
    const parentNode =
      spec.path.length === 1 ? root : asObject(nodeAtObj(root, spec.path.slice(0, -1)));
    const m = parentOk ? member(parentNode, key) : undefined;
    const duplicated = sectionDup[parentKey]?.has(key) ?? false;
    const present = !!m;
    const raw = m ? nodeValue(m.value) : undefined;
    const nullOk = spec.nullable && raw === null;
    const representable =
      parentOk && !duplicated && (!present || nullOk || scalarKindOk(spec, raw));
    if (present && !representable && !duplicated && parentOk && m) {
      b.addSourceOnly(
        spec.path.join('.'),
        spec.path,
        m,
        m.value,
        `${spec.label}: written as ${describe(raw)}, which the form cannot show (${expectation(spec)}).`,
      );
    }
    const written = representable && present ? raw : undefined;
    const effective = written ?? (present && raw === null ? null : (spec.default ?? null));
    fields.push({
      id: `field:${spec.path.join('.')}`,
      spec,
      path: spec.path,
      present,
      value: written,
      effective,
      representable,
      problem:
        representable && present
          ? checkFieldValue(spec, raw)
          : !present && spec.required
            ? `${spec.label} is required.`
            : null,
    });
  }

  // Feature sets (map name → outputs).
  const featureSets: FeatureSetState[] = [];
  let featureSetsRepresentable = sectionOk['features'] !== false;
  const setsMember = member(features, 'sets');
  if (setsMember) {
    const setsObj = asObject(setsMember.value);
    if (!setsObj) {
      featureSetsRepresentable = false;
      b.addSourceOnly(
        'features.sets',
        ['features', 'sets'],
        setsMember,
        setsMember.value,
        'features.sets must map set names to lists of outputs; kept as written.',
      );
    } else {
      const seen = new Set<string>();
      const entries = setsObj.members.filter((m) => {
        if (seen.has(m.key)) return false;
        seen.add(m.key);
        return true;
      });
      const assigned = registry.assign(
        'featureSet',
        entries.map((m) => m.key),
      );
      registry = assigned.next;
      entries.forEach((m, i) => {
        const v = nodeValue(m.value);
        const ok =
          Array.isArray(v) &&
          v.every((x) => typeof x === 'string') &&
          setsObj.members.filter((x) => x.key === m.key).length === 1;
        const path = ['features', 'sets', m.key];
        if (!ok)
          b.addSourceOnly(
            assigned.ids[i],
            path,
            m,
            m.value,
            `Feature set '${m.key}' is not a single list of output names; kept as written.`,
          );
        featureSets.push({
          id: assigned.ids[i],
          name: m.key,
          path,
          outputs: ok ? (v as string[]) : null,
          representable: ok,
        });
      });
    }
  }

  // Learners.
  const learners: LearnerState[] = [];
  let learnersRepresentable = true;
  const learnersMember = member(root, 'learners');
  if (learnersMember) {
    const arr = asArray(learnersMember.value);
    if (!arr || dupRoot.has('learners')) {
      learnersRepresentable = false;
      if (!arr)
        b.addSourceOnly(
          'learners',
          ['learners'],
          learnersMember,
          learnersMember.value,
          'learners must be a list; kept as written.',
        );
    } else {
      const keys = arr.items.map((it) => {
        const id = it.value.kind === 'object' ? nodeValue(it.value) : null;
        const lid =
          id && typeof (id as Record<string, unknown>)['id'] === 'string'
            ? ((id as Record<string, unknown>)['id'] as string)
            : null;
        return lid;
      });
      const assigned = registry.assign('learner', keys);
      registry = assigned.next;
      arr.items.forEach((it, i) => {
        const uid = assigned.ids[i];
        const path: JsonPath = ['learners', i];
        const obj = asObject(it.value);
        if (!obj) {
          b.addSourceOnly(
            uid,
            path,
            null,
            it.value,
            `Learner ${i + 1} is not an object; kept as written.`,
          );
          learners.push(emptyLearner(uid, i, path));
          return;
        }
        const dups = b.checkKeys(obj, KNOWN_KEYS.learner, path, uid);
        const lv = nodeValue(obj) as Record<string, unknown>;
        const learnerId = typeof lv['id'] === 'string' ? lv['id'] : '';
        const type = typeof lv['type'] === 'string' ? lv['type'] : '';
        let representable =
          dups.size === 0 &&
          (lv['id'] === undefined || typeof lv['id'] === 'string') &&
          (lv['type'] === undefined || typeof lv['type'] === 'string');
        const spec = b.learnerSpec(type);
        const params: LearnerState['params'] = {};
        const incompatible: string[] = [];
        for (const p of LEARNER_PARAMS) {
          const pv = lv[p];
          if (pv === undefined || pv === null) continue;
          const pm = member(obj, p)!;
          if (typeof pv !== 'number') {
            representable = false;
            b.addSourceOnly(
              `${uid}.${p}`,
              [...path, p],
              pm,
              pm.value,
              `${p} is written as ${describe(pv)}; kept as written.`,
            );
            continue;
          }
          params[p] = pv;
          if (spec && !spec.parameters.some((sp) => sp.name === p)) incompatible.push(p);
        }
        let search: SearchState | null = null;
        let searchSourceOnly = false;
        const sm = member(obj, 'search');
        if (sm && nodeValue(sm.value) !== null) {
          search = readSearch(sm.value, spec);
          if (!search) {
            searchSourceOnly = true;
            b.addSourceOnly(
              `${uid}.search`,
              [...path, 'search'],
              sm,
              sm.value,
              'This search is written in a shape the form does not model; kept as written.',
            );
          }
        }
        let preprocess: PreprocessState | null = null;
        let preprocessSourceOnly = false;
        const pm = member(obj, 'preprocess');
        if (pm && nodeValue(pm.value) !== null) {
          preprocess = readPreprocess(pm.value);
          if (!preprocess) {
            preprocessSourceOnly = true;
            b.addSourceOnly(
              `${uid}.preprocess`,
              [...path, 'preprocess'],
              pm,
              pm.value,
              'This preprocessing is written in a shape the form does not model; kept as written.',
            );
          }
        }
        learners.push({
          id: uid,
          index: i,
          path,
          learnerId,
          type,
          params,
          incompatible,
          search,
          searchSourceOnly,
          preprocess,
          preprocessSourceOnly,
          representable,
        });
      });
    }
  }

  // Ensembles and event studies.
  const ensembles: EnsembleState[] = [];
  let ensemblesRepresentable = true;
  const ensMember = member(root, 'ensembles');
  if (ensMember && nodeValue(ensMember.value) !== null) {
    const arr = asArray(ensMember.value);
    if (!arr) {
      ensemblesRepresentable = false;
      b.addSourceOnly(
        'ensembles',
        ['ensembles'],
        ensMember,
        ensMember.value,
        'ensembles must be a list; kept as written.',
      );
    } else {
      const keys = arr.items.map((it) => keyOf(it.value));
      const assigned = registry.assign('ensemble', keys);
      registry = assigned.next;
      arr.items.forEach((it, i) => {
        const uid = assigned.ids[i];
        const path: JsonPath = ['ensembles', i];
        const obj = asObject(it.value);
        const v = obj ? (nodeValue(obj) as Record<string, unknown>) : null;
        const dups = obj ? b.checkKeys(obj, KNOWN_KEYS.ensemble, path, uid) : new Set<string>();
        const ok =
          !!v &&
          dups.size === 0 &&
          typeof (v['id'] ?? '') === 'string' &&
          typeof (v['featureSet'] ?? '') === 'string' &&
          isStringList(v['members'] ?? []) &&
          (v['weights'] == null || isNumberList(v['weights'])) &&
          (v['method'] == null || typeof v['method'] === 'string') &&
          (v['innerFolds'] == null ||
            (typeof v['innerFolds'] === 'number' && Number.isInteger(v['innerFolds']))) &&
          (v['missingMember'] == null || typeof v['missingMember'] === 'string');
        if (!ok)
          b.addSourceOnly(
            uid,
            path,
            null,
            it.value,
            `Ensemble ${i + 1} is not in the modelled shape; kept as written.`,
          );
        ensembles.push({
          id: uid,
          index: i,
          path,
          ensembleId: typeof v?.['id'] === 'string' ? v['id'] : '',
          featureSet: typeof v?.['featureSet'] === 'string' ? v['featureSet'] : '',
          members: isStringList(v?.['members']) ? (v?.['members'] as string[]) : [],
          weights: isNumberList(v?.['weights']) ? (v?.['weights'] as number[]) : null,
          method: typeof v?.['method'] === 'string' ? v['method'] : null,
          innerFolds: typeof v?.['innerFolds'] === 'number' ? v['innerFolds'] : null,
          missingMember: typeof v?.['missingMember'] === 'string' ? v['missingMember'] : null,
          representable: ok,
        });
      });
    }
  }

  const eventStudies: EventStudyState[] = [];
  let eventStudiesRepresentable = true;
  const evMember = member(root, 'eventStudies');
  if (evMember && nodeValue(evMember.value) !== null) {
    const arr = asArray(evMember.value);
    if (!arr) {
      eventStudiesRepresentable = false;
      b.addSourceOnly(
        'eventStudies',
        ['eventStudies'],
        evMember,
        evMember.value,
        'eventStudies must be a list; kept as written.',
      );
    } else {
      const assigned = registry.assign(
        'eventStudy',
        arr.items.map((it) => keyOf(it.value)),
      );
      registry = assigned.next;
      arr.items.forEach((it, i) => {
        const uid = assigned.ids[i];
        const path: JsonPath = ['eventStudies', i];
        const obj = asObject(it.value);
        const v = obj ? (nodeValue(obj) as Record<string, unknown>) : null;
        const dups = obj ? b.checkKeys(obj, KNOWN_KEYS.eventStudy, path, uid) : new Set<string>();
        const ok =
          !!v &&
          dups.size === 0 &&
          typeof (v['id'] ?? '') === 'string' &&
          typeof (v['event'] ?? '') === 'string' &&
          typeof (v['side'] ?? 'long') === 'string' &&
          isIntList(v['horizons'] ?? []) &&
          (v['onset'] == null || typeof v['onset'] === 'boolean');
        if (!ok)
          b.addSourceOnly(
            uid,
            path,
            null,
            it.value,
            `Event study ${i + 1} is not in the modelled shape; kept as written.`,
          );
        eventStudies.push({
          id: uid,
          index: i,
          path,
          eventStudyId: typeof v?.['id'] === 'string' ? v['id'] : '',
          event: typeof v?.['event'] === 'string' ? v['event'] : '',
          side: typeof v?.['side'] === 'string' ? v['side'] : 'long',
          horizons: isIntList(v?.['horizons']) ? (v?.['horizons'] as number[]) : [],
          onset: typeof v?.['onset'] === 'boolean' ? v['onset'] : null,
          representable: ok,
        });
      });
    }
  }

  return {
    text,
    error: null,
    value,
    visualAvailable: true,
    fields,
    featureSets,
    featureSetsRepresentable: featureSetsRepresentable && !dupRoot.has('features'),
    learners,
    learnersRepresentable,
    ensembles,
    ensemblesRepresentable,
    eventStudies,
    eventStudiesRepresentable,
    sourceOnly: b.sourceOnly,
    registry,
  };
}

function ancestorsOk(ok: Record<string, boolean>, path: JsonPath): boolean {
  for (let i = 1; i < path.length; i++) if (ok[path.slice(0, i).join('.')] === false) return false;
  return true;
}

function nodeAtObj(root: JsonObjectNode, path: JsonPath): JsonNode | undefined {
  let cur: JsonNode | undefined = root;
  for (const seg of path) {
    const o = asObject(cur);
    if (!o || typeof seg !== 'string') return undefined;
    cur = member(o, seg)?.value;
  }
  return cur;
}

function emptyLearner(id: string, index: number, path: JsonPath): LearnerState {
  return {
    id,
    index,
    path,
    learnerId: '',
    type: '',
    params: {},
    incompatible: [],
    search: null,
    searchSourceOnly: false,
    preprocess: null,
    preprocessSourceOnly: false,
    representable: false,
  };
}

function keyOf(node: JsonNode): string | null {
  if (node.kind !== 'object') return null;
  const v = nodeValue(node) as Record<string, unknown>;
  return typeof v['id'] === 'string' ? v['id'] : null;
}

function readSearch(node: JsonNode, spec: LearnerSpec | undefined): SearchState | null {
  const obj = asObject(node);
  if (!obj) return null;
  const v = nodeValue(obj) as Record<string, unknown>;
  if (Object.keys(v).some((k) => !(KNOWN_KEYS.search as readonly string[]).includes(k)))
    return null;
  if (new Set(obj.members.map((m) => m.key)).size !== obj.members.length) return null;
  const mode = v['mode'] ?? 'grid';
  if (mode !== 'grid' && mode !== 'random' && mode !== 'halving' && mode !== 'tpe') return null;
  const budget = v['budget'] ?? null;
  if (budget !== null && !(typeof budget === 'number' && Number.isInteger(budget))) return null;
  const opt = (k: string, integer: boolean): number | null | undefined => {
    const x = v[k];
    if (x === undefined || x === null) return null;
    if (typeof x !== 'number' || !Number.isFinite(x) || (integer && !Number.isInteger(x)))
      return undefined;
    return x;
  };
  const innerFolds = opt('innerFolds', true);
  const seeds = opt('seeds', true);
  const eta = opt('eta', true);
  const patience = opt('patience', true);
  const minImprovement = opt('minImprovement', false);
  if ([innerFolds, seeds, eta, patience, minImprovement].some((x) => x === undefined)) return null;
  // The adaptive-only keys on a grid/random search are refused by the engine: show the search as source.
  const adaptive = mode === 'halving' || mode === 'tpe';
  if (!adaptive && [innerFolds, seeds, eta, patience, minImprovement].some((x) => x !== null))
    return null;
  const space = v['space'] ?? {};
  if (!space || typeof space !== 'object' || Array.isArray(space)) return null;
  const out: Record<string, number[]> = {};
  for (const [k, list] of Object.entries(space as Record<string, unknown>)) {
    if (!isNumberList(list)) return null;
    if (spec && !spec.parameters.some((p) => p.name === k)) return null;
    out[k] = list as number[];
  }
  const state: SearchState = { mode, budget: budget as number | null, space: out };
  if (adaptive) {
    state.innerFolds = innerFolds ?? null;
    state.seeds = seeds ?? null;
    state.eta = eta ?? null;
    state.patience = patience ?? null;
    state.minImprovement = minImprovement ?? null;
  }
  return state;
}

const PREPROCESS_KEYS = ['impute', 'winsorize', 'scale', 'selectTopK'];

function readPreprocess(node: JsonNode): PreprocessState | null {
  const obj = asObject(node);
  if (!obj) return null;
  if (new Set(obj.members.map((m) => m.key)).size !== obj.members.length) return null;
  const v = nodeValue(obj) as Record<string, unknown>;
  if (Object.keys(v).some((k) => !PREPROCESS_KEYS.includes(k))) return null;
  const str = (k: string): string | null | undefined =>
    v[k] == null ? null : typeof v[k] === 'string' ? (v[k] as string) : undefined;
  const num = (k: string, integer: boolean): number | null | undefined =>
    v[k] == null
      ? null
      : typeof v[k] === 'number' && (!integer || Number.isInteger(v[k]))
        ? (v[k] as number)
        : undefined;
  const impute = str('impute');
  const scale = str('scale');
  const winsorize = num('winsorize', false);
  const selectTopK = num('selectTopK', true);
  if ([impute, scale, winsorize, selectTopK].some((x) => x === undefined)) return null;
  return {
    impute: impute ?? null,
    winsorize: winsorize ?? null,
    scale: scale ?? null,
    selectTopK: selectTopK ?? null,
  };
}

function isStringList(v: unknown): boolean {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function isNumberList(v: unknown): boolean {
  return Array.isArray(v) && v.every((x) => typeof x === 'number' && Number.isFinite(x));
}

function isIntList(v: unknown): boolean {
  return Array.isArray(v) && v.every((x) => typeof x === 'number' && Number.isInteger(x));
}

function describe(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'a list';
  if (typeof v === 'object') return 'an object';
  if (typeof v === 'string') return `text "${v.length > 24 ? `${v.slice(0, 24)}…` : v}"`;
  return `${typeof v} ${String(v)}`;
}

function expectation(spec: FieldSpec): string {
  switch (spec.kind) {
    case 'integer':
      return 'expects a whole number';
    case 'number':
      return 'expects a number';
    case 'date':
      return 'expects an ISO UTC date';
    case 'stringList':
      return 'expects a list of text';
    default:
      return 'expects text';
  }
}

export function fieldById(model: StudyModel, id: string): FieldState | undefined {
  return model.fields.find((f) => f.id === id);
}

export function fieldByPath(model: StudyModel, path: JsonPath): FieldState | undefined {
  const key = path.join('.');
  return model.fields.find((f) => f.path.join('.') === key);
}

// ── Normalized plan ─────────────────────────────────────────────────────────

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort())
      out[k] = sortKeys((v as Record<string, unknown>)[k]);
    return out;
  }
  return v;
}

function normDate(v: unknown): unknown {
  return typeof v === 'string' && isIsoDate(v) ? canonicalUtc(isoToUtcMillis(v)) : v;
}

/**
 * The resolved document: every default applied, learner parameters resolved for their type, dates canonical
 * UTC, keys sorted; unknown (advanced) nodes carried unchanged. Two documents with the same normalized plan
 * describe the same study, however they are written. Null when the text does not parse.
 */
export function normalizeStudy(
  text: string,
  opts: BuildOptions = {},
): Record<string, unknown> | null {
  const p = parseJsonSource(text);
  if (!p.root || p.root.kind !== 'object') return null;
  const specs = opts.learners?.length ? opts.learners : FALLBACK_LEARNERS;
  const doc = structuredClone(nodeValue(p.root)) as Record<string, unknown>;
  const obj = (k: string, parent: Record<string, unknown> = doc): Record<string, unknown> => {
    const cur = parent[k];
    if (cur && typeof cur === 'object' && !Array.isArray(cur))
      return cur as Record<string, unknown>;
    if (cur === undefined) {
      parent[k] = {};
      return parent[k] as Record<string, unknown>;
    }
    return {} as Record<string, unknown>; // not an object: left as written (source-only)
  };
  for (const spec of ALL_FIELDS) {
    let parent: Record<string, unknown> = doc;
    for (const seg of spec.path.slice(0, -1)) parent = obj(seg as string, parent);
    const key = spec.path[spec.path.length - 1] as string;
    if (parent[key] === undefined && spec.default !== undefined) parent[key] = spec.default;
    if (spec.kind === 'date') parent[key] = normDate(parent[key]);
    if (parent[key] === undefined || (parent[key] === null && spec.nullable)) delete parent[key];
  }
  const features = obj('features');
  if (features['sets'] === undefined) features['sets'] = {};
  if (Array.isArray(doc['learners'])) {
    doc['learners'] = (doc['learners'] as unknown[]).map((l) => {
      if (!l || typeof l !== 'object' || Array.isArray(l)) return l;
      const learner = { ...(l as Record<string, unknown>) };
      const spec = specs.find((s) => s.type === learner['type']);
      if (spec)
        for (const p of spec.parameters)
          if ((learner[p.name] === undefined || learner[p.name] === null) && !isOptionalParam(p))
            learner[p.name] = p.default;
      for (const k of LEARNER_PARAMS) if (learner[k] === null) delete learner[k];
      if (learner['search'] === null) delete learner['search'];
      if (learner['search'] && typeof learner['search'] === 'object') {
        const s = { ...(learner['search'] as Record<string, unknown>) };
        if (s['mode'] === undefined) s['mode'] = 'grid';
        if (s['budget'] === null) delete s['budget'];
        learner['search'] = s;
      }
      return learner;
    });
  } else if (doc['learners'] === undefined) {
    doc['learners'] = [];
  }
  for (const k of ['ensembles', 'eventStudies']) if (doc[k] === null) delete doc[k];
  if (Array.isArray(doc['eventStudies'])) {
    doc['eventStudies'] = (doc['eventStudies'] as unknown[]).map((e) => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return e;
      const ev = { ...(e as Record<string, unknown>) };
      if (ev['side'] === undefined) ev['side'] = 'long';
      if (ev['onset'] === undefined || ev['onset'] === null) ev['onset'] = true;
      return ev;
    });
  }
  if (Array.isArray(doc['ensembles'])) {
    doc['ensembles'] = (doc['ensembles'] as unknown[]).map((e) => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return e;
      const en = { ...(e as Record<string, unknown>) };
      if (en['weights'] === null) delete en['weights'];
      return en;
    });
  }
  return sortKeys(doc) as Record<string, unknown>;
}

/** Canonical JSON of the normalized plan (stable for equality and hashing). */
export function normalizedPlanJson(text: string, opts: BuildOptions = {}): string | null {
  const n = normalizeStudy(text, opts);
  return n ? JSON.stringify(n) : null;
}

/** The text of every source-only node, by id — the bytes a round trip must keep. */
export function sourceOnlySnapshot(model: StudyModel): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of model.sourceOnly) out[n.id] = n.text;
  return out;
}

/** The node a diagnostic path points at: a field, a collection entry or a source-only node (for inline display). */
export function nodeIdForDiagnostic(model: StudyModel, enginePath: string): string | null {
  const so = model.sourceOnly.find(
    (n) =>
      enginePath === n.enginePath ||
      enginePath.startsWith(`${n.enginePath}.`) ||
      enginePath.startsWith(`${n.enginePath}[`),
  );
  if (so) return so.id;
  const f = model.fields.find((x) => toEnginePath(x.path) === enginePath);
  if (f) return f.id;
  const learner = /^\$\.learners\[(\d+)\]/.exec(enginePath);
  if (learner) return model.learners[Number(learner[1])]?.id ?? null;
  const ens = /^\$\.ensembles\[(\d+)\]/.exec(enginePath);
  if (ens) return model.ensembles[Number(ens[1])]?.id ?? null;
  const ev = /^\$\.eventStudies\[(\d+)\]/.exec(enginePath);
  if (ev) return model.eventStudies[Number(ev[1])]?.id ?? null;
  const set = /^\$\.features\.sets\.([^.[]+)/.exec(enginePath);
  if (set) return model.featureSets.find((s) => s.name === set[1])?.id ?? null;
  return null;
}
