import { describe, expect, it } from 'vitest';

import {
  linkLabel,
  paneChrome,
  paneLabel,
  resolveActivePane,
  sharesText,
  stepActivePane,
  type LinkSyncFlags,
  type PaneRef,
} from './pane-chrome';

const panes: PaneRef[] = [
  { id: 'main', symbol: 'EURUSD', resolution: '60', link: 1 },
  { id: 'a', symbol: 'EURUSD', resolution: '240', link: 1 },
  { id: 'b', symbol: 'USDJPY', resolution: '60', link: 2 },
  { id: 'c', symbol: 'XAUUSD', resolution: '15', link: 0 },
];
const sync: LinkSyncFlags = { symbol: false, interval: false, crosshair: true, time: true };

describe('active pane', () => {
  it('keeps a pane that exists, else falls back to the main chart', () => {
    expect(resolveActivePane('b', panes)).toBe('b');
    expect(resolveActivePane('gone', panes)).toBe('main');
    expect(resolveActivePane(null, panes)).toBe('main');
    expect(resolveActivePane(undefined, [])).toBe('main');
  });

  it('steps forward and back, wrapping', () => {
    expect(stepActivePane('main', panes, 1)).toBe('a');
    expect(stepActivePane('c', panes, 1)).toBe('main');
    expect(stepActivePane('main', panes, -1)).toBe('c');
    expect(stepActivePane('gone', panes, 1)).toBe('main');
    expect(stepActivePane('main', [], 1)).toBe('main');
  });
});

describe('labels', () => {
  it('names panes by layout order and link groups in words', () => {
    expect(paneLabel('main', panes)).toBe('Chart 1');
    expect(paneLabel('c', panes)).toBe('Chart 4');
    expect(paneLabel('x', panes)).toBe('A closed chart');
    expect(linkLabel(2)).toBe('Link 2');
    expect(linkLabel(0)).toBe('Not linked');
    expect(linkLabel(7)).toBe('Not linked');
  });

  it('says what a group shares, never a price scale', () => {
    expect(sharesText(sync)).toBe('crosshair, time range');
    expect(sharesText({ ...sync, drawings: true, symbol: true })).toBe(
      'symbol, crosshair, time range, drawings',
    );
    expect(sharesText({ symbol: false, interval: false, crosshair: false, time: false })).toBe(
      'nothing (every sync switch is off)',
    );
    expect(
      sharesText({ symbol: true, interval: true, crosshair: true, time: true, drawings: true }),
    ).not.toMatch(/scale/);
  });
});

describe('paneChrome', () => {
  const chrome = paneChrome(panes, 'a', sync);

  it('marks exactly one active pane', () => {
    expect(chrome.filter((c) => c.active).map((c) => c.id)).toEqual(['a']);
    expect(paneChrome(panes, 'gone', sync).find((c) => c.active)?.id).toBe('main');
  });

  it('names the group, its members and what it shares', () => {
    expect(chrome[0]).toMatchObject({
      label: 'Chart 1',
      link: 1,
      linkLabel: 'Link 1',
      linkTone: 'link-1',
      linkedWith: ['Chart 2'],
      shares: 'crosshair, time range',
    });
    expect(chrome[1].description).toBe(
      'Chart 2, EURUSD 240 (active): Link 1 with Chart 1; shares crosshair, time range. Own price scale.',
    );
  });

  it('words a group with no other member and an unlinked chart', () => {
    expect(chrome[2]).toMatchObject({
      linkedWith: [],
      shares: 'nothing yet: no other chart is in this group',
    });
    expect(chrome[3]).toMatchObject({
      link: 0,
      linkLabel: 'Not linked',
      linkTone: null,
      shares: 'nothing: this chart is not linked',
    });
    expect(chrome[3].description).toBe('Chart 4, XAUUSD 15: not linked. Own price scale.');
  });

  it('treats an out-of-range link as not linked', () => {
    const [p] = paneChrome([{ id: 'main', symbol: 'X', resolution: '60', link: 9 }], null, sync);
    expect(p).toMatchObject({ link: 0, linkLabel: 'Not linked' });
  });

  it('words a pane with no symbol', () => {
    const [p] = paneChrome([{ id: 'main', symbol: '', resolution: '60', link: 0 }], null, sync);
    expect(p.description).toContain('no symbol');
  });
});
