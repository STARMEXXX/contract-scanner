import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSolidity } from '../site/analyzer.js';
import { CODE_EXAMPLES } from '../site/examples.js';
import { mapGoPlus } from '../site/goplus.js';

const ex = (id) => CODE_EXAMPLES.find((e) => e.id === id).code;
const byId = (r) => Object.fromEntries(r.checks.map((c) => [c.id, c.status]));

test('clean token passes', () => {
  const r = analyzeSolidity(ex('clean'));
  assert.equal(r.name, 'CleanToken');
  assert.equal(r.verdict, 'safe');
  assert.ok(r.checks.every((c) => c.status === 'pass'), JSON.stringify(r.checks));
});

test('taxed meme coin gets warnings, not failures', () => {
  const r = analyzeSolidity(ex('taxed'));
  const s = byId(r);
  assert.equal(s.honeypot, 'pass');
  assert.equal(s.mint, 'pass');
  assert.equal(s.fees, 'pass');
  assert.equal(s.trading, 'warn');
  assert.equal(s.limits, 'warn');
  assert.equal(r.verdict, 'caution');
});

test('honeypot is flagged on every trick', () => {
  const r = analyzeSolidity(ex('honeypot'));
  const s = byId(r);
  for (const id of ['honeypot', 'mint', 'balances', 'fees', 'ownership', 'selfdestruct', 'txorigin']) assert.equal(s[id], 'fail', id);
  assert.equal(s.blacklist, 'warn');
  assert.equal(r.verdict, 'danger');
  assert.ok(r.score <= 12);
  const hp = r.checks.find((c) => c.id === 'honeypot');
  assert.ok(hp.lines.length > 0);
});

test('comments and strings do not trigger checks', () => {
  const r = analyzeSolidity(`pragma solidity ^0.8.0;
// selfdestruct(owner) would be bad
contract A { string s = "selfdestruct( tx.origin =="; }`);
  assert.equal(byId(r).selfdestruct, 'pass');
  assert.equal(byId(r).txorigin, undefined);
});

test('uncapped fee setter fails, capped passes', () => {
  const base = (guard) => `pragma solidity ^0.8.0; contract T { uint256 public fee = 3;
    function setFee(uint256 f) external onlyOwner { ${guard} fee = f; } }`;
  assert.equal(byId(analyzeSolidity(base(''))).fees, 'fail');
  assert.equal(byId(analyzeSolidity(base('require(f <= 5);'))).fees, 'pass');
});

test('GoPlus mapping', () => {
  const r = mapGoPlus({
    token_name: 'Test', token_symbol: 'TST', is_open_source: '1', is_honeypot: '0', buy_tax: '0.02', sell_tax: '0.35',
    is_mintable: '1', owner_address: '0x0000000000000000000000000000000000000000', is_blacklisted: '0', holder_count: '1200',
  });
  const s = byId(r);
  assert.equal(s.source, 'pass');
  assert.equal(s.is_honeypot, 'pass');
  assert.equal(s.tax, 'fail');
  assert.equal(s.mint, 'warn');
  assert.equal(s.owner, 'pass');
  assert.equal(r.name, 'Test');
});
