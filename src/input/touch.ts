import type { Action, InputMap } from './actions.ts';
import { SWING_DURATION } from '../core/batting.ts';
import type { Match } from '../core/match.ts';
import { PITCHES } from '../core/pitching.ts';

type Command = { action: Action; label: string };
const advanceScene = ['change', 'relief', 'warmup', 'replay'];

export class TouchControls {
  readonly el = document.createElement('div');
  private readonly pad = document.createElement('div');
  private readonly knob = document.createElement('span');
  private readonly primary: HTMLButtonElement;
  private readonly primaryLabel = document.createElement('span');
  private readonly primaryKey = document.createElement('kbd');
  private readonly hint = document.createElement('span');
  private readonly throws = document.createElement('div');
  private readonly extras = document.createElement('div');
  private readonly commandButtons: HTMLButtonElement[];
  private readonly more = document.createElement('button');
  private readonly moreMenu = document.createElement('div');
  private readonly moreButtons: HTMLButtonElement[];
  private readonly input: InputMap;
  private readonly touch: boolean;
  private pointer: number | null = null;
  private situation = '';

  constructor(input: InputMap, touch: boolean) {
    this.input = input;
    this.touch = touch;
    this.el.className = 'touch-controls';
    this.el.hidden = true;

    this.pad.className = 'touch-pad';
    this.pad.setAttribute('aria-label', '方向パッド');
    this.pad.append(this.knob);
    this.pad.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (this.pointer !== null) return;
      this.pointer = event.pointerId;
      this.pad.setPointerCapture(event.pointerId);
      this.movePad(event);
    });
    this.pad.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.pointer) this.movePad(event);
    });
    const release = (event: PointerEvent) => {
      if (event.pointerId === this.pointer) this.clearPad();
    };
    this.pad.addEventListener('pointerup', release);
    this.pad.addEventListener('pointercancel', release);
    this.pad.addEventListener('lostpointercapture', release);
    window.addEventListener('blur', () => this.clearPad());

    const pause = this.button();
    this.setCommand(pause, { action: 'pause', label: 'ポーズ' });
    pause.className = 'touch-pause';
    if (!touch) pause.title = 'Esc';

    this.primary = this.button();
    this.primary.className = 'touch-primary';
    this.primaryKey.hidden = true;
    this.primaryKey.setAttribute('aria-hidden', 'true');
    this.primary.append(this.primaryLabel, this.primaryKey);
    this.hint.className = 'match-hint';
    this.hint.id = 'match-action-hint';
    this.primary.setAttribute('aria-describedby', this.hint.id);
    this.throws.className = 'match-throws';
    this.throws.setAttribute('role', 'group');
    this.throws.setAttribute('aria-label', '送球先');
    const bases = [[1, '一塁'], [2, '二塁'], [3, '三塁'], [4, '本塁']] as const;
    for (const [base, label] of bases) {
      const button = this.button(() => input.tapThrow(base));
      button.textContent = label;
      this.throws.append(button);
    }
    this.extras.className = 'touch-extras';
    this.commandButtons = [this.button(), this.button()];
    this.more.className = 'touch-more';
    this.more.type = 'button';
    this.more.textContent = '作戦';
    this.more.setAttribute('aria-controls', 'touch-more-menu');
    this.more.setAttribute('aria-expanded', 'false');
    this.more.addEventListener('click', () => this.showMore(this.moreMenu.hidden));

    this.moreMenu.id = 'touch-more-menu';
    this.moreMenu.className = 'touch-more-menu';
    this.moreMenu.hidden = true;
    this.moreButtons = [this.button(), this.button(), this.button()];
    this.moreMenu.append(...this.moreButtons);

    const commands = document.createElement('div');
    commands.className = 'touch-commands';
    this.extras.append(this.more, ...this.commandButtons);
    commands.append(this.moreMenu, this.extras, this.hint, this.throws, this.primary);
    this.el.append(this.pad, commands, pause);
  }

  private button(onPress?: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    const act = () => {
      if (button.hidden || button.disabled) return;
      if (onPress) onPress();
      else if (button.dataset.action) this.input.tapTouch(button.dataset.action as Action);
    };
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      act();
    });
    button.addEventListener('click', (event) => {
      if (event.detail === 0) act();
    });
    return button;
  }

  private setCommand(button: HTMLButtonElement, command?: Command) {
    button.hidden = !command;
    if (!command) return;
    const label = button === this.primary ? this.primaryLabel : button;
    if (label.textContent !== command.label) label.textContent = command.label;
    button.dataset.action = command.action;
  }

  private showMore(open: boolean) {
    this.more.setAttribute('aria-expanded', String(open));
    this.moreMenu.hidden = !open;
  }

  private movePad(event: PointerEvent) {
    const { left, top, width, height } = this.pad.getBoundingClientRect();
    const radius = width * 0.34;
    const dx = (event.clientX - left - width / 2) / radius;
    const dy = (event.clientY - top - height / 2) / radius;
    const length = Math.hypot(dx, dy);
    const magnitude = Math.max(0, Math.min(1, (length - 0.16) / 0.84));
    const scale = length ? magnitude / length : 0;
    this.input.setTouchMove(dx * scale, -dy * scale);
    this.knob.style.transform = `translate(${dx * scale * radius}px, ${dy * scale * radius}px)`;
  }

  private clearPad() {
    this.pointer = null;
    this.input.setTouchMove(0, 0);
    this.knob.style.transform = '';
  }

  update(match: Match | null, speed: number) {
    this.el.hidden = !match;
    let situation = '';
    let pad = false;
    let hint = '';
    let waiting = false;
    let throwReady = false;
    let swingProgress: number | undefined;
    let primary: Command | undefined;
    const commands: Command[] = [];
    const extra: Command[] = [];

    if (match?.phase === 'pre-pitch' && match.humanPitching) {
      situation = 'pitching';
      primary = { action: 'primary', label: '投げる' };
      hint = this.touch ? '本塁をタップして狙う' : '本塁をクリックして狙う';
      extra.push({ action: 'switch', label: `球種を変える（${PITCHES[match.pitchType].label}）` });
      if (match.pickoffBases().length) extra.push({ action: 'steal', label: '牽制' });
      extra.push({ action: 'secondary', label: match.clock <= match.ibbArmedUntil ? 'もう一度押して敬遠' : '申告敬遠' });
    } else if (match?.humanBatting && !match.swing && ['pre-pitch', 'windup', 'pitch'].includes(match.phase)) {
      const canChoose = match.phase !== 'pitch';
      situation = canChoose ? 'batting-ready' : 'batting';
      const steals = canChoose ? match.stealCandidates() : [];
      pad = !match.easyBatting || steals.length > 1;
      primary = { action: 'primary', label: match.buntStance ? 'バントの構え' : match.swingMode === 'power' ? '強振する' : '打つ' };
      waiting = canChoose;
      hint = waiting ? '投球を待つ' : 'ボールが本塁に近づいたら';
      if (match.easyBatting && match.pitch && !canChoose) {
        swingProgress = Math.min(100, 100 * match.pitchTime / (match.pitch.flightTime - SWING_DURATION));
      }
      if (steals.length && (match.phase === 'pre-pitch' || !match.stealers.length)) {
        extra.push({ action: 'steal', label: match.stealers.length ? '盗塁を取り消す' : '盗塁' });
      }
      if (canChoose) {
        if (match.powerLeft > 0 || match.swingMode === 'power') {
          extra.push({ action: 'switch', label: match.swingMode === 'power' ? 'ミートに戻す' : `強振（残り${match.powerLeft}）` });
        }
        extra.push({ action: 'secondary', label: match.buntStance ? 'バントを解除' : 'バント構え' });
      }
    } else if (match?.phase === 'play' && match.play) {
      const play = match.play;
      const fielder = play.fielders[play.controlled];
      if (match.humanFielding && fielder) {
        situation = 'fielding';
        pad = true;
        if (fielder.hasBall) {
          throwReady = fielder.holdTimer <= 0;
          hint = throwReady ? '送球先を選ぶ' : '';
          primary = { action: 'primary', label: 'おまかせ送球' };
          waiting = !throwReady;
        } else {
          if (!this.touch) hint = '方向キーで野手を動かす';
          if (play.ballMode !== 'held') commands.push({ action: 'switch', label: '野手切替' });
          primary = { action: 'secondary', label: '飛び込む' };
        }
      } else if (match.humanBatting && match.running === 'manual') {
        situation = 'running';
        const runners = play.runners.filter((runner) => runner.state === 'active');
        if (runners.length) {
          primary = { action: 'primary', label: '進塁' };
          commands.push({ action: 'secondary', label: '帰塁' });
        }
        if (runners.length > 1) {
          const selected = play.runners[play.selectedRunner];
          commands.push({ action: 'switch', label: selected?.state === 'active' ? selected.name : '走者切替' });
        }
      }
    } else if (match && (advanceScene.includes(match.phase) || (match.phase === 'result' && (match.trot || match.brawl)))) {
      primary = { action: 'primary', label: 'スキップ' };
    }
    if (match?.mode === 'auto') commands.push({ action: 'fast', label: `早送り ×${speed}` });

    if (match?.timeoutRequested) hint = '次の投球前に選手交代';
    pad &&= this.touch;
    if ((!pad || this.situation !== situation) && this.pointer !== null) this.clearPad();
    if (this.situation !== situation || !extra.length) {
      if (!this.moreMenu.hidden) this.showMore(false);
    }
    this.situation = situation;
    this.pad.hidden = !pad;
    this.hint.hidden = !hint;
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    this.throws.hidden = !throwReady;
    this.primary.disabled = waiting;
    const progress = swingProgress === undefined ? '' : `${swingProgress.toFixed(1)}%`;
    if (this.primary.style.getPropertyValue('--swing-progress') !== progress) {
      this.primary.style.setProperty('--swing-progress', progress);
    }
    const shortcut = primary?.action === 'primary' ? 'Space' : primary?.action === 'secondary' ? 'K' : '';
    this.primaryKey.hidden = this.touch || !shortcut;
    if (this.primaryKey.textContent !== shortcut) this.primaryKey.textContent = shortcut;
    this.more.hidden = !extra.length;
    this.setCommand(this.primary, primary);
    this.commandButtons.forEach((button, i) => this.setCommand(button, commands[i]));
    this.moreButtons.forEach((button, i) => this.setCommand(button, extra[i]));
  }
}
