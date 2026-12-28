import { describe, expect, it } from 'vitest';
import { EngineFunctionContext } from '@babylonjs/core/Engines/abstractEngine.functions';
import { EngineStore } from '@babylonjs/core/Engines/engineStore';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import './model';

describe('Modell-Lader bei Bedarf', () => {
  it('lädt den glTF-Lader nicht beim Import, behält aber die Registrierungen, die alle Texturen brauchen', () => {
    expect(SceneLoader.IsPluginForExtensionAvailable('.glb')).toBe(false);
    expect(EngineFunctionContext.loadFile).toBeTypeOf('function');
    expect(EngineFunctionContext.loadImage).toBeTypeOf('function');
    expect(EngineStore.FallbackTexture).toMatch(/^data:image/);
    expect('sphericalPolynomial' in BaseTexture.prototype).toBe(true);
  });
});
