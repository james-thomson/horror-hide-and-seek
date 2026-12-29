import { clamp } from '../shared/geometry';
import type { MoveInput } from '../shared/movement';
import { MouseGlitches } from './mouseGlitches';

/** How far a thumb travels from first touch to a full sprint, in CSS pixels. */
const STICK_REACH = 62;
/** Ignore tiny wobbles, so a resting thumb keeps you still (and silent). */
const DEAD_ZONE = 0.12;
const TOUCH_LOOK = 0.0062;
const MOUSE_LOOK = 0.0023;
const MAX_PITCH = 1.35;

/** How hard the keyboard "pushes": creeping, walking and running. */
const KEY_PUSH = { creep: 0.4, walk: 0.68, run: 1 };

interface Stick {
  readonly pointer: number;
  /** Where the thumb first landed. */
  readonly x: number;
  readonly y: number;
}

/**
 * Turns thumbs, or mouse and keyboard, into a direction to walk and look.
 * Left half of the screen: a stick appears wherever your thumb lands.
 * Right half: drag to look around.
 */
export class Controls {
  yaw = 0;
  pitch = 0;
  isCrouched = false;
  /** Called when you press to grab or throw. */
  onHand: () => void = () => undefined;
  /** Called when you press your torch's switch. */
  onTorch: () => void = () => undefined;

  private stick: Stick | null = null;
  private looking: { pointer: number; x: number; y: number } | null = null;
  private push = { right: 0, forward: 0 };
  private readonly glitches = new MouseGlitches();
  private readonly keys = new Set<string>();
  private readonly base: HTMLElement;
  private readonly knob: HTMLElement;
  private enabled = false;

  constructor(
    private readonly surface: HTMLElement,
    stickElement: HTMLElement,
    private readonly crouchButton: HTMLElement,
    handButton: HTMLElement,
    torchButton: HTMLElement,
  ) {
    this.base = stickElement;
    this.knob = stickElement.firstElementChild as HTMLElement;
    surface.addEventListener('pointerdown', this.onDown);
    surface.addEventListener('pointermove', this.onMove);
    surface.addEventListener('pointerup', this.onUp);
    surface.addEventListener('pointercancel', this.onUp);
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    // Not 'click', which a second finger doesn't trigger while the first is still walking.
    this.onPress(crouchButton, () => this.crouch(!this.isCrouched));
    this.onPress(handButton, () => this.onHand());
    this.onPress(torchButton, () => this.onTorch());
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => this.release());
  }

  start(): void {
    this.enabled = true;
  }

  crouch(isCrouched: boolean): void {
    this.isCrouched = isCrouched;
    this.crouchButton.setAttribute('aria-pressed', String(isCrouched));
  }

  /** Turn to look this way, straight ahead. */
  face(yaw: number): void {
    this.yaw = yaw;
    this.pitch = 0;
  }

  stop(): void {
    this.enabled = false;
    this.release();
  }

  private onPress(button: HTMLElement, action: () => void): void {
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.enabled) action();
    });
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyC') this.crouch(!this.isCrouched);
    if (e.code === 'KeyE') this.onHand();
    if (e.code === 'KeyF') this.onTorch();
  };

  read(): MoveInput {
    const keys = this.readKeys();
    return {
      right: keys.right || this.push.right,
      forward: keys.forward || this.push.forward,
      yaw: this.yaw,
      isCrouched: this.isCrouched,
    };
  }

  private readKeys(): { right: number; forward: number } {
    const held = (...codes: string[]): number => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    const right = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
    const forward = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown');
    if (right === 0 && forward === 0) return { right: 0, forward: 0 };
    const push = held('ShiftLeft', 'ShiftRight') ? KEY_PUSH.run
      : held('KeyX') ? KEY_PUSH.creep
      : KEY_PUSH.walk;
    const scale = push / Math.hypot(right, forward);
    return { right: right * scale, forward: forward * scale };
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse') {
      if (document.pointerLockElement !== this.surface) lockMouse(this.surface);
      else if (e.button === 0) this.onHand();
      return;
    }
    e.preventDefault();
    this.surface.setPointerCapture(e.pointerId);
    if (e.clientX < window.innerWidth / 2) {
      if (this.stick) return;
      this.stick = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
      this.base.style.translate = `${e.clientX}px ${e.clientY}px`;
      this.base.hidden = false;
      this.moveStick(e);
    } else if (!this.looking) {
      this.looking = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
    }
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse') {
      if (document.pointerLockElement !== this.surface || this.glitches.isGlitch(e.movementX, e.movementY)) return;
      this.look(e.movementX, e.movementY, MOUSE_LOOK);
      return;
    }
    if (e.pointerId === this.stick?.pointer) this.moveStick(e);
    if (e.pointerId === this.looking?.pointer) {
      this.look(e.clientX - this.looking.x, e.clientY - this.looking.y, TOUCH_LOOK);
      this.looking = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
    }
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerId === this.stick?.pointer) this.releaseStick();
    if (e.pointerId === this.looking?.pointer) this.looking = null;
  };

  private look(dx: number, dy: number, sensitivity: number): void {
    this.yaw += dx * sensitivity;
    this.pitch = clamp(this.pitch + dy * sensitivity, -MAX_PITCH, MAX_PITCH);
  }

  private moveStick(e: PointerEvent): void {
    if (!this.stick) return;
    const dx = (e.clientX - this.stick.x) / STICK_REACH;
    const dy = (e.clientY - this.stick.y) / STICK_REACH;
    const length = Math.hypot(dx, dy);
    const capped = Math.min(1, length);
    const push = Math.max(0, (capped - DEAD_ZONE) / (1 - DEAD_ZONE));
    const unit = length > 0 ? 1 / length : 0;
    this.push = { right: dx * unit * push, forward: -dy * unit * push };
    this.knob.style.translate = `${dx * unit * capped * STICK_REACH}px ${dy * unit * capped * STICK_REACH}px`;
    this.base.style.setProperty('--push', push.toFixed(2));
  }

  private releaseStick(): void {
    this.stick = null;
    this.push = { right: 0, forward: 0 };
    this.base.hidden = true;
  }

  private release(): void {
    this.releaseStick();
    this.looking = null;
    this.keys.clear();
  }
}

export function lockMouse(surface: HTMLElement): void {
  void lock(surface);
}

async function lock(surface: HTMLElement): Promise<void> {
  try {
    // Straight from the mouse, because Windows' own adjustments can make the view jump.
    await surface.requestPointerLock({ unadjustedMovement: true });
  } catch (error) {
    // Browsers refuse a new lock for a second or so after Escape. The next click works.
    if (!(error instanceof DOMException) || error.name !== 'NotSupportedError') return;
    // This computer can't do that, so take the ordinary kind.
    await Promise.resolve(surface.requestPointerLock()).catch(() => undefined);
  }
}
