import { isOpen, type Vec3 } from '../../shared/geometry';
import { STRUCTURE_OCCLUDERS } from '../../shared/house';

/*
 * Plays sounds from places in the house, so that through headphones you can
 * tell where they are.
 */

/** Files in public/sounds. */
const NAMES = [
  'step-wood-1', 'step-wood-2', 'step-wood-3', 'step-wood-4',
  'step-carpet-1', 'step-carpet-2', 'step-carpet-3',
  'step-hard-1', 'step-hard-2', 'step-hard-3',
  'monster-step-1', 'monster-step-2', 'monster-step-3',
  'ball-1', 'ball-2', 'tin-1', 'tin-2', 'tin-3', 'block-1', 'block-2', 'cup-1', 'cup-2', 'cup-3',
  'creak-1', 'creak-2', 'creak-3', 'creak-4', 'creak-5',
  'breathing', 'breath-close', 'growl', 'scream', 'sting-caught', 'sting-seen', 'sting-low',
  'wind', 'torch-on', 'torch-off',
] as const;
type FileName = typeof NAMES[number];
export type SoundName = FileName | 'heartbeat';

/** Walls and floors take the edge off a sound. */
const MUFFLED = { pitch: 480, volume: 0.6 };
const CLEAR = { pitch: 18000, volume: 1 };
/** Full volume this close, in metres, and quieter with every step beyond. */
const CLOSE = 1.6;
/** Seconds for a lasting sound to change, so it never clicks. */
const GLIDE = 0.08;
/** The end of a loop is blended into its start for this long. */
const SEAM = 0.35;

export interface PlayOptions {
  /** Where it comes from. Leave it out for sounds inside your own head. */
  readonly at?: Readonly<Vec3>;
  readonly volume?: number;
  /** Lower than 1 is slower and deeper. */
  readonly rate?: number;
  /** Seconds from now. */
  readonly delay?: number;
}

/** A sound that goes on until you turn it down. */
export interface LastingSound {
  set(options: { readonly at?: Readonly<Vec3>; readonly volume: number; readonly rate?: number }): void;
}

/** All that the rest of the game needs, so tests can listen in without a sound card. */
export interface Speaker {
  play(name: SoundName, options?: PlayOptions): void;
  /** Starts silent. */
  loop(name: SoundName): LastingSound;
  /** Where your ears are, and which way you're facing. */
  listenFrom(ears: Readonly<Vec3>, yaw: number): void;
}

interface Route {
  readonly input: AudioNode;
  readonly gain: GainNode;
  readonly filter: BiquadFilterNode | null;
  readonly panner: PannerNode | null;
}

export class HeadphoneSpeaker implements Speaker {
  private readonly context = new AudioContext({ latencyHint: 'interactive' });
  private readonly output: AudioNode;
  private readonly sounds = new Map<SoundName, AudioBuffer>();
  private ears: Readonly<Vec3> = { x: 0, y: 0, z: 0 };

  constructor() {
    // Several loud things at once shouldn't crackle.
    const limiter = this.context.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    // It also turns everything up, so bring that back down before it distorts.
    const headroom = this.context.createGain();
    headroom.gain.value = 0.7;
    limiter.connect(headroom).connect(this.context.destination);
    this.output = limiter;
  }

  async load(): Promise<void> {
    this.sounds.set('heartbeat', makeHeartbeat(this.context));
    await Promise.all(NAMES.map(async (name) => {
      const response = await fetch(`sounds/${name}.mp3`);
      if (!response.ok) throw new Error(`Missing sound: ${name}`);
      this.sounds.set(name, await this.context.decodeAudioData(await response.arrayBuffer()));
    }));
  }

  /** Browsers only allow sound after a tap, so call this from one. */
  wake(): void {
    void this.context.resume();
  }

  /** Freeze every sound where it is. */
  sleep(): void {
    void this.context.suspend();
  }

  listenFrom(ears: Readonly<Vec3>, yaw: number): void {
    this.ears = ears;
    const { listener } = this.context;
    // Sound's z axis points the other way from the house's.
    listener.positionX.value = ears.x;
    listener.positionY.value = ears.y;
    listener.positionZ.value = -ears.z;
    listener.forwardX.value = Math.sin(yaw);
    listener.forwardY.value = 0;
    listener.forwardZ.value = -Math.cos(yaw);
  }

  play(name: SoundName, { at, volume = 1, rate = 1, delay = 0 }: PlayOptions = {}): void {
    // A sleeping speaker would save them up and play them all at once.
    if (this.context.state !== 'running') return;
    const source = this.context.createBufferSource();
    source.buffer = this.sounds.get(name)!;
    source.playbackRate.value = rate;
    const route = this.route(at !== undefined);
    this.aim(route, at, volume, 0);
    source.connect(route.input);
    source.onended = () => route.gain.disconnect();
    source.start(this.context.currentTime + delay);
  }

  loop(name: SoundName): LastingSound {
    const source = this.context.createBufferSource();
    source.buffer = withoutSeam(this.context, this.sounds.get(name)!);
    source.loop = true;
    let route: Route | null = null;
    return {
      set: ({ at, volume, rate = 1 }) => {
        if (!route) {
          route = this.route(at !== undefined);
          route.gain.gain.value = 0;
          source.connect(route.input);
          source.start();
        }
        this.aim(route, at, volume, GLIDE);
        source.playbackRate.setTargetAtTime(rate, this.context.currentTime, GLIDE);
      },
    };
  }

  private route(hasPlace: boolean): Route {
    const gain = this.context.createGain();
    if (!hasPlace) {
      gain.connect(this.output);
      return { input: gain, gain, filter: null, panner: null };
    }
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    const panner = this.context.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = CLOSE;
    filter.connect(panner).connect(gain).connect(this.output);
    return { input: filter, gain, filter, panner };
  }

  private aim({ gain, filter, panner }: Route, at: Readonly<Vec3> | undefined, volume: number, glide: number): void {
    const now = this.context.currentTime;
    const set = (param: AudioParam, value: number): void => {
      if (glide > 0) param.setTargetAtTime(value, now, glide);
      else param.value = value;
    };
    if (!at || !filter || !panner) {
      set(gain.gain, volume);
      return;
    }
    const { pitch, volume: heard } = isOpen(this.ears, at, STRUCTURE_OCCLUDERS) ? CLEAR : MUFFLED;
    set(filter.frequency, pitch);
    set(gain.gain, volume * heard);
    panner.positionX.value = at.x;
    panner.positionY.value = at.y;
    panner.positionZ.value = -at.z;
  }
}

/** Two dull thumps: lub-dub. */
function makeHeartbeat(context: BaseAudioContext): AudioBuffer {
  const { sampleRate } = context;
  const buffer = context.createBuffer(1, Math.ceil(sampleRate * 0.5), sampleRate);
  const samples = buffer.getChannelData(0);
  for (const { at, pitch, volume } of [{ at: 0, pitch: 62, volume: 0.9 }, { at: 0.17, pitch: 74, volume: 0.6 }]) {
    for (let i = Math.floor(at * sampleRate); i < samples.length; i++) {
      const t = i / sampleRate - at;
      const swell = Math.min(1, t / 0.012) * Math.exp(-t * 24);
      // Each thump drops in pitch. The overtone is for phone speakers, which can't play the lowest notes.
      const phase = 2 * Math.PI * pitch * (t + 0.02 * (1 - Math.exp(-t * 30)));
      samples[i]! += volume * swell * (Math.sin(phase) + 0.35 * Math.sin(2 * phase));
    }
  }
  return buffer;
}

/** A copy whose end runs smoothly into its start. */
function withoutSeam(context: BaseAudioContext, original: AudioBuffer): AudioBuffer {
  const seam = Math.floor(SEAM * original.sampleRate);
  const length = original.length - seam;
  const buffer = context.createBuffer(original.numberOfChannels, length, original.sampleRate);
  for (let channel = 0; channel < original.numberOfChannels; channel++) {
    const from = original.getChannelData(channel);
    const to = buffer.getChannelData(channel);
    to.set(from.subarray(0, length));
    for (let i = 0; i < seam; i++) {
      const t = i / seam;
      to[i] = from[i]! * Math.sqrt(t) + from[length + i]! * Math.sqrt(1 - t);
    }
  }
  return buffer;
}
