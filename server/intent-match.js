/*! Vantoris Intent Match v0.1 — compares what the user wants with what a wallet request actually does.
 *  Dependency-free. Works in the app (ES module import) and in the browser extension (classic script → window.VantorisIntentMatch).
 */
(function (root) {
  'use strict';

  const MAX_UINT = (1n << 256n) - 1n;
  const UNLIMITED = 1n << 200n;          // anything this large is treated as "unlimited"
  const U160_MAX = (1n << 160n) - 1n;

  // ── i18n ────────────────────────────────────────────────────────────────
  const T = {
    en: {
      v_match: 'Matches your intent', v_check: 'Check carefully', v_mismatch: 'Does not match. Do not sign',
      unknownIntent: 'Tell Vantoris what you are trying to do to get a match score.',
      // actions
      a_native: (amt, sym, to) => `Sends ${amt} ${sym} to ${to}`,
      a_call_value: (amt, sym, to) => `Calls contract ${to} and sends ${amt} ${sym} with it`,
      a_call: (to, sel) => `Calls an unknown function (${sel}) on contract ${to}`,
      a_fn: (fn, to) => `Calls ${fn}() on contract ${to}`,
      a_transfer: (amt, tok, to) => `Transfers ${amt} of token ${tok} to ${to}`,
      a_transferFrom: (amt, tok, from, to) => `Moves ${amt} of token ${tok} from ${from} to ${to}`,
      a_approve: (amt, tok, sp) => `Allows ${sp} to spend ${amt} of token ${tok}`,
      a_approve_unl: (tok, sp) => `Allows ${sp} to spend ALL of token ${tok}, with no limit`,
      a_revoke: (tok, sp) => `Removes the spending permission of ${sp} for token ${tok}`,
      a_all: (col, op) => `Gives ${op} control of EVERY NFT you hold in collection ${col}`,
      a_all_off: (col, op) => `Removes ${op}'s control of your NFTs in ${col}`,
      a_nft: (id, col, to) => `Sends NFT #${id} of ${col} to ${to}`,
      a_permit: (tok, sp, amt) => `Off-chain permit: lets ${sp} spend ${amt} of token ${tok}`,
      a_permit2: (sp, n) => `Permit2 signature: lets ${sp} move ${n} token(s) from your wallet`,
      a_permit2_tf: (sp) => `Permit2 transfer signature: lets ${sp} take tokens from your wallet`,
      a_seaport: (n, gets) => `Marketplace order: puts ${n} item(s) up for sale; you would receive ${gets}`,
      a_seaport_free: (n) => `Marketplace order: hands over ${n} item(s) for almost nothing in return`,
      a_swap: (to) => `Calls a swap router (${to})`,
      a_wrap: (amt) => `Wraps ${amt} ETH into WETH`,
      a_unwrap: (amt) => `Unwraps ${amt} WETH into ETH`,
      a_multicall: (n) => `Bundles ${n} calls in one transaction`,
      a_msg: (txt) => `Signs a text message: “${txt}”`,
      a_login: () => 'Sign-in message (no funds move)',
      a_rawhash: () => 'Blind signature of a raw hash (eth_sign). It can authorise anything',
      a_typed: (pt, dom) => `Signs structured data “${pt}” for ${dom}`,
      a_contract_create: () => 'Deploys a new contract',
      // reasons
      r_unlimited: 'Unlimited approval: the spender can take every token of this type now and later.',
      r_setall: 'Approval for all: the operator can move every NFT in this collection.',
      r_permit: 'Signature-only permits are a common phishing trick: no gas, but the spender can drain the token later.',
      r_ethsign: 'eth_sign signs a raw hash. Wallets warn against it because it can authorise any transaction.',
      r_seaport_free: 'You would give items away for close to zero. This is a known listing-phishing pattern.',
      r_not_expected: (what, intent) => `You said “${intent}”, but this request ${what}.`,
      r_expected: (intent) => `This is the kind of request a “${intent}” normally needs.`,
      r_amount_mismatch: (want, got) => `You expected about ${want}, but the request moves ${got}.`,
      r_amount_ok: 'The amount matches what you described.',
      r_to_mismatch: (want, got) => `You expected the recipient ${want}, but the request sends to ${got}.`,
      r_to_ok: 'The recipient matches the address you gave.',
      r_value_on_free: (amt, sym) => `You described it as free, but it charges ${amt} ${sym}.`,
      r_unknown_call: 'The function is not one Vantoris can decode, so its effect is unknown.',
      r_expiry_far: 'The permission has a very long or no expiry.',
      r_login_value: 'A sign-in should never move funds or grant permissions.',
      r_decimals: 'Token amounts are shown in raw units because the token decimals are unknown.',
      intents: { send: 'send', mint: 'mint', swap: 'swap', bridge: 'bridge', stake: 'stake', claim: 'claim', login: 'sign in',
                 list: 'list an NFT for sale', buy: 'buy', approve: 'approve', revoke: 'revoke a permission', deploy: 'deploy a contract', wrap: 'wrap ETH', other: 'do something' },
    },
    fa: {
      v_match: 'با خواسته‌ی تو همخوانی داره', v_check: 'با دقت بررسی کن', v_mismatch: 'همخوانی نداره. امضا نکن',
      unknownIntent: 'بگو می‌خوای چه کاری انجام بدی تا امتیاز همخوانی رو ببینی.',
      a_native: (amt, sym, to) => `${amt} ${sym} به ${to} ارسال می‌کنه`,
      a_call_value: (amt, sym, to) => `قرارداد ${to} رو فراخوانی می‌کنه و ${amt} ${sym} هم می‌فرسته`,
      a_call: (to, sel) => `یه تابع ناشناخته (${sel}) روی قرارداد ${to} اجرا می‌کنه`,
      a_fn: (fn, to) => `تابع ${fn}() رو روی قرارداد ${to} اجرا می‌کنه`,
      a_transfer: (amt, tok, to) => `${amt} از توکن ${tok} به ${to} منتقل می‌کنه`,
      a_transferFrom: (amt, tok, from, to) => `${amt} از توکن ${tok} رو از ${from} به ${to} جابه‌جا می‌کنه`,
      a_approve: (amt, tok, sp) => `به ${sp} اجازه می‌ده ${amt} از توکن ${tok} رو خرج کنه`,
      a_approve_unl: (tok, sp) => `به ${sp} اجازه می‌ده «همه‌ی» توکن ${tok} رو بدون سقف برداره`,
      a_revoke: (tok, sp) => `اجازه‌ی خرج ${sp} برای توکن ${tok} رو لغو می‌کنه`,
      a_all: (col, op) => `کنترل «همه‌ی» NFTهای کلکسیون ${col} رو به ${op} می‌ده`,
      a_all_off: (col, op) => `کنترل ${op} روی NFTهای ${col} رو لغو می‌کنه`,
      a_nft: (id, col, to) => `NFT شماره‌ی ${id} از ${col} رو به ${to} می‌فرسته`,
      a_permit: (tok, sp, amt) => `امضای Permit: به ${sp} اجازه می‌ده ${amt} از توکن ${tok} رو خرج کنه`,
      a_permit2: (sp, n) => `امضای Permit2: به ${sp} اجازه می‌ده ${n} توکن رو از کیف‌پولت جابه‌جا کنه`,
      a_permit2_tf: (sp) => `امضای انتقال Permit2: به ${sp} اجازه می‌ده توکن از کیف‌پولت برداره`,
      a_seaport: (n, gets) => `سفارش مارکت‌پلیس: ${n} آیتم رو برای فروش می‌ذاره و تو ${gets} می‌گیری`,
      a_seaport_free: (n) => `سفارش مارکت‌پلیس: ${n} آیتم رو تقریباً مجانی واگذار می‌کنه`,
      a_swap: (to) => `یه روتر سواپ (${to}) رو فراخوانی می‌کنه`,
      a_wrap: (amt) => `${amt} ETH رو به WETH تبدیل می‌کنه`,
      a_unwrap: (amt) => `${amt} WETH رو به ETH برمی‌گردونه`,
      a_multicall: (n) => `${n} فراخوانی رو در یک تراکنش انجام می‌ده`,
      a_msg: (txt) => `یه پیام متنی رو امضا می‌کنه: «${txt}»`,
      a_login: () => 'پیام ورود به سایت (پولی جابه‌جا نمی‌شه)',
      a_rawhash: () => 'امضای کور یک هش خام (eth_sign). می‌تونه هر کاری رو مجاز کنه',
      a_typed: (pt, dom) => `داده‌ی ساختاریافته‌ی «${pt}» رو برای ${dom} امضا می‌کنه`,
      a_contract_create: () => 'یه قرارداد جدید منتشر می‌کنه',
      r_unlimited: 'اجازه‌ی نامحدود: دریافت‌کننده می‌تونه الان و بعداً همه‌ی این توکن رو برداره.',
      r_setall: 'اجازه برای همه: اپراتور می‌تونه همه‌ی NFTهای این کلکسیون رو جابه‌جا کنه.',
      r_permit: 'امضاهای Permit یه ترفند رایج فیشینگه: گس نمی‌خواد، ولی بعداً می‌شه توکن رو خالی کرد.',
      r_ethsign: 'eth_sign یه هش خام رو امضا می‌کنه و می‌تونه هر تراکنشی رو مجاز کنه. کیف‌پول‌ها درباره‌ش هشدار می‌دن.',
      r_seaport_free: 'آیتم‌ها تقریباً مجانی واگذار می‌شن. این یه الگوی شناخته‌شده‌ی فیشینگ لیستینگه.',
      r_not_expected: (what, intent) => `گفتی «${intent}»، ولی این درخواست ${what}.`,
      r_expected: (intent) => `این همون نوع درخواستیه که برای «${intent}» لازمه.`,
      r_amount_mismatch: (want, got) => `انتظار داشتی حدود ${want}، ولی این درخواست ${got} جابه‌جا می‌کنه.`,
      r_amount_ok: 'مقدار با چیزی که گفتی یکیه.',
      r_to_mismatch: (want, got) => `گیرنده باید ${want} باشه، ولی این درخواست به ${got} می‌فرسته.`,
      r_to_ok: 'گیرنده با آدرسی که دادی یکیه.',
      r_value_on_free: (amt, sym) => `گفتی رایگانه، ولی ${amt} ${sym} ازت می‌گیره.`,
      r_unknown_call: 'این تابع قابل رمزگشایی نیست، پس اثرش معلوم نیست.',
      r_expiry_far: 'این اجازه تاریخ انقضای خیلی دور داره یا اصلاً نداره.',
      r_login_value: 'ورود به سایت هیچ‌وقت نباید پول جابه‌جا کنه یا اجازه بده.',
      r_decimals: 'مقدار توکن به واحد خام نشون داده شده چون تعداد اعشارش معلوم نیست.',
      intents: { send: 'ارسال', mint: 'مینت', swap: 'سواپ', bridge: 'بریج', stake: 'استیک', claim: 'دریافت/کلیم', login: 'ورود به سایت',
                 list: 'فروش NFT', buy: 'خرید', approve: 'دادن اجازه', revoke: 'لغو اجازه', deploy: 'انتشار قرارداد', wrap: 'تبدیل به WETH', other: 'یه کار دیگه' },
    },
  };

  // ── helpers ─────────────────────────────────────────────────────────────
  const lc = (s) => String(s || '').toLowerCase();
  const short = (a) => (a && /^0x[0-9a-f]{40}$/i.test(a)) ? a.slice(0, 6) + '…' + a.slice(-4) : String(a || '?');
  const strip0x = (h) => lc(h).replace(/^0x/, '');
  function toBig(v) {
    if (v === undefined || v === null || v === '') return 0n;
    if (typeof v === 'bigint') return v;
    if (typeof v === 'number') return BigInt(Math.floor(v));
    const s = String(v).trim();
    if (/^0x[0-9a-f]*$/i.test(s)) return s === '0x' ? 0n : BigInt(s);
    if (/^\d+$/.test(s)) return BigInt(s);
    return 0n;
  }
  function fmtUnits(v, dec = 18, max = 6) {
    v = toBig(v); const neg = v < 0n; if (neg) v = -v;
    const base = 10n ** BigInt(dec); const w = v / base; let f = (v % base).toString().padStart(dec, '0').slice(0, max).replace(/0+$/, '');
    const ws = w.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + ws + (f ? '.' + f : '');
  }
  const word = (hex, i) => hex.slice(i * 64, i * 64 + 64);
  const wAddr = (hex, i) => '0x' + word(hex, i).slice(24);
  const wInt = (hex, i) => { const w = word(hex, i); return w ? BigInt('0x' + w) : 0n; };

  // Known tokens (address → [symbol, decimals]); mainnet + Sepolia common ones.
  const TOKENS = {
    '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': ['USDC', 6], '0xdac17f958d2ee523a2206206994597c13d831ec7': ['USDT', 6],
    '0x6b175474e89094c44da98b954eedeac495271d0f': ['DAI', 18], '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': ['WETH', 18],
    '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599': ['WBTC', 8], '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': ['USDC', 6],
    '0x4200000000000000000000000000000000000006': ['WETH', 18], '0xaf88d065e77c8cc2239327c5edb3a432268e5831': ['USDC', 6],
    '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9': ['USDT', 6], '0x82af49447d8a07e3bd95bd0d56f35241523fbab1': ['WETH', 18],
    '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359': ['USDC', 6], '0xc2132d05d31c914a87c6611c10748aeb04b58e8f': ['USDT', 6],
    '0x0b2c639c533813f4aa9d7837caf62653d097ff85': ['USDC', 6], '0x94b008aa00579c1307b0ef2c499ad98a8ce58e58': ['USDT', 6],
    '0x1c7d4b196cb0c7b01d743fbc6116a902379c7238': ['USDC', 6], '0xfff9976782d46cc05630d1f6ebab18b2324d6b14': ['WETH', 18],
  };
  const WETH = new Set(['0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', '0x4200000000000000000000000000000000000006', '0x82af49447d8a07e3bd95bd0d56f35241523fbab1', '0xfff9976782d46cc05630d1f6ebab18b2324d6b14']);
  const PERMIT2 = '0x000000000022d473030f116ddee9f6b43ac78ba3';
  const SEAPORT = new Set(['0x00000000000000adc04c56bf30ac9d3c0aaf14dc', '0x0000000000000068f116a894984e2db1123eb395', '0x00000000006c3852cbef3e08e8df289169ede581']);
  const ROUTERS = new Set(['0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad', '0x66a9893cc07d91d95644aedd05d03f95e1dba8af', '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
    '0xe592427a0aece92de3edee1f18e0157c05861564', '0x7a250d5630b4cf539739df2c5dacb4c659f2488d', '0x1111111254eeb25477b68fb85ed929f73a960582',
    '0xdef1c0ded9bec7f1a1670819833240f027b25eff', '0x6131b5fae19ea4f9d964eac0408e4408b66337b5', '0x2626664c2603336e57b271c5c0b26f421741e481']);

  function tokenMeta(addr, hints) {
    const k = lc(addr);
    if (hints && hints.tokens && hints.tokens[k]) return hints.tokens[k];
    if (TOKENS[k]) return { symbol: TOKENS[k][0], decimals: TOKENS[k][1] };
    return { symbol: short(addr), decimals: null };
  }
  function fmtTok(raw, meta) {
    return meta.decimals == null ? raw.toString() + ' (raw)' : fmtUnits(raw, meta.decimals);
  }

  // ── selectors ───────────────────────────────────────────────────────────
  const SEL = {
    a9059cbb: 'transfer', '095ea7b3': 'approve', '23b872dd': 'transferFrom', a22cb465: 'setApprovalForAll',
    '39509351': 'increaseAllowance', '42842e0e': 'safeTransferFrom', b88d4fde: 'safeTransferFrom', f242432a: 'safeTransferFrom1155',
    '2eb2c2d6': 'safeBatchTransferFrom1155', '87517c45': 'permit2Approve', d505accf: 'permit', ac9650d8: 'multicall', '5ae401dc': 'multicall',
    '1f0464d1': 'multicall', '3593564c': 'urExecute', '24856bc3': 'urExecute', d0e30db0: 'deposit', '2e1a7d4d': 'withdraw',
    '7ff36ab5': 'swap', '38ed1739': 'swap', '18cbafe5': 'swap', '414bf389': 'swap', c04b8d59: 'swap', '04e45aaf': 'swap', b858183f: 'swap',
    '12aa3caf': 'swap', e449022e: 'swap', '0502b1c5': 'swap', '415565b0': 'swap', '1249c58b': 'mint', a0712d68: 'mint', '40c10f19': 'mint',
    '6a627842': 'mint', '94bf804d': 'mint', '4e71d92d': 'claim', '2e7ba6ef': 'claim', a694fc3a: 'stake', b6b55f25: 'stake', '2e17de78': 'unstake',
  };

  // ── decode a transaction (eth_sendTransaction params) ───────────────────
  function decodeTx(tx, hints) {
    const out = [];
    const to = lc(tx.to || '');
    const value = toBig(tx.value);
    const data = strip0x(tx.data || tx.input || '');
    const sym = (hints && hints.nativeSymbol) || 'ETH';
    if (!to) { out.push({ kind: 'deploy', risk: 1, t: (L) => L.a_contract_create() }); return out; }
    if (!data || data.length < 8) {
      out.push({ kind: 'native', risk: 0, value, to, t: (L) => L.a_native(fmtUnits(value), sym, short(to)) });
      return out;
    }
    decodeCall(to, data, value, out, hints, 0);
    return out;
  }

  function decodeCall(to, data, value, out, hints, depth) {
    const sel = data.slice(0, 8), args = data.slice(8);
    const name = SEL[sel];
    const sym = (hints && hints.nativeSymbol) || 'ETH';
    const meta = tokenMeta(to, hints);
    const push = (a) => out.push(Object.assign({ to, value }, a));
    switch (name) {
      case 'transfer': { const r = wAddr(args, 0), amt = wInt(args, 1);
        push({ kind: 'token_transfer', risk: 0, token: to, recipient: r, amount: amt, meta, t: (L) => L.a_transfer(fmtTok(amt, meta), meta.symbol, short(r)) }); break; }
      case 'transferFrom': { const f = wAddr(args, 0), r = wAddr(args, 1), amt = wInt(args, 2);
        push({ kind: 'transfer_from', risk: 1, token: to, from: f, recipient: r, amount: amt, meta, t: (L) => L.a_transferFrom(fmtTok(amt, meta), meta.symbol, short(f), short(r)) }); break; }
      case 'approve': case 'increaseAllowance': { const sp = wAddr(args, 0), amt = wInt(args, 1);
        if (amt === 0n && name === 'approve') { push({ kind: 'revoke', risk: 0, token: to, spender: sp, t: (L) => L.a_revoke(meta.symbol, short(sp)) }); break; }
        const unl = amt >= UNLIMITED;
        push({ kind: 'approval', risk: unl ? 3 : 2, unlimited: unl, token: to, spender: sp, amount: amt, meta,
          t: (L) => unl ? L.a_approve_unl(meta.symbol, short(sp)) : L.a_approve(fmtTok(amt, meta), meta.symbol, short(sp)), flags: unl ? ['r_unlimited'] : [] }); break; }
      case 'setApprovalForAll': { const op = wAddr(args, 0), on = wInt(args, 1) !== 0n;
        if (!on) { push({ kind: 'revoke', risk: 0, token: to, spender: op, t: (L) => L.a_all_off(short(to), short(op)) }); break; }
        push({ kind: 'approval_all', risk: 3, token: to, spender: op, t: (L) => L.a_all(short(to), short(op)), flags: ['r_setall'] }); break; }
      case 'safeTransferFrom': case 'safeTransferFrom1155': { const r = wAddr(args, 1), id = wInt(args, 2);
        push({ kind: 'nft_transfer', risk: 1, token: to, recipient: r, tokenId: id, t: (L) => L.a_nft(id.toString(), short(to), short(r)) }); break; }
      case 'safeBatchTransferFrom1155': { const r = wAddr(args, 1);
        push({ kind: 'nft_transfer', risk: 2, token: to, recipient: r, tokenId: 'batch', t: (L) => L.a_nft('*', short(to), short(r)) }); break; }
      case 'permit2Approve': { const tok = wAddr(args, 0), sp = wAddr(args, 1), amt = wInt(args, 2); const m = tokenMeta(tok, hints); const unl = amt >= U160_MAX / 2n;
        push({ kind: 'approval', risk: unl ? 3 : 2, unlimited: unl, token: tok, spender: sp, amount: amt, meta: m,
          t: (L) => unl ? L.a_approve_unl(m.symbol, short(sp)) : L.a_approve(fmtTok(amt, m), m.symbol, short(sp)), flags: unl ? ['r_unlimited'] : [] }); break; }
      case 'multicall': case 'urExecute': {
        if (ROUTERS.has(to) || name === 'urExecute') { push({ kind: 'swap', risk: 1, t: (L) => L.a_swap(short(to)) }); if (value > 0n) out[out.length - 1].payValue = value; break; }
        const inner = depth < 2 ? decodeBytesArray(args, name === 'multicall' && sel === '5ae401dc' ? 1 : 0) : [];
        push({ kind: 'multicall', risk: 1, t: (L) => L.a_multicall(inner.length || '?') });
        for (const c of inner) decodeCall(to, c, 0n, out, hints, depth + 1);
        break; }
      case 'deposit': if (WETH.has(to)) { push({ kind: 'wrap', risk: 0, t: (L) => L.a_wrap(fmtUnits(value)) }); break; }
        push({ kind: 'stake', risk: 1, payValue: value, t: (L) => value > 0n ? L.a_call_value(fmtUnits(value), sym, short(to)) : L.a_fn('deposit', short(to)) }); break;
      case 'withdraw': if (WETH.has(to)) { const a = wInt(args, 0); push({ kind: 'unwrap', risk: 0, t: (L) => L.a_unwrap(fmtUnits(a)) }); break; }
        push({ kind: 'call', risk: 1, fn: 'withdraw', t: (L) => L.a_fn('withdraw', short(to)) }); break;
      case 'swap': push({ kind: 'swap', risk: 1, payValue: value, t: (L) => L.a_swap(short(to)) }); break;
      case 'mint': case 'claim': case 'stake': case 'unstake':
        push({ kind: name, risk: 1, payValue: value, fn: name, t: (L) => value > 0n ? L.a_call_value(fmtUnits(value), sym, short(to)) + ' (' + name + ')' : L.a_fn(name, short(to)) }); break;
      default:
        push({ kind: 'call', risk: 2, fn: '0x' + sel, payValue: value, flags: ['r_unknown_call'],
          t: (L) => value > 0n ? L.a_call_value(fmtUnits(value), sym, short(to)) : L.a_call(short(to), '0x' + sel) });
    }
  }

  function decodeBytesArray(args, offsetWord) {
    try {
      const base = Number(wInt(args, offsetWord)) * 2;
      const n = Number(BigInt('0x' + args.slice(base, base + 64)));
      if (n > 20) return [];
      const res = [];
      for (let i = 0; i < n; i++) {
        const off = Number(BigInt('0x' + args.slice(base + 64 + i * 64, base + 128 + i * 64))) * 2;
        const p = base + 64 + off;
        const len = Number(BigInt('0x' + args.slice(p, p + 64))) * 2;
        res.push(args.slice(p + 64, p + 64 + len));
      }
      return res;
    } catch (_) { return []; }
  }

  // ── decode a signature request ──────────────────────────────────────────
  function hexToUtf8(h) {
    try { const b = strip0x(h).match(/.{1,2}/g) || []; return decodeURIComponent(b.map((x) => '%' + x).join('')); } catch (_) { return null; }
  }
  function decodeSign(method, params) {
    const out = [];
    method = lc(method);
    if (method === 'eth_sign') { out.push({ kind: 'raw_hash', risk: 3, flags: ['r_ethsign'], t: (L) => L.a_rawhash() }); return out; }
    if (method === 'personal_sign') {
      let msg = params[0]; if (/^0x[0-9a-f]{40}$/i.test(msg) && params[1]) msg = params[1];
      const txt = /^0x[0-9a-f]*$/i.test(msg) ? (hexToUtf8(msg) ?? msg) : String(msg);
      if (/^0x[0-9a-f]{64}$/i.test(String(msg)) && (!txt || /[\x00-\x08]/.test(txt))) { out.push({ kind: 'raw_hash', risk: 3, flags: ['r_ethsign'], t: (L) => L.a_rawhash() }); return out; }
      const isLogin = /sign[\s-]?in|log[\s-]?in|nonce|wants you to sign in|authenticate|verify (your )?(wallet|address)|welcome/i.test(txt);
      out.push({ kind: isLogin ? 'login' : 'message', risk: 0, text: txt, t: (L) => isLogin ? L.a_login() + ' — ' + L.a_msg(clip(txt)) : L.a_msg(clip(txt)) });
      return out;
    }
    // typed data v3/v4
    let td = params.find((p) => typeof p === 'object' && p) || params.find((p) => typeof p === 'string' && p.trim().startsWith('{'));
    if (typeof td === 'string') { try { td = JSON.parse(td); } catch (_) { td = null; } }
    if (!td || !td.primaryType) { out.push({ kind: 'typed', risk: 2, flags: ['r_unknown_call'], t: (L) => L.a_typed('?', '?') }); return out; }
    const pt = td.primaryType, m = td.message || {}, dom = td.domain || {};
    const domName = dom.name || short(dom.verifyingContract);
    const vc = lc(dom.verifyingContract);
    if (pt === 'Permit' && m.spender) {
      const amt = toBig(m.value ?? m.amount); const meta = tokenMeta(vc, null); if (dom.name && meta.decimals == null) meta.symbol = dom.name;
      const unl = amt >= UNLIMITED || m.allowed === true;
      const far = toBig(m.deadline ?? m.expiry) > BigInt(Math.floor(Date.now() / 1000) + 86400 * 365);
      out.push({ kind: 'permit', risk: 3, unlimited: unl, token: vc, spender: lc(m.spender), amount: amt, meta,
        flags: ['r_permit'].concat(unl ? ['r_unlimited'] : []).concat(far ? ['r_expiry_far'] : []),
        t: (L) => L.a_permit(meta.symbol, short(m.spender), unl ? '∞' : fmtTok(amt, meta)) });
      return out;
    }
    if (/^Permit(Single|Batch)$/.test(pt) && m.spender) {
      const det = Array.isArray(m.details) ? m.details : [m.details || {}];
      const unl = det.some((d) => toBig(d.amount) >= U160_MAX / 2n);
      out.push({ kind: 'permit', risk: 3, unlimited: unl, spender: lc(m.spender), flags: ['r_permit'].concat(unl ? ['r_unlimited'] : []),
        t: (L) => L.a_permit2(short(m.spender), det.length) });
      return out;
    }
    if (/PermitTransferFrom|PermitBatchTransferFrom|PermitWitnessTransferFrom/.test(pt)) {
      out.push({ kind: 'permit', risk: 3, spender: lc(m.spender), flags: ['r_permit'], t: (L) => L.a_permit2_tf(short(m.spender)) });
      return out;
    }
    if ((pt === 'OrderComponents' || pt === 'Order') && Array.isArray(m.offer)) {
      const offerer = lc(m.offerer);
      const nItems = m.offer.length;
      let back = 0n; let backSym = 'ETH';
      for (const c of (m.consideration || [])) {
        if (lc(c.recipient) === offerer && (Number(c.itemType) === 0 || Number(c.itemType) === 1)) { back += toBig(c.startAmount ?? c.endAmount); if (Number(c.itemType) === 1) backSym = tokenMeta(c.token).symbol; }
      }
      const free = back < 1000000000000000n; // < 0.001
      out.push({ kind: 'listing', risk: free ? 3 : 1, free, flags: free ? ['r_seaport_free'] : [],
        t: (L) => free ? L.a_seaport_free(nItems) : L.a_seaport(nItems, fmtUnits(back) + ' ' + backSym) });
      return out;
    }
    out.push({ kind: 'typed', risk: 1, t: (L) => L.a_typed(pt, domName) });
    return out;
  }
  const clip = (s) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > 140 ? s.slice(0, 140) + '…' : s; };

  // ── intent parsing (English + Persian) ──────────────────────────────────
  const FA_DIGITS = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9', '٫': '.', '٬': ',' };
  const INTENT_RULES = [
    ['revoke', /revoke|remove (approval|permission)|لغو (اجازه|دسترسی)|ریووک/],
    ['login', /sign[\s-]?in|log[\s-]?in|connect( my)? wallet|verify|authenticate|ورود|لاگین|وصل (کردن|شدن)|اتصال کیف/],
    ['list', /\blist\b|sell (my )?nft|put .* for sale|لیست کردن|فروش (nft|ان‌اف‌تی)|بفروشم/],
    ['bridge', /bridge|بریج|انتقال (به|بین) (شبکه|زنجیره)/],
    ['swap', /swap|exchange|trade|convert|سواپ|تبدیل|معاوضه|عوض کنم/],
    ['mint', /\bmint|free nft|مینت|ضرب/],
    ['claim', /claim|airdrop|reward|کلیم|ایردراپ|ایر‌دراپ|جایزه|پاداش|دریافت توکن/],
    ['stake', /stake|staking|deposit|lend|استیک|سپرده|قفل کردن/],
    ['wrap', /\bwrap|weth/],
    ['approve', /\bapprov|allowance|اجازه بدم|تأیید دسترسی/],
    ['deploy', /deploy|انتشار قرارداد|دیپلوی/],
    ['buy', /\bbuy|purchase|خرید|بخرم/],
    ['send', /send|transfer|pay|tip|بفرست|ارسال|انتقال|واریز|پرداخت/],
  ];
  function parseIntent(text) {
    let s = String(text || ''); for (const [k, v] of Object.entries(FA_DIGITS)) s = s.split(k).join(v);
    const l = lc(s);
    if (!l.trim()) return null;
    let kind = 'other';
    for (const [k, re] of INTENT_RULES) if (re.test(l)) { kind = k; break; }
    const amtM = l.match(/(\d+(?:\.\d+)?)\s*(eth|weth|usdc|usdt|dai|wbtc|matic|pol|bnb|op|arb|اتریوم|تتر)?/);
    const addrM = s.match(/0x[0-9a-fA-F]{40}/);
    const free = /free|for nothing|رایگان|مجانی/.test(l);
    let sym = amtM && amtM[2] ? amtM[2].toUpperCase() : null;
    if (sym === 'اتریوم') sym = 'ETH'; if (sym === 'تتر') sym = 'USDT';
    const amount = amtM && !(addrM && addrM[0].toLowerCase().includes(amtM[1])) && amtM[2] ? Number(amtM[1]) : null;
    return { kind, amount, symbol: sym, to: addrM ? lc(addrM[0]) : null, free, text: s.trim() };
  }

  // Which decoded action kinds each intent legitimately needs.
  // value: 'ok' expected · 'side' acceptable side-step · otherwise unexpected
  const COMPAT = {
    send:    { native: 'ok', token_transfer: 'ok', nft_transfer: 'ok' },
    mint:    { mint: 'ok', call: 'side', native: 'side', multicall: 'side' },
    claim:   { claim: 'ok', call: 'side', multicall: 'side', message: 'side', typed: 'side' },
    swap:    { swap: 'ok', approval: 'side', permit: 'side', wrap: 'ok', unwrap: 'ok', multicall: 'side', call: 'side', revoke: 'side' },
    bridge:  { call: 'ok', swap: 'side', approval: 'side', native: 'side', multicall: 'side', permit: 'side' },
    stake:   { stake: 'ok', call: 'ok', approval: 'side', permit: 'side', native: 'side' },
    login:   { login: 'ok', message: 'side' },
    list:    { listing: 'ok', approval_all: 'side', typed: 'side' },
    buy:     { call: 'ok', native: 'side', multicall: 'side', swap: 'side', approval: 'side', typed: 'side' },
    approve: { approval: 'ok', approval_all: 'ok', permit: 'ok' },
    revoke:  { revoke: 'ok' },
    deploy:  { deploy: 'ok' },
    wrap:    { wrap: 'ok', unwrap: 'ok' },
    other:   {},
  };
  const WHAT = {
    en: { approval: 'gives a spending permission on your tokens', approval_all: 'hands over control of all your NFTs in a collection', permit: 'signs a token spending permit',
          native: 'sends coins straight to an address', token_transfer: 'transfers your tokens', transfer_from: 'moves tokens out of a wallet', nft_transfer: 'sends away an NFT',
          listing: 'creates a marketplace sell order', raw_hash: 'asks for a blind raw signature', call: 'calls an unknown contract function', swap: 'performs a swap',
          message: 'signs a message', typed: 'signs structured data', login: 'is only a sign-in', multicall: 'bundles several calls', mint: 'mints', claim: 'claims', stake: 'stakes funds',
          wrap: 'wraps ETH', unwrap: 'unwraps WETH', revoke: 'revokes a permission', deploy: 'deploys a contract' },
    fa: { approval: 'اجازه‌ی خرج توکن‌هات رو می‌ده', approval_all: 'کنترل همه‌ی NFTهات در یه کلکسیون رو واگذار می‌کنه', permit: 'یه مجوز خرج توکن رو امضا می‌کنه',
          native: 'مستقیم به یه آدرس ارز می‌فرسته', token_transfer: 'توکن‌هات رو منتقل می‌کنه', transfer_from: 'توکن از یه کیف‌پول بیرون می‌کشه', nft_transfer: 'یه NFT رو می‌فرسته',
          listing: 'یه سفارش فروش در مارکت‌پلیس می‌سازه', raw_hash: 'امضای کور خام می‌خواد', call: 'یه تابع ناشناخته رو اجرا می‌کنه', swap: 'سواپ انجام می‌ده',
          message: 'یه پیام امضا می‌کنه', typed: 'داده‌ی ساختاریافته امضا می‌کنه', login: 'فقط ورود به سایته', multicall: 'چند فراخوانی رو یکجا انجام می‌ده', mint: 'مینت می‌کنه', claim: 'کلیم می‌کنه',
          stake: 'سپرده‌گذاری می‌کنه', wrap: 'ETH رو به WETH تبدیل می‌کنه', unwrap: 'WETH رو برمی‌گردونه', revoke: 'یه اجازه رو لغو می‌کنه', deploy: 'قرارداد منتشر می‌کنه' },
  };

  // ── scoring ─────────────────────────────────────────────────────────────
  function score(intent, actions, lang) {
    const L = T[lang] || T.en, W = WHAT[lang] || WHAT.en;
    const reasons = [];
    const seen = new Set();
    const addFlag = (f) => { if (!seen.has(f)) { seen.add(f); reasons.push({ level: 'bad', text: L[f] }); } };
    const maxRisk = Math.max(0, ...actions.map((a) => a.risk || 0));
    actions.forEach((a) => (a.flags || []).forEach(addFlag));

    if (!intent) {
      const s = maxRisk >= 3 ? 15 : maxRisk === 2 ? 45 : 70;
      return { score: null, riskScore: s, reasons, intentKnown: false };
    }
    const iname = L.intents[intent.kind] || intent.text;
    const compat = COMPAT[intent.kind] || {};
    let s = 100;
    let anyOk = false;
    for (const a of actions) {
      const c = compat[a.kind];
      if (c === 'ok') { anyOk = true; continue; }
      if (c === 'side') { s -= a.risk >= 3 ? 25 : 5; continue; }
      if (intent.kind === 'other') { s -= a.risk >= 3 ? 50 : a.risk === 2 ? 25 : 10; continue; }
      const pen = a.risk >= 3 ? 75 : a.risk === 2 ? 50 : 35;
      s -= pen;
      reasons.push({ level: 'bad', text: L.r_not_expected(W[a.kind] || a.kind, intent.text.length < 60 ? intent.text : iname) });
    }
    if (anyOk) reasons.unshift({ level: 'good', text: L.r_expected(iname) });
    if (!anyOk && intent.kind !== 'other' && !actions.some((a) => compat[a.kind])) s = Math.min(s, 25);

    // risky side-steps get extra penalties
    if (actions.some((a) => a.unlimited)) s -= 15;
    if (actions.some((a) => a.kind === 'raw_hash')) s = Math.min(s, 5);
    if (actions.some((a) => a.kind === 'listing' && a.free)) s = Math.min(s, 5);
    if (intent.kind === 'login' && actions.some((a) => !['login', 'message'].includes(a.kind))) { s = Math.min(s, 5); reasons.push({ level: 'bad', text: L.r_login_value }); }

    // free but charges value
    const paid = actions.reduce((acc, a) => acc + (a.kind === 'native' ? a.value : (a.payValue || 0n)), 0n);
    if (intent.free && paid > 0n) { s -= 30; reasons.push({ level: 'bad', text: L.r_value_on_free(fmtUnits(paid), 'ETH') }); }

    // amount / recipient checks for sends
    const mover = actions.find((a) => ['native', 'token_transfer'].includes(a.kind));
    if (mover && intent.amount != null) {
      const got = mover.kind === 'native' ? Number(fmtUnits(mover.value, 18, 8).replace(/,/g, '')) : (mover.meta.decimals != null ? Number(fmtUnits(mover.amount, mover.meta.decimals, 8).replace(/,/g, '')) : null);
      if (got != null) {
        const symGot = mover.kind === 'native' ? 'ETH' : mover.meta.symbol;
        const symOk = !intent.symbol || intent.symbol === symGot || (intent.symbol === 'ETH' && mover.kind === 'native');
        if (Math.abs(got - intent.amount) > Math.max(1e-9, intent.amount * 0.01) || !symOk) {
          s -= 45; reasons.push({ level: 'bad', text: L.r_amount_mismatch(intent.amount + (intent.symbol ? ' ' + intent.symbol : ''), got + ' ' + symGot) });
        } else reasons.push({ level: 'good', text: L.r_amount_ok });
      }
    }
    if (mover && intent.to) {
      const r = lc(mover.kind === 'native' ? mover.to : mover.recipient);
      if (r !== intent.to) { s = Math.min(s - 60, 15); reasons.push({ level: 'bad', text: L.r_to_mismatch(short(intent.to), short(r)) }); }
      else reasons.push({ level: 'good', text: L.r_to_ok });
    }
    if (actions.some((a) => a.meta && a.meta.decimals == null && a.amount != null && !a.unlimited)) reasons.push({ level: 'info', text: L.r_decimals });
    s = Math.max(0, Math.min(100, Math.round(s)));
    return { score: s, reasons, intentKnown: true };
  }

  // ── public API ──────────────────────────────────────────────────────────
  /**
   * analyze({ intent: 'free mint', request: { method, params } | tx, lang: 'en'|'fa', hints })
   * request may be: { method:'eth_sendTransaction', params:[tx] } | { method:'eth_signTypedData_v4', params:[addr, json] }
   *                 | { method:'personal_sign', params:[msg, addr] } | a bare tx object {to,value,data} | a typed-data object.
   */
  function analyze(opts) {
    const lang = opts.lang === 'fa' ? 'fa' : 'en';
    const L = T[lang];
    const req = normalizeRequest(opts.request);
    const actions = req.kind === 'tx' ? decodeTx(req.tx, opts.hints) : decodeSign(req.method, req.params);
    const intent = parseIntent(opts.intent);
    const sc = score(intent, actions, lang);
    const value = sc.intentKnown ? sc.score : sc.riskScore;
    const verdict = value >= 75 ? 'match' : value >= 40 ? 'check' : 'mismatch';
    return {
      version: '0.1',
      lang,
      intent,
      requestType: req.kind === 'tx' ? 'transaction' : 'signature',
      method: req.method,
      actions: actions.map((a) => ({ kind: a.kind, risk: a.risk, text: a.t(L), unlimited: !!a.unlimited,
        token: a.token || null, spender: a.spender || null, recipient: a.recipient || a.to || null })),
      score: sc.intentKnown ? sc.score : null,
      safety: value,
      verdict,
      verdictText: L['v_' + verdict],
      reasons: sc.reasons,
      note: sc.intentKnown ? null : L.unknownIntent,
    };
  }

  function normalizeRequest(r) {
    if (typeof r === 'string') { const s = r.trim(); try { r = JSON.parse(s); } catch (_) {
      if (/^0x[0-9a-f]{40}$/i.test(s)) return { kind: 'tx', method: 'eth_sendTransaction', tx: { to: s } };
      if (/^0x[0-9a-f]{8,}$/i.test(s)) return { kind: 'tx', method: 'eth_sendTransaction', tx: { to: '0x0000000000000000000000000000000000000001', data: s } };
      return { kind: 'sign', method: 'personal_sign', params: [s] }; } }
    if (!r || typeof r !== 'object') throw new Error('Empty request');
    if (Array.isArray(r)) r = { method: 'eth_sendTransaction', params: r };
    if (r.method) {
      const m = lc(r.method); const p = Array.isArray(r.params) ? r.params : [r.params];
      if (m === 'eth_sendtransaction' || m === 'eth_signtransaction') return { kind: 'tx', method: m, tx: p[0] || {} };
      if (m.startsWith('eth_signtypeddata')) return { kind: 'sign', method: m, params: p };
      return { kind: 'sign', method: m, params: p };
    }
    if (r.primaryType && r.message) return { kind: 'sign', method: 'eth_signtypeddata_v4', params: [null, r] };
    if (r.to !== undefined || r.data || r.input || r.value) return { kind: 'tx', method: 'eth_sendTransaction', tx: r };
    throw new Error('Unrecognised request');
  }

  const API = { analyze, parseIntent, decodeTx, normalizeRequest, version: '0.1' };
  if (typeof module === 'object' && module.exports) module.exports = API;
  root.VantorisIntentMatch = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
