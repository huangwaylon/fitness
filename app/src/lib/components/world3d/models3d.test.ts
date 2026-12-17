// A model's file (world3d/models3d.ts modelUrl) and a pack's member as a model of its own (member).
import { describe, expect, it, vi } from 'vitest';
import { Group, Scene } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MODELS, member, modelUrl } from './models3d.ts';

vi.stubGlobal('document', { baseURI: 'http://localhost/' });

describe('modelUrl / member', () => {
  const packed = Object.keys(MODELS).find((k) => MODELS[k].pack)!;

  it("a packed model's file is its pack's, with the model's hash; a model of its own, its own", () => {
    const { pack, v } = MODELS[packed];
    expect(modelUrl(packed)).toBe(`http://localhost/room/world3d/${pack}.glb?v=${v}`);
    const own = Object.keys(MODELS).find((k) => !MODELS[k].pack && MODELS[k].v)!;
    expect(modelUrl(own)).toBe(`http://localhost/room/world3d/${own}.glb?v=${MODELS[own].v}`);
  });

  it("a pack's member is its node by the model's last part, one wrapper kept; a model of its own as it is", () => {
    const scene = new Scene(), node = new Group();
    node.name = packed.slice(packed.lastIndexOf('/') + 1);
    scene.add(new Group(), node);
    const g = { scene } as unknown as GLTF;
    const m = member(g, packed)!;
    expect(m.scene).toBe(node);
    expect(member(g, packed)).toBe(m);
    expect(member({ scene: new Scene() } as unknown as GLTF, packed)).toBeNull();
    const own = Object.keys(MODELS).find((k) => !MODELS[k].pack)!;
    expect(member(g, own)).toBe(g);
  });
});
