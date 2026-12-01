import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AI_TOOLS } from '../../../shared/aiTools';
import { getHandler, registeredToolNames } from './registry';
import './tools'; // lädt und registriert alle Handler-Gruppen

/** Reihenfolge und Mutationsflag der Werkzeuge vor dem Umbau (die Reihenfolge hängt am Prompt-Caching der API). */
const EXPECTED_ORDER: Array<[string, boolean]> = [
  ['get_world', false],
  ['add_entity', true],
  ['update_entity', true],
  ['remove_entity', true],
  ['set_environment', true],
  ['set_script', true],
  ['set_media', true],
  ['move_avatar', false],
  ['say', false],
  ['group_entities', true],
  ['ungroup', true],
  ['library_list', false],
  ['library_place', true],
  ['library_save', false],
  ['set_graph', true],
  ['plan_create', true],
  ['plan_get', false],
  ['plan_update_node', true],
  ['plan_add_node', true],
  ['plan_connect', true],
  ['plan_edit', true],
  ['plan_remove_node', true],
  ['plan_complete_node', true],
  ['look', false],
  ['add_wall', true],
  ['add_beam', true],
  ['array', true],
  ['clone_group', true],
  ['get_bounds', false],
  ['surface_height_at', false],
  ['search_images', false],
  ['add_bricks', true],
  ['fill_bricks', true],
  ['bricks_profile', true],
  ['check_overlaps', false],
  ['script_log', false],
  ['script_test', true],
  ['use_texture', true],
  ['use_image', true],
  ['place_relative', true],
  ['align_entities', true],
  ['fit_to_opening', true],
  ['verify', false],
  ['find_free_spot', false],
  ['what_changed', false],
  ['add_curved_wall', true],
  ['add_lathe', true],
  ['add_surface', true],
  ['add_wavy_wall', true],
  ['update_freeform', true],
  ['note_add', false],
  ['note_search', false],
  ['note_feedback', false],
  ['note_update', false],
  ['note_remove', false],
  ['ask_user', false],
  ['tool_wish', false],
  ['recipe_save', false],
  ['recipe_run', true],
  ['recipe_list', false],
  ['recipe_remove', false],
  ['add_nurbs_shape', true],
  ['get_freeform', false],
  ['polyhaven_search', false],
  ['polyhaven_place', true],
  ['polyhaven_texture', true],
  ['batch', true],
];
const EXPECTED_JSON_LENGTH = 82586;
const EXPECTED_JSON_SHA256 = '8e66b849859ba19a08d0345069d22247d1261fe24d19a5b2c13029621323cfb2';
const EXPECTED_JSON_LENGTH = 81598;
const EXPECTED_JSON_SHA256 = '5802d6220ba130451bb9e518a208e9128f92358094f0e24744d34b5e82e1a43d';
  ['offset_path', false],
  ['add_path_band', true],
const EXPECTED_JSON_LENGTH = 85500;
const EXPECTED_JSON_SHA256 = 'd183d9a9349398442985e352bf7d286fcd08b4d38ae4011ff6ebe951effd3d30';
  ['add_stair', true],
  ['add_railing', true],
  ['add_colonnade', true],
const EXPECTED_JSON_LENGTH = 90714;
const EXPECTED_JSON_SHA256 = '12b28e90bdd4c914be112c0c1ce1ecc68d638918ad9781fb0a9cdc2e3eb1cfbd';

describe('Werkzeug-Registry', () => {
  const schemaNames = AI_TOOLS.map((t) => t.name);

  it('jedes Schema hat einen Handler', () => {
    for (const name of schemaNames) expect(getHandler(name), name).toBeTypeOf('function');
  });

  it('jeder Handler hat ein Schema', () => {
    for (const name of registeredToolNames()) expect(schemaNames, name).toContain(name);
  });

  it('hat keine Duplikate', () => {
    expect(new Set(schemaNames).size).toBe(schemaNames.length);
    const handlerNames = registeredToolNames();
    expect(new Set(handlerNames).size).toBe(handlerNames.length);
  });

  it('Schemas sind Objekt-Schemas mit Beschreibung', () => {
    for (const tool of AI_TOOLS) {
      expect(tool.input_schema.type, tool.name).toBe('object');
      expect(tool.description.length, tool.name).toBeGreaterThan(0);
    }
  });

  it('wirft bei doppelter Registrierung', async () => {
    const { registerHandlers } = await import('./registry');
    expect(() => registerHandlers({ get_world: () => ({ ok: true, content: '', summary: '', mutated: false }) })).toThrow(/doppelt/);
  });

  it('Reihenfolge und Mutationsflags sind unverändert', () => {
    expect(AI_TOOLS.map((t) => [t.name, t.mutates])).toEqual(EXPECTED_ORDER);
  });

  it('das gesamte Schema-JSON ist bytegleich', () => {
    const json = JSON.stringify(AI_TOOLS);
    expect(json.length).toBe(EXPECTED_JSON_LENGTH);
    expect(createHash('sha256').update(json).digest('hex')).toBe(EXPECTED_JSON_SHA256);
  });
});
