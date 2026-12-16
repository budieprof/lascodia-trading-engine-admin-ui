/**
 * The study editor's keyboard shortcuts (plan §9 "keyboard shortcuts"). One table drives both the handler and
 * the help dialog, so what is documented is what works. Inside the Pine editor (CodeMirror) its own undo, redo
 * and save keys apply; the editor's global undo covers the visual forms and the document editor.
 */
export type ShortcutAction =
  | 'save'
  | 'undo'
  | 'redo'
  | 'preview'
  | 'freezeRun'
  | 'toggleMode'
  | 'help'
  | 'nextBar'
  | 'prevBar'
  | 'firstBar'
  | 'lastBar'
  | 'closePanel'
  | 'tab1'
  | 'tab2'
  | 'tab3'
  | 'tab4'
  | 'tab5'
  | 'tab6'
  | 'tab7'
  | 'tab8'
  | 'goToTab';

export interface ShortcutDef {
  action: ShortcutAction;
  keys: string;
  /** Text for the help table. */
  description: string;
  /** Fires even while typing in a field. */
  whileTyping: boolean;
}

export const SHORTCUTS: readonly ShortcutDef[] = [
  { action: 'save', keys: 'Mod+S', description: 'Save the draft', whileTyping: true },
  {
    action: 'undo',
    keys: 'Mod+Z',
    description: 'Undo (study document and forms; the Pine editor keeps its own)',
    whileTyping: true,
  },
  { action: 'redo', keys: 'Mod+Shift+Z', description: 'Redo (also Mod+Y)', whileTyping: true },
  {
    action: 'preview',
    keys: 'Mod+Enter',
    description: 'Run the preview of features and target',
    whileTyping: true,
  },
  {
    action: 'freezeRun',
    keys: 'Mod+Shift+Enter',
    description: 'Freeze and open the run preflight',
    whileTyping: true,
  },
  {
    action: 'toggleMode',
    keys: 'Alt+Shift+V',
    description: 'Switch the study between the visual and the source editor',
    whileTyping: true,
  },
  { action: 'tab1', keys: 'Alt+1 … Alt+8', description: 'Go to tab 1 … 8', whileTyping: true },
  {
    action: 'goToTab',
    keys: 'Alt+G',
    description: 'Go to any of the 14 tabs (a list: type its number or arrow to it, Enter)',
    whileTyping: true,
  },
  {
    action: 'nextBar',
    keys: '→ / ←',
    description: 'Next / previous bar in the chart or bar table',
    whileTyping: false,
  },
  {
    action: 'firstBar',
    keys: 'Home / End',
    description: 'First / last bar of the preview',
    whileTyping: false,
  },
  {
    action: 'closePanel',
    keys: 'Escape',
    description: 'Close the inspector, a metric explanation or this help',
    whileTyping: false,
  },
  { action: 'help', keys: '?', description: 'Show these shortcuts', whileTyping: false },
];

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  code?: string;
}

/** The action a key press asks for, or null. `isMac` decides whether Mod is ⌘ or Ctrl. */
export function matchShortcut(e: KeyLike, isMac: boolean, typing: boolean): ShortcutAction | null {
  const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && !e.altKey) {
    if (key === 's' && !e.shiftKey) return 'save';
    if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
    if (key === 'y' && !e.shiftKey) return 'redo';
    if (key === 'Enter') return e.shiftKey ? 'freezeRun' : 'preview';
    return null;
  }
  if (e.altKey && !mod && !e.ctrlKey && !e.metaKey) {
    if (e.shiftKey && (key === 'v' || e.code === 'KeyV')) return 'toggleMode';
    // By physical key: ⌥G types "©" on a Mac keyboard.
    if (!e.shiftKey && (e.code === 'KeyG' || key === 'g')) return 'goToTab';
    const digit = /^Digit([1-8])$/.exec(e.code ?? '')?.[1] ?? (/^[1-8]$/.test(key) ? key : null);
    if (digit && !e.shiftKey) return `tab${digit}` as ShortcutAction;
    return null;
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return null;
  switch (key) {
    case '?':
      return 'help';
    case 'ArrowRight':
      return 'nextBar';
    case 'ArrowLeft':
      return 'prevBar';
    case 'Home':
      return 'firstBar';
    case 'End':
      return 'lastBar';
    case 'Escape':
      return 'closePanel';
    default:
      return null;
  }
}

/** Typing context: a text field, a select, a content-editable or a code editor holds the focus. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (!t || typeof (t as Element).closest !== 'function') return false;
  const el = t as HTMLElement;
  if (el.isContentEditable) return true;
  if (el.closest('.cm-editor')) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(
      type,
    );
  }
  return false;
}

/** Inside the Pine editor: CodeMirror owns undo/redo there. */
export function isInCodeEditor(t: EventTarget | null): boolean {
  return (
    !!t && typeof (t as Element).closest === 'function' && !!(t as Element).closest('.cm-editor')
  );
}

export function isMacPlatform(
  nav: { platform?: string; userAgent?: string } | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator,
): boolean {
  const p = `${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`;
  return /Mac|iPhone|iPad|iPod/i.test(p);
}

/** "Mod+S" → "⌘S" / "Ctrl+S" for display. */
export function displayKeys(keys: string, isMac: boolean): string {
  return isMac
    ? keys
        .replace(/Mod\+/g, '⌘')
        .replace(/Shift\+/g, '⇧')
        .replace(/Alt\+/g, '⌥')
    : keys.replace(/Mod\+/g, 'Ctrl+');
}
