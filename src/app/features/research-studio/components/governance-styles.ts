/**
 * Shared (component-scoped) styles of the W8 governance panels: each component lists this string in its own `styles`,
 * so nothing leaks to other pages. Relative units only — the panels reflow at 200% zoom.
 */
export const GOVERNANCE_STYLES = `
  :host { display: block; }
  .gv-card { border: 1px solid var(--border); border-radius: 10px; padding: 0.9rem 1rem; margin-bottom: 1rem; background: var(--bg-primary, transparent); }
  .gv-card h3, .gv-card h4 { margin: 0 0 0.5rem; font-size: 1rem; font-weight: 600; }
  .gv-card h4 { font-size: 0.92rem; }
  .gv-head { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; justify-content: space-between; margin-bottom: 0.5rem; }
  .muted { color: var(--text-secondary); }
  .small { font-size: 0.82rem; }
  .row { display: flex; flex-wrap: wrap; gap: 0.5rem 0.75rem; align-items: flex-end; }
  .col { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.85rem; }
  .grow { flex: 1 1 14rem; min-width: 0; }
  .input, select.input, textarea.input { border: 1px solid var(--border); border-radius: 6px; padding: 0.35rem 0.5rem; background: transparent; color: inherit; font: inherit; }
  .tbl-wrap { overflow-x: auto; }
  .tbl { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
  .tbl caption { text-align: left; font-weight: 600; padding: 0.25rem 0; }
  .tbl th, .tbl td { text-align: left; padding: 0.3rem 0.45rem; border-bottom: 1px solid var(--border); vertical-align: top; }
  .tbl th[scope='col'] { font-weight: 600; color: var(--text-secondary); }
  .badge { display: inline-block; border: 1px solid var(--border); border-radius: 999px; padding: 0 0.5rem; font-size: 0.75rem; line-height: 1.4rem; white-space: nowrap; }
  .badge--ok { border-color: var(--profit, #1a7f37); }
  .badge--warn { border-color: var(--warning); }
  .badge--bad { border-color: var(--loss); }
  .note { border-left: 3px solid var(--border); padding: 0.35rem 0.6rem; margin: 0.5rem 0; font-size: 0.85rem; }
  .note--warn { border-left-color: var(--warning); }
  .note--bad { border-left-color: var(--loss); }
  .err { color: var(--loss); font-size: 0.85rem; }
  .ok { font-size: 0.85rem; }
  .link { background: none; border: 0; padding: 0; color: var(--accent, inherit); text-decoration: underline; cursor: pointer; font: inherit; }
  .bar { height: 0.45rem; border-radius: 999px; background: var(--bg-secondary); overflow: hidden; min-width: 6rem; }
  .bar > span { display: block; height: 100%; background: var(--accent, #0a84ff); }
  .bar--over > span { background: var(--loss); }
  fieldset { border: 1px solid var(--border); border-radius: 8px; padding: 0.5rem 0.75rem; margin: 0.5rem 0; }
  legend { font-size: 0.85rem; font-weight: 600; padding: 0 0.25rem; }
  .check { display: flex; gap: 0.4rem; align-items: flex-start; font-size: 0.85rem; margin: 0.2rem 0; }
  .check input { margin-top: 0.2rem; }
  .check--off { color: var(--text-secondary); }
  code { font-size: 0.8rem; word-break: break-all; }
`;
