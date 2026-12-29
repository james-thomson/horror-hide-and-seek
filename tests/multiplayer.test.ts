import { spawnSync } from 'node:child_process';
import { Client, type Room } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { OtherPlayer } from '../src/client/otherPlayer';
import { Prediction } from '../src/client/prediction';
import { startGameServer } from '../src/server/gameServer';
import type { HouseRoom } from '../src/server/houseRoom';
import { HEAD_START, LAIR } from '../src/server/monster';
import { BETWEEN_ROUNDS } from '../src/server/round';
import { TimeAllowance } from '../src/server/timeAllowance';
import { isClear, MAX_SPEED, movePlayer, SPAWNS } from '../src/shared/movement';
import { isMoveBatch, LAST_MINUTE, MAX_PLAYERS, ROOM_NAME, type CrashNoise } from '../src/shared/protocol';
import { HouseState } from '../src/shared/state';
import { THROWABLES } from '../src/shared/throwables';

const FRAME = 1 / 60;
const forward = { right: 0, forward: 1, yaw: 0.3, isCrouched: false };

describe('starting places', () => {
  it('has a clear one for everybody, none on top of another', () => {
    expect(SPAWNS).toHaveLength(MAX_PLAYERS);
    SPAWNS.forEach((a, i) => {
      expect(isClear(a)).toBe(true);
      SPAWNS.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.7));
    });
  });
});

describe('checking moves', () => {
  const step = { right: 0, forward: 1, yaw: 0, isCrouched: false, seconds: FRAME };

  it('accepts real ones', () => {
    expect(isMoveBatch({ id: 1, yaw: 0, isCrouched: false, steps: [step] })).toBe(true);
    expect(isMoveBatch({ id: 1, yaw: 0, isCrouched: false, steps: [] })).toBe(true);
  });

  it.each([
    null, 'hello', {}, { id: 1, yaw: 0, isCrouched: false }, { id: -1, yaw: 0, isCrouched: false, steps: [] }, { id: 1, yaw: NaN, isCrouched: false, steps: [] },
    { id: 1, yaw: 0, isCrouched: false, steps: [null] }, { id: 1, yaw: 0, steps: [] }, { id: 1, yaw: 0, isCrouched: false, steps: [{ ...step, seconds: -1 }] },
    { id: 1, yaw: 0, isCrouched: false, steps: [{ ...step, seconds: 60 }] }, { id: 1, yaw: 0, isCrouched: false, steps: [{ ...step, forward: Infinity }] },
    { id: 1, yaw: 0, isCrouched: false, steps: Array(1000).fill(step) },
  ])('refuses %j', (message) => {
    expect(isMoveBatch(message)).toBe(false);
  });

  it('never allows more movement than time has passed', () => {
    const allowance = new TimeAllowance(0);
    let granted = 0;
    for (let now = 0; now < 10; now += FRAME) granted += allowance.spend(FRAME * 5, now);
    expect(granted).toBeLessThan(12);
    expect(allowance.spend(0.1, 20)).toBe(0.1);
  });
});

describe('moving before the server answers', () => {
  it('stays put when the server agrees, however late it is', () => {
    const me = new Prediction(SPAWNS[0]!);
    let server = { ...SPAWNS[0]! };
    for (let i = 0; i < 4; i++) me.step(forward, FRAME);
    const first = me.takeBatch(0, false)!;
    for (let i = 0; i < 4; i++) me.step(forward, FRAME);
    me.takeBatch(0, false);
    me.step(forward, FRAME);
    const before = { ...me.position };
    for (const s of first.steps) server = movePlayer(server, s, s.seconds);
    me.confirm(server, first.id);
    expect(me.position).toEqual(before);
  });

  it('goes where the server says when they disagree', () => {
    const me = new Prediction(SPAWNS[0]!);
    me.step(forward, FRAME);
    const batch = me.takeBatch(0, false)!;
    me.confirm(SPAWNS[1]!, batch.id);
    expect(me.position).toEqual(SPAWNS[1]);
  });

  it('sends nothing while you stand still', () => {
    const me = new Prediction(SPAWNS[0]!);
    expect(me.takeBatch(0, false)).not.toBeNull();
    me.step({ right: 0, forward: 0, yaw: 0, isCrouched: false }, FRAME);
    expect(me.takeBatch(0, false)).toBeNull();
    expect(me.takeBatch(0.1, false)).not.toBeNull();
  });
});

describe('watching someone else', () => {
  it('glides between updates', () => {
    const other = new OtherPlayer();
    other.update({ x: 0, y: 0, z: 0, yaw: 3.1 }, 1);
    other.update({ x: 0.1, y: 0, z: 0, yaw: -3.1 }, 1.05);
    const halfway = other.poseAt(1.125)!;
    expect(halfway.x).toBeCloseTo(0.05);
    expect(Math.abs(halfway.yaw)).toBeCloseTo(Math.PI); // the short way round
  });

  it('sets off smoothly after standing still for ages', () => {
    const other = new OtherPlayer();
    other.update({ x: 0, y: 0, z: 0, yaw: 0 }, 1);
    other.update({ x: 0.1, y: 0, z: 0, yaw: 0 }, 60);
    expect(other.poseAt(60)!.x).toBe(0);
    expect(other.poseAt(60.1)!.x).toBeCloseTo(0.1);
  });
});

describe('the server', () => {
  const PORT = 25671;
  let server: Server;
  let rooms: Room<unknown, HouseState>[] = [];

  const join = async (): Promise<Room<unknown, HouseState>> => {
    const room = await new Client(`http://127.0.0.1:${PORT}`).join<HouseState>(ROOM_NAME, {}, HouseState);
    rooms.push(room);
    await vi.waitFor(() => expect(room.state.players?.has(room.sessionId)).toBe(true));
    return room;
  };

  beforeAll(async () => { server = await startGameServer({ port: PORT, host: '127.0.0.1' }); });
  afterEach(async () => {
    await Promise.all(rooms.map((room) => room.leave()));
    rooms = [];
  });
  afterAll(() => server.gracefullyShutdown(false));

  it('says so if the port is already taken', async () => {
    const { status, stderr } = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
      `import { startGameServer } from './src/server/gameServer.ts';
       startGameServer({ port: ${PORT}, host: '127.0.0.1' }).catch((e) => { console.error('caught ' + e.code); process.exit(3); });`,
    ], { encoding: 'utf8', timeout: 4000 });
    expect(stderr).toContain('caught EADDRINUSE');
    expect(status).toBe(3);
  });

  it('shows one player walking to another', async () => {
    const [a, b] = [await join(), await join()];
    const start = { ...SPAWNS[0]! };
    const steps = Array.from({ length: 10 }, () => ({ ...forward, seconds: FRAME }));
    a.send('move', { id: 1, yaw: 0.3, isCrouched: false, steps });
    let expected = start;
    for (const s of steps) expected = movePlayer(expected, s, s.seconds);
    await vi.waitFor(() => {
      const seen = b.state.players.get(a.sessionId)!;
      expect(seen.lastBatch).toBe(1);
      expect({ x: seen.x, y: seen.y, z: seen.z }).toEqual(expected);
      expect(seen.yaw).toBeCloseTo(0.3);
    });
  });

  it('ignores nonsense and doesn\'t let anyone speed', async () => {
    const a = await join();
    a.send('move', { id: 'x' });
    const stride = { right: 1, forward: 0, yaw: 0, isCrouched: false, seconds: 0.25 };
    for (let id = 1; id <= 40; id++) a.send('move', { id, yaw: 0, isCrouched: false, steps: [{ ...stride, right: id % 2 ? 0 : 1, forward: id % 2 }] });
    await vi.waitFor(() => expect(a.state.players.get(a.sessionId)!.lastBatch).toBe(40));
    const me = a.state.players.get(a.sessionId)!;
    expect(Math.hypot(me.x - SPAWNS[0]!.x, me.z - SPAWNS[0]!.z)).toBeLessThan(MAX_SPEED * 1.5);
  });

  it('gives four players different places, refuses a fifth, and frees a place when someone leaves', async () => {
    const four = [await join(), await join(), await join(), await join()];
    const last = four[3]!;
    await vi.waitFor(() => expect([...last.state.players.values()].map((p) => p.slot).sort()).toEqual([0, 1, 2, 3]));
    await expect(join()).rejects.toMatchObject({ code: 521 });
    await expect(new Client(`http://127.0.0.1:${PORT}`).joinOrCreate(ROOM_NAME)).rejects.toThrow();

    await four[1]!.leave();
    const newcomer = await vi.waitFor(join);
    expect(newcomer.state.players.get(newcomer.sessionId)!.slot).toBe(1);
  });

  it('turns whoever is caught into a ghost, then starts again once everyone is', async () => {
    const [a, b] = [await join(), await join()];
    const house = matchMaker.getLocalRoomById(a.roomId) as HouseRoom;
    const caught = (id: string): boolean => a.state.players.get(id)!.isCaught;
    house.state.players.get(a.sessionId)!.isCaught = true;
    await vi.waitFor(() => expect(caught(a.sessionId)).toBe(true));
    expect(caught(b.sessionId)).toBe(false);

    // Ghosts can still wander about.
    a.send('move', { id: 1, yaw: 0, isCrouched: false, steps: [{ ...forward, seconds: 0.2 }] });
    await vi.waitFor(() => expect(b.state.players.get(a.sessionId)!.z).toBeGreaterThan(SPAWNS[0]!.z));

    for (let t = 0; t < BETWEEN_ROUNDS + 1; t += 0.1) house.advance(0.1);
    expect(caught(a.sessionId)).toBe(true); // b is still hiding
    house.state.players.get(b.sessionId)!.isCaught = true;
    for (let t = 0; t < BETWEEN_ROUNDS + 1; t += 0.1) house.advance(0.1);
    await vi.waitFor(() => {
      for (const room of [a, b]) {
        const { slot, x, z, isCaught } = b.state.players.get(room.sessionId)!;
        expect({ x, z, isCaught }).toEqual({ x: SPAWNS[slot]!.x, z: SPAWNS[slot]!.z, isCaught: false });
      }
    });
    expect(a.state.monster.x).toBeCloseTo(LAIR.x);
  });

  it('lets the last one alive win, then puts everyone back at the front door', async () => {
    const [a, b] = [await join(), await join()];
    const house = matchMaker.getLocalRoomById(a.roomId) as HouseRoom;
    const round = house.state.round;
    house.advance(0.1);
    expect(house.state.secondsLeft).toBe(0); // two of them are still hiding
    house.state.players.get(b.sessionId)!.isCaught = true;
    house.advance(0.1);
    expect(house.state.secondsLeft).toBe(LAST_MINUTE);

    // Too late to play, so they watch. It would be cheating if a caught player could reload to come back.
    const late = await join();
    expect(late.state.players.get(late.sessionId)!.isCaught).toBe(true);

    // Out of the monster's reach.
    const winner = house.state.players.get(a.sessionId)!;
    winner.assign({ x: 100, z: 100 });
    for (let t = 0; t < LAST_MINUTE; t += 0.1) house.advance(0.1);
    await vi.waitFor(() => expect(b.state.outcome).toBe('survived'));
    expect(winner.isCaught).toBe(false);
    // It can't spoil it now.
    winner.assign(LAIR);
    for (let t = 0; t < BETWEEN_ROUNDS - 1; t += 0.1) house.advance(0.1);
    expect(winner.isCaught).toBe(false);

    for (let t = 0; t < 2; t += 0.1) house.advance(0.1);
    await vi.waitFor(() => expect(b.state.round).toBe(round + 1));
    expect(b.state.outcome).toBe('playing');
    for (const { slot, x, isCaught } of b.state.players.values()) expect({ x, isCaught }).toEqual({ x: SPAWNS[slot]!.x, isCaught: false });
  });

  it('lets one person at a time hold something, and throw it', async () => {
    const [a, b] = [await join(), await join()];
    const house = matchMaker.getLocalRoomById(a.roomId) as HouseRoom;
    const ball = THROWABLES[0]!.start;
    const item = (): { x: number; z: number; heldBy: string } => b.state.items[0]!;

    a.send('grab', { item: 0 });
    a.send('grab', { item: 'ball' });
    a.send('grab', { item: 999 });
    a.send('move', { id: 1, yaw: 0, isCrouched: true, steps: [] });
    await vi.waitFor(() => expect(b.state.players.get(a.sessionId)!.isCrouched).toBe(true));
    expect(item().heldBy).toBe(''); // too far away

    for (const { sessionId } of [a, b]) house.state.players.get(sessionId)!.assign({ x: 6.6, z: 0.6 });
    a.send('grab', { item: 0 });
    await vi.waitFor(() => expect(item().heldBy).toBe(a.sessionId));
    b.send('grab', { item: 0 });
    b.send('throw', { yaw: 0, pitch: 0 });
    a.send('throw', { yaw: 'left', pitch: 0 });
    a.send('throw', { yaw: 0, pitch: 0 });
    await vi.waitFor(() => {
      expect(item().heldBy).toBe('');
      expect(item().z).toBeGreaterThan(ball.z + 2);
    });
  });

  it('shows everyone your torch, and takes it away when you\'re caught', async () => {
    const [a, b] = [await join(), await join()];
    const house = matchMaker.getLocalRoomById(a.roomId) as HouseRoom;
    const torch = (): string => b.state.players.get(a.sessionId)!.torch;
    expect(torch()).toBe('off');
    a.send('torch', { isOn: 'yes' });
    a.send('torch', { isOn: true });
    await vi.waitFor(() => expect(torch()).toBe('on'));
    // Wake the monster beside them, at the far end of the house from b.
    house.state.players.get(a.sessionId)!.assign(LAIR);
    for (let t = 0; t < HEAD_START + 1; t += 0.1) house.advance(0.1);
    await vi.waitFor(() => expect(b.state.players.get(a.sessionId)!.isCaught).toBe(true));
    expect(torch()).toBe('off');
    a.send('torch', { isOn: true });
    await new Promise((r) => setTimeout(r, 100));
    expect(torch()).toBe('off');
  });

  it('tells everyone where something crashed', async () => {
    const [a, b] = [await join(), await join()];
    const house = matchMaker.getLocalRoomById(a.roomId) as HouseRoom;
    const crashes: CrashNoise[] = [];
    b.onMessage('crash', (noise: CrashNoise) => crashes.push(noise));
    house.state.players.get(a.sessionId)!.assign({ x: 6.6, z: 0.6 });
    a.send('grab', { item: 0 });
    a.send('throw', { yaw: 0, pitch: 0 });
    await vi.waitFor(() => expect(crashes.length).toBeGreaterThan(0));
    expect(crashes[0]!.item).toBe(0);
    expect(crashes[0]!.impact).toBeGreaterThan(1);
    expect(crashes[0]!.z).toBeGreaterThan(1);
  });

  it('drops what you\'re holding when you leave', async () => {
    const [a, b] = [await join(), await join()];
    const house = matchMaker.getLocalRoomById(a.roomId) as HouseRoom;
    house.state.players.get(a.sessionId)!.assign({ x: 0.8, z: 2.8 });
    a.send('grab', { item: 2 });
    await vi.waitFor(() => expect(b.state.items[2]!.heldBy).toBe(a.sessionId));
    await a.leave();
    await vi.waitFor(() => expect(b.state.items[2]!.heldBy).toBe(''));
  });

  it('keeps your place when the connection drops', async () => {
    const a = await join();
    const watcher = await join();
    a.reconnection.minUptime = -Infinity;
    a.send('move', { id: 7, yaw: 1, isCrouched: false, steps: [{ ...forward, seconds: 0.2 }] });
    await vi.waitFor(() => expect(a.state.players.get(a.sessionId)!.lastBatch).toBe(7));
    const { x, z } = a.state.players.get(a.sessionId)!;
    const reconnected = new Promise<void>((done) => a.onReconnect(done));
    await new Promise((r) => setTimeout(r, 50));
    a.connection.close(4010);
    await reconnected;
    await vi.waitFor(() => expect(watcher.state.players.size).toBe(2));
    expect(a.state.players.get(a.sessionId)).toMatchObject({ x, z, lastBatch: 7 });
  });
});
