// A push switch's state (R9b B-L2: 保養所's 通知 and やること's 「この端末に通知」 were one switch written twice): the
// tap's turn (off at once; on straight from the tap, as its permission prompt must be in the gesture; the browser's
// support read again after), the last turn-on's why, the test and its answer, busy between. Each switch keeps its own
// markup, words and extras (保養所's countdown, refresh and badge; やること's shared stored switch), over this.
//   const sw = new PushToggle({ on, off, enable, disable, test, vapid, usable })
import { cue } from '#lib/sound/cues.ts';
import { i18n } from '#lib/i18n/index.ts';
import { pushSupport, type EnableResult, type PushSupport, type TestResult } from '#lib/push/phone.ts';

type Lang = 'ja' | 'en';
export interface PushToggleOpts {
  /** The switch as shown. */
  on(): boolean;
  /** Turned off (shown at once). */
  off(): void;
  /** The client's calls (lib/push/phone.ts pushClient's, or a consumer's over it). */
  enable(vapid: string | null, l: Lang): Promise<EnableResult>;
  disable(): Promise<unknown>;
  test(vapid: string | null, l: Lang): Promise<TestResult>;
  /** The Worker's or relay's VAPID key (null: none yet). */
  vapid(): string | null;
  /** Whether a turn-on may be tried (else a boop). */
  usable(support: PushSupport): boolean;
  /** After a turn-on settles (its result), a turn-off's call, a test's answer. */
  enabled?(r: EnableResult): void;
  disabled?(): void;
  tried?(r: TestResult): void;
}

export class PushToggle {
  busy = $state(false);
  /** Why the last turn-on didn't take (or 'on'), null since. */
  why = $state<EnableResult | null>(null);
  tested = $state<TestResult | null>(null);
  support = $state<PushSupport>(pushSupport());
  #o: PushToggleOpts;

  constructor(o: PushToggleOpts) {
    this.#o = o;
  }

  /** The tap. */
  toggle(): void {
    const o = this.#o;
    if (this.busy) return;
    if (o.on()) {
      cue('toggle-off');
      o.off();
      this.why = this.tested = null;
      void o.disable().then(() => o.disabled?.());
      return;
    }
    if (!o.usable(this.support)) return void cue('boop');
    this.busy = true;
    this.why = this.tested = null;
    // (called at once: its permission prompt inside the gesture)
    void o.enable(o.vapid(), lang()).then((r) => {
      this.busy = false;
      this.why = r;
      this.support = pushSupport();
      o.enabled?.(r);
      cue(r === 'on' ? 'toggle-on' : 'boop');
    });
  }

  /** テスト通知: its answer in `tested`. */
  async test(): Promise<TestResult> {
    this.busy = true;
    this.tested = null;
    const r = (this.tested = await this.#o.test(this.#o.vapid(), lang()));
    this.busy = false;
    this.#o.tried?.(r);
    return r;
  }
}

const lang = (): Lang => (i18n.locale === 'en' ? 'en' : 'ja');
