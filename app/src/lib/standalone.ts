// Whether the app runs as the installed Home Screen PWA (iOS keeps its storage separate from Safari's), and whether
// its engine is WebKit. Safe where there's no window (the server build, a worker, the tests): false.
export const isStandalone = (): boolean =>
  (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) || (globalThis.navigator as { standalone?: boolean } | undefined)?.standalone === true;

/** WebKit: Safari and every iOS browser (GLTFLoader's own test: a Safari that isn't Chrome's or Android's). The one
 *  check: reload.ts keepsFailedImports, world3d/gltf.ts plain images. */
export const isWebKit = (): boolean => /^((?!chrome|android).)*safari/i.test(globalThis.navigator?.userAgent ?? '');
