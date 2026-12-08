import { MOUND } from '../core/field.ts';
import type { Match } from '../core/match.ts';
import { DEFAULT_ZONE } from '../core/pitching.ts';
import type { MatchView } from '../render/view.ts';

type Drag =
  | { pointer: number; match: Match; kind: 'aim' }
  | { pointer: number; match: Match; kind: 'pitcher'; startX: number; startShift: number };

export function bindPitchTouch(canvas: HTMLCanvasElement, view: MatchView, activeMatch: () => Match | null) {
  let drag: Drag | null = null;
  const position = (event: PointerEvent) => {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top, width, height };
  };

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag) return;
    const match = activeMatch();
    if (!match?.humanPitching || match.phase !== 'pre-pitch') return;
    const { x, y, width, height } = position(event);
    const chest = view.project({ ...MOUND, x: match.pitcherShift, y: 1.15 }, width, height);
    const head = view.project({ ...MOUND, x: match.pitcherShift, y: 2 }, width, height);
    const feet = view.project({ ...MOUND, x: match.pitcherShift, y: 0.25 }, width, height);
    const aim = view.unprojectAtDepth(x, y, 0, width, height);
    // 投手側の視点で投手と本塁が重なるときは、ゾーン付近のタップをコース指定に使う。
    const nearZone = aim && Math.abs(aim.x) <= DEFAULT_ZONE.halfWidth + 0.15 &&
      aim.y >= DEFAULT_ZONE.bottom - 0.12 && aim.y <= DEFAULT_ZONE.top + 0.12;
    const pitcherHit = !nearZone && chest && head && feet &&
      Math.abs(x - chest.x) < Math.max(17, Math.abs(feet.y - head.y) * 0.32) &&
      y >= Math.min(head.y, feet.y) - 8 && y <= Math.max(head.y, feet.y) + 8;
    const point = pitcherHit ? view.unprojectAtDepth(x, y, MOUND.z, width, height) : aim;
    if (!point) return;

    event.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    if (pitcherHit) {
      drag = { pointer: event.pointerId, match, kind: 'pitcher', startX: point.x, startShift: match.pitcherShift };
    } else {
      drag = { pointer: event.pointerId, match, kind: 'aim' };
      match.setPitchPlacement(point);
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    if (activeMatch() !== drag.match || !drag.match.humanPitching || drag.match.phase !== 'pre-pitch') {
      drag = null;
      return;
    }
    const { x, y, width, height } = position(event);
    const point = view.unprojectAtDepth(x, y, drag.kind === 'pitcher' ? MOUND.z : 0, width, height);
    if (!point) return;
    if (drag.kind === 'pitcher') {
      drag.match.setPitchPlacement(drag.match.aim, drag.startShift + point.x - drag.startX);
    } else {
      drag.match.setPitchPlacement(point);
    }
  });

  const release = (event: PointerEvent) => {
    if (drag?.pointer === event.pointerId) drag = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);
  window.addEventListener('blur', () => { drag = null; });
}
