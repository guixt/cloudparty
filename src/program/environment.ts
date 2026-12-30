/** Setzt die Umgebungswerte eines Programms um; Felder und Prüfung wie beim KI-Werkzeug set_environment. */
import type { EnvironmentSpec } from '../../shared/types';
import type { RunCounters, ToolContext } from '../ai/core/tools';
import { getHandler } from '../ai/core/registry';
import '../ai/core/tools';

export function programEnvironment(values: Record<string, unknown>, current: EnvironmentSpec): EnvironmentSpec {
  let next = current;
  const state = { world: { environment: current }, setEnvironment: (env: EnvironmentSpec) => { next = env; } };
  const ctx = { store: { getState: () => state } } as unknown as ToolContext;
  void getHandler('set_environment')?.(values, ctx, {} as RunCounters);
  return next;
}
