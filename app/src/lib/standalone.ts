// Whether the app runs as the installed Home Screen PWA (iOS keeps its storage separate from Safari's). Safe where
// there's no window (the server build, a worker, the tests): false.
export const isStandalone = (): boolean =>
  (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) || (globalThis.navigator as { standalone?: boolean } | undefined)?.standalone === true;
