// Whether the island's GL is a software renderer (headless CI's SwiftShader, llvmpipe): asked of a throwaway context
// once a device (DEVICE.softGL), before the island's own context is made (its antialiasing is fixed at its making).
import { drawOff } from '#lib/ui-state/testMode.ts';
import { DEVICE, localKV } from '#lib/sync/storage.ts';

/** Whether the GL is a software one (e2e's logic mode: as one, nothing's drawn). */
export function softwareGL(): boolean {
  // (asked once a device: a throwaway context costs seconds under SwiftShader; the e2e's logic mode draws nothing)
  if (drawOff()) return true;
  try {
    const was = localKV()?.getItem(DEVICE.softGL);
    if (was === '1' || was === '0') return was === '1';
  } catch {
    // (private mode: asked each time)
  }
  const soft = askGL();
  try {
    localKV()?.setItem(DEVICE.softGL, soft ? '1' : '0');
  } catch {
    // (as above)
  }
  return soft;
}
function askGL(): boolean {
  try {
    const c = document.createElement('canvas'), gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software/i.test(name);
  } catch {
    return false;
  }
}
