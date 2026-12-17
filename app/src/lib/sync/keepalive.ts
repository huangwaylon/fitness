// WebKit's keepalive budget: 64 KiB of request bodies in flight for the page (Fetch's inflight keepalive bytes), shared by
// the write queue's and the log's sends as the page goes (queue.ts, log.ts). Each holds its body's bytes before it sends
// and gives them back when the request settles; what doesn't fit waits for the next open (both keep what they didn't send).

const BUDGET = 64 * 1024;
let held = 0;

/** The bytes a keepalive request may still carry now. */
export const keepaliveLeft = (): number => BUDGET - held;

/** `bytes` held for a keepalive request; the call returned gives them back (once). */
export function keepaliveHold(bytes: number): () => void {
  held += bytes;
  let back = false;
  return () => void (!back && ((back = true), (held -= bytes)));
}
