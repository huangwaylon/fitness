// /money's first frame before its scripts run (scripts/headers.ts writes it into money/index.html's <body>): the
// balance band and 支出を追加 where MoneyView draws them (a phone's width; none on the desk's), static, no data, no
// script. Fixed over the page, so taking it away moves nothing (no layout shift); MoneyApp removes it as its own first
// screen is in (the ledger from the phone's copy, the pairing, or メンバー専用). Its geometry is fin.css's at the
// /money app's (--side 12px, the band's 4.625rem and its padding, the button's 3.5rem 14px below): money-app.spec holds
// the two in place. The button's placeholder is neutral (お金's accent is a per-device setting a script would read).
// The page's own ground is お金's from this first frame (its <style> stays after the skeleton goes: the layout's too).
export const MONEY_SKELETON_ID = 'money-skel';
/** お金's ground (fin-palette.css --bg, the manifest's): this first frame's, and the island page's while お金 is up. */
export const FIN_GROUND = '#f7f5f2';

const css = `html,body{background:${FIN_GROUND}}
#${MONEY_SKELETON_ID}{position:fixed;inset:0;z-index:10;background:${FIN_GROUND};font:600 16px/24px -apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN",sans-serif;pointer-events:none}
#${MONEY_SKELETON_ID} .h{display:flex;align-items:center;justify-content:space-between;gap:12px;box-sizing:border-box;min-height:4.625rem;padding:calc(8px + env(safe-area-inset-top,0px)) calc(6px + env(safe-area-inset-right,0px)) 8px calc(12px + env(safe-area-inset-left,0px));border-bottom:1px solid #e4ded6}
#${MONEY_SKELETON_ID} .b{display:flex;flex-direction:column;gap:7px;height:55.5px;justify-content:center}
#${MONEY_SKELETON_ID} .b i,#${MONEY_SKELETON_ID} .a i{display:block;background:#efeae3;border-radius:6px}
#${MONEY_SKELETON_ID} .b i:first-child{width:120px;height:30px}#${MONEY_SKELETON_ID} .b i:last-child{width:96px;height:14px}
#${MONEY_SKELETON_ID} .a{display:flex;gap:4px}#${MONEY_SKELETON_ID} .a i{width:44px;height:44px;border-radius:50%;transform:scale(.5)}
#${MONEY_SKELETON_ID} .add{display:flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:3.5rem;margin:14px calc(12px + env(safe-area-inset-right,0px)) 0 calc(12px + env(safe-area-inset-left,0px));border-radius:16px;background:#efeae3;color:#756c62}
@media (min-width:900px){#${MONEY_SKELETON_ID}{display:none}}`;

/** The skeleton's style (into the head) and markup (first in the body). @public (scripts/headers.ts) */
export const MONEY_SKELETON = {
  style: `<style data-money-skel-style>${css}</style>`,
  body: `<div id="${MONEY_SKELETON_ID}" data-money-skel aria-hidden="true"><div class="h"><div class="b"><i></i><i></i></div><div class="a"><i></i><i></i><i></i></div></div><div class="add">支出を追加</div></div>`
};
