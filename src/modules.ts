/**
 * Feste Modul-Reihenfolge. VERTRAG: nur der Koordinator ändert diese Datei.
 * Jedes Paket exportiert sein Modul als default aus seinem index.ts(x).
 */
import type { GameModule } from './core/context';
import environment from './engine/environment';
import persistence from './world/persistence';
import entities from './world/entities';
import brickCulling from './world/bricks';
import media from './world/media';
import physics from './engine/physics';
import avatar from './engine/avatar';
import build from './build';
import scriptRuntime from './scripting/runtime';
import scriptEditor from './scripting/editor';
import net from './net';
import shell from './ui/shell';
import library from './library';
import graphEditor from './graph/editor';
import planEditor from './plan/editor';
import water from './world/water';
import sound from './world/sound';
import materials from './world/materials';
import graphics from './ui/graphics';
import aiCore from './ai/core';
import aiBridge from './ai/bridge';
import aiUi from './ai/ui';
import planRun from './plan/run';
import tour from './tour';
import program from './program';

export const modules: GameModule[] = [
  persistence, // 3
  environment, // 1
  entities, // 4
  brickCulling, // Sichtbarkeit von Steinen
  media, // 12
  water, // 23
  sound, // Klang und Bewegung im Takt
  materials, // 22
  physics, // 5
  avatar, // 2
  build, // 6
  scriptRuntime, // 7
  scriptEditor, // 8
  net, // 10
  shell, // 11
  graphics, // 26
  library, // 17
  graphEditor, // 19
  planEditor, // 28
  aiCore, // 13
  aiBridge, // MCP-Brücke (Claude Desktop)
  aiUi, // 14
  planRun, // 29
  tour, // Kamerafahrten
  program, // Bauprogramme
];
