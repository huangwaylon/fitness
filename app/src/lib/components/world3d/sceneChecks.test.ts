import { describe, expect, it } from 'vitest';
import { AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, NormalBlending, PlaneGeometry, Scene } from 'three';
import { alphaBlends, strays } from './sceneChecks.ts';

const land = { x0: -200, x1: 200, z0: 0, z1: 1000, r: 0 };

describe('sceneChecks', () => {
  it('strays: a NaN or a far-off vertex, not the flat sea, a backdrop or what is hidden', () => {
    const scene = new Scene();
    const ok = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial());
    ok.position.set(0, 5, -300);
    const far = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial());
    far.name = 'far';
    far.position.set(5000, 5, -300);
    const nan = new BufferGeometry();
    nan.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, NaN, 0, 0, 1, 0]), 3));
    const bad = new Mesh(nan, new MeshBasicMaterial());
    bad.name = 'nan';
    const sea = new Mesh(new PlaneGeometry(20000, 20000).rotateX(-Math.PI / 2), new MeshBasicMaterial());
    const sky = new Mesh(new BoxGeometry(9000, 9000, 9000), new MeshBasicMaterial());
    sky.userData.backdrop = true;
    const hidden = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial());
    hidden.position.set(-5000, 5, 0);
    hidden.visible = false;
    const g = new Group();
    g.name = 'parent';
    const child = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial());
    child.position.set(0, 2000, -300);
    g.add(child);
    scene.add(ok, far, bad, sea, sky, hidden, g);
    expect(strays(scene, land).map((s) => s.name).sort()).toEqual(['Mesh:far', 'Mesh:nan', 'Mesh:parent']);
    expect(strays(scene, land, 6000).map((s) => s.name)).toEqual(['Mesh:nan']);
    expect(strays(scene, land).find((s) => s.name === 'Mesh:far')!.box).toEqual([4995, 0, -305, 5005, 10, -295]);
  });
  it('alphaBlends: the drawn materials blending with light, by type and name', () => {
    const scene = new Scene();
    const glow = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ blending: AdditiveBlending }));
    glow.name = 'glow';
    const plain = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ blending: NormalBlending }));
    const off = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ blending: AdditiveBlending }));
    off.name = 'off';
    off.visible = false;
    scene.add(glow, plain, off);
    expect(alphaBlends(scene)).toEqual(['MeshBasicMaterial:glow']);
  });
});
