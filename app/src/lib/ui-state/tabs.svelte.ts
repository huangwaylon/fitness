// A feature's shown tab, remembered for the session (docs/design.md "Navigation": a TabBar's owner reopens on the tab it
// was left on, not its first; nothing written to the phone: a new session starts on the default). Module memory, so it
// outlives the sheet's unmount and a room or route in between (英語 back from /sugoroku on すごろく). An explicit ask
// (lazySheet `take()`: a deep link, a notification) still picks once over it: set `current`.
//   const tab = rememberTab('english', 'home');   tab.current = 'sugoroku';   <TabBar value={tab.current} onpick={(t) => (tab.current = t)} />
const memory = new Map<string, string>();

export interface Remembered<T extends string> {
  /** The shown tab (set: shown, and remembered). */
  current: T;
}

/** The tab `feature` was left on this session (one of `valid`, if given), else `fallback`. @public (the TabBar owners) */
export function rememberTab<T extends string>(feature: string, fallback: T, valid?: readonly T[]): Remembered<T> {
  const was = memory.get(feature) as T | undefined;
  let tab = $state<T>(was !== undefined && (!valid || valid.includes(was)) ? was : fallback);
  return {
    get current() {
      return tab;
    },
    set current(v: T) {
      tab = v;
      memory.set(feature, v);
    }
  };
}
