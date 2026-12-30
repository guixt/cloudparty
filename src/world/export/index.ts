/** Export nach Blender: .glb (Option A + B) und Hilfsskript (Option C). */
import { worldFileName } from '../persistence/io';
import type { GameContext } from '../../core/context';
import { buildBlenderReturnScript, buildBlenderScript } from './blenderScript';
import { buildManifest, manifestFileName } from './manifest';
import type { ExportOptions, ExportResult } from './gltf';

export { ANIMATION_LIMITS } from './animation';

export { buildBlenderReturnScript, buildBlenderScript } from './blenderScript';
export { applyBlenderReturn, describeBlenderReport, diffBlenderReturn, parseBlenderReturn } from './blenderImport';
export { exportMaterialPlan } from './materialPlan';

/** Holt den glTF-Exporter erst beim ersten Export. Reine Helfer (selectExportEntities, entityExtras) direkt aus ./gltf importieren. */
export async function exportGlb(ctx: GameContext, options: ExportOptions = {}): Promise<ExportResult> {
  const gltf = await import('./gltf').catch((error: unknown) => {
    console.warn('[export] glTF-Exporter konnte nicht geladen werden', error);
    throw new Error('Der Exporter konnte nicht geladen werden. Bitte die Verbindung prüfen und noch einmal versuchen.');
  });
  return gltf.exportGlb(ctx, options);
}

function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface BlenderExportOptions {
  ids?: readonly string[];
  /** Zusätzlich das Blender-Skript (.py) herunterladen. */
  withScript?: boolean;
  /** Bewegungen aufzeichnen (Skripte, Schaukeln, Spaziergänger …). */
  animation?: ExportOptions['animation'];
}

/** Exportiert und löst die Downloads aus. */
export async function exportForBlender(ctx: GameContext, options: BlenderExportOptions = {}): Promise<ExportResult> {
  const result = await exportGlb(ctx, { ids: options.ids, animation: options.animation });
  download(result.blob, result.fileName);
  if (options.withScript) {
    const world = ctx.store.getState().toWorldSpec();
    const script = buildBlenderScript({ glbFile: result.fileName, world });
    const base = result.fileName.replace(/\.glb$/, '');
    download(new Blob([script], { type: 'text/x-python' }), base + '-blender.py');
    const back = buildBlenderReturnScript({ jsonFile: base + '-rueckgabe.json' });
    download(new Blob([back], { type: 'text/x-python' }), base + '-rueckgabe.py');
  }
  const manifest = buildManifest(ctx, result, options.ids);
  if (manifest) download(new Blob([JSON.stringify(manifest, null, 1)], { type: 'application/json' }), manifestFileName(result.fileName));
  return result;
}

export { worldFileName };
