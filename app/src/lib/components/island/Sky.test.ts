// Third person's sky is as it was before the first person's skybox (skyDirs.ts, SkyEyes.svelte): the sky's and the
// lights' markup for every time of day, byte for byte (hashed: these hashes are of the markup before the skybox), and
// nothing of the eyes' layer while there are no eyes.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { fnv1a } from '#lib/random.ts';
import Sky from './Sky.svelte';
import type { Tod } from '#lib/world/scene.ts';

/** The `.sky` element's markup alone (what's around it is the component's anchors). */
const sky = (tod: Tod, layer: 'sky' | 'lights') => {
  const body = render(Sky, { props: { tod, layer, h: 141 } }).body;
  return body.slice(body.indexOf('<div class="sky'), body.lastIndexOf('</div>') + 6);
};

describe('Sky in third person', () => {
  it('draws the sky and its lights as before the skybox, at every time of day', () => {
    const tods: Tod[] = ['dawn', 'day', 'dusk', 'night'];
    expect(tods.flatMap((t) => [`${t} sky ${fnv1a(sky(t, 'sky'))}`, `${t} lights ${fnv1a(sky(t, 'lights'))}`])).toMatchInlineSnapshot(`
      [
        "dawn sky 1769318202",
        "dawn lights 1992721537",
        "day sky 1769318202",
        "day lights 3179334887",
        "dusk sky 1769318202",
        "dusk lights 1992721537",
        "night sky 1769318202",
        "night lights 2986651069",
      ]
    `);
    expect(render(Sky, { props: { tod: 'night', layer: 'lights', h: 141 } }).body).not.toContain('data-sky-eyes');
  });
});
