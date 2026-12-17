// A villager's model let go of (villager3d.ts animateModel dispose): its skeletons' bone textures too, three's float
// texture a skinned mesh's skeleton has on the GPU till the skeleton is disposed (~5 a villager left on the island's
// renderer at each swap or visitor gone).
import { describe, expect, it, vi } from 'vitest';
import { Bone, BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial, MeshStandardMaterial, Skeleton, SkinnedMesh, type Material } from 'three';
import { animateModel } from './villager3d.ts';

/** A villager's scene: a root and a head bone, one skinned mesh (`m`). */
function rigged() {
  const scene = new Group(), root = new Bone(), head = new Bone();
  root.name = 'Root';
  head.name = 'Head';
  root.add(head);
  scene.add(root);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(3), 3));
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array([0, 0, 0, 0]), 4));
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array([1, 0, 0, 0]), 4));
  const m = new SkinnedMesh(g, new MeshStandardMaterial());
  scene.add(m);
  scene.updateMatrixWorld(true);
  m.bind(new Skeleton([root, head]));
  return { scene, m };
}

describe('a villager let go of (animateModel dispose)', () => {
  it('disposes its skeletons', () => {
    const { scene, m } = rigged();
    const freed = vi.spyOn(m.skeleton, 'dispose');
    animateModel('bob', scene).dispose();
    expect(freed).toHaveBeenCalled();
  });

  it('fades its own worn prop, never another wearer’s of the same prop; its copies let go of with it', () => {
    // (two clones of one prop, as villagers.ts wearOf gives each wearer: the material shared)
    const shared = new MeshLambertMaterial(), prop = new Group().add(new Mesh(new BufferGeometry(), shared));
    const a = animateModel('bob', rigged().scene), b = animateModel('bob', rigged().scene);
    const hatA = prop.clone(), hatB = prop.clone();
    a.wear(hatA);
    b.wear(hatB);
    a.opacity(0.4);
    const matOf = (o: Group) => (o.children[0] as Mesh).material as Material;
    expect(matOf(hatA).opacity).toBeCloseTo(0.4);
    expect(matOf(hatB).opacity).toBe(1);
    expect(shared.opacity).toBe(1);
    const freed = vi.spyOn(matOf(hatA), 'dispose');
    a.dispose();
    expect(freed).toHaveBeenCalled();
  });
});
