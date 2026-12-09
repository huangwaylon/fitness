// /world3d (the 3D island POC's address, still linked from old notes): the island, with whatever else the link asked
// for (?demo, ?stats…), as /jar's.
import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

export function load({ url }: { url: URL }): never {
  redirect(307, `${resolve('/')}${url.search}`);
}
