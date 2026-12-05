// 応援席の鳴り物：トランペットのメロディと太鼓を Web Audio で作って鳴らす（音声素材は使わない）。
// メロディは球団の ID から決まり、球団ごとに違う。チャンスでは短調の速い「チャンステーマ」に切り替える。

/** 1小節の拍数と、くり返す小節数。 */
const BEATS = 4;
const BARS = 4;
const TEMPO = { normal: 132, chance: 152 };
/** トランペットの音階（半音）。ふだんは長調、チャンスは短調の五音音階。 */
const SCALE = { normal: [0, 2, 4, 7, 9, 12, 14, 16], chance: [0, 3, 5, 7, 10, 12, 15, 17] };
const ROOT = { normal: 392, chance: 349 };
/** 1拍の刻み方（拍の長さに対する割合）。 */
const RHYTHMS = [[1], [0.5, 0.5], [0.75, 0.25], [0.5, 0.25, 0.25], [0.25, 0.25, 0.5]];
/** 先読みして予約する秒。 */
const LOOKAHEAD = 0.3;
const VOLUME = 0.075;
/** 話し声が重なるときの鳴り物の音量（割合）。 */
const DUCKED = 0.25;

interface Note {
  /** 曲の頭からの拍。 */
  at: number;
  len: number;
  /** 音の高さ（Hz）。null は休み。 */
  freq: number | null;
}

interface Theme {
  tempo: number;
  notes: Note[];
  /** 太鼓を打つ拍。 */
  drums: number[];
}

/** 文字列から決まる乱数（mulberry32）。 */
function seeded(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 球団 teamId の応援歌（chance ならチャンステーマ）。2小節ずつの問いと答えで、最後は主音に戻る。 */
export function themeOf(teamId: string, chance: boolean): Theme {
  const kind = chance ? 'chance' : 'normal';
  const rand = seeded(`${teamId}:${kind}`);
  const scale = SCALE[kind];
  const notes: Note[] = [];
  const total = BEATS * BARS;
  let step = Math.floor(rand() * 3) + 2;
  // 前半2小節を作り、後半は同じリズムで終わりだけ主音へ向かう（応援歌らしいくり返し）。
  const half: { at: number; len: number; step: number }[] = [];
  for (let beat = 0; beat < total / 2; beat++) {
    const rhythm = beat === total / 2 - 1 ? [1] : RHYTHMS[Math.floor(rand() * RHYTHMS.length)];
    let at = beat;
    for (const r of rhythm) {
      step = Math.max(0, Math.min(scale.length - 1, step + Math.round((rand() - 0.5) * 3)));
      half.push({ at, len: r, step });
      at += r;
    }
  }
  const freq = (k: number) => ROOT[kind] * 2 ** (scale[k] / 12);
  for (const n of half) notes.push({ at: n.at, len: n.len, freq: freq(n.step) });
  half.forEach((n, i) => {
    const toward = i >= half.length - 3 ? Math.max(0, n.step - (half.length - i)) : n.step;
    notes.push({ at: n.at + total / 2, len: n.len, freq: freq(i === half.length - 1 ? 0 : toward) });
  });
  // 太鼓：各拍に1つ、小節の終わりは「ドドン」。チャンスは裏拍も打つ。
  const drums: number[] = [];
  for (let beat = 0; beat < total; beat++) {
    drums.push(beat);
    if (chance || beat % BEATS === BEATS - 1) drums.push(beat + 0.5);
  }
  return { tempo: TEMPO[kind], notes, drums };
}

/** トランペット隊：ずれ（セント）、出だしの遅れ（秒）、音量の割合。 */
const PLAYERS = [
  { cents: 0, late: 0, share: 0.6 },
  { cents: 7, late: 0.009, share: 0.45 },
  { cents: -6, late: 0.016, share: 0.45 }
];
/** 倍音の強さ（基音から順に）。のこぎり波より2〜6倍音が強いのが金管の明るさ。 */
const BRASS_HARMONICS = [1, 0.9, 0.72, 0.6, 0.5, 0.36, 0.26, 0.18, 0.13, 0.09, 0.06, 0.04];

export class Ouen {
  private readonly ctx: AudioContext;
  private readonly bus: GainNode;
  /** 話し声が聞こえるように鳴り物を絞る。 */
  private readonly duck: GainNode;
  private ducked = false;
  private theme: Theme | null = null;
  private key = '';
  /** 曲の頭の時刻（AudioContext の秒）と、どこまで予約したか（拍）。 */
  private start = 0;
  private scheduled = 0;
  private wave: PeriodicWave | null = null;
  private horns: AudioNode | null = null;
  private breath: AudioBuffer | null = null;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.duck = ctx.createGain();
    this.bus.connect(this.duck).connect(destination);
  }

  /** 鳴らす応援。teamId が null なら止める（フェードアウト）。毎フレーム呼んでよい。 */
  set(teamId: string | null, chance: boolean) {
    const key = teamId ? `${teamId}:${chance}` : '';
    if (key === this.key) return;
    this.key = key;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    this.bus.gain.setTargetAtTime(teamId ? 1 : 0, now, teamId ? 0.08 : 0.25);
    if (!teamId) return;
    this.theme = themeOf(teamId, chance);
    // 頭から鳴らす（拍の頭にそろえて少し後から）。
    this.start = now + 0.08;
    this.scheduled = 0;
  }

  /** アナウンスや実況のあいだ、鳴り物を小さくする。毎フレーム呼んでよい。 */
  setDucked(on: boolean) {
    if (on === this.ducked) return;
    this.ducked = on;
    this.duck.gain.setTargetAtTime(on ? DUCKED : 1, this.ctx.currentTime, on ? 0.08 : 0.35);
  }

  /** 先読みして音を予約する。毎フレーム呼ぶ。 */
  update() {
    const theme = this.theme;
    if (!theme || !this.key) return;
    const beat = 60 / theme.tempo;
    const total = BEATS * BARS;
    const until = (this.ctx.currentTime + LOOKAHEAD - this.start) / beat;
    while (this.scheduled < until) {
      const from = this.scheduled;
      const to = from + 1;
      const loop = Math.floor(from / total) * total;
      for (const n of theme.notes) {
        const at = loop + n.at;
        if (at >= from && at < to && n.freq) this.trumpet(this.start + at * beat, n.len * beat * 0.92, n.freq);
      }
      for (const d of theme.drums) {
        const at = loop + d;
        if (at >= from && at < to) this.drum(this.start + at * beat, d % BEATS === 0);
      }
      this.scheduled = to;
    }
  }

  /**
   * トランペット隊の1音。応援団のように数人で吹く（ピッチと出だしを少しずつずらす）。
   * 金管らしさは3つで出す：吹き始めに音が下からしゃくり上がる、息を入れるほど音が明るくなる、タンギングの息の音。
   */
  private trumpet(at: number, len: number, freq: number) {
    for (const p of PLAYERS) this.blow(at + p.late, len, freq * 2 ** (p.cents / 1200), p.share);
    this.tongue(at);
  }

  /** 1人ぶんの音。 */
  private blow(at: number, len: number, freq: number, share: number) {
    const ctx = this.ctx;
    const end = at + len;
    const volume = VOLUME * share;
    const o = ctx.createOscillator();
    o.setPeriodicWave(this.brass());
    o.frequency.setValueAtTime(freq * 0.955, at);
    o.frequency.exponentialRampToValueAtTime(freq, at + 0.05);
    // 息が入るにつれて高い倍音が開き、伸ばすと少し落ち着く。
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.8;
    const open = Math.min(5200, freq * 7);
    filter.frequency.setValueAtTime(freq * 2, at);
    filter.frequency.exponentialRampToValueAtTime(open, at + 0.045);
    filter.frequency.exponentialRampToValueAtTime(open * 0.72, at + Math.max(0.06, Math.min(0.3, len)));
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.03);
    gain.gain.exponentialRampToValueAtTime(volume * 0.78, at + 0.11);
    gain.gain.setValueAtTime(volume * 0.78, Math.max(at + 0.11, end - 0.04));
    gain.gain.exponentialRampToValueAtTime(0.0001, end + 0.04);
    // ビブラートは長く伸ばす音にだけ、遅れてかける。
    if (len > 0.45) {
      const vibrato = ctx.createOscillator();
      const depth = ctx.createGain();
      vibrato.frequency.value = 5.4;
      depth.gain.setValueAtTime(0, at + 0.22);
      depth.gain.linearRampToValueAtTime(freq * 0.007, at + 0.45);
      vibrato.connect(depth).connect(o.frequency);
      vibrato.start(at);
      vibrato.stop(end + 0.06);
    }
    o.connect(filter).connect(gain).connect(this.section());
    o.start(at);
    o.stop(end + 0.06);
  }

  /** タンギングの短い息の音。 */
  private tongue(at: number) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource();
    n.buffer = (this.breath ??= (() => {
      const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.04), ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return b;
    })());
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2400;
    f.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(VOLUME * 0.5, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.035);
    n.connect(f).connect(g).connect(this.section());
    n.start(at);
  }

  /** トランペットの倍音の並び。 */
  private brass(): PeriodicWave {
    if (this.wave) return this.wave;
    const imag = new Float32Array([0, ...BRASS_HARMONICS]);
    return (this.wave = this.ctx.createPeriodicWave(new Float32Array(imag.length), imag));
  }

  /** トランペット隊の出口：朝顔の響き（低音を削って中高音を持ち上げる）、吹き込んだときの歪み、球場で返ってくる音。 */
  private section(): AudioNode {
    if (this.horns) return this.horns;
    const ctx = this.ctx;
    const low = ctx.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 220;
    const bell = ctx.createBiquadFilter();
    bell.type = 'peaking';
    bell.frequency.value = 1450;
    bell.Q.value = 0.9;
    bell.gain.value = 6;
    const edge = ctx.createWaveShaper();
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 512 - 1) * 2.2) * 0.72;
    edge.curve = curve;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.21;
    const send = ctx.createGain();
    send.gain.value = 0.26;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1800;
    low.connect(bell).connect(edge);
    edge.connect(this.bus);
    edge.connect(delay).connect(tone).connect(send).connect(this.bus);
    send.connect(delay);
    return (this.horns = low);
  }

  /** 太鼓：低い音が下がりながら響く。小節の頭は強く。 */
  private drum(at: number, accent: boolean) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, at);
    o.frequency.exponentialRampToValueAtTime(48, at + 0.2);
    const v = accent ? 0.32 : 0.22;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(v, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
    o.connect(g).connect(this.bus);
    o.start(at);
    o.stop(at + 0.3);
  }
}
