import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { BoxGeometry, Float32BufferAttribute, Group, Mesh, PerspectiveCamera, Points } from 'three';
import { createStandFx } from './standFx.ts';

// (the puffs' texture is drawn on a canvas: a stand-in, node has none)
const had = (globalThis as { document?: unknown }).document;
beforeAll(() => {
  const g = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} };
  (globalThis as { document?: unknown }).document = { createElement: () => ({ getContext: () => g }) };
});
afterAll(() => ((globalThis as { document?: unknown }).document = had));

describe('a stood-at use’s fx', () => {
  test('the cook’s steam rises over the stove where it is now, after it’s moved or turned', () => {
    const scene = new Group(), wall = new Group(), root = new Group(), body = new Mesh(new BoxGeometry(10, 10, 4));
    body.position.set(10, 5, 0); // (its mesh off the root's origin, as a model's often is)
    root.add(body);
    wall.add(root);
    scene.add(wall);
    const fx = createStandFx(scene, new PerspectiveCamera(), async () => null, () => {});
    const drawn = { item: 'f292', root, body }; // a stove (heldProps.ts STAND_PIECES: cook)
    const steamX = () => {
      fx.step([{ key: 'A', v: null, id: 'stove', use: 'cook', seed: 0 }], [], () => drawn, 0, 1000);
      const c = scene.children.find((o): o is Points => o instanceof Points)!, pos = c.geometry.getAttribute('position') as Float32BufferAttribute;
      let x = 0;
      for (let i = 0; i < pos.count; i++) x += pos.getX(i);
      return x / pos.count;
    };
    expect(Math.abs(steamX() - 10)).toBeLessThan(3);
    root.position.x = 60; // moved (もようがえ, or the partner live): the same piece, its root moved
    expect(Math.abs(steamX() - 70)).toBeLessThan(3);
    root.position.x = 0;
    root.rotation.y = Math.PI / 2; // turned a quarter: its middle swings round the root to x 0
    expect(Math.abs(steamX())).toBeLessThan(3);
    wall.position.x = -40; // its parent moved (a wall thing goes with its wall)
    expect(Math.abs(steamX() + 40)).toBeLessThan(3);
    fx.dispose();
  });
});
