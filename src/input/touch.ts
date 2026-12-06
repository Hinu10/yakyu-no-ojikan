// スマホ・タブレットのタッチ操作。左下の仮想スティックが WASD、右下のボタンが J・K・L・R・Q/E、右上がポーズなどの小さなボタン。
// InputMap はキーボード・ゲームパッドと同じアクションとして読む（ゲーム側はタッチかどうかを気にしない）。
import type { Action } from './actions.ts';

/** タッチのボタン。shiftLeft・shiftRight は Q・E（立ち位置）。 */
export type TouchButton = Action | 'shiftLeft' | 'shiftRight';

/** ボタンに出す文字。null ならそのボタンを隠す。 */
export type TouchLabels = Partial<Record<TouchButton, string | null>>;

/** タッチで操作できる端末か（指で触る画面がある）。 */
export const isTouchDevice = (): boolean =>
  typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);

/** スティックの遊び（半径に対する割合）。 */
const DEADZONE = 0.22;

/** 右下の大きなボタン（J・K・L・R）と、右上の小さなボタン。 */
const MAIN_BUTTONS: TouchButton[] = ['primary', 'secondary', 'switch', 'steal'];
const SHIFT_BUTTONS: TouchButton[] = ['shiftLeft', 'shiftRight'];
const TOP_BUTTONS: TouchButton[] = ['camera', 'mode', 'fast', 'pause'];
const DEFAULT_LABELS: Record<TouchButton, string> = {
  primary: 'J',
  secondary: 'K',
  switch: 'L',
  steal: 'R',
  shiftLeft: '◀',
  shiftRight: '▶',
  camera: 'カメラ',
  mode: 'モード',
  fast: '早送り',
  pause: 'Ⅱ',
  tactic1: '1',
  tactic2: '2',
  tactic3: '3'
};

export class TouchControls {
  readonly el = document.createElement('div');
  /** 押し続けているボタン。 */
  readonly held = new Set<TouchButton>();
  /** 前回読んでから今までに押されたボタン（短いタップも取りこぼさない）。 */
  readonly tapped = new Set<TouchButton>();
  /** スティックの向き（x は右が +、y は上が +。長さは 1 以下）。 */
  move = { x: 0, y: 0 };
  private readonly buttons = new Map<TouchButton, HTMLButtonElement>();
  private readonly stick = document.createElement('div');
  private readonly knob = document.createElement('div');
  private stickPointer: number | null = null;
  private labelsKey = '';

  constructor(parent: HTMLElement) {
    this.el.className = 'touch-controls';
    this.stick.className = 'touch-stick';
    this.knob.className = 'touch-knob';
    this.stick.append(this.knob);
    const main = document.createElement('div');
    main.className = 'touch-buttons';
    const shift = document.createElement('div');
    shift.className = 'touch-shift';
    const top = document.createElement('div');
    top.className = 'touch-top';
    for (const [box, list] of [[main, MAIN_BUTTONS], [shift, SHIFT_BUTTONS], [top, TOP_BUTTONS]] as const) {
      for (const name of list) box.append(this.button(name));
    }
    this.el.append(this.stick, shift, main, top);
    parent.append(this.el);
    this.bindStick();
    // 長押しで文字が選ばれたり、メニューが出たりしないようにする。
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** 見せるかどうか。隠すときは押しっぱなしも離したことにする。 */
  set visible(on: boolean) {
    this.el.classList.toggle('show', on);
    if (!on) this.release();
  }

  /** ボタンの文字を場面に合わせる（同じ中身なら何もしない）。 */
  setLabels(labels: TouchLabels) {
    const key = JSON.stringify(labels);
    if (key === this.labelsKey) return;
    this.labelsKey = key;
    for (const [name, b] of this.buttons) {
      const text = name in labels ? labels[name] : DEFAULT_LABELS[name];
      b.hidden = text === null;
      if (text !== null && text !== undefined) b.textContent = text;
      if (text === null) {
        this.held.delete(name);
        b.classList.remove('down');
      }
    }
  }

  private button(name: TouchButton): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = `touch-btn touch-${name}`;
    b.type = 'button';
    b.textContent = DEFAULT_LABELS[name];
    const up = (e: PointerEvent) => {
      e.preventDefault();
      this.held.delete(name);
      b.classList.remove('down');
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      this.held.add(name);
      this.tapped.add(name);
      b.classList.add('down');
    });
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    this.buttons.set(name, b);
    return b;
  }

  private bindStick() {
    const update = (e: PointerEvent) => {
      const r = this.stick.getBoundingClientRect();
      const radius = r.width / 2;
      const x = (e.clientX - (r.left + radius)) / radius;
      const y = -(e.clientY - (r.top + radius)) / radius;
      const len = Math.hypot(x, y);
      // 倒した量（0〜1）と向き。
      const amount = Math.min(1, len);
      const [ux, uy] = len ? [x / len, y / len] : [0, 0];
      this.knob.style.transform = `translate(${(ux * amount * radius * 0.55).toFixed(1)}px, ${(-uy * amount * radius * 0.55).toFixed(1)}px)`;
      // 遊びの外は、端まで倒したときに 1 になるよう伸ばす。
      const k = amount < DEADZONE ? 0 : (amount - DEADZONE) / (1 - DEADZONE);
      this.move = { x: ux * k, y: uy * k };
    };
    this.stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.stickPointer = e.pointerId;
      this.stick.setPointerCapture(e.pointerId);
      this.stick.classList.add('down');
      update(e);
    });
    this.stick.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickPointer) update(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointer) return;
      this.stickPointer = null;
      this.move = { x: 0, y: 0 };
      this.knob.style.transform = '';
      this.stick.classList.remove('down');
    };
    this.stick.addEventListener('pointerup', end);
    this.stick.addEventListener('pointercancel', end);
  }

  private release() {
    this.held.clear();
    this.move = { x: 0, y: 0 };
    this.stickPointer = null;
    this.knob.style.transform = '';
    this.stick.classList.remove('down');
    for (const b of this.buttons.values()) b.classList.remove('down');
  }
}
