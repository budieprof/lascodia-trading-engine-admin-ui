import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ChartIconComponent } from '../../icons/chart-icon.component';
import { DrawingStore } from '../drawing-store.service';
import { byZ, isShownOn } from '../drawing-ops';
import { toolFor, type Drawing } from '../model';
import { formatResolution, type TvResolution } from '../../datafeed/resolution';
import { treeItems, type TreeItem } from './drawing-groups';
import { DrawingGroups } from './drawing-groups.service';

/**
 * TradingView's Object tree for the chart's drawings (DR-03, DR-I10).
 *
 * Lists every drawing of the symbol, top of the visual order first — including the ones its eye hides (marked, with
 * the eye to show them again: hiding used to be one-way) and the ones its Visibility tab keeps off this timeframe
 * (dimmed, with the timeframe it was made on). Each row: select, show / hide, lock / unlock, remove. Ctrl/Cmd-click
 * adds a row to the selection, Shift-click selects a range; with several selected, the header acts on all of them.
 *
 * C13 grouping: with several selected, **Group** makes them a named group (kept per browser, {@link DrawingGroups}).
 * A group's header folds it, selects its drawings, renames it (double-click or the pen), shows / hides and locks /
 * unlocks every member, and ungroups (the drawings stay). Display metadata only: no drawing is changed by grouping.
 */
@Component({
  selector: 'app-drawing-object-tree',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartIconComponent, NgTemplateOutlet],
  template: `
    <div class="ot" role="region" aria-label="Drawings" (pointerdown)="$event.stopPropagation()">
      <div class="ot-head">
        <span class="ot-title">Drawings</span>
        <span class="ot-count">{{ rows().length }}</span>
        <button type="button" class="ot-icon" title="Close" (click)="closed.emit()">
          <app-chart-icon name="close" [size]="16" />
        </button>
      </div>
      @if (selection().length > 1) {
        <div class="ot-bulk" role="toolbar" aria-label="Selected drawings">
          <span>{{ selection().length }} selected</span>
          <button type="button" (click)="bulk('hide')">Hide</button>
          <button type="button" (click)="bulk('show')">Show</button>
          <button type="button" (click)="bulk('lock')">Lock</button>
          <button type="button" (click)="bulk('unlock')">Unlock</button>
          @if (store.readability) {
            <button type="button" data-testid="ot-group-selected" (click)="groupSelection()">
              Group
            </button>
          }
          <button type="button" class="danger" (click)="bulk('remove')">Delete</button>
        </div>
      }
      <!-- A grouped row contains independent actions. Announce the selection on its button. -->
      <ul
        [attr.role]="store.readability ? 'list' : 'listbox'"
        [attr.aria-multiselectable]="store.readability ? null : true"
        aria-label="Drawings"
      >
        @for (item of items(); track itemKey(item)) {
          @if (item.type === 'drawing') {
            <ng-container
              [ngTemplateOutlet]="rowTpl"
              [ngTemplateOutletContext]="{ $implicit: item.drawing }"
            />
          } @else {
            @let g = item.group;
            <li class="ot-group" [attr.data-testid]="'ot-group-' + g.id">
              <div class="ot-ghead">
                <button
                  type="button"
                  class="ot-icon"
                  [attr.aria-expanded]="!g.collapsed"
                  [attr.aria-label]="(g.collapsed ? 'Expand ' : 'Collapse ') + g.name"
                  [title]="g.collapsed ? 'Expand group' : 'Collapse group'"
                  (click)="groups.toggleCollapsed(symbol(), g.id)"
                >
                  <span class="ot-caret" aria-hidden="true">{{ g.collapsed ? '▸' : '▾' }}</span>
                </button>
                @if (renaming() === g.id) {
                  <input
                    class="ot-rename"
                    [attr.aria-label]="'Rename ' + g.name"
                    [value]="g.name"
                    (keydown.enter)="finishRename(g.id, $any($event.target).value)"
                    (keydown.escape)="$event.stopPropagation(); renaming.set(null)"
                    (blur)="finishRename(g.id, $any($event.target).value)"
                  />
                } @else {
                  <button
                    type="button"
                    class="ot-gname"
                    [title]="'Select the drawings of ' + g.name + ' (double-click to rename)'"
                    (click)="selectGroup(item.members)"
                    (dblclick)="startRename(g.id)"
                  >
                    {{ g.name }}
                  </button>
                }
                <span class="ot-gcount">{{ item.members.length }}</span>
                <button
                  type="button"
                  class="ot-icon"
                  [attr.aria-label]="'Rename ' + g.name"
                  title="Rename group"
                  (click)="startRename(g.id)"
                >
                  <app-chart-icon name="text" [size]="16" />
                </button>
                <button
                  type="button"
                  class="ot-icon"
                  [class.on]="allHidden(item.members)"
                  [title]="allHidden(item.members) ? 'Show group' : 'Hide group'"
                  [attr.aria-label]="(allHidden(item.members) ? 'Show ' : 'Hide ') + g.name"
                  (click)="setGroup(item.members, { hidden: !allHidden(item.members) })"
                >
                  <app-chart-icon
                    [name]="allHidden(item.members) ? 'eye-off' : 'eye'"
                    [size]="16"
                  />
                </button>
                <button
                  type="button"
                  class="ot-icon"
                  [class.on]="allLocked(item.members)"
                  [title]="allLocked(item.members) ? 'Unlock group' : 'Lock group'"
                  [attr.aria-label]="(allLocked(item.members) ? 'Unlock ' : 'Lock ') + g.name"
                  (click)="setGroup(item.members, { locked: !allLocked(item.members) })"
                >
                  <app-chart-icon
                    [name]="allLocked(item.members) ? 'lock' : 'unlock'"
                    [size]="16"
                  />
                </button>
                <button
                  type="button"
                  class="ot-icon"
                  title="Ungroup (the drawings stay)"
                  [attr.aria-label]="'Ungroup ' + g.name"
                  (click)="groups.ungroup(symbol(), g.id)"
                >
                  <app-chart-icon name="close" [size]="16" />
                </button>
              </div>
              @if (!g.collapsed) {
                <ul class="ot-members" [attr.aria-label]="g.name">
                  @for (d of item.members; track d.id) {
                    <ng-container
                      [ngTemplateOutlet]="rowTpl"
                      [ngTemplateOutletContext]="{ $implicit: d }"
                    />
                  }
                </ul>
              }
            </li>
          }
        }
      </ul>
      @if (!rows().length) {
        <p class="ot-empty">No drawings on this symbol.</p>
      }
      <ng-template #rowTpl let-d>
        <li
          [attr.role]="store.readability ? null : 'option'"
          [attr.aria-selected]="store.readability ? null : selectedIds().has(d.id)"
          [class.selected]="selectedIds().has(d.id)"
          [class.off]="!shownHere(d)"
          [class.hidden]="d.hidden"
        >
          <button
            type="button"
            class="ot-row"
            [attr.aria-pressed]="store.readability ? selectedIds().has(d.id) : null"
            (click)="pick($event, d.id)"
          >
            <span class="ot-swatch" [style.background]="d.style.color"></span>
            <span class="ot-label">{{ label(d) }}</span>
            @if (!shownHere(d)) {
              <span
                class="ot-note"
                [title]="'Not shown on this timeframe (Visibility); drawn on ' + made(d)"
              >
                {{ made(d) }}
              </span>
            }
          </button>
          <button
            type="button"
            class="ot-icon"
            [class.on]="d.hidden"
            [title]="d.hidden ? 'Show' : 'Hide'"
            [attr.aria-label]="(d.hidden ? 'Show ' : 'Hide ') + label(d)"
            (click)="store.setHidden(d.id, !d.hidden)"
          >
            <app-chart-icon [name]="d.hidden ? 'eye-off' : 'eye'" [size]="16" />
          </button>
          <button
            type="button"
            class="ot-icon"
            [class.on]="d.locked"
            [title]="d.locked ? 'Unlock' : 'Lock'"
            [attr.aria-label]="(d.locked ? 'Unlock ' : 'Lock ') + label(d)"
            (click)="store.toggleLock(d.id)"
          >
            <app-chart-icon [name]="d.locked ? 'lock' : 'unlock'" [size]="16" />
          </button>
          @let removeLocked = store.readability && d.locked;
          @let reason = 'Unlock this drawing to remove it';
          <button
            type="button"
            class="ot-icon danger"
            [title]="removeLocked ? reason : 'Remove'"
            [attr.aria-label]="'Remove ' + label(d) + (removeLocked ? '. ' + reason : '')"
            [disabled]="removeLocked"
            (click)="store.readability ? store.removeUnlocked(d.id) : store.remove(d.id)"
          >
            <app-chart-icon name="trash" [size]="16" />
          </button>
        </li>
      </ng-template>
    </div>
  `,
  styles: `
    .ot {
      position: absolute;
      top: 44px;
      right: 76px;
      z-index: 18;
      width: 280px;
      max-height: 360px;
      display: flex;
      flex-direction: column;
      background: var(--surface, #fff);
      border: 1px solid var(--border, #e6e9ef);
      border-radius: 8px;
      box-shadow: 0 8px 20px rgba(0, 0, 0, 0.16);
      font-size: 12px;
      overflow: hidden;
    }
    .ot-head {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 6px 4px 10px;
    }
    .ot-title {
      font-weight: 600;
      color: var(--text-muted, #787b86);
    }
    .ot-count {
      color: var(--text-muted, #787b86);
      flex: 1 1 auto;
    }
    .ot-bulk {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
      padding: 4px 10px 6px;
      border-bottom: 1px solid var(--border, #e6e9ef);
    }
    .ot-bulk span {
      margin-right: auto;
      color: var(--text-muted, #787b86);
    }
    .ot-bulk button {
      border: 1px solid var(--border, #e6e9ef);
      border-radius: 4px;
      background: transparent;
      color: inherit;
      font: inherit;
      padding: 1px 6px;
      cursor: pointer;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 2px 0 6px;
      overflow-y: auto;
    }
    li {
      display: flex;
      align-items: center;
    }
    li.selected {
      background: var(--accent-soft, rgba(41, 98, 255, 0.12));
    }
    li.off .ot-label,
    li.hidden .ot-label {
      color: var(--text-muted, #787b86);
    }
    li.hidden .ot-label {
      text-decoration: line-through;
    }
    .ot-row {
      display: flex;
      align-items: center;
      gap: 7px;
      flex: 1 1 auto;
      min-width: 0;
      padding: 5px 4px 5px 10px;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .ot-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ot-note {
      margin-left: auto;
      font-size: 11px;
      color: var(--text-muted, #787b86);
    }
    .ot-swatch {
      width: 10px;
      height: 10px;
      border-radius: 2px;
      flex: 0 0 auto;
    }
    .ot-icon {
      display: inline-flex;
      align-items: center;
      border: 0;
      background: transparent;
      color: var(--text-muted, #787b86);
      cursor: pointer;
      padding: 4px 5px;
    }
    .ot-icon:hover,
    .ot-icon.on {
      color: var(--text, #131722);
    }
    .ot-icon.danger:hover {
      color: #ef5350;
    }
    .danger {
      color: #ef5350;
    }
    .ot-group {
      display: block;
      list-style: none;
    }
    .ot-ghead {
      display: flex;
      align-items: center;
      gap: 2px;
      padding: 2px 4px 2px 2px;
      border-top: 1px solid var(--border, #e6e9ef);
    }
    .ot-caret {
      width: 10px;
      font-size: 10px;
    }
    .ot-gname {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      border: 0;
      background: transparent;
      color: var(--text, #131722);
      font: inherit;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      padding: 4px 2px;
    }
    .ot-gcount {
      color: var(--text-muted, #787b86);
      padding: 0 4px;
    }
    .ot-rename {
      flex: 1 1 auto;
      min-width: 0;
      font: inherit;
      padding: 2px 4px;
    }
    .ot-members {
      margin: 0;
      padding: 0 0 0 14px;
      list-style: none;
      overflow: visible;
    }
    .ot-empty {
      margin: 8px 10px;
      color: var(--text-muted, #787b86);
    }
  `,
})
export class ObjectTreeComponent {
  readonly store = inject(DrawingStore);

  /** The chart's timeframe: drawings its Visibility keeps off it are dimmed. */
  readonly resolution = input.required<string>();
  /** The built-in studies' names by uid: a drawing in a study's pane says which (DR-I10). */
  readonly paneLabels = input<Readonly<Record<string, string>>>({});
  readonly closed = output<void>();

  /** The symbol's drawings, top of the visual order first (TradingView's tree order). */
  readonly rows = computed(() => byZ(this.store.symbolDrawings()).reverse());
  readonly selectedIds = this.store.selectedIds;
  readonly selection = computed(() => this.rows().filter((d) => this.selectedIds().has(d.id)));

  readonly groups = inject(DrawingGroups);
  /** The key the store keeps this symbol's drawings under: groups are kept by it too. */
  readonly symbol = computed(() => this.store.scope().symbol);
  private readonly symbolGroups = this.groups.watch(() => this.symbol());
  /** The tree's lines: drawings outside a group, and each group with its members (C13). */
  readonly items = computed<TreeItem[]>(() =>
    treeItems(this.rows(), this.store.readability ? this.symbolGroups() : []),
  );
  /** The rows as the tree shows them (folded groups' members left out): what Shift-click ranges over. */
  private readonly shownIds = computed(() =>
    this.items().flatMap((i) =>
      i.type === 'drawing' ? [i.drawing.id] : i.group.collapsed ? [] : i.members.map((d) => d.id),
    ),
  );
  /** The group whose name is being edited. */
  readonly renaming = signal<string | null>(null);

  /** The row Shift-click ranges from. */
  private anchor: string | null = null;

  itemKey(i: TreeItem): string {
    return i.type === 'drawing' ? `d:${i.drawing.id}` : `g:${i.group.id}`;
  }

  allHidden(members: readonly Drawing[]): boolean {
    return members.length > 0 && members.every((d) => d.hidden);
  }

  allLocked(members: readonly Drawing[]): boolean {
    return members.length > 0 && members.every((d) => d.locked);
  }

  selectGroup(members: readonly Drawing[]): void {
    if (members.length) this.store.selectMany(members.map((d) => d.id));
  }

  setGroup(members: readonly Drawing[], patch: { hidden?: boolean; locked?: boolean }): void {
    if (members.length)
      this.store.setMany(
        members.map((d) => d.id),
        patch,
      );
  }

  /** The selected drawings become a group; drawings that no longer exist leave their groups first. */
  groupSelection(): void {
    // Stored in drawing order (bottom of the tree first), so a group reads the same however it was selected.
    const ids = this.selection()
      .map((d) => d.id)
      .reverse();
    if (ids.length < 2) return;
    this.groups.prune(this.symbol(), new Set(this.rows().map((d) => d.id)));
    this.groups.group(this.symbol(), ids);
  }

  private readonly host = inject(ElementRef<HTMLElement>);

  /** Edit a group's name in place; the box takes the focus. */
  startRename(groupId: string): void {
    this.renaming.set(groupId);
    setTimeout(() => {
      const box = (this.host.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        '.ot-rename',
      );
      box?.focus();
      box?.select();
    });
  }

  finishRename(groupId: string, name: string): void {
    if (this.renaming() !== groupId) return;
    this.renaming.set(null);
    this.groups.rename(this.symbol(), groupId, name);
  }

  label(d: Drawing): string {
    const tool = toolFor(d.kind)?.label ?? d.kind;
    const text = d.style.text?.trim();
    const name = text ? `${tool} · ${text.length > 24 ? text.slice(0, 24) + '…' : text}` : tool;
    if (!d.pane) return name;
    // In a study's pane; the study gone, it is not drawn anywhere — said, so it can be found and removed.
    const study = this.paneLabels()[d.pane];
    return `${name} · ${study ? `in ${study}` : 'pane removed'}`;
  }

  shownHere(d: Drawing): boolean {
    return isShownOn(d, this.resolution());
  }

  made(d: Drawing): string {
    return d.resolution ? formatResolution(d.resolution as TvResolution) : '';
  }

  pick(ev: MouseEvent, id: string): void {
    if (ev.shiftKey && this.anchor) {
      const ids = this.shownIds();
      const a = ids.indexOf(this.anchor);
      const b = ids.indexOf(id);
      if (a >= 0 && b >= 0) {
        const [from, to] = a < b ? [a, b] : [b, a];
        // The clicked row last, so it is the primary selection.
        const range = ids.slice(from, to + 1).filter((x) => x !== id);
        this.store.selectMany([...range, id]);
        return;
      }
    }
    this.anchor = id;
    if (ev.ctrlKey || ev.metaKey) this.store.toggleSelected(id);
    else this.store.selectedId.set(id);
  }

  bulk(action: 'hide' | 'show' | 'lock' | 'unlock' | 'remove'): void {
    const ids = this.selection()
      .filter((d) => action !== 'remove' || !this.store.readability || !d.locked)
      .map((d) => d.id);
    if (!ids.length) return;
    if (action === 'remove') this.store.removeMany(ids);
    else if (action === 'hide' || action === 'show')
      this.store.setMany(ids, { hidden: action === 'hide' });
    else this.store.setMany(ids, { locked: action === 'lock' });
  }
}
