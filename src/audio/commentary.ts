// 実況・解説・場内アナウンスを、ブラウザの音声合成で読み上げる（音声素材は使わない）。日本語の声がない環境では黙る。
import type { Line, Speaker } from '../core/commentary.ts';

/** 声の高さと速さ。ウグイス嬢は高めの澄んだ声で、一語ずつゆっくり読む。 */
const PITCH: Record<Speaker, number> = { announcer: 1.0, analyst: 0.8, pa: 1.3 };
const RATE: Record<Speaker, number> = { announcer: 1.2, analyst: 1.05, pa: 0.72 };
/** 声の候補（前にあるほど優先）。名前の一部が合えばよい。場内アナウンスは女性の声、実況・解説は男性の声。 */
const VOICES: Record<Speaker, readonly string[]> = {
  pa: ['Kyoko (Premium)', 'Kyoko (Enhanced)', 'Kyoko', 'O-ren', 'Google 日本語', 'Shelley', 'Flo', 'Sandy'],
  announcer: ['Otoya', 'Hattori', 'Reed', 'Eddy'],
  analyst: ['Rocko', 'Grandpa', 'Eddy', 'Reed']
};

export class Commentary {
  enabled = true;
  private priority = 0;
  /** いま話している一続きのせりふ。取り消した分の終了通知で優先度が消えないよう見分ける。ブラウザに捨てられないよう持っておく。 */
  private current: SpeechSynthesisUtterance[] = [];
  private readonly synth = globalThis.speechSynthesis as SpeechSynthesis | undefined;

  private voice(voices: SpeechSynthesisVoice[], speaker: Speaker): SpeechSynthesisVoice {
    for (const name of VOICES[speaker]) {
      const found = voices.find((v) => v.name.includes(name));
      if (found) return found;
    }
    return voices[0];
  }

  /** 話す。話している最中なら、より大事なせりふ（priority が大きい）だけが割り込む。 */
  say(lines: Line[], priority: number) {
    const synth = this.synth;
    if (!this.enabled || !synth || !lines.length) return;
    if (synth.speaking) {
      if (priority <= this.priority) return;
      synth.cancel();
    }
    const voices = synth.getVoices().filter((v) => v.lang.startsWith('ja'));
    if (!voices.length) return;
    this.priority = priority;
    const batch: SpeechSynthesisUtterance[] = [];
    this.current = batch;
    const finish = () => {
      if (this.current !== batch) return;
      this.current = [];
      this.priority = 0;
    };
    lines.forEach((line, i) => {
      const u = new SpeechSynthesisUtterance(line.text);
      u.lang = 'ja-JP';
      u.voice = this.voice(voices, line.speaker);
      u.pitch = PITCH[line.speaker];
      u.rate = RATE[line.speaker];
      if (i === lines.length - 1) u.onend = u.onerror = finish;
      batch.push(u);
      synth.speak(u);
    });
  }

  /** 話している最中か。 */
  get speaking(): boolean {
    return !!this.synth?.speaking;
  }

  stop() {
    this.priority = 0;
    this.current = [];
    this.synth?.cancel();
  }
}
