// Static checks for Solidity source code. Runs entirely in the browser.
// These are pattern-based heuristics: they explain common token tricks, but
// they are not a full audit.

const OWNER_GUARDS = /\b(onlyOwner|onlyRole|onlyAdmin|onlyOperator|onlyDev|auth|authorized)\b/;
const OWNER_REQUIRE = /require\s*\(\s*(msg\.sender|_msgSender\(\))\s*==\s*(owner|_owner|owner\(\)|admin|dev)/;
const TRANSFER_FNS = /^(_?transfer|transferFrom|_update|_beforeTokenTransfer|_afterTokenTransfer|_tokenTransfer)$/;

/** Blank out comments and string contents, keeping every character position and line break. */
function scrub(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const two = src.slice(i, i + 2);
    if (two === '//') {
      while (i < src.length && src[i] !== '\n') { out += ' '; i++; }
    } else if (two === '/*') {
      while (i < src.length && src.slice(i, i + 2) !== '*/') { out += src[i] === '\n' ? '\n' : ' '; i++; }
      out += '  '; i += 2;
    } else if (src[i] === '"' || src[i] === "'") {
      const q = src[i];
      out += q; i++;
      while (i < src.length && src[i] !== q && src[i] !== '\n') { out += src[i] === '\\' ? '  ' : ' '; i += src[i] === '\\' ? 2 : 1; }
      if (i < src.length) { out += src[i]; i++; }
    } else { out += src[i]; i++; }
  }
  return out;
}

function lineOf(text, index) {
  let n = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text[i] === '\n') n++;
  return n;
}

function findBlockEnd(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') { depth--; if (depth === 0) return i; }
  }
  return text.length - 1;
}

function parseFunctions(code) {
  const fns = [];
  const re = /\b(function\s+(\w+)|constructor|modifier\s+(\w+)|receive|fallback)\s*\(([^)]*)\)([^{;]*)\{/g;
  for (const m of code.matchAll(re)) {
    const open = m.index + m[0].length - 1;
    const end = findBlockEnd(code, open);
    const kind = m[2] ? 'function' : m[1].startsWith('modifier') ? 'modifier' : m[1];
    const name = m[2] || m[3] || m[1];
    const head = m[5];
    const body = code.slice(open + 1, end);
    fns.push({
      kind, name, head, body,
      start: m.index, bodyStart: open + 1,
      external: kind === 'function' && /\b(public|external)\b/.test(head),
      ownerOnly: OWNER_GUARDS.test(head) || OWNER_REQUIRE.test(body),
    });
  }
  return fns;
}

const check = (id, status, title, detail, lines = []) => ({ id, status, title, detail, lines: [...new Set(lines)].sort((a, b) => a - b) });

export function analyzeSolidity(source) {
  const code = scrub(source);
  const L = (i) => lineOf(code, i);
  const fns = parseFunctions(code);
  const ownerFns = fns.filter((f) => f.kind === 'function' && f.external && f.ownerOnly);
  const transferFns = fns.filter((f) => TRANSFER_FNS.test(f.name));
  const contracts = [...code.matchAll(/\b(contract|library|interface)\s+(\w+)/g)].filter((m) => m[1] === 'contract');
  const name = contracts.length ? contracts[contracts.length - 1][2] : 'Contract';
  const checks = [];
  const fnLine = (f) => L(f.start);
  const hasOwner = /\bOwnable\b|\baddress\s+(public|private|internal)?\s*_?owner\b/.test(code) || ownerFns.length > 0;

  // 1. Selling can be blocked (honeypot)
  const sellBlock = [];
  for (const f of transferFns) {
    const b = f.body;
    for (const m of b.matchAll(/to\s*==\s*\w*[Pp]air\w*[\s\S]{0,160}?require\s*\(\s*!?\s*\w+\s*\[\s*(from|sender|_from)\s*\]/g)) sellBlock.push(L(f.bodyStart + m.index));
    for (const m of b.matchAll(/require\s*\(\s*(from|sender)\s*==\s*(owner|_owner|owner\(\))/g)) sellBlock.push(L(f.bodyStart + m.index));
  }
  checks.push(sellBlock.length
    ? check('honeypot', 'fail', 'Selling can be blocked', 'When tokens are sent to the trading pair, only approved wallets get through. Everyone else can buy but not sell.', sellBlock)
    : check('honeypot', 'pass', 'No sell blocking found', 'Nothing in the transfer code stops holders from selling.'));

  // 2. Owner can mint
  const mintFns = fns.filter((f) => f.kind === 'function' && f.external && /\b_mint\s*\(|totalSupply\s*\+=|_totalSupply\s*\+=/.test(f.body));
  const ownerMint = mintFns.filter((f) => f.ownerOnly);
  const anyoneMint = mintFns.filter((f) => !f.ownerOnly);
  checks.push(anyoneMint.length
    ? check('mint', 'fail', 'Anyone can create tokens', 'A public function adds new tokens without any permission check.', anyoneMint.map(fnLine))
    : ownerMint.length
      ? check('mint', 'fail', 'Owner can create new tokens', 'The owner can mint more tokens at any time, which dilutes every holder.', ownerMint.map(fnLine))
      : check('mint', 'pass', 'Supply is fixed', 'New tokens are only created when the contract is deployed.'));

  // 3. Owner can change balances
  const balanceEdits = ownerFns.filter((f) => /_?balances?\s*\[[^\]]+\]\s*=(?!=)/.test(f.body));
  checks.push(balanceEdits.length
    ? check('balances', 'fail', 'Owner can rewrite balances', 'An owner-only function sets wallet balances directly, so the owner can wipe or inflate any holder.', balanceEdits.map(fnLine))
    : check('balances', 'pass', 'Balances can’t be edited', 'No owner function writes balances directly.'));

  // 4. Fees
  const feeVars = [...code.matchAll(/\buint\d*\s+(?:public|private|internal)?\s*(\w*(?:[Ff]ee|[Tt]ax)\w*)\s*(?:=\s*(\d+))?\s*;/g)];
  const feeNames = feeVars.map((m) => m[1]);
  const feeSetters = ownerFns.filter((f) => feeNames.some((n) => new RegExp(`\\b${n}\\s*=(?!=)`).test(f.body)));
  const uncapped = feeSetters.filter((f) => !/require\s*\([^;]*(<=|<)\s*\d+/.test(f.body));
  const highDefault = feeVars.filter((m) => m[2] && Number(m[2]) > 10);
  if (uncapped.length) {
    checks.push(check('fees', 'fail', 'Owner can set any fee', 'Fees can be raised with no upper limit, up to 100% of every sale.', uncapped.map(fnLine)));
  } else if (feeSetters.length) {
    const cap = (feeSetters[0].body.match(/(<=|<)\s*(\d+)/) || [])[2];
    checks.push(check('fees', highDefault.length ? 'warn' : 'pass', cap ? `Fees are capped at ${cap}%` : 'Fees are capped', 'The owner can change fees, but a limit in the code stops them going higher.', feeSetters.map(fnLine)));
  } else if (feeVars.length) {
    checks.push(check('fees', highDefault.length ? 'warn' : 'pass', 'Fees are fixed', 'There is a transfer fee, and the code has no way to change it.', feeVars.map((m) => L(m.index))));
  } else {
    checks.push(check('fees', 'pass', 'No transfer fees', 'Transfers are not taxed.'));
  }

  // 5. Blacklist
  const blMaps = [...code.matchAll(/mapping\s*\(\s*address\s*=>\s*bool\s*\)\s*(?:public|private|internal)?\s*(\w*(?:[Bb]lack|[Bb]ot|[Bb]lock|[Bb]an|[Ss]niper|[Dd]eny|[Ff]rozen|[Ff]reeze)\w*)/g)];
  const blUsed = blMaps.filter((m) => transferFns.some((f) => new RegExp(`\\b${m[1]}\\s*\\[`).test(f.body)));
  checks.push(blUsed.length
    ? check('blacklist', 'warn', 'Owner can block wallets', `Wallets on the “${blUsed[0][1]}” list can’t send or receive tokens, and the owner decides who goes on it.`, blUsed.map((m) => L(m.index)))
    : check('blacklist', 'pass', 'No blacklist', 'The owner can’t freeze individual wallets.'));

  // 6. Hidden or reclaimable ownership
  const renounce = fns.find((f) => f.name === 'renounceOwnership');
  const reclaim = renounce && /\b_?\w*(previous|old|prev|backup)\w*\s*=\s*_?owner/i.test(renounce.body);
  const originAuth = /tx\.origin\s*==|==\s*tx\.origin/.test(code);
  const originLines = [...code.matchAll(/tx\.origin/g)].map((m) => L(m.index));
  if (reclaim) {
    checks.push(check('ownership', 'fail', 'Renounce is fake', 'Giving up ownership quietly saves the old owner, who can still use owner functions.', [fnLine(renounce), ...originLines]));
  } else if (hasOwner) {
    checks.push(check('ownership', 'info', 'Has an owner', 'Some functions are reserved for the owner. Check whether ownership has been renounced on-chain.', ownerFns.slice(0, 3).map(fnLine)));
  } else {
    checks.push(check('ownership', 'pass', 'No owner', 'Nobody has special powers over this contract.'));
  }

  // 7. Trading switch
  const tradingVar = (code.match(/\bbool\s+(?:public|private|internal)?\s*(\w*(?:[Tt]rading|[Ll]aunch|[Oo]pen)\w*)/) || [])[1];
  const tradingGate = tradingVar && transferFns.find((f) => new RegExp(`require\\s*\\(\\s*${tradingVar}`).test(f.body));
  if (tradingGate) {
    const idx = code.indexOf(tradingVar);
    checks.push(check('trading', 'warn', 'Trading has an on/off switch', 'Transfers are blocked until the owner turns trading on.', [L(idx)]));
  }

  // 8. Pause
  if (/\bPausable\b|\bwhenNotPaused\b|\b_pause\s*\(/.test(code)) {
    const m = code.match(/\bPausable\b|\bwhenNotPaused\b/);
    checks.push(check('pause', 'warn', 'Transfers can be paused', 'The owner can stop all transfers at any moment.', m ? [L(m.index)] : []));
  }

  // 9. Wallet and transaction limits
  const limitSetters = ownerFns.filter((f) => /\b_?max\w*(Wallet|Tx|Transaction|Amount)\w*\s*=(?!=)/i.test(f.body));
  if (limitSetters.length) {
    const floor = limitSetters.some((f) => /require\s*\([^;]*>=?\s*/.test(f.body));
    checks.push(check('limits', floor ? 'info' : 'warn', 'Owner can change wallet limits', floor ? 'Limits can change, but not below a floor set in the code.' : 'The owner can shrink the max wallet or transaction size, even to zero, which would freeze trading.', limitSetters.map(fnLine)));
  }

  // 10. Self-destruct
  const sd = [...code.matchAll(/\bselfdestruct\s*\(/g)].map((m) => L(m.index));
  checks.push(sd.length
    ? check('selfdestruct', 'fail', 'Contract can self-destruct', 'The owner can call selfdestruct and send the contract’s ETH to themselves.', sd)
    : check('selfdestruct', 'pass', 'No self-destruct', 'The contract can’t delete itself.'));

  // 11. tx.origin used for permissions
  if (originAuth) {
    checks.push(check('txorigin', 'fail', 'Uses tx.origin for access', 'Permissions based on tx.origin can be abused through a malicious contract, and often hide a second owner.', originLines));
  }

  // 12. Upgradeable / delegatecall
  const proxy = code.match(/\b(Upgradeable|UUPSUpgradeable|upgradeTo\w*|_implementation)\b/);
  const delegate = [...code.matchAll(/\.delegatecall\s*\(/g)].map((m) => L(m.index));
  if (proxy) checks.push(check('proxy', 'warn', 'Code can be upgraded', 'The contract logic can be replaced later, so today’s checks may not hold tomorrow.', [L(proxy.index)]));
  else if (delegate.length) checks.push(check('proxy', 'fail', 'Runs outside code', 'delegatecall lets another contract run code with this contract’s storage and funds.', delegate));
  else checks.push(check('proxy', 'pass', 'Not upgradeable', 'The code you see is the code that runs, permanently.'));

  // 13. Owner withdraws ETH
  const withdraw = ownerFns.filter((f) => /address\s*\(\s*this\s*\)\s*\.balance/.test(f.body));
  if (withdraw.length) checks.push(check('withdraw', 'info', 'Owner can withdraw ETH', 'ETH held by the contract can be pulled out by the owner. This is common for fee wallets.', withdraw.map(fnLine)));

  // 14. Unchecked low-level calls
  const lowCalls = [...code.matchAll(/\.call\s*(\{[^}]*\})?\s*\(/g)].filter((m) => !/\(\s*bool\s+\w+\s*,?[^)]*\)\s*=\s*[^;]*$/.test(code.slice(Math.max(0, m.index - 80), m.index)));
  if (lowCalls.length) checks.push(check('lowcall', 'warn', 'Unchecked external call', 'A low-level call ignores whether it failed.', lowCalls.map((m) => L(m.index))));

  // 15. Compiler version
  const pragma = code.match(/pragma\s+solidity\s+[\^>=<~\s]*(\d+)\.(\d+)/);
  if (pragma) {
    const minor = Number(pragma[2]);
    const safeMath = /\bSafeMath\b/.test(code);
    checks.push(minor >= 8 || safeMath
      ? check('compiler', 'pass', `Solidity 0.${minor}`, minor >= 8 ? 'Version 0.8 and later stop number overflows automatically.' : 'An older compiler, but SafeMath guards against overflows.', [L(pragma.index)])
      : check('compiler', 'warn', `Old compiler (0.${minor})`, 'Versions before 0.8 don’t check for number overflows, and this code doesn’t use SafeMath.', [L(pragma.index)]));
  }

  const { score, verdict } = scoreChecks(checks);
  return { name, checks, score, verdict };
}

const CRITICAL = new Set(['honeypot', 'balances', 'is_honeypot', 'cannot_sell']);

export function scoreChecks(checks) {
  let score = 100;
  let capped = 100;
  for (const c of checks) {
    if (c.status === 'fail') score -= 22;
    if (c.status === 'warn') score -= 8;
    if (c.status === 'fail' && CRITICAL.has(c.id)) capped = 12;
  }
  score = Math.max(0, Math.min(score, capped));
  const verdict = score >= 85 ? 'safe' : score >= 50 ? 'caution' : 'danger';
  return { score, verdict };
}
