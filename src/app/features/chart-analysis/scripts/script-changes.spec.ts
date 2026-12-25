import { describe, expect, it } from 'vitest';
import type { ChartScriptItem } from './chart-script.service';
import { changedScriptKey, refreshedItem, savedIdOfKey } from './script-changes';

const item: ChartScriptItem = {
  key: 'mine:21',
  source: 'mine',
  name: 'LLM Playbook',
  description: 'Indicator',
  kind: 'indicator',
  pineSource: '//@version=6\nindicator("v1")',
};

describe('script-changes', () => {
  it('names the chart key of the script a push is about', () => {
    expect(changedScriptKey({ chartScriptId: 21, revision: 'abc' })).toBe('mine:21');
    expect(changedScriptKey({ strategyId: 1232 })).toBe('strategy:1232');
    expect(changedScriptKey({ chartScriptId: null, strategyId: null })).toBeNull();
    expect(changedScriptKey({ chartScriptId: 0 })).toBeNull();
    expect(changedScriptKey(null)).toBeNull();
  });

  it('reads the engine id of saved scripts only', () => {
    expect(savedIdOfKey('mine:21')).toBe(21);
    expect(savedIdOfKey('mine:draft-1')).toBeNull();
    expect(savedIdOfKey('strategy:5')).toBeNull();
    expect(savedIdOfKey('example:rsi')).toBeNull();
  });

  it('runs a new source with its new name, and leaves a current copy alone', () => {
    const next = refreshedItem(item, {
      name: 'LLM Playbook v26',
      pineSource: '//@version=6\nindicator("v2")',
      kind: 'indicator',
    });
    expect(next).toEqual({
      ...item,
      name: 'LLM Playbook v26',
      pineSource: '//@version=6\nindicator("v2")',
    });
    expect(next?.key).toBe('mine:21');
    expect(refreshedItem(item, { name: 'Renamed', pineSource: item.pineSource! })).toBeNull();
  });

  it('follows a kind change and keeps the item kind when the engine sends none', () => {
    expect(
      refreshedItem(item, { name: 'x', pineSource: 'strategy("x")', kind: 'strategy' })?.kind,
    ).toBe('strategy');
    expect(refreshedItem(item, { name: '', pineSource: 'y', kind: null })).toMatchObject({
      kind: 'indicator',
      name: 'LLM Playbook',
    });
  });
});
