import { describe, expect, it } from 'vitest';
import { MouseGlitches } from '../src/client/mouseGlitches';

const judge = (movements: number[]): boolean[] => {
  const glitches = new MouseGlitches();
  return movements.map((dx) => glitches.isGlitch(dx, 0));
};

describe('mouse glitches', () => {
  it('ignores a single huge jump in either direction', () => {
    expect(judge([4, 6, 700, 5, -640, 3])).toEqual([false, false, true, false, true, false]);
  });

  it('keeps ordinary looking and quick flicks', () => {
    expect(judge([0, 12, 60, 140, 300, 420, 200, 30])).not.toContain(true);
  });

  it('loses at most one movement of a flick that starts very suddenly', () => {
    expect(judge([0, 400, 450, 400])).toEqual([false, true, false, false]);
  });
});
