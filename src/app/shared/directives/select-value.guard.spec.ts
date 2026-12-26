import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

import { parseTemplate } from '@angular/compiler';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * No template may bind `[value]` (or `[attr.value]`) on a `<select>` whose options are rendered later than the select:
 * options from `@for` / `*ngFor` / `@if` / `@switch`, or with a bound `[value]` of their own. The browser drops the
 * value and shows the first option while the component uses another. Use `[appSelectValue]` (SelectValueDirective);
 * `[selected]` on every such option is accepted too.
 */

/** Files allowed to keep the pattern for now, with the reason. Empty: keep it that way. */
const EXCEPTIONS: Readonly<Record<string, string>> = {};

const CHILD_KEYS = ['children', 'branches', 'groups', 'cases', 'empty'] as const;
const childrenOf = (n: any): any[] =>
  CHILD_KEYS.flatMap((k) => (n[k] ? (Array.isArray(n[k]) ? n[k] : [n[k]]) : []));

/** Lines (from 1, in the template) of the selects that show the wrong option. */
function badSelects(template: string): number[] {
  const bad: number[] = [];
  const has = (n: any, name: string): boolean => n.inputs.some((i: any) => i.name === name);
  const isElement = (n: any, name: string): boolean => n.name === name && Array.isArray(n.inputs);

  /** An option that does not exist, or has no value yet, when the select's own bindings are set. */
  const lateOption = (n: any, late: boolean): boolean => {
    if (isElement(n, 'option')) return (late || has(n, 'value')) && !has(n, 'selected');
    // `<optgroup>` is the only element that may sit in between; anything else is control flow or `*ngFor`.
    const nested = late || !isElement(n, 'optgroup');
    return childrenOf(n).some((c) => lateOption(c, nested));
  };
  const visit = (n: any): void => {
    if (isElement(n, 'select') && has(n, 'value')) {
      if (n.children.some((c: any) => lateOption(c, false))) bad.push(n.sourceSpan.start.line + 1);
    }
    childrenOf(n).forEach(visit);
  };
  parseTemplate(template, 'template.html').nodes.forEach(visit);
  return bad;
}

/** The templates of a source file: the file itself, or each inline `@Component({ template })`. */
function templatesOf(file: string, text: string): { template: string; line: number }[] {
  if (file.endsWith('.html')) return [{ template: text, line: 0 }];
  const out: { template: string; line: number }[] = [];
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const visit = (n: ts.Node): void => {
    if (
      ts.isPropertyAssignment(n) &&
      n.name.getText(sf) === 'template' &&
      ts.isDecorator(n.parent.parent.parent)
    ) {
      // An interpolated template literal is read as source: its `${…}` parts are never a select's options.
      const init = n.initializer;
      out.push({
        template: ts.isStringLiteralLike(init) ? init.text : init.getText(sf).slice(1, -1),
        line: sf.getLineAndCharacterOfPosition(init.getStart(sf)).line,
      });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return /\.(ts|html)$/.test(p) && !p.endsWith('.spec.ts') ? [p] : [];
  });
}

describe('a select shows the value in use', () => {
  it('no template sets [value] before its options exist', () => {
    const root = join(__dirname, '..', '..');
    const offenders: string[] = [];
    let total = 0;
    for (const file of sources(root)) {
      const text = readFileSync(file, 'utf8');
      if (!text.includes('<select')) continue;
      total += text.split('<select').length - 1;
      if (!/\[(attr\.)?value\]|bind-value/.test(text)) continue;
      const rel = relative(root, file);
      for (const t of templatesOf(file, text)) {
        if (rel in EXCEPTIONS) continue;
        for (const line of badSelects(t.template)) offenders.push(`${rel}:${line + t.line}`);
      }
    }
    expect(total, 'the scan reads the templates').toBeGreaterThan(300);
    expect(offenders, 'use [appSelectValue] instead of [value] on these selects').toEqual([]);
    // Parsing every template takes about 2 s, and 8 s on a busy laptop: past the default 5 s limit.
  }, 60_000);

  it.each([
    [
      '@for',
      '<select [value]="v">@for (o of os; track o) {<option [value]="o">x</option>}</select>',
    ],
    ['*ngFor', '<select [value]="v"><option *ngFor="let o of os" [value]="o">x</option></select>'],
    [
      '[value] after other attributes, options in an optgroup inside @if',
      '<select class="a" (change)="c()" [disabled]="d" [value]="v"><option value="">-</option>@if (a) {<optgroup label="g"><option value="1">x</option></optgroup>}</select>',
    ],
    ['bound values without a loop', '<select [value]="v"><option [value]="7">x</option></select>'],
    [
      '[attr.value]',
      '<select [attr.value]="v">@for (o of os; track o) {<option [value]="o">x</option>}</select>',
    ],
    [
      '[selected] on only some options',
      '<select [value]="v">@for (o of os; track o) {<option [value]="o" [selected]="o === v">x</option>}@if (a) {<option [value]="v">x</option>}</select>',
    ],
    [
      'a select nested in control flow',
      '@if (a) {} @else {<p>@switch (b) {@case (1) {<select [value]="v">@for (o of os; track o) {<option>x</option>}</select>}}</p>}',
    ],
  ])('catches %s', (_, template) => {
    expect(badSelects(template)).toEqual([1]);
  });

  it.each([
    [
      'appSelectValue',
      '<select [appSelectValue]="v">@for (o of os; track o) {<option [value]="o">x</option>}</select>',
    ],
    [
      'literal options',
      '<select [value]="v"><option value="">-</option><option value="a">x</option></select>',
    ],
    [
      '[selected] on each',
      '<select [value]="v">@for (o of os; track o) {<option [value]="o" [selected]="o === v">x</option>}</select>',
    ],
    [
      'ngModel',
      '<select [ngModel]="v">@for (o of os; track o) {<option [value]="o">x</option>}</select>',
    ],
  ])('accepts %s', (_, template) => {
    expect(badSelects(template)).toEqual([]);
  });
});
