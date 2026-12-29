import './style.css';
import type { Vec3 } from '../shared/geometry';
import { floorAt, roomAt } from '../shared/house';
import { SPAWN } from '../shared/movement';
import { MAX_PLAYERS } from '../shared/protocol';
import { Connection, explainFailure } from './connection';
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
const company = find('company');
const fate = find('fate');
const problem = find('problem');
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

/** Only touch the page when the words change, because this runs every frame. */
function say(element: HTMLElement, words: string): void {
  if (element.textContent !== words) element.textContent = words;
}

function describeCompany({ playerCount, caughtCount }: Connection): string {
  const caught = caughtCount > 0 ? `, ${caughtCount} caught` : '';
  return `${playerCount} of ${MAX_PLAYERS} in the house${caught}`;
}

function describeFate({ isCaught, playerCount, caughtCount }: Connection): string {
  if (!isCaught) return '';
  if (playerCount === 1) return 'It found you. Starting again soon.';
  if (caughtCount === playerCount) return 'It found all of you. Starting again soon.';
  return 'It found you. You\'re a ghost until everyone is caught.';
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

  const startLabel = isTouch ? 'Tap to start' : 'Click to start';
  let connection: Connection | null = null;
  /** The view drifts slowly around the hall behind the start screen. */
  let idle = 0;

  const enter = async (): Promise<void> => {
    startButton.disabled = true;
    startButton.textContent = 'Opening the door';
    problem.hidden = true;
    // Browsers only allow these straight after a tap, so don't wait to be let in.
    if (isTouch) void goFullScreen();
    else lockMouse(canvas);
    try {
      connection = await Connection.join();
    } catch (error) {
      console.error(error);
      showCover(explainFailure(error));
      return;
    }
    connection.onLost = () => showCover('You lost touch with the house. Try going back in.');
    const startAtTheDoor = (): void => {
      if (!connection) return;
      world.placeHead(connection.position);
      controls.face(0);
    };
    connection.onNewRound = startAtTheDoor;
    controls.start();
    startAtTheDoor();
    cover.hidden = true;
    leaveButton.hidden = false;
    company.hidden = false;
    stats.hidden = !showStats;
    smoothness.reset();
  };

  const showCover = (message = ''): void => {
    connection = null;
    controls.stop();
    world.showOthers([], 0);
    world.showMonster(null, 0);
    document.body.classList.remove('ghost');
    fate.textContent = '';
    problem.textContent = message;
    problem.hidden = message === '';
    startButton.disabled = false;
    startButton.textContent = startLabel;
    cover.hidden = false;
    leaveButton.hidden = true;
    company.hidden = true;
    stats.hidden = true;
    if (document.pointerLockElement) document.exitPointerLock();
    if (document.fullscreenElement) void document.exitFullscreen();
  };

  if (import.meta.env.DEV) {
    // For checking the house from the console: goTo(x, floor, z, yaw)
    Object.assign(window, {
      goTo: (x: number, floor: 0 | 1, z: number, yaw = 0, pitch = 0) => {
        connection?.goTo(x, floor, z);
        controls.yaw = yaw;
        controls.pitch = pitch;
      },
    });
  }

  startButton.addEventListener('click', () => void enter());
  leaveButton.addEventListener('click', () => {
    connection?.leave();
    showCover();
  });
  startButton.textContent = startLabel;
  startButton.disabled = false;

  world.engine.runRenderLoop(() => {
    const seconds = Math.min(LONGEST_FRAME, world.engine.getDeltaTime() / 1000);
    if (!connection) {
      idle += seconds;
      world.render(SPAWN, Math.sin(idle * 0.12) * 0.35, 0, 0, seconds);
      return;
    }
    // Before drawing, because changing the sharpness wipes the screen.
    smoothness.frame(world.engine.getDeltaTime() / 1000);
    const before = connection.position;
    connection.frame(controls.read(), seconds);
    const player = connection.position;
    const moved = Math.hypot(player.x - before.x, player.z - before.z);
    const monster = connection.seeMonster();
    world.showOthers(connection.seeOthers(), seconds);
    world.showMonster(monster, seconds);
    document.body.classList.toggle('ghost', connection.isCaught);
    say(fate, describeFate(connection));
    world.render(player, controls.yaw, controls.pitch, moved, seconds);
    say(company, connection.isDropped
      ? 'Lost the connection. Trying to get back in'
      : describeCompany(connection));
    if (showStats) {
      const nameRoom = ({ x, y, z }: Readonly<Vec3>): string => roomAt(floorAt(y), x, z)?.name ?? '-';
      stats.textContent = [
        `${Math.round(world.engine.getFps())} fps at ${smoothness.describe()}`,
        `${nameRoom(player)} (${player.x.toFixed(1)}, ${player.z.toFixed(1)})`,
        `${(moved / Math.max(seconds, 0.001)).toFixed(1)} m/s`,
        monster ? `monster ${monster.mood}, ${nameRoom(monster.pose)}` : '',
      ].join('\n');
    }
  });
}

run().catch((error: unknown) => {
  console.error(error);
  startButton.textContent = 'Something went wrong. Reload to try again.';
});
