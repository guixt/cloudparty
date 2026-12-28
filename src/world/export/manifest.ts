/** Export-Manifest (JSON neben der .glb). PLATZHALTER: die zuständige Einheit ersetzt diese Datei; null = kein Manifest. */
import type { GameContext } from '../../core/context';
import type { ExportResult } from './gltf';

export function buildManifest(_ctx: Pick<GameContext, 'store'>, _result: ExportResult, _ids?: readonly string[]): Record<string, unknown> | null {
  return null;
}
