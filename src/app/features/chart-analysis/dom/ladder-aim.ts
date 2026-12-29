/**
 * What the person aimed at on the ladder, and whether a press still takes that.
 *
 * The rows can move under a resting pointer: a notice above the page, a line above the rows, a new window size, a new
 * price. The browser then gives the click to whatever lies there now. So something counts as aimed at only when the
 * pointer itself was moved onto it, and an order that goes out without a dialog needs a target that was aimed at and
 * that has not changed since.
 *
 * A target is a name: a column and its price, a market button, or an order's cancel cross by the order's id.
 */

/** Where the rows stand on the screen; any difference is a shift. */
export interface RowsPlace {
  top: number;
  left: number;
  firstRow: number | null;
  rowSize: number;
  rowHeight: number;
}

/** Nothing goes out without a dialog this soon after a shift: the main protection for touch, which never aims first. */
export const REST_AFTER_SHIFT_MS = 1_000;
/** A shift this soon after the person's own scrolling is theirs. */
const OWN_SHIFT_MS = 300;
const ROW_HEIGHT = 17;

/** Why a press may not act without asking. */
export type AimProblem = 'just-shifted' | 'shifted' | 'not-aimed';

interface Point {
  x: number;
  y: number;
}

const samePlace = (a: RowsPlace, b: RowsPlace): boolean =>
  Math.abs(a.top - b.top) < 0.5 &&
  Math.abs(a.left - b.left) < 0.5 &&
  a.firstRow === b.firstRow &&
  a.rowSize === b.rowSize;

export class LadderAim {
  private aimed: string | null = null;
  private pointer: Point | null = null;
  private place: RowsPlace | null = null;
  private shiftedAt: number | null = null;
  /** Where the pointer rested at the last shift: it must get a row's height away from there to aim again. */
  private restedAt: Point | null = null;
  /** What the last refusal named: pressing that again is a choice. */
  private named: { target: string; at: number } | null = null;
  private pressed: { target: string | null; problem: AimProblem | null } | null = null;
  private ownAt: number | null = null;
  private byOwnHand = false;

  /** Where the pointer is, in the window. */
  at(): Point | null {
    return this.pointer;
  }

  /** What the person last aimed at. */
  target(): string | null {
    return this.aimed;
  }

  /** The person moves the rows (wheel, keys, re-centre, step): it needs the same rest, but no warning in a dialog. */
  byHand(now: number): void {
    this.ownAt = now;
  }

  /** Reads where the rows are and what lies under the pointer; `under` is undefined when that is not known. */
  look(place: RowsPlace | null, under: string | null | undefined, now: number): void {
    const before = this.place;
    if (place) this.place = place;
    const moved = !!before && !!place && !samePlace(before, place);
    // Something else slid under the resting pointer although the rows stand still: another order's cross, say.
    const swapped =
      !this.restedAt && this.pointer !== null && under !== undefined && under !== this.aimed;
    if (!moved && !swapped) return;
    this.shiftedAt = now;
    this.named = null;
    this.byOwnHand = this.ownAt !== null && now - this.ownAt < OWN_SHIFT_MS;
    this.ownAt = null;
    if (this.pointer) this.restedAt = this.pointer;
  }

  /** A mouse's or pen's position. After a layout change the browser repeats the old one: that is no movement. */
  move(x: number, y: number, target: string | null): void {
    if (this.pointer && this.pointer.x === x && this.pointer.y === y) return;
    this.pointer = { x, y };
    if (this.restedAt) {
      // A hand's tremor must not turn the row that slid under the pointer into the row aimed at.
      const away = Math.hypot(x - this.restedAt.x, y - this.restedAt.y);
      if (away < (this.place?.rowHeight || ROW_HEIGHT)) return;
      this.restedAt = null;
    }
    this.aimed = target;
    if (this.named?.target !== target) this.named = null;
  }

  /** What is under the pointer now has another name without a movement (a drag begins or ends). */
  rename(target: string | null): void {
    if (!this.restedAt) this.aimed = target;
  }

  /** Judged at the press, and again at the click. */
  press(target: string | null, touch: boolean, now: number): void {
    this.pressed = { target, problem: target ? this.problem(target, touch, now) : null };
  }

  /** Whether this may go out without a dialog. A finger has no movement before the press: only the rest protects it. */
  problem(target: string, touch: boolean, now: number): AimProblem | null {
    if (this.shiftedAt !== null && now - this.shiftedAt < REST_AFTER_SHIFT_MS)
      return 'just-shifted';
    // Not the second half of a double click: the person must have had time to read the name.
    if (this.named?.target === target)
      return now - this.named.at < REST_AFTER_SHIFT_MS ? 'just-shifted' : null;
    if (touch) return null;
    if (this.restedAt) return 'shifted';
    return this.aimed === target ? null : 'not-aimed';
  }

  /** At the click: it must also be what was pressed. */
  clickProblem(target: string, touch: boolean, now: number): AimProblem | null {
    if (this.pressed?.target !== target) return 'shifted';
    return this.pressed.problem ?? this.problem(target, touch, now);
  }

  /** A dialog for something other than the last aim says so; not after the person's own scrolling. */
  surprises(target: string, touch: boolean, now: number): boolean {
    if (this.byOwnHand && this.restedAt) return false;
    if (touch) return this.shiftedAt !== null && now - this.shiftedAt < REST_AFTER_SHIFT_MS;
    return this.aimed !== target;
  }

  /** The refusal named this to the person: one more press on it, after the rest, is meant. */
  name(target: string, now: number): void {
    if (this.named?.target !== target) this.named = { target, at: now };
  }
}
