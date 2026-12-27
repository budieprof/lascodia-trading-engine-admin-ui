import { describe, expect, it } from 'vitest';
import { LadderAim, REST_AFTER_SHIFT_MS, type RowsPlace } from './ladder-aim';

const place = (over: Partial<RowsPlace> = {}): RowsPlace => ({
  top: 500,
  left: 900,
  firstRow: 114881,
  rowSize: 0.00001,
  rowHeight: 17,
  ...over,
});
const A = 'bid:1.14855';
const B = 'bid:1.14857';
const LATER = REST_AFTER_SHIFT_MS + 4_000;

/** The pointer was moved onto A and rests there; then, at 1000, the rows shift and B lies under it. */
function shifted() {
  const aim = new LadderAim();
  aim.look(place(), undefined, 0);
  aim.move(950, 700, A);
  aim.look(place({ top: 540.5 }), B, 1_000);
  return aim;
}
const click = (aim: LadderAim, target: string, at: number, touch = false) => {
  aim.press(target, touch, at);
  return aim.clickProblem(target, touch, at);
};

describe('LadderAim', () => {
  it('what was aimed at may go', () => {
    const aim = new LadderAim();
    aim.look(place(), undefined, 0);
    aim.move(950, 700, A);
    aim.look(place(), A, 5_000);
    expect(click(aim, A, 5_000)).toBeNull();
  });

  it.each([
    ['the page moved', { top: 540.5 }],
    ['the rows start at another price', { firstRow: 114911 }],
    ['the step changed', { rowSize: 0.0001 }],
    ['the panel moved sideways', { left: 860 }],
  ])('%s: refused at once and still long after', (_, change) => {
    const aim = new LadderAim();
    aim.look(place(), undefined, 0);
    aim.move(950, 700, A);
    aim.look(place(change), B, 1_000);
    expect(click(aim, B, 1_500)).toBe('just-shifted');
    expect(click(aim, B, 1_000 + LATER)).toBe('shifted');
  });

  it('a repeated event at the same spot is no movement', () => {
    const aim = shifted();
    aim.move(950, 700, B);
    expect(click(aim, B, 1_000 + LATER)).toBe('shifted');
  });

  it('a tremor is no aim: 1 px, and just under a row', () => {
    const aim = shifted();
    aim.move(951, 700, B);
    expect(click(aim, B, 1_000 + LATER)).toBe('shifted');
    aim.move(950, 716, B);
    expect(click(aim, B, 1_000 + LATER)).toBe('shifted');
  });

  it('a new aim a row away sends again, after the rest', () => {
    const aim = shifted();
    aim.move(950, 717, B);
    expect(click(aim, B, 1_900)).toBe('just-shifted');
    expect(click(aim, B, 1_000 + REST_AFTER_SHIFT_MS)).toBeNull();
  });

  it('a refusal that named the target lets the next click on it through, not a double click', () => {
    const aim = shifted();
    const t = 1_000 + LATER;
    expect(click(aim, B, t)).toBe('shifted');
    aim.name(B, t);
    expect(click(aim, B, t + 200)).toBe('just-shifted');
    aim.name(B, t + 200);
    expect(click(aim, B, t + REST_AFTER_SHIFT_MS)).toBeNull();
    expect(click(aim, 'bid:1.14858', t + REST_AFTER_SHIFT_MS)).toBe('shifted');
  });

  it('a further shift takes the name back', () => {
    const aim = shifted();
    aim.name(B, 6_000);
    aim.look(place({ top: 500 }), A, 7_000);
    expect(click(aim, B, 7_000 + LATER)).toBe('shifted');
  });

  it('a shift between the press and the click', () => {
    const aim = new LadderAim();
    aim.look(place(), undefined, 0);
    aim.move(950, 700, A);
    aim.press(A, false, 5_000);
    aim.look(place({ top: 540.5 }), B, 5_050);
    expect(aim.clickProblem(B, false, 5_080)).toBe('shifted');
    expect(aim.clickProblem(A, false, 5_080)).toBe('just-shifted');
  });

  it('a press refused at the press stays refused at the click', () => {
    const aim = shifted();
    aim.move(950, 730, B);
    aim.press(B, false, 1_990);
    expect(aim.clickProblem(B, false, 2_010)).toBe('just-shifted');
  });

  it('another cross slides under the pointer while the rows stand still', () => {
    const aim = new LadderAim();
    aim.look(place(), undefined, 0);
    aim.move(950, 700, 'cancel:order:605');
    aim.look(place(), 'cancel:order:606', 1_000);
    expect(click(aim, 'cancel:order:606', 1_000 + LATER)).toBe('shifted');
  });

  it('touch has no aim: only the rest after a shift counts', () => {
    const aim = new LadderAim();
    aim.look(place(), undefined, 0);
    aim.look(place({ top: 540.5 }), undefined, 1_000);
    expect(click(aim, B, 1_500, true)).toBe('just-shifted');
    expect(click(aim, B, 1_000 + REST_AFTER_SHIFT_MS, true)).toBeNull();
  });

  it('a press on something never aimed at', () => {
    expect(click(new LadderAim(), A, 5_000)).toBe('not-aimed');
  });

  it('a dialog says so for another target, not for the aimed one or after own scrolling', () => {
    const aim = shifted();
    expect(aim.surprises(B, false, 9_000)).toBe(true);
    expect(aim.surprises(A, false, 9_000)).toBe(false);
    aim.byHand(9_000);
    aim.look(place({ firstRow: 114879 }), B, 9_016);
    expect(aim.surprises(B, false, 9_100)).toBe(false);
    aim.look(place({ firstRow: 114909 }), B, 12_000);
    expect(aim.surprises(B, false, 12_100)).toBe(true);
  });
});
