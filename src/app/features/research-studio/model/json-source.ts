/**
 * Lossless JSON source model for the study document (plan §1 "Editing modes").
 *
 * The engine reads the study document with comments skipped and trailing commas allowed
 * (`StudyDocumentParser.ReadOptions`), so the console must too. This parser keeps the exact source
 * span of every key and value, and the edit functions below change ONLY the span they touch: every
 * other byte — comments, spacing, number spelling (`1.50`), key order, unknown or advanced nodes —
 * survives an edit made in the visual editor. That is what lets the visual and source editors share
 * one document without either discarding the other's work.
 */

export type JsonPathSegment = string | number;
export type JsonPath = readonly JsonPathSegment[];

interface Span {
  /** Offset of the first character of the value. */
  start: number;
  /** Offset just past the last character of the value. */
  end: number;
}

export interface JsonObjectNode extends Span {
  kind: 'object';
  members: JsonMember[];
}

export interface JsonMember {
  key: string;
  /** Span of the quoted key, quotes included. */
  keyStart: number;
  keyEnd: number;
  value: JsonNode;
  /** Offset of the comma after the value, or -1. */
  comma: number;
}

export interface JsonArrayNode extends Span {
  kind: 'array';
  items: JsonItem[];
}

export interface JsonItem {
  value: JsonNode;
  /** Offset of the comma after the value, or -1. */
  comma: number;
}

export interface JsonScalarNode extends Span {
  kind: 'string' | 'number' | 'boolean' | 'null';
  value: string | number | boolean | null;
}

export type JsonNode = JsonObjectNode | JsonArrayNode | JsonScalarNode;

export interface JsonSyntaxError {
  message: string;
  offset: number;
  /** 1-based. */
  line: number;
  /** 1-based. */
  column: number;
}

export interface ParsedJson {
  text: string;
  root: JsonNode | null;
  error: JsonSyntaxError | null;
}

const MAX_DEPTH = 256;

export function lineColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  const end = Math.min(Math.max(offset, 0), text.length);
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: end - lineStart + 1 };
}

class JsonSourceParser {
  private pos = 0;
  constructor(private readonly text: string) {}

  parse(): ParsedJson {
    try {
      this.skip();
      if (this.pos >= this.text.length) this.fail('The document is empty.');
      const root = this.value(0);
      this.skip();
      if (this.pos < this.text.length) this.fail('Unexpected text after the document.');
      return { text: this.text, root, error: null };
    } catch (e) {
      if (e instanceof ParseFailure) {
        const { line, column } = lineColumn(this.text, e.offset);
        return {
          text: this.text,
          root: null,
          error: { message: e.message, offset: e.offset, line, column },
        };
      }
      throw e;
    }
  }

  private fail(message: string, at = this.pos): never {
    throw new ParseFailure(message, at);
  }

  /** Whitespace and comments (`//` to end of line, `/* … *\/`). */
  private skip(): void {
    const t = this.text;
    for (;;) {
      const c = t.charCodeAt(this.pos);
      if (c === 32 || c === 9 || c === 10 || c === 13 || c === 0xfeff) {
        this.pos++;
      } else if (c === 47 && t.charCodeAt(this.pos + 1) === 47) {
        const nl = t.indexOf('\n', this.pos);
        this.pos = nl < 0 ? t.length : nl;
      } else if (c === 47 && t.charCodeAt(this.pos + 1) === 42) {
        const close = t.indexOf('*/', this.pos + 2);
        if (close < 0) this.fail('Unterminated comment.');
        this.pos = close + 2;
      } else {
        return;
      }
    }
  }

  private value(depth: number): JsonNode {
    if (depth > MAX_DEPTH) this.fail('The document is nested too deeply.');
    const c = this.text[this.pos];
    if (c === '{') return this.object(depth);
    if (c === '[') return this.array(depth);
    if (c === '"') {
      const start = this.pos;
      const value = this.string();
      return { kind: 'string', start, end: this.pos, value };
    }
    if (c === '-' || (c >= '0' && c <= '9')) return this.number();
    for (const [word, value] of [
      ['true', true],
      ['false', false],
      ['null', null],
    ] as const) {
      if (this.text.startsWith(word, this.pos)) {
        const start = this.pos;
        this.pos += word.length;
        return { kind: value === null ? 'null' : 'boolean', start, end: this.pos, value };
      }
    }
    return this.fail(
      c === undefined ? 'Unexpected end of the document.' : `Unexpected character '${c}'.`,
    );
  }

  private object(depth: number): JsonObjectNode {
    const start = this.pos;
    this.pos++; // {
    const members: JsonMember[] = [];
    this.skip();
    while (this.text[this.pos] !== '}') {
      if (this.text[this.pos] !== '"')
        this.fail(this.pos >= this.text.length ? 'Unterminated object.' : 'Expected a quoted key.');
      const keyStart = this.pos;
      const key = this.string();
      const keyEnd = this.pos;
      this.skip();
      if (this.text[this.pos] !== ':') this.fail("Expected ':' after the key.");
      this.pos++;
      this.skip();
      const value = this.value(depth + 1);
      this.skip();
      let comma = -1;
      if (this.text[this.pos] === ',') {
        comma = this.pos;
        this.pos++;
        this.skip();
      } else if (this.text[this.pos] !== '}') {
        this.fail(this.pos >= this.text.length ? 'Unterminated object.' : "Expected ',' or '}'.");
      }
      members.push({ key, keyStart, keyEnd, value, comma });
    }
    this.pos++; // }
    return { kind: 'object', start, end: this.pos, members };
  }

  private array(depth: number): JsonArrayNode {
    const start = this.pos;
    this.pos++; // [
    const items: JsonItem[] = [];
    this.skip();
    while (this.text[this.pos] !== ']') {
      if (this.pos >= this.text.length) this.fail('Unterminated array.');
      const value = this.value(depth + 1);
      this.skip();
      let comma = -1;
      if (this.text[this.pos] === ',') {
        comma = this.pos;
        this.pos++;
        this.skip();
      } else if (this.text[this.pos] !== ']') {
        this.fail(this.pos >= this.text.length ? 'Unterminated array.' : "Expected ',' or ']'.");
      }
      items.push({ value, comma });
    }
    this.pos++; // ]
    return { kind: 'array', start, end: this.pos, items };
  }

  private string(): string {
    const start = this.pos;
    this.pos++; // opening quote
    const t = this.text;
    for (;;) {
      const c = t.charCodeAt(this.pos);
      if (Number.isNaN(c)) this.fail('Unterminated string.', start);
      if (c === 34) break; // "
      if (c < 0x20) this.fail('Control character in a string.');
      if (c === 92) {
        const e = t[this.pos + 1];
        if (e === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(t.slice(this.pos + 2, this.pos + 6)))
            this.fail('Invalid \\u escape.');
          this.pos += 6;
          continue;
        }
        if (!e || !'"\\/bfnrt'.includes(e)) this.fail('Invalid escape.');
        this.pos += 2;
        continue;
      }
      this.pos++;
    }
    this.pos++; // closing quote
    return JSON.parse(t.slice(start, this.pos)) as string;
  }

  private number(): JsonScalarNode {
    const start = this.pos;
    const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(
      this.text.slice(start, start + 400),
    );
    if (!m) this.fail('Invalid number.');
    this.pos += m[0].length;
    const next = this.text[this.pos];
    if (next !== undefined && /[0-9A-Za-z_.]/.test(next)) this.fail('Invalid number.');
    return { kind: 'number', start, end: this.pos, value: Number(m[0]) };
  }
}

class ParseFailure extends Error {
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(message);
  }
}

export function parseJsonSource(text: string): ParsedJson {
  return new JsonSourceParser(text).parse();
}

/** The plain value of a node (objects keep the LAST duplicate key, as System.Text.Json does). */
export function nodeValue(node: JsonNode): unknown {
  switch (node.kind) {
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const m of node.members) out[m.key] = nodeValue(m.value);
      return out;
    }
    case 'array':
      return node.items.map((i) => nodeValue(i.value));
    default:
      return node.value;
  }
}

/** The member of `key` (the last one, when the key is duplicated). */
export function memberOf(node: JsonObjectNode, key: string): JsonMember | undefined {
  for (let i = node.members.length - 1; i >= 0; i--)
    if (node.members[i].key === key) return node.members[i];
  return undefined;
}

export function nodeAt(root: JsonNode | null, path: JsonPath): JsonNode | undefined {
  let cur: JsonNode | undefined = root ?? undefined;
  for (const seg of path) {
    if (!cur) return undefined;
    if (typeof seg === 'number') {
      if (cur.kind !== 'array') return undefined;
      cur = cur.items[seg]?.value;
    } else {
      if (cur.kind !== 'object') return undefined;
      cur = memberOf(cur, seg)?.value;
    }
  }
  return cur;
}

/** Engine diagnostic path (`$.learners[1].l2`, `$.features.sets.control`) for a JSON path. */
export function toEnginePath(path: JsonPath): string {
  let s = '$';
  for (const seg of path) s += typeof seg === 'number' ? `[${seg}]` : `.${seg}`;
  return s;
}

/** Parses an engine diagnostic path back into segments (`$.a.b[2].c` → ['a','b',2,'c']). */
export function fromEnginePath(enginePath: string): JsonSegmentList {
  const out: JsonPathSegment[] = [];
  const re = /\.([^.[\]]+)|\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(enginePath))) out.push(m[1] !== undefined ? m[1] : Number(m[2]));
  return out;
}
type JsonSegmentList = JsonPathSegment[];

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => deepEqual(x, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao);
  const bk = Object.keys(bo);
  return (
    ak.length === bk.length &&
    ak.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && deepEqual(ao[k], bo[k]))
  );
}

// ── Formatting ──────────────────────────────────────────────────────────────

/** The document's indent unit: the first indented line's leading whitespace, else two spaces. */
export function detectIndentUnit(text: string): string {
  const m = /\n([ \t]+)\S/.exec(text);
  if (!m) return '  ';
  const ws = m[1];
  return ws.startsWith('\t') ? '\t' : ws.length >= 2 && ws.length <= 8 ? ws : '  ';
}

function lineStartOf(text: string, offset: number): number {
  const nl = text.lastIndexOf('\n', offset - 1);
  return nl + 1;
}

/** Leading whitespace of the line holding `offset`. */
export function indentAt(text: string, offset: number): string {
  const ls = lineStartOf(text, offset);
  return /^[ \t]*/.exec(text.slice(ls))?.[0] ?? '';
}

function isScalar(v: unknown): boolean {
  return v === null || typeof v !== 'object';
}

/**
 * Serialises a value for insertion at a position indented by `indent`: objects one key per line, short
 * scalar arrays on one line (`["a", "b"]`), so a visual edit reads like hand-written JSON.
 */
export function formatJsonValue(value: unknown, unit: string, indent: string): string {
  if (value === undefined) return 'null';
  if (isScalar(value)) return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (value.every(isScalar)) {
      const inline = `[${value.map((v) => JSON.stringify(v) ?? 'null').join(', ')}]`;
      if (inline.length <= 72) return inline;
    }
    const inner = indent + unit;
    return `[\n${value.map((v) => inner + formatJsonValue(v, unit, inner)).join(',\n')}\n${indent}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, v]) => v !== undefined,
  );
  if (entries.length === 0) return '{}';
  const inner = indent + unit;
  return `{\n${entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${formatJsonValue(v, unit, inner)}`).join(',\n')}\n${indent}}`;
}

// ── Edits ───────────────────────────────────────────────────────────────────

export class JsonEditError extends Error {}

function parsedOrThrow(text: string): JsonNode {
  const p = parseJsonSource(text);
  if (!p.root)
    throw new JsonEditError(`The document does not parse: ${p.error?.message ?? 'unknown error'}`);
  return p.root;
}

function splice(text: string, start: number, end: number, insert: string): string {
  return text.slice(0, start) + insert + text.slice(end);
}

/** True when the rest of the line after `offset` is only whitespace or a `//` comment. */
function restOfLineIsTrivia(text: string, offset: number): boolean {
  const nl = text.indexOf('\n', offset);
  const rest = text.slice(offset, nl < 0 ? text.length : nl);
  return /^[ \t]*(?:\/\*.*?\*\/[ \t]*)*(?:\/\/.*)?\r?$/.test(rest);
}

function endOfLine(text: string, offset: number): number {
  const nl = text.indexOf('\n', offset);
  if (nl < 0) return text.length;
  return text[nl - 1] === '\r' ? nl - 1 : nl;
}

/** Whether the container is written over several lines (members on their own lines). */
function isMultiline(text: string, node: JsonObjectNode | JsonArrayNode): boolean {
  return text.slice(node.start, node.end).includes('\n');
}

/**
 * Appends an entry (`"key": value` for an object, `value` for an array) to a container, matching its layout:
 * on its own line in a multi-line container (after any trailing `//` comment of the previous entry), inline
 * otherwise, and keeping a trailing comma style that the engine accepts.
 */
function appendEntry(
  text: string,
  node: JsonObjectNode | JsonArrayNode,
  entry: (indent: string) => string,
): string {
  const unit = detectIndentUnit(text);
  const containerIndent = indentAt(text, node.start);
  const entries = node.kind === 'object' ? node.members : node.items;
  if (entries.length === 0) {
    const inner = text.slice(node.start + 1, node.end - 1);
    const childIndent = containerIndent + unit;
    if (/^\s*$/.test(inner)) {
      return splice(
        text,
        node.start + 1,
        node.end - 1,
        `\n${childIndent}${entry(childIndent)}\n${containerIndent}`,
      );
    }
    // Only comments inside: put the entry first, keep the comments after it.
    return splice(text, node.start + 1, node.start + 1, `\n${childIndent}${entry(childIndent)}`);
  }
  const last = entries[entries.length - 1];
  const lastStart = node.kind === 'object' ? (last as JsonMember).keyStart : last.value.start;
  if (!isMultiline(text, node)) {
    if (last.comma >= 0) return splice(text, last.comma + 1, last.comma + 1, ` ${entry('')}`);
    return splice(text, last.value.end, last.value.end, `, ${entry('')}`);
  }
  const ownLine = /^[ \t]*$/.test(text.slice(lineStartOf(text, lastStart), lastStart));
  const childIndent = ownLine ? indentAt(text, lastStart) : containerIndent + unit;
  if (last.comma >= 0) {
    const at = restOfLineIsTrivia(text, last.comma + 1)
      ? endOfLine(text, last.comma + 1)
      : last.comma + 1;
    return splice(text, at, at, `\n${childIndent}${entry(childIndent)}`);
  }
  // Comma right after the value; the new entry after any comment that ends the line.
  const withComma = splice(text, last.value.end, last.value.end, ',');
  const after = last.value.end + 1;
  const at = restOfLineIsTrivia(withComma, after) ? endOfLine(withComma, after) : after;
  return splice(withComma, at, at, `\n${childIndent}${entry(childIndent)}`);
}

/**
 * Removes entry `index` of a container together with its separator. A line that held only the entry goes
 * with it; comments elsewhere stay.
 */
function removeEntry(text: string, node: JsonObjectNode | JsonArrayNode, index: number): string {
  const entries = node.kind === 'object' ? node.members : node.items;
  const e = entries[index];
  if (!e) return text;
  const start = node.kind === 'object' ? (e as JsonMember).keyStart : e.value.start;
  const isLast = index === entries.length - 1;
  if (isLast) {
    if (index === 0) {
      // The only entry: leave an empty container in the same layout style.
      return splice(text, node.start + 1, node.end - 1, '');
    }
    const prev = entries[index - 1];
    // From just after the previous value (its comma goes) to after this entry (and its own trailing comma).
    let end = e.comma >= 0 ? e.comma + 1 : e.value.end;
    if (
      restOfLineIsTrivia(text, end) &&
      !/^[ \t]*\/[/*]/.test(text.slice(end, endOfLine(text, end)))
    )
      end = endOfLine(text, end);
    // Keep a trailing comma style when the removed entry had one.
    const keepComma = e.comma >= 0;
    const from = prev.comma >= 0 ? prev.comma + (keepComma ? 1 : 0) : prev.value.end;
    const cut = text.slice(from, start);
    // Preserve comments between the previous entry and this one.
    const comments = cut.match(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g);
    const kept = comments ? ` ${comments.join(' ')}` : '';
    return splice(text, from, end, kept);
  }
  const next = entries[index + 1];
  const nextStart = node.kind === 'object' ? (next as JsonMember).keyStart : next.value.start;
  const ls = lineStartOf(text, start);
  const ownLine = /^[ \t]*$/.test(text.slice(ls, start));
  const afterComma = e.comma + 1;
  if (
    ownLine &&
    restOfLineIsTrivia(text, afterComma) &&
    !/^[ \t]*\/[/*]/.test(text.slice(afterComma, endOfLine(text, afterComma)))
  ) {
    // Whole line(s): from the line start through the newline after the comma.
    const nl = text.indexOf('\n', afterComma);
    return splice(text, ls, nl < 0 ? text.length : nl + 1, '');
  }
  // Inline: from the entry to the next entry, keeping whatever whitespace precedes the next entry's line.
  const between = text.slice(afterComma, nextStart);
  const ws = /^[ \t]*/.exec(between)?.[0] ?? '';
  return splice(text, start, afterComma + ws.length, '');
}

function nestedValue(path: JsonPath, from: number, value: unknown): unknown {
  let v = value;
  for (let i = path.length - 1; i >= from; i--) {
    const seg = path[i];
    if (typeof seg === 'number')
      throw new JsonEditError(`Cannot create array element [${seg}] that does not exist.`);
    v = { [seg]: v };
  }
  return v;
}

/**
 * Sets the value at `path`, creating missing object members (in the document's layout). An unchanged value
 * leaves the text untouched byte for byte — `1.50` stays `1.50`. Setting `undefined` removes the member
 * (the engine default applies again).
 */
export function setJsonValue(text: string, path: JsonPath, value: unknown): string {
  if (value === undefined) return removeJsonValue(text, path);
  const root = parsedOrThrow(text);
  if (path.length === 0) {
    if (deepEqual(nodeValue(root), value)) return text;
    const unit = detectIndentUnit(text);
    return splice(
      text,
      root.start,
      root.end,
      formatJsonValue(value, unit, indentAt(text, root.start)),
    );
  }
  let cur: JsonNode = root;
  for (let i = 0; i < path.length; i++) {
    const seg = path[i];
    const last = i === path.length - 1;
    if (typeof seg === 'number') {
      if (cur.kind !== 'array')
        throw new JsonEditError(`${toEnginePath(path.slice(0, i))} is not an array.`);
      const item: JsonItem | undefined = cur.items[seg];
      if (!item) {
        if (seg !== cur.items.length)
          throw new JsonEditError(
            `Index ${seg} is past the end of ${toEnginePath(path.slice(0, i))}.`,
          );
        const unit = detectIndentUnit(text);
        const created = nestedValue(path, i + 1, value);
        return appendEntry(text, cur, (indent) => formatJsonValue(created, unit, indent));
      }
      if (last) return replaceNode(text, item.value, value);
      cur = item.value;
    } else {
      if (cur.kind !== 'object')
        throw new JsonEditError(`${toEnginePath(path.slice(0, i))} is not an object.`);
      const m = memberOf(cur, seg);
      if (!m) {
        const unit = detectIndentUnit(text);
        const created = nestedValue(path, i + 1, value);
        return appendEntry(
          text,
          cur,
          (indent) => `${JSON.stringify(seg)}: ${formatJsonValue(created, unit, indent)}`,
        );
      }
      if (last) return replaceNode(text, m.value, value);
      cur = m.value;
    }
  }
  return text;
}

function replaceNode(text: string, node: JsonNode, value: unknown): string {
  if (deepEqual(nodeValue(node), value)) return text;
  const unit = detectIndentUnit(text);
  return splice(
    text,
    node.start,
    node.end,
    formatJsonValue(value, unit, indentAt(text, node.start)),
  );
}

/** Removes the member or array element at `path`; a missing path leaves the text unchanged. */
export function removeJsonValue(text: string, path: JsonPath): string {
  if (path.length === 0) throw new JsonEditError('Cannot remove the document root.');
  const root = parsedOrThrow(text);
  const parent = nodeAt(root, path.slice(0, -1));
  const seg = path[path.length - 1];
  if (!parent) return text;
  if (typeof seg === 'number') {
    if (parent.kind !== 'array' || !parent.items[seg]) return text;
    return removeEntry(text, parent, seg);
  }
  if (parent.kind !== 'object') return text;
  // Remove every duplicate of the key (from the last, so earlier offsets stay valid).
  let out = text;
  for (;;) {
    const p = nodeAt(parsedOrThrow(out), path.slice(0, -1));
    if (!p || p.kind !== 'object') return out;
    const idx = findLastIndex(p.members, (m) => m.key === seg);
    if (idx < 0) return out;
    out = removeEntry(out, p, idx);
  }
}

function findLastIndex<T>(arr: readonly T[], pred: (x: T) => boolean): number {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i])) return i;
  return -1;
}

/** Renames an object member's key in place (its value, comments and position are untouched). */
export function renameJsonKey(
  text: string,
  objectPath: JsonPath,
  oldKey: string,
  newKey: string,
): string {
  if (oldKey === newKey) return text;
  const root = parsedOrThrow(text);
  const obj = nodeAt(root, objectPath);
  if (!obj || obj.kind !== 'object')
    throw new JsonEditError(`${toEnginePath(objectPath)} is not an object.`);
  if (memberOf(obj, newKey)) throw new JsonEditError(`'${newKey}' already exists.`);
  const m = memberOf(obj, oldKey);
  if (!m) throw new JsonEditError(`'${oldKey}' does not exist.`);
  return splice(text, m.keyStart, m.keyEnd, JSON.stringify(newKey));
}

/** Appends `value` to the array at `arrayPath` (created when missing). */
export function appendJsonItem(text: string, arrayPath: JsonPath, value: unknown): string {
  const root = parsedOrThrow(text);
  const arr = nodeAt(root, arrayPath);
  if (!arr) return setJsonValue(text, arrayPath, [value]);
  if (arr.kind !== 'array') throw new JsonEditError(`${toEnginePath(arrayPath)} is not an array.`);
  const unit = detectIndentUnit(text);
  return appendEntry(text, arr, (indent) => formatJsonValue(value, unit, indent));
}

/** Swaps two array elements by exchanging their exact source text (each keeps its own bytes and comments). */
export function swapJsonItems(text: string, arrayPath: JsonPath, a: number, b: number): string {
  if (a === b) return text;
  const root = parsedOrThrow(text);
  const arr = nodeAt(root, arrayPath);
  if (!arr || arr.kind !== 'array')
    throw new JsonEditError(`${toEnginePath(arrayPath)} is not an array.`);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  const x = arr.items[lo]?.value;
  const y = arr.items[hi]?.value;
  if (!x || !y) throw new JsonEditError('Index out of range.');
  const xt = text.slice(x.start, x.end);
  const yt = text.slice(y.start, y.end);
  return text.slice(0, x.start) + yt + text.slice(x.end, y.start) + xt + text.slice(y.end);
}

/** The exact source text of the node at `path`, or null. */
export function sourceOf(text: string, path: JsonPath): string | null {
  const p = parseJsonSource(text);
  const n = nodeAt(p.root, path);
  return n ? text.slice(n.start, n.end) : null;
}
