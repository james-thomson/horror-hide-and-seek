import './style.css';
import { floorAt, floorY, roomAt } from '../shared/house';
import type { Vec3 } from '../shared/geometry';
import { movePlayer, SPAWN } from '../shared/movement';
import { Controls, lockMouse } from './controls';
import { Smoothness } from './smoothness';
import { World } from './world';

const BRIGHTNESS_KEY = 'brightness';
/** After a hiccup, carry on from where you were instead of leaping ahead. */
const LONGEST_FRAME = 0.1;

const find = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id} in index.html`);
  return element as T;
};

const canvas = find<HTMLCanvasElement>('view');
const cover = find('cover');
const startButton = find<HTMLButtonElement>('start');
const leaveButton = find<HTMLButtonElement>('leave');
const brightness = find<HTMLInputElement>('brightness');
const stats = find('stats');
const showStats = new URLSearchParams(location.search).has('stats');

const isTouch = matchMedia('(pointer: coarse)').matches;
document.body.classList.toggle('touch', isTouch);

function rememberedBrightness(): string {
  try {
    return localStorage.getItem(BRIGHTNESS_KEY) ?? '1';
  } catch {
    return '1';
  }
}

function remember(value: string): void {
  try {
    localStorage.setItem(BRIGHTNESS_KEY, value);
  } catch {
    // Private browsing: it just won't be remembered.
  }
}

async function goFullScreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    const orientation = screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> };
    await orientation.lock?.('landscape');
  } catch {
    // Not allowed here. The game still works in a normal tab.
  }
}

async function run(): Promise<void> {
  const world = new World(canvas);
  const smoothness = new Smoothness(world.engine);
  const controls = new Controls(canvas, find('stick'));

  brightness.value = rememberedBrightness();
  world.setBrightness(Number(brightness.value));
  brightness.addEventListener('input', () => {
    world.setBrightness(Number(brightness.value));
    remember(brightness.value);
  });

  await world.load((done) => { startButton.textContent = `Loading ${Math.round(done * 100)}%`; });

  let player: Vec3 = { ...SPAWN };
  let playing = false;
  /** The view drifts slowly around the hall behind the start screen. */
  let idle = 0;

  const enter = (): void => {
    playing = true;
    player = { ...SPAWN };
    world.placeHead(player);
    controls.start(0);
    cover.hidden = true;
    leaveButton.hidden = false;
    stats.hidden = !showStats;
    smoothness.reset();
    if (isTouch) void goFullScreen();
    else lockMouse(canvas);
  };

  const leave = (): void => {
    playing = false;
    controls.stop();
    cover.hidden = false;
    leaveButton.hidden = true;
    stats.hidden = true;
    if (document.pointerLockElement) document.exitPointerLock();
    if (document.fullscreenElement) void document.exitFullscreen();
  };

  if (import.meta.env.DEV) {
    // For checking the house from the console: goTo(x, floor, z, yaw)
    Object.assign(window, {
      goTo: (x: number, floor: 0 | 1, z: number, yaw = 0, pitch = 0) => {
        player = { x, y: floorY(floor), z };
        world.placeHead(player);
        controls.yaw = yaw;
        controls.pitch = pitch;
      },
    });
  }

  startButton.addEventListener('click', enter);
  leaveButton.addEventListener('click', leave);
  startButton.textContent = isTouch ? 'Tap to start' : 'Click to start';
  startButton.disabled = false;

  world.engine.runRenderLoop(() => {
    const seconds = Math.min(LONGEST_FRAME, world.engine.getDeltaTime() / 1000);
    if (!playing) {
      idle += seconds;
      world.render(SPAWN, Math.sin(idle * 0.12) * 0.35, 0, 0, seconds);
      return;
    }
    // Before drawing, because changing the sharpness wipes the screen.
    smoothness.frame(world.engine.getDeltaTime() / 1000);
    const before = player;
    player = movePlayer(player, controls.read(), seconds);
    const moved = Math.hypot(player.x - before.x, player.z - before.z);
    world.render(player, controls.yaw, controls.pitch, moved, seconds);
    if (showStats) {
      const room = roomAt(floorAt(player.y), player.x, player.z)?.name ?? '-';
      stats.textContent = [
        `${Math.round(world.engine.getFps())} fps at ${smoothness.describe()}`,
        `${room} (${player.x.toFixed(1)}, ${player.z.toFixed(1)})`,
        `${(moved / Math.max(seconds, 0.001)).toFixed(1)} m/s`,
      ].join('\n');
    }
  });
}

run().catch((error: unknown) => {
  console.error(error);
  startButton.textContent = 'Something went wrong. Reload to try again.';
});
