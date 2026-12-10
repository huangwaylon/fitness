// A yes-or-no asked on a sheet (ConfirmSheet, FinConfirm) as a promise of its answer: pair.ts keepKey's `confirm` for
// MoneyPair and the desk, in place of the browser's own confirm(). The sheet reads `text`; its verb and キャンセル answer.

export class Ask {
  /** The question open (null: none, the sheet closed). */
  text = $state<string | null>(null);
  #answer: ((yes: boolean) => void) | null = null;
  /** `text` asked: true once its verb is tapped, false on キャンセル (a question still open is answered no). */
  readonly ask = (text: string): Promise<boolean> => {
    this.answer(false);
    this.text = text;
    return new Promise((r) => (this.#answer = r));
  };
  /** The answer given, the question closed. */
  answer(yes: boolean): void {
    const a = this.#answer;
    this.#answer = null;
    this.text = null;
    a?.(yes);
  }
}
