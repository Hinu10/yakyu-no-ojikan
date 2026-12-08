// Web Audio で短い効果音・歓声・応援を生成する。音声素材の読み込みは不要。
import { Ouen } from './ouen.ts';

export type SoundKind = 'pitch' | 'bat' | 'bunt' | 'glove' | 'bounce' | 'throw' | 'fence' | 'miss' | 'call' | 'out' | 'safe' | 'score' | 'homerun' | 'balloon';

export class Sound {
  private readonly effectsEnabled: boolean;
  private context: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private lastPlayed = new Map<SoundKind, number>();
  /** 歓声の出力。ポーズやメニューではここを絞り、鳴っている歓声も止める。 */
  private crowd: GainNode | null = null;
  private crowdLoop: AudioBuffer | null = null;
  private crowdOn = false;
  private lastCheer = -1;
  private lastCheerPower = 0;
  /** ざわめき（歓声のベース。試合の盛り上がりで大きくなる）と、応援席の鳴り物。 */
  private murmur: GainNode | null = null;
  private ouen: Ouen | null = null;

  constructor({ effects = true } = {}) {
    this.effectsEnabled = effects;
  }

  unlock() {
    try {
      this.context ??= new AudioContext();
      if (this.context.state !== 'running') void this.context.resume().catch(() => {});
    } catch {
      // 音声機能が使えなくても試合は続ける。
    }
  }

  suspend() {
    if (this.context) void this.context.suspend().catch(() => {});
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noise) return this.noise;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.5), ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    return (this.noise = buffer);
  }

  /** 歓声用の長いノイズ。繰り返しが耳につかないよう 4 秒にする。 */
  private loopBuffer(ctx: AudioContext): AudioBuffer {
    if (this.crowdLoop) return this.crowdLoop;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < samples.length; i++) {
      // 少し低域寄りのノイズにして、歓声らしくする。
      last = last * 0.6 + (Math.random() * 2 - 1) * 0.4;
      samples[i] = last * 1.8;
    }
    return (this.crowdLoop = buffer);
  }

  private crowdBus(ctx: AudioContext): GainNode {
    if (this.crowd) return this.crowd;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(ctx.destination);
    return (this.crowd = bus);
  }

  /** 試合中だけ歓声を通す。毎フレーム呼んでよい（変わったときだけフェードする）。 */
  setCrowd(active: boolean) {
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running' || active === this.crowdOn) return;
    this.crowdOn = active;
    const gain = this.crowdBus(ctx).gain;
    gain.cancelScheduledValues(ctx.currentTime);
    gain.setTargetAtTime(active ? 1 : 0, ctx.currentTime, active ? 0.05 : 0.15);
  }

  /** ざわめきの大きさ（level は試合の盛り上がり 0〜1）。毎フレーム呼んでよい。 */
  setMurmur(level: number) {
    const ctx = this.context;
    if (!this.crowdOn || !ctx || ctx.state !== 'running') return;
    if (!this.murmur) {
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      source.buffer = this.loopBuffer(ctx);
      source.loop = true;
      filter.type = 'bandpass';
      filter.frequency.value = 700;
      filter.Q.value = 0.4;
      this.murmur = ctx.createGain();
      this.murmur.gain.value = 0;
      source.connect(filter).connect(this.murmur).connect(this.crowdBus(ctx));
      source.start();
    }
    this.murmur.gain.setTargetAtTime(0.012 + 0.05 * Math.max(0, Math.min(1, level)), ctx.currentTime, 0.4);
  }

  /** 応援席の鳴り物。teamId（攻撃中の球団）が null なら止める。chance ならチャンステーマ。毎フレーム呼んでよい。 */
  setOuen(teamId: string | null, chance: boolean) {
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running' || (!teamId && !this.ouen)) return;
    this.ouen ??= new Ouen(ctx, ctx.destination);
    this.ouen.set(teamId, chance);
    this.ouen.update();
  }

  /** 実況やアナウンスの声が聞こえるように、鳴り物を小さくする。毎フレーム呼んでよい。 */
  duckOuen(on: boolean) {
    this.ouen?.setDucked(on);
  }

  /** 安打・得点・本塁打の歓声。strength は 0.5（安打）〜 1.2（本塁打）くらい。hold 秒のあいだ声を保つ。 */
  cheer(strength: number, hold = 0) {
    const ctx = this.context;
    if (!this.crowdOn || !ctx || ctx.state !== 'running') return;
    const at = ctx.currentTime;
    const power = Math.max(0.2, Math.min(1.3, strength));
    // 続けて鳴らしても重ならないようにする。ただし、より大きな歓声には重ねて盛り上げる。
    if (at - this.lastCheer < 0.5 && power <= this.lastCheerPower) return;
    this.lastCheer = at;
    this.lastCheerPower = power;
    const length = 1.6 + 2.2 * power + hold;
    const bus = this.crowdBus(ctx);
    for (const [frequency, share] of [[900, 1], [2300, 0.35]] as const) {
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      source.buffer = this.loopBuffer(ctx);
      source.loop = true;
      filter.type = 'bandpass';
      filter.frequency.value = frequency;
      filter.Q.value = 0.5;
      const peak = 0.11 * power * share;
      gain.gain.setValueAtTime(0.001, at);
      gain.gain.exponentialRampToValueAtTime(peak, at + 0.2 + 0.15 * power);
      gain.gain.setValueAtTime(peak, at + 0.5 + 0.6 * power + hold);
      gain.gain.exponentialRampToValueAtTime(0.001, at + length);
      source.connect(filter).connect(gain).connect(bus);
      source.start(at, Math.random() * 3);
      source.stop(at + length + 0.05);
    }
  }

  /** 死球のときのブーイング。たくさんの低い「ブーー」を少しずつずらして重ね、ざわめきも混ぜる。 */
  boo(strength = 1) {
    const ctx = this.context;
    if (!this.crowdOn || !ctx || ctx.state !== 'running') return;
    const at = ctx.currentTime;
    const power = Math.max(0.3, Math.min(1.3, strength));
    const length = 2.6 + 1.2 * power;
    const bus = this.crowdBus(ctx);
    // 「ウ」の口の形：低めの帯域だけ通す。
    const voice = ctx.createBiquadFilter();
    voice.type = 'lowpass';
    voice.frequency.value = 420;
    voice.Q.value = 0.9;
    const out = ctx.createGain();
    out.gain.value = 1;
    voice.connect(out).connect(bus);
    for (let k = 0; k < 18; k++) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = at + Math.random() * 0.35;
      const end = start + length * (0.75 + Math.random() * 0.25);
      const base = 95 + Math.random() * 110;
      oscillator.type = 'sawtooth';
      oscillator.frequency.setValueAtTime(base * 1.04, start);
      oscillator.frequency.linearRampToValueAtTime(base, start + 0.4);
      oscillator.frequency.linearRampToValueAtTime(base * 0.93, end);
      const peak = (0.018 * power) / Math.sqrt(18) * 2.2;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.35);
      gain.gain.setValueAtTime(peak, end - 0.8);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.connect(gain).connect(voice);
      oscillator.start(start);
      oscillator.stop(end + 0.05);
    }
    // 声のかすれ（低いざわめき）。
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = this.loopBuffer(ctx);
    source.loop = true;
    filter.type = 'bandpass';
    filter.frequency.value = 380;
    filter.Q.value = 0.7;
    const peak = 0.06 * power;
    gain.gain.setValueAtTime(0.001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.4);
    gain.gain.setValueAtTime(peak, at + length - 1);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    source.connect(filter).connect(gain).connect(bus);
    source.start(at, Math.random() * 3);
    source.stop(at + length + 0.05);
  }

  private tone(ctx: AudioContext, at: number, frequency: number, endFrequency: number, duration: number, volume: number, type: OscillatorType = 'sine') {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, at);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), at + duration);
    gain.gain.setValueAtTime(0.001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.008, duration / 3));
    gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.01);
  }

  private burst(ctx: AudioContext, at: number, duration: number, volume: number, cutoff: number) {
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = this.noiseBuffer(ctx);
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start(at);
    source.stop(at + duration);
  }

  play(kind: SoundKind, strength = 1) {
    const ctx = this.context;
    if (!this.effectsEnabled || !ctx || ctx.state !== 'running') return;
    const at = ctx.currentTime;
    // 早送り中に同種の音が重なり過ぎないようにする。
    if (at - (this.lastPlayed.get(kind) ?? -1) < 0.08) return;
    this.lastPlayed.set(kind, at);
    const power = Math.max(0.45, Math.min(1.4, strength));
    switch (kind) {
      case 'pitch':
        this.burst(ctx, at, 0.13, 0.075, 1200);
        this.tone(ctx, at, 230, 95, 0.16, 0.06);
        break;
      case 'bat':
        this.burst(ctx, at, 0.09, 0.28 * power, 3600);
        this.tone(ctx, at, 560, 165, 0.16, 0.23 * power, 'triangle');
        this.tone(ctx, at, 1050, 420, 0.08, 0.09 * power);
        break;
      case 'bunt':
        this.burst(ctx, at, 0.055, 0.12, 2400);
        this.tone(ctx, at, 340, 180, 0.1, 0.08, 'triangle');
        break;
      case 'glove':
        this.burst(ctx, at, 0.12, 0.22 * power, 950);
        this.tone(ctx, at, 145, 65, 0.12, 0.14 * power);
        break;
      case 'bounce':
        this.burst(ctx, at, 0.055, 0.12, 1100);
        this.tone(ctx, at, 190, 85, 0.07, 0.07);
        break;
      case 'throw':
        this.burst(ctx, at, 0.1, 0.065, 1800);
        this.tone(ctx, at, 320, 145, 0.12, 0.045);
        break;
      case 'fence':
        this.burst(ctx, at, 0.2, 0.2, 1700);
        this.tone(ctx, at, 280, 80, 0.22, 0.16, 'triangle');
        break;
      case 'miss':
        this.burst(ctx, at, 0.14, 0.06, 1500);
        break;
      case 'call':
        this.tone(ctx, at, 480, 400, 0.1, 0.065, 'triangle');
        break;
      case 'out':
        this.tone(ctx, at, 420, 270, 0.16, 0.09, 'triangle');
        break;
      case 'safe':
        this.tone(ctx, at, 480, 670, 0.13, 0.08, 'triangle');
        break;
      case 'score':
        this.tone(ctx, at, 520, 520, 0.16, 0.09, 'triangle');
        this.tone(ctx, at + 0.12, 660, 660, 0.22, 0.09, 'triangle');
        break;
      case 'homerun':
        this.tone(ctx, at, 390, 390, 0.18, 0.11, 'triangle');
        this.tone(ctx, at + 0.13, 520, 520, 0.18, 0.11, 'triangle');
        this.tone(ctx, at + 0.26, 780, 780, 0.38, 0.12, 'triangle');
        break;
      case 'balloon':
        // ジェット風船：たくさんの「ピューッ」が少しずつずれて上がっていく。
        for (let k = 0; k < 24; k++) {
          const start = at + Math.random() * 0.6;
          const base = 500 + Math.random() * 500;
          this.tone(ctx, start, base, base * (2.2 + Math.random()), 1.1 + Math.random() * 0.6, 0.012, 'sine');
        }
        break;
    }
  }
}
