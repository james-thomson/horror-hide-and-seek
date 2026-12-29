import { describe, expect, it } from 'vitest';
import { Round, SURVIVE_ALONE } from '../src/server/round';
import { LAST_MINUTE } from '../src/shared/protocol';

const hiding = { isCaught: false };
const caught = { isCaught: true };

describe('winning', () => {
  it('takes three minutes alone, and the last one is the worst', () => {
    const round = new Round();
    round.update(1, [hiding]);
    expect(round.secondsLeft).toBe(SURVIVE_ALONE - 1);
    expect(round.fury).toBe(0);
    round.update(SURVIVE_ALONE - LAST_MINUTE, [hiding]);
    const early = round.fury;
    expect(early).toBeGreaterThan(0);
    round.update(LAST_MINUTE - 2, [hiding]);
    expect(round.fury).toBeGreaterThan(early);
    expect(round.outcome).toBe('playing');
    round.update(1, [hiding]);
    expect(round.outcome).toBe('survived');
    expect(round.secondsLeft).toBe(0);
  });

  it('takes one more minute once you\'re the last one alive', () => {
    const round = new Round();
    for (let i = 0; i < 500; i++) round.update(1, [hiding, hiding, caught]);
    expect(round.outcome).toBe('playing');
    round.update(1, [hiding, caught, caught]);
    expect(round.secondsLeft).toBe(LAST_MINUTE - 1);
    // The ghosts leaving changes nothing.
    round.update(LAST_MINUTE - 1, [hiding]);
    expect(round.outcome).toBe('survived');
  });

  it('is too late if it gets you in the last second', () => {
    const round = new Round();
    round.update(SURVIVE_ALONE - 1, [hiding]);
    round.update(1, [caught]);
    expect(round.outcome).toBe('caught');
  });

  it('starts the clock again if someone joins you early, but shuts the door once it matters', () => {
    const round = new Round();
    round.update(60, [hiding]);
    expect(round.isOpen).toBe(true);
    round.update(1, [hiding, hiding]);
    expect(round.secondsLeft).toBe(0);
    round.update(1, [hiding, caught]);
    expect(round.isOpen).toBe(false);
  });
});
