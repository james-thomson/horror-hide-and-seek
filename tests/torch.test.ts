import { describe, expect, it } from 'vitest';
import { distanceToWall } from '../src/client/scene/othersTorch';
import { canSee } from '../src/server/senses';
import { Torch } from '../src/server/torch';
import { exposure } from '../src/shared/light';
import { isTorchSwitch } from '../src/shared/protocol';
import type { TorchMode } from '../src/shared/state';

const TICK = 1 / 30;
const wait = (torch: Torch, seconds: number, each: (mode: TorchMode) => void = () => undefined): void => {
  for (let t = 0; t < seconds; t += TICK) {
    torch.update(TICK);
    each(torch.mode);
  }
};

describe('a torch', () => {
  it('flickers, dies, and won\'t come back on by itself', () => {
    const torch = new Torch(() => 0.5);
    torch.switch(true);
    const modes: TorchMode[] = [];
    wait(torch, 60, (mode) => { if (modes.at(-1) !== mode) modes.push(mode); });
    expect(modes).toEqual(['on', 'failing', 'dead', 'off']);
  });

  it('can\'t be switched on while it\'s dead, but works again later', () => {
    const torch = new Torch(() => 0);
    torch.switch(true);
    while (torch.mode !== 'dead') torch.update(TICK);
    torch.switch(true);
    expect(torch.mode).toBe('dead');
    wait(torch, 5);
    torch.switch(true);
    expect(torch.mode).toBe('on');
  });

  it('only runs down while it\'s on, and switching it off and on doesn\'t cheat it', () => {
    const torch = new Torch(() => 0);
    wait(torch, 100);
    torch.switch(true);
    wait(torch, 10);
    expect(torch.mode).toBe('on');
    while (torch.mode !== 'failing') torch.update(TICK);
    torch.switch(false);
    wait(torch, 20);
    torch.switch(true);
    expect(torch.mode).toBe('failing');
  });

  it('gives you away in the dark', () => {
    const inTheDark = { x: 6, y: 0, z: 5, isCrouched: false };
    const monster = { x: 6, y: 0, z: 1 };
    expect(exposure(inTheDark)).toBe(0);
    expect(exposure({ ...inTheDark, isTorchOn: true })).toBe(1);
    expect(canSee(monster, 0, inTheDark, false)).toBe(false);
    expect(canSee(monster, 0, { ...inTheDark, isTorchOn: true }, false)).toBe(true);
  });

  it('shines as far as the wall', () => {
    expect(distanceToWall({ x: 6, y: 2, z: 1 }, { x: -1, y: 0, z: 0 })).toBeCloseTo(0.9, 1);
  });

  it('refuses nonsense', () => {
    expect(isTorchSwitch({ isOn: true })).toBe(true);
    for (const message of [null, {}, { isOn: 'yes' }, true]) expect(isTorchSwitch(message)).toBe(false);
  });
});
