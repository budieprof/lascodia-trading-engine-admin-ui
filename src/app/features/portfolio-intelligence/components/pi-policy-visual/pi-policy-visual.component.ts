import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import {
  childrenOf,
  displayValue,
  inputKind,
  isMemberKeyed,
  keyProblem,
  nodeTitle,
  orphanSourceOnly,
  parseFieldInput,
  rootNode,
  sourceOnlyIn,
} from '../../model/pi-author';
import type {
  PolicySourceOnlyNode,
  PolicyVisualEdit,
  PolicyVisualField,
  PolicyVisualModel,
  PolicyVisualNode,
} from '../../types/pi-author.types';

/** A DOM-safe id fragment of an engine node id (`alternatives/alternative-1/priority` → `alternatives-alternative-1-priority`). */
export function safeId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]+/g, '-');
}

/**
 * The visual half of the policy workspace, built ONLY from the engine's visual model (`PolicyVisualModel`): one form
 * per node (sections, collections, entries), each field typed by the schema with its bounds, allowed values and
 * default. It never edits text: every change is emitted as a `PolicyVisualEdit` (set / unset / add / remove / rename)
 * that the page sends to `POST policies/visual` and adopts only when the splice round trip is proven. Source-only nodes
 * (annotations, unknown keys, duplicates, wrong-typed values) are shown read-only with their exact bytes and a jump to
 * the source — the visual editor never offers to change them.
 */
@Component({
  selector: 'app-pi-policy-visual',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet],
  template: `
    @if (!model()) {
      <p class="muted small" role="status">
        The visual model appears when the source has been read by the engine.
      </p>
    } @else if (model()!.syntaxError; as e) {
      <p class="notice notice--bad small" role="alert" data-testid="pi-vis-syntax">
        The source has a syntax error (line {{ e.line }}, column {{ e.column }}): {{ e.message }} —
        fix it in source; the visual editor shows the policy again once it parses.
      </p>
    } @else if (root(); as r) {
      @if (problem()) {
        <p class="notice notice--bad small" role="alert" data-testid="pi-vis-problem">
          {{ problem() }}
        </p>
      }
      <ng-container
        [ngTemplateOutlet]="nodeTpl"
        [ngTemplateOutletContext]="{ $implicit: r, depth: 2 }"
      />
      @if (orphans().length) {
        <section class="node" aria-label="Other source-only nodes">
          <h4>Other source-only nodes</h4>
          <ng-container
            [ngTemplateOutlet]="onlyTpl"
            [ngTemplateOutletContext]="{ $implicit: orphans() }"
          />
        </section>
      }
    }

    <ng-template #nodeTpl let-node let-depth="depth">
      <section
        class="node"
        [class.node--absent]="!node.present"
        [attr.aria-labelledby]="'pvh-' + safe(node.id)"
        [attr.data-testid]="'pi-vis-node-' + safe(node.id)"
      >
        <div class="node__head">
          <span
            class="node__title"
            role="heading"
            [attr.aria-level]="depth > 6 ? 6 : depth"
            [id]="'pvh-' + safe(node.id)"
          >
            {{ title(node) }}
          </span>
          <code class="small muted">{{ node.enginePath }}</code>
          @if (node.line) {
            <button
              type="button"
              class="link-btn small"
              (click)="jumpLine.emit(node.line)"
              [attr.aria-label]="'line ' + node.line + ' — show ' + node.enginePath + ' in source'"
            >
              line {{ node.line }}
            </button>
          }
          <span class="grow"></span>
          @if (node.present && node.kind !== 'document' && !disabled()) {
            @if (node.key && !memberKeyed(node) && parentOf(node); as parent) {
              @if (!memberKeyedCollection(parent)) {
                <span class="rename">
                  <label class="sr-only" [for]="'pvr-' + safe(node.id)"
                    >New key for {{ node.key }}</label
                  >
                  <input
                    class="input input--key"
                    [id]="'pvr-' + safe(node.id)"
                    [value]="node.key"
                    #rn
                    [attr.data-testid]="'pi-vis-rename-input-' + safe(node.id)"
                  />
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="busy()"
                    (click)="rename(node, parent, rn.value)"
                    [attr.data-testid]="'pi-vis-rename-' + safe(node.id)"
                  >
                    Rename
                  </button>
                  @if (fieldError()[node.id + '.$rename']; as err) {
                    <span class="small bad" role="alert">{{ err }}</span>
                  }
                </span>
              }
            }
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="busy()"
              (click)="emit({ op: 'remove', nodeId: node.id })"
              [attr.aria-label]="'Remove ' + node.enginePath"
              [attr.data-testid]="'pi-vis-remove-' + safe(node.id)"
            >
              Remove
            </button>
          }
        </div>

        @if (!node.present) {
          <p class="small muted">
            Not written — {{ node.kind === 'collection' ? 'no entries' : 'the defaults apply' }}.
            @if (!disabled() && parentPresent(node)) {
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="busy()"
                (click)="addSection(node)"
                [attr.data-testid]="'pi-vis-add-section-' + safe(node.id)"
              >
                Add {{ last(node) }}
              </button>
            }
          </p>
        } @else {
          @if (node.fields.length) {
            <div class="fields">
              @for (f of node.fields; track f.name) {
                <div class="field" [class.field--unrepresentable]="!f.representable">
                  <label class="field__label" [for]="fid(node, f)">
                    {{ f.name }}
                    @if (f.required) {
                      <span class="req" aria-hidden="true"> *</span
                      ><span class="sr-only"> (required)</span>
                    }
                  </label>
                  @if (!f.representable) {
                    <span
                      class="small bad"
                      [attr.data-testid]="'pi-vis-unrep-' + safe(node.id) + '-' + f.name"
                    >
                      Written in a form the editor cannot represent ({{ f.problem }}) — source-only,
                      edit it in source.
                    </span>
                  } @else {
                    @switch (kind(f)) {
                      @case ('boolean') {
                        <input
                          type="checkbox"
                          [id]="fid(node, f)"
                          [checked]="f.effective === true"
                          [disabled]="disabled() || busy()"
                          (change)="commit(node, f, $any($event.target).checked)"
                          [attr.aria-describedby]="did(node, f)"
                          [attr.data-testid]="'pi-vis-f-' + safe(node.id) + '-' + f.name"
                        />
                      }
                      @case ('enum') {
                        <select
                          class="input"
                          [id]="fid(node, f)"
                          [disabled]="disabled() || busy()"
                          (change)="commit(node, f, $any($event.target).value)"
                          [attr.aria-describedby]="did(node, f)"
                          [attr.data-testid]="'pi-vis-f-' + safe(node.id) + '-' + f.name"
                        >
                          @if (!f.present) {
                            <option value="" selected>
                              {{
                                f.effective !== null
                                  ? 'default: ' + show(f.effective)
                                  : '— not set —'
                              }}
                            </option>
                          }
                          @for (a of f.allowed ?? []; track a) {
                            <option [value]="a" [selected]="f.present && f.value === a">
                              {{ a }}
                            </option>
                          }
                        </select>
                      }
                      @case ('enumList') {
                        <fieldset
                          class="checks"
                          [id]="fid(node, f)"
                          [attr.aria-describedby]="did(node, f)"
                        >
                          <legend class="sr-only">{{ f.name }}</legend>
                          @for (a of f.allowed ?? []; track a) {
                            <label class="small">
                              <input
                                type="checkbox"
                                [checked]="listHas(f, a)"
                                [disabled]="disabled() || busy()"
                                (change)="toggle(node, f, a, $any($event.target).checked)"
                                [attr.data-testid]="
                                  'pi-vis-f-' + safe(node.id) + '-' + f.name + '-' + a
                                "
                              />
                              {{ a }}
                            </label>
                          }
                        </fieldset>
                      }
                      @default {
                        <input
                          class="input"
                          [type]="kind(f) === 'number' || kind(f) === 'integer' ? 'number' : 'text'"
                          [attr.step]="
                            kind(f) === 'integer' ? 1 : kind(f) === 'number' ? 'any' : null
                          "
                          [attr.min]="f.min"
                          [attr.max]="f.max"
                          [id]="fid(node, f)"
                          [value]="f.present ? show(f.value) : ''"
                          [attr.placeholder]="
                            f.effective !== null && !f.present
                              ? 'default: ' + show(f.effective)
                              : kind(f) === 'datetime'
                                ? 'yyyy-MM-ddTHH:mm:ssZ'
                                : ''
                          "
                          [disabled]="disabled() || busy()"
                          (change)="commit(node, f, $any($event.target).value)"
                          [attr.aria-describedby]="did(node, f)"
                          [attr.aria-invalid]="!!fieldError()[node.id + '.' + f.name]"
                          [attr.data-testid]="'pi-vis-f-' + safe(node.id) + '-' + f.name"
                        />
                      }
                    }
                    @if (f.present && !f.required && !disabled()) {
                      <button
                        type="button"
                        class="btn btn-sm"
                        [disabled]="busy()"
                        (click)="emit({ op: 'unset', nodeId: node.id, field: f.name })"
                        [attr.aria-label]="'Unset ' + f.name + ' (the default applies)'"
                        [attr.data-testid]="'pi-vis-unset-' + safe(node.id) + '-' + f.name"
                      >
                        Unset
                      </button>
                    }
                  }
                  <span class="field__help small muted" [id]="did(node, f)">
                    {{ f.description }}{{ bounds(f)
                    }}{{
                      !f.present && f.effective !== null ? ' · default ' + show(f.effective) : ''
                    }}
                  </span>
                  @if (fieldError()[node.id + '.' + f.name]; as err) {
                    <span
                      class="small bad"
                      role="alert"
                      [attr.data-testid]="'pi-vis-ferr-' + safe(node.id) + '-' + f.name"
                      >{{ err }}</span
                    >
                  }
                </div>
              }
            </div>
          }

          @if (sourceOnly(node); as only) {
            @if (only.length) {
              <ng-container
                [ngTemplateOutlet]="onlyTpl"
                [ngTemplateOutletContext]="{ $implicit: only }"
              />
            }
          }

          @for (child of children(node); track child.id) {
            <ng-container
              [ngTemplateOutlet]="nodeTpl"
              [ngTemplateOutletContext]="{ $implicit: child, depth: depth + 1 }"
            />
          }

          @if (node.kind === 'collection' && !disabled()) {
            <div class="add-entry">
              <label class="small" [for]="'pva-' + safe(node.id)">
                New {{ node.entryKind ?? 'entry' }} key ({{ node.keyDescription ?? 'identifier' }})
              </label>
              <input
                class="input input--key"
                [id]="'pva-' + safe(node.id)"
                #nk
                [attr.data-testid]="'pi-vis-add-key-' + safe(node.id)"
              />
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="busy()"
                (click)="addEntry(node, nk.value)"
                [attr.data-testid]="'pi-vis-add-' + safe(node.id)"
              >
                Add {{ node.entryKind ?? 'entry' }}
              </button>
              @if (fieldError()[node.id + '.$key']; as err) {
                <span class="small bad" role="alert">{{ err }}</span>
              }
            </div>
          }
        }
      </section>
    </ng-template>

    <ng-template #onlyTpl let-list>
      <ul class="only" aria-label="Source-only nodes (read-only)">
        @for (s of list; track s.id) {
          <li [attr.data-testid]="'pi-vis-source-only-' + safe(s.id)">
            <span class="pill tone-muted">source-only</span>
            <code>{{ s.enginePath }}</code> — {{ s.reason }}
            <pre class="only__text">{{ s.text }}</pre>
            <button
              type="button"
              class="link-btn small"
              (click)="jumpSpan.emit(s)"
              [attr.aria-label]="'Show in source (line ' + s.line + ') — ' + s.enginePath"
            >
              Show in source (line {{ s.line }})
            </button>
            <span class="small muted">
              · kept byte for byte; the visual editor never rewrites it</span
            >
          </li>
        }
      </ul>
    </ng-template>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .node {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 8px 10px;
        margin: 6px 0;
        min-width: 0;
      }
      .node .node {
        margin-left: 0;
      }
      .node--absent {
        border-style: dashed;
      }
      .node__head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .node__title {
        font-weight: 600;
      }
      .grow {
        flex: 1 1 0;
      }
      .fields {
        display: grid;
        gap: 6px;
        margin-top: 6px;
      }
      .field {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        min-width: 0;
      }
      .field__label {
        min-width: 10rem;
        font-family: var(--font-mono, monospace);
        font-size: 0.85rem;
      }
      .field__help {
        flex-basis: 100%;
      }
      .field--unrepresentable {
        background: color-mix(in srgb, var(--warning, #b45309) 8%, transparent);
        border-radius: 6px;
        padding: 2px 4px;
      }
      .input {
        min-width: 0;
        max-width: 100%;
      }
      .input--key {
        width: 12rem;
      }
      .req {
        color: var(--danger, #b91c1c);
      }
      .checks {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
        border: none;
        padding: 0;
        margin: 0;
      }
      .only {
        list-style: none;
        padding: 0;
        margin: 6px 0;
      }
      .only li {
        border-left: 3px solid var(--border);
        padding: 2px 0 2px 8px;
        margin: 4px 0;
        overflow-wrap: anywhere;
      }
      .only__text {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        margin: 4px 0;
        font-size: 0.8rem;
        background: var(--bg-secondary, transparent);
        padding: 4px;
        border-radius: 4px;
      }
      .add-entry,
      .rename {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin-top: 6px;
      }
      .pill {
        display: inline-block;
        border-radius: 6px;
        padding: 0 6px;
        font-size: 0.75rem;
        border: 1px solid var(--border);
      }
      .bad {
        color: var(--danger, #b91c1c);
      }
      .link-btn {
        background: none;
        border: none;
        padding: 0;
        color: var(--accent, #2563eb);
        text-decoration: underline;
        cursor: pointer;
        font: inherit;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }
      button:focus-visible,
      input:focus-visible,
      select:focus-visible {
        outline: 2px solid var(--accent, #2563eb);
        outline-offset: 2px;
      }
    `,
  ],
})
export class PiPolicyVisualComponent {
  readonly model = input<PolicyVisualModel | null>(null);
  /** Read-only: a frozen / retired policy, a past revision, or an edit in flight. */
  readonly disabled = input(false);
  readonly busy = input(false);
  /** The engine's refusal of the last visual edit (verbatim). */
  readonly problem = input<string | null>(null);

  readonly edit = output<PolicyVisualEdit>();
  readonly jumpLine = output<number>();
  readonly jumpSpan = output<PolicySourceOnlyNode>();

  /** Client-side checks of an input (type, bounds, key rule) before anything is sent. */
  readonly fieldError = signal<Record<string, string>>({});

  readonly root = computed(() => rootNode(this.model()));
  readonly orphans = computed(() => orphanSourceOnly(this.model()));

  readonly safe = safeId;
  readonly title = nodeTitle;
  readonly kind = (f: PolicyVisualField) => inputKind(f.type);
  readonly show = displayValue;
  readonly memberKeyed = (n: PolicyVisualNode) =>
    n.kind === 'member' || n.kind === 'candidate' || n.kind === 'fundingMember';
  readonly memberKeyedCollection = isMemberKeyed;

  children(n: PolicyVisualNode): PolicyVisualNode[] {
    return childrenOf(this.model(), n.id);
  }
  sourceOnly(n: PolicyVisualNode) {
    return sourceOnlyIn(this.model(), n);
  }
  parentOf(n: PolicyVisualNode): PolicyVisualNode | null {
    return this.model()?.nodes.find((x) => x.id === n.parentId) ?? null;
  }
  parentPresent(n: PolicyVisualNode): boolean {
    return !!this.parentOf(n)?.present;
  }
  last(n: PolicyVisualNode): string {
    return n.path[n.path.length - 1] ?? n.id;
  }
  fid(n: PolicyVisualNode, f: PolicyVisualField): string {
    return `pvf-${safeId(n.id)}-${f.name}`;
  }
  did(n: PolicyVisualNode, f: PolicyVisualField): string {
    return `pvd-${safeId(n.id)}-${f.name}`;
  }
  bounds(f: PolicyVisualField): string {
    if (f.min === null && f.max === null) return '';
    return ` (${f.min ?? '−∞'} … ${f.max ?? '∞'})`;
  }
  listHas(f: PolicyVisualField, a: string): boolean {
    return Array.isArray(f.effective) && (f.effective as unknown[]).includes(a);
  }

  emit(e: PolicyVisualEdit): void {
    if (this.disabled() || this.busy()) return;
    this.edit.emit(e);
  }

  private setError(key: string, message: string | null): void {
    const next = { ...this.fieldError() };
    if (message) next[key] = message;
    else delete next[key];
    this.fieldError.set(next);
  }

  commit(n: PolicyVisualNode, f: PolicyVisualField, raw: string | boolean): void {
    const key = `${n.id}.${f.name}`;
    if (raw === '' && !f.required && f.present) {
      // An emptied optional field: unset it (the default applies) rather than writing an empty value.
      this.setError(key, null);
      this.emit({ op: 'unset', nodeId: n.id, field: f.name });
      return;
    }
    if (raw === '') {
      this.setError(key, f.required ? `${f.name} is required.` : null);
      return;
    }
    const parsed = parseFieldInput(f, raw);
    if (!parsed.ok) {
      this.setError(key, parsed.problem);
      return;
    }
    this.setError(key, null);
    this.emit({ op: 'set', nodeId: n.id, field: f.name, value: parsed.value });
  }

  toggle(n: PolicyVisualNode, f: PolicyVisualField, a: string, on: boolean): void {
    const cur = Array.isArray(f.effective) ? (f.effective as string[]) : [];
    const next = on ? [...cur.filter((x) => x !== a), a] : cur.filter((x) => x !== a);
    const ordered = (f.allowed ?? next).filter((x) => next.includes(x));
    this.emit({ op: 'set', nodeId: n.id, field: f.name, value: ordered });
  }

  addSection(n: PolicyVisualNode): void {
    const parent = this.parentOf(n);
    if (!parent) return;
    this.emit({ op: 'add', nodeId: parent.id, field: this.last(n), value: {} });
  }

  addEntry(collection: PolicyVisualNode, key: string): void {
    const existing = this.children(collection).map((c) => c.key ?? '');
    const problem = keyProblem(collection, key, existing);
    this.setError(`${collection.id}.$key`, problem);
    if (problem) return;
    this.emit({ op: 'add', nodeId: collection.id, key: key.trim(), value: {} });
  }

  rename(entry: PolicyVisualNode, collection: PolicyVisualNode, newKey: string): void {
    const k = newKey.trim();
    if (k === entry.key) return;
    const existing = this.children(collection)
      .map((c) => c.key ?? '')
      .filter((x) => x !== entry.key);
    const problem = keyProblem(collection, k, existing);
    this.setError(`${entry.id}.$rename`, problem);
    if (problem) return;
    this.emit({ op: 'rename', nodeId: entry.id, newKey: k });
  }
}
