/** Werkzeug look: Screenshot der Welt. Nur mit Erlaubnis des Nutzers, mit Limit pro Auftrag. */
import { AI_LIMITS } from '../../../shared/aiTools';
import type { Vec3 } from '../../../shared/types';
import { CaptureError, VIEW_NAMES, type ViewName, type ViewRequest } from './capture';
import { expandTargets } from './targets';
import { entityBox } from './buildTools';
import { unionBox } from './buildGeometry';
import { getRunLimits } from './runLimits';
import { appHidden, fail, getEntityOrGroup, resolveTargets, num, ok, type Handler, type ToolContext } from './tools';
import { registerHandlers } from './registry';

/** Mittelpunkt und Radius um ein Objekt (bei Gruppen: um alle Mitglieder). */
export function boundsFor(ctx: ToolContext, id: unknown): { center: Vec3; radius: number } {
  const entity = getEntityOrGroup(ctx, id);
  const { entities, order } = ctx.store.getState();
  const members = entity.group ? order.map((i) => entities[i]).filter((e) => e?.group === entity.group) : [entity];
  const { min, max } = unionBox(members.map((m) => entityBox(m).box));
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(1.5, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  return { center, radius };
}

/** Augenhöhe über der Avatar-Position und Abstand vor dem Kopf, damit der eigene Kopf nicht ins Bild ragt. */
export const AVATAR_EYE_HEIGHT = 1.6;
const AVATAR_EYE_FORWARD = 0.35;
const DEG = Math.PI / 180;

const vec3 = (v: unknown, label: string): Vec3 => {
  if (!Array.isArray(v) || v.length !== 3) fail(`${label} braucht genau 3 Zahlen [x, y, z].`);
  const m = AI_LIMITS.maxCoordinate;
  return [num((v as unknown[])[0], `${label}[0]`, -m, m), num((v as unknown[])[1], `${label}[1]`, -m, m), num((v as unknown[])[2], `${label}[2]`, -m, m)];
};

/** Blickrichtung aus Drehung um Y (0° = +Z, 90° = +X) und Neigung (positiv = nach oben), beide in Grad. */
export function directionFrom(yawDeg: number, pitchDeg: number): Vec3 {
  const y = yawDeg * DEG;
  const p = pitchDeg * DEG;
  return [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
}

/**
 * Freie Kamera aus `from` (Standpunkt) oder `view: "avatar"` (aus den Augen des Avatars). Blickziel: `target`
 * (Objekt-Mitte oder Punkt), sonst Richtung aus `yaw`/`pitch` (bei avatar: dessen Blickrichtung). null = Orbit-Ansicht.
 */
export function freeCameraFor(ctx: ToolContext, input: Record<string, unknown>): { eye: Vec3; lookAt: Vec3; fov: number; label: string; highlight?: string[] } | null {
  const avatarView = input.view === 'avatar';
  if (!avatarView && input.from === undefined) return null;
  const fov = input.fov === undefined ? 70 : num(input.fov, 'fov', 20, 120);
  const pitch = input.pitch === undefined ? (avatarView ? -5 : 0) : num(input.pitch, 'pitch', -89, 89);
  let eye: Vec3;
  let yaw: number | undefined = input.yaw === undefined ? undefined : num(input.yaw, 'yaw', -360, 360);
  if (avatarView) {
    const avatar = ctx.getAvatar() ?? fail('Kein Avatar in der Welt.');
    const ay = (yaw ?? (avatar.yaw * 180) / Math.PI) * DEG;
    yaw = ay / DEG;
    eye = [avatar.position[0] + Math.sin(ay) * AVATAR_EYE_FORWARD, avatar.position[1] + AVATAR_EYE_HEIGHT, avatar.position[2] + Math.cos(ay) * AVATAR_EYE_FORWARD];
  } else {
    eye = vec3(input.from, 'from');
  }
  let lookAt: Vec3;
  let highlight: string[] | undefined;
  if (typeof input.target === 'string') {
    lookAt = boundsFor(ctx, input.target).center;
    if (input.mark !== false) highlight = resolveTargets(ctx, input.target).targets.map((e) => e.id);
  } else if (Array.isArray(input.target)) {
    lookAt = vec3(input.target, 'target');
  } else {
    if (yaw === undefined) {
      // Ohne Angabe: waagerecht zur Inselmitte (bzw. nach +Z, wenn man dort steht)
      yaw = Math.hypot(eye[0], eye[2]) < 0.5 ? 0 : (Math.atan2(-eye[0], -eye[2]) * 180) / Math.PI;
    }
    const d = directionFrom(yaw, pitch);
    lookAt = [eye[0] + d[0] * 10, eye[1] + d[1] * 10, eye[2] + d[2] * 10];
  }
  if (Math.hypot(lookAt[0] - eye[0], lookAt[1] - eye[1], lookAt[2] - eye[2]) < 0.05) fail('Standpunkt und Blickziel sind gleich; gib ein anderes target oder yaw/pitch an.');
  return { eye, lookAt, fov, label: avatarView ? 'aus Sicht des Avatars' : 'vom Standpunkt', ...(highlight ? { highlight } : {}) };
}

type SceneFilter = Pick<ViewRequest, 'isolate' | 'hide' | 'cutAbove'>;

const idList = (ctx: ToolContext, v: unknown, label: string): string[] => {
  const raw = typeof v === 'string' ? [v] : Array.isArray(v) ? v : fail(`${label} muss eine id, Gruppen-id oder Liste von ids sein.`);
  if (raw.length === 0) fail(`${label} darf nicht leer sein.`);
  if (raw.length > 400) fail(`${label}: höchstens 400 Einträge.`);
  return expandTargets(ctx, raw).map((e) => e.id);
};

/** isolate, hide und cut_above lesen (nur für die Aufnahme, ändert die Welt nicht). */
export function sceneFilterFor(ctx: ToolContext, input: Record<string, unknown>): { filter: SceneFilter; text: string } {
  const filter: SceneFilter = {};
  const parts: string[] = [];
  if (input.isolate !== undefined) {
    filter.isolate = idList(ctx, input.isolate, 'isolate');
    parts.push(`nur ${filter.isolate.length} Objekt(e) isoliert`);
  }
  if (input.hide !== undefined) {
    filter.hide = idList(ctx, input.hide, 'hide');
    parts.push(`${filter.hide.length} Objekt(e) ausgeblendet`);
  }
  if (input.cut_above !== undefined) {
    filter.cutAbove = num(input.cut_above, 'cut_above', -AI_LIMITS.maxCoordinate, AI_LIMITS.maxCoordinate);
    parts.push(`Schnitt oberhalb y = ${Math.round(filter.cutAbove * 100) / 100}`);
  }
  return { filter, text: parts.length ? `, ${parts.join(', ')}` : '' };
}

const SHOT_FAILED_TEXT =
  'Der Screenshot ist fehlgeschlagen. Häufige Ursachen: Die Szene lädt noch, oder das App-Fenster war gerade verdeckt oder im Hintergrund. Warte kurz und versuche es höchstens einmal erneut; sonst arbeite mit get_world weiter.';

const SHOT_HIDDEN_TEXT =
  'Der Screenshot ist fehlgeschlagen, während das App-Fenster verdeckt oder im Hintergrund war. Aufnahmen gehen dort meist trotzdem, neue Objekte brauchen aber länger. Versuche es höchstens einmal erneut; klappt es wieder nicht, bitte den Nutzer, das App-Fenster sichtbar zu lassen, und arbeite mit get_world weiter.';

/** Aufnahme mit verständlichen Fehlermeldungen. */
async function shootOrFail(capture: NonNullable<ToolContext['captureView']>, req: ViewRequest): Promise<string> {
  let data: string | null;
  try {
    data = await capture(req);
  } catch (e) {
    return fail(e instanceof CaptureError ? e.message : SHOT_FAILED_TEXT);
  }
  if (!data) return fail(appHidden() ? SHOT_HIDDEN_TEXT : SHOT_FAILED_TEXT);
  return data;
}

export const visionHandlers: Record<string, Handler> = registerHandlers({
  async look(input, ctx, counters) {
    if (!ctx.vision) {
      return { ok: false, content: 'Screenshots sind ausgeschaltet. Bitte den Nutzer, sie in den KI-Einstellungen („KI darf Screenshots der Welt ansehen“) zu erlauben, und arbeite bis dahin ohne Bild weiter.', summary: 'Screenshots sind ausgeschaltet', mutated: false };
    }
    const capture = ctx.captureView ?? fail('Screenshots sind hier nicht verfügbar.');
    const maxShots = getRunLimits().maxScreenshots;
    if ((counters.screenshots ?? 0) >= maxShots) {
      return { ok: false, content: `Limit erreicht: höchstens ${maxShots} Screenshots pro Auftrag (einstellbar in den KI-Einstellungen unter „Screenshots pro Auftrag“). Arbeite mit den Daten aus get_world weiter oder beende den Auftrag.`, summary: 'Screenshot-Limit erreicht', mutated: false };
    }
    const { filter, text: filterText } = sceneFilterFor(ctx, input);
    const free = freeCameraFor(ctx, input);
    if (free) {
      counters.screenshots = (counters.screenshots ?? 0) + 1;
      const data = await shootOrFail(capture, { center: free.lookAt, radius: 4, view: 'iso', eye: free.eye, lookAt: free.lookAt, fovDeg: free.fov, ...(free.highlight ? { highlight: free.highlight } : {}), ...filter });
      const left = maxShots - counters.screenshots;
      const r1 = (v: Vec3) => v.map((n) => Math.round(n * 10) / 10).join(', ');
      return { ok: true, content: `Screenshot ${free.label} von [${r1(free.eye)}] mit Blick auf [${r1(free.lookAt)}], Bildwinkel ${free.fov}°${free.highlight ? ', Ziel magenta markiert' : ''}${filterText}. Noch ${left} Screenshot(s) in diesem Auftrag erlaubt.`, summary: 'Welt angesehen', mutated: false, image: data };
    }
    const view = input.view === undefined ? 'iso' : input.view;
    if (typeof view !== 'string' || !(VIEW_NAMES as readonly string[]).includes(view)) fail(`view muss eines von ${VIEW_NAMES.join(', ')} oder avatar sein.`);
    let views: [ViewName, ViewName] | undefined;
    if (input.views !== undefined) {
      const v = input.views;
      if (!Array.isArray(v) || v.length !== 2 || v.some((x) => typeof x !== 'string' || !(VIEW_NAMES as readonly string[]).includes(x))) fail(`views muss genau zwei Ansichten aus ${VIEW_NAMES.join(', ')} enthalten.`);
      views = [(v as unknown[])[0], (v as unknown[])[1]] as [ViewName, ViewName];
    }
    const distance = input.distance === undefined ? undefined : num(input.distance, 'distance', 2, 200);

    let center: Vec3;
    let radius = 4;
    const target = input.target;
    let highlight: string[] | undefined;
    if (typeof target === 'string') {
      ({ center, radius } = boundsFor(ctx, target));
      if (input.mark !== false) highlight = resolveTargets(ctx, target).targets.map((e) => e.id);
    } else if (Array.isArray(target)) {
      if (target.length !== 3) fail('target als Position braucht genau 3 Zahlen [x, y, z].');
      center = [num(target[0], 'target[0]', -AI_LIMITS.maxCoordinate, AI_LIMITS.maxCoordinate), num(target[1], 'target[1]', -AI_LIMITS.maxCoordinate, AI_LIMITS.maxCoordinate), num(target[2], 'target[2]', -AI_LIMITS.maxCoordinate, AI_LIMITS.maxCoordinate)];
    } else if (target === undefined) {
      const avatar = ctx.getAvatar();
      center = avatar ? [avatar.position[0], avatar.position[1] + 1, avatar.position[2]] : [0, 1, 0];
    } else {
      return fail('target muss eine Objekt-id (Text) oder eine Position [x, y, z] sein.');
    }

    counters.screenshots = (counters.screenshots ?? 0) + 1;
    const data = await shootOrFail(capture, { center, radius, view: (views ? views[0] : view) as ViewName, ...(views ? { views } : {}), ...(highlight ? { highlight } : {}), ...(distance !== undefined ? { distance } : {}), ...filter });
    const left = maxShots - counters.screenshots;
    return { ok: true, content: `Screenshot (${views ? `${views[0]} links, ${views[1]} rechts` : view}${highlight ? ', Ziel magenta markiert' : ''}${filterText}) um [${center.map((n) => Math.round(n * 10) / 10).join(', ')}]. Noch ${left} Screenshot(s) in diesem Auftrag erlaubt.`, summary: 'Welt angesehen', mutated: false, image: data };
  },
});
