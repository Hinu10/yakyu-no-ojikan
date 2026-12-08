// 入力のアクションマップ。ゲーム側はキー名ではなくアクション名で入力を読む。
// キーボードを優先し、Gamepad API（標準マッピング）でゲームパッドも同じアクションに割り当てる。

export type Action = 'primary' | 'secondary' | 'switch' | 'steal' | 'pause' | 'mode' | 'fast' | 'tactic1' | 'tactic2' | 'tactic3' | 'camera';

/** アクションごとのキー（KeyboardEvent.code）。 */
export const KEY_BINDINGS: Record<Action, string[]> = {
  primary: ['Space', 'KeyJ'],
  secondary: ['KeyK'],
  switch: ['KeyL'],
  steal: ['KeyR'],
  pause: ['Escape', 'KeyP'],
  mode: ['Tab'],
  fast: ['KeyF'],
  tactic1: ['Digit1'],
  tactic2: ['Digit2'],
  tactic3: ['Digit3'],
  camera: ['KeyC']
};

const MOVE_KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight']
};
/** 投手・打者の左右の立ち位置。 */
const SHIFT_KEYS = { left: ['KeyQ'], right: ['KeyE'] };
/** ゲームパッドの LB・RB。 */
const PAD_SHIFT = { left: 4, right: 5 };

/** ゲームパッドのボタン番号（標準マッピング）。 */
const PAD_BUTTONS: Record<Action, number[]> = {
  primary: [0],
  secondary: [1],
  switch: [2],
  steal: [3],
  pause: [9],
  mode: [8],
  fast: [3],
  tactic1: [],
  tactic2: [],
  tactic3: [],
  camera: []
};
const PAD_DPAD = { up: 12, down: 13, left: 14, right: 15 };
const STICK_DEADZONE = 0.25;

const ACTIONS = Object.keys(KEY_BINDINGS) as Action[];

export interface InputFrame {
  /** 移動・カーソル。x は右が +、y は上（W）が +。長さは 1 以下。 */
  move: { x: number; y: number };
  /** 立ち位置の左右。左（Q）が -1、右（E）が +1。 */
  shift: number;
  /** 画面の塁ボタンで選んだ送球先。 */
  throwBase?: 1 | 2 | 3 | 4;
  /** このフレームで押されたアクション。 */
  pressed: Record<Action, boolean>;
  /** 押し続けているアクション。 */
  held: Record<Action, boolean>;
}

const emptyRecord = (): Record<Action, boolean> =>
  Object.fromEntries(ACTIONS.map((a) => [a, false])) as Record<Action, boolean>;

export class InputMap {
  private readonly down = new Set<string>();
  /** 前回の frame() から今までに押されたキー。短い押下も取りこぼさない。 */
  private readonly tapped = new Set<string>();
  private readonly touchActions = new Set<Action>();
  private throwBase: InputFrame['throwBase'];
  private touchMove = { x: 0, y: 0 };
  private touchTap = { x: 0, y: 0 };
  private padHeldBefore = emptyRecord();
  enabled = true;

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      // フォーカス中のボタンなどは、Space でそのコントロールを操作する。
      if (e.code === 'Space' && e.target instanceof Element && e.target.closest('button, input, select, summary')) return;
      if (this.isBound(e.code)) e.preventDefault();
      if (!e.repeat) this.tapped.add(e.code);
      this.down.add(e.code);
    });
    target.addEventListener('keyup', (e) => this.down.delete(e.code));
    // フォーカスが外れたら押しっぱなし扱いを解除する。
    target.addEventListener('blur', () => this.clear());
  }

  clear() {
    this.down.clear();
    this.tapped.clear();
    this.touchActions.clear();
    this.throwBase = undefined;
    this.touchMove = { x: 0, y: 0 };
    this.touchTap = { x: 0, y: 0 };
  }

  tapTouch(action: Action) {
    this.touchActions.add(action);
  }

  tapThrow(base: NonNullable<InputFrame['throwBase']>) {
    this.throwBase = base;
  }

  setTouchMove(x: number, y: number) {
    this.touchMove = { x, y };
    if (x || y) this.touchTap = this.touchMove;
  }

  private isBound(code: string): boolean {
    return ACTIONS.some((a) => KEY_BINDINGS[a].includes(code)) || [...Object.values(MOVE_KEYS), ...Object.values(SHIFT_KEYS)].some((k) => k.includes(code));
  }

  frame(): InputFrame {
    const pressed = emptyRecord();
    const held = emptyRecord();
    const any = (codes: string[]) => codes.some((c) => this.down.has(c));
    // 移動キーは、フレームの間に押して離した短い押下も 1 フレーム分の入力として数える。
    const anyMove = (codes: string[]) => codes.some((c) => this.down.has(c) || this.tapped.has(c));
    for (const a of ACTIONS) {
      held[a] = any(KEY_BINDINGS[a]);
      pressed[a] = this.touchActions.has(a) || KEY_BINDINGS[a].some((c) => this.tapped.has(c));
    }
    const touch = this.touchMove.x || this.touchMove.y ? this.touchMove : this.touchTap;
    let x = touch.x + (anyMove(MOVE_KEYS.right) ? 1 : 0) - (anyMove(MOVE_KEYS.left) ? 1 : 0);
    let y = touch.y + (anyMove(MOVE_KEYS.up) ? 1 : 0) - (anyMove(MOVE_KEYS.down) ? 1 : 0);
    let shift = (anyMove(SHIFT_KEYS.right) ? 1 : 0) - (anyMove(SHIFT_KEYS.left) ? 1 : 0);

    const pad = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads().find((p) => p) : null;
    const padHeld = emptyRecord();
    if (pad) {
      for (const a of ACTIONS) padHeld[a] = PAD_BUTTONS[a].some((i) => pad.buttons[i]?.pressed);
      const btn = (i: number) => (pad.buttons[i]?.pressed ? 1 : 0);
      const sx = pad.axes[0] ?? 0;
      const sy = pad.axes[1] ?? 0;
      x += Math.abs(sx) > STICK_DEADZONE ? sx : btn(PAD_DPAD.right) - btn(PAD_DPAD.left);
      y += Math.abs(sy) > STICK_DEADZONE ? -sy : btn(PAD_DPAD.up) - btn(PAD_DPAD.down);
      shift = Math.max(-1, Math.min(1, shift + btn(PAD_SHIFT.right) - btn(PAD_SHIFT.left)));
      for (const a of ACTIONS) {
        held[a] ||= padHeld[a];
        pressed[a] ||= padHeld[a] && !this.padHeldBefore[a];
      }
    }
    this.padHeldBefore = padHeld;
    const throwBase = this.throwBase;
    this.throwBase = undefined;
    this.tapped.clear();
    this.touchActions.clear();
    this.touchTap = { x: 0, y: 0 };

    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    if (!this.enabled) return { move: { x: 0, y: 0 }, shift: 0, pressed: emptyRecord(), held: emptyRecord() };
    return { move: { x, y }, shift, throwBase, pressed, held };
  }
}
