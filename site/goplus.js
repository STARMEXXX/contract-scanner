// On-chain checks for a deployed token, using the free GoPlus Security API.
import { scoreChecks } from './analyzer.js';

export const CHAINS = [
  { id: '1', name: 'Ethereum', short: 'ETH', explorer: 'https://etherscan.io/token/' },
  { id: '56', name: 'BNB Chain', short: 'BSC', explorer: 'https://bscscan.com/token/' },
  { id: '8453', name: 'Base', short: 'BASE', explorer: 'https://basescan.org/token/' },
  { id: '42161', name: 'Arbitrum', short: 'ARB', explorer: 'https://arbiscan.io/token/' },
  { id: '137', name: 'Polygon', short: 'POL', explorer: 'https://polygonscan.com/token/' },
  { id: '10', name: 'Optimism', short: 'OP', explorer: 'https://optimistic.etherscan.io/token/' },
  { id: '43114', name: 'Avalanche', short: 'AVAX', explorer: 'https://snowtrace.io/token/' },
];

export const isAddress = (s) => /^0x[0-9a-fA-F]{40}$/.test(String(s).trim());

export async function fetchToken(chain, address) {
  const url = `https://api.gopluslabs.io/api/v1/token_security/${chain}?contract_addresses=${address.trim().toLowerCase()}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`The security API answered with an error (${res.status}). Try again in a moment.`);
  const data = await res.json();
  const r = data?.result && Object.values(data.result)[0];
  if (data.code !== 1 || !r || !Object.keys(r).length) {
    throw new Error('No token found at this address on this chain. Check the address or pick another chain.');
  }
  return r;
}

const yes = (v) => v === '1' || v === 1;
const no = (v) => v === '0' || v === 0;
const pct = (v) => (v === '' || v == null ? null : Math.round(Number(v) * 1000) / 10);
const ZERO = /^0x0{40}$|^0x0{36}dead$/i;
const fmt = (n) => Number(n).toLocaleString('en-US');

export function mapGoPlus(r) {
  const checks = [];
  const c = (id, status, title, detail) => checks.push({ id, status, title, detail, lines: [] });
  const renounced = !r.owner_address || ZERO.test(r.owner_address);

  if (yes(r.is_open_source)) c('source', 'pass', 'Source code is verified', 'Anyone can read the code on the block explorer.');
  else if (no(r.is_open_source)) c('source', 'fail', 'Source code is hidden', 'The code isn’t verified, so nobody can see what it really does.');

  if (yes(r.is_honeypot)) c('is_honeypot', 'fail', 'Honeypot: you can’t sell', 'A test sale failed. Buyers get stuck with tokens they can’t sell.');
  else if (no(r.is_honeypot)) c('is_honeypot', 'pass', 'Selling works', 'A simulated buy and sell both went through.');
  if (yes(r.cannot_sell_all)) c('cannot_sell', 'fail', 'Can’t sell everything', 'Holders are stopped from selling their full balance.');
  if (yes(r.cannot_buy)) c('cannot_buy', 'warn', 'Buying is restricted', 'Not everyone is allowed to buy right now.');

  const buy = pct(r.buy_tax);
  const sell = pct(r.sell_tax);
  if (buy != null || sell != null) {
    const top = Math.max(buy || 0, sell || 0);
    c('tax', top > 10 ? 'fail' : top > 5 ? 'warn' : 'pass', `Buy ${buy ?? '?'}% · Sell ${sell ?? '?'}%`,
      top > 10 ? 'Taxes this high eat a big part of every trade.' : top > 0 ? 'A small fee is taken on trades.' : 'No fee is taken when you buy or sell.');
  }

  if (yes(r.is_mintable)) {
    c('mint', renounced ? 'warn' : 'fail', 'New tokens can be minted', renounced ? 'There is a mint function, though the owner has given up control.' : 'The owner can create more tokens and dilute holders.');
  } else if (no(r.is_mintable)) c('mint', 'pass', 'Supply is fixed', 'No new tokens can be created.');

  if (yes(r.hidden_owner)) c('owner', 'fail', 'Hidden owner', 'Someone keeps owner powers even though the contract doesn’t show it.');
  else if (yes(r.can_take_back_ownership)) c('owner', 'fail', 'Ownership can be taken back', 'The renounce can be reversed, so the owner may return.');
  else if (renounced) c('owner', 'pass', 'Ownership renounced', 'No wallet has owner powers anymore.');
  else c('owner', 'info', 'Has an active owner', `Owner powers belong to ${r.owner_address.slice(0, 6)}…${r.owner_address.slice(-4)}.`);

  if (yes(r.owner_change_balance)) c('owner_change_balance', renounced ? 'warn' : 'fail', 'Owner can change balances', 'The owner can edit how many tokens a wallet holds.');

  if (yes(r.is_blacklisted)) c('blacklist', 'warn', 'Has a blacklist', 'Wallets can be blocked from trading.');
  else if (no(r.is_blacklisted)) c('blacklist', 'pass', 'No blacklist', 'No wallet can be frozen.');

  if (yes(r.transfer_pausable)) c('pause', 'warn', 'Trading can be paused', 'Transfers can be stopped for everyone.');
  else if (no(r.transfer_pausable)) c('pause', 'pass', 'Can’t be paused', 'Nobody can stop transfers.');

  if (yes(r.personal_slippage_modifiable)) c('tax_change', 'fail', 'Per-wallet taxes', 'Specific wallets can be given a different tax, up to 100%.');
  else if (yes(r.slippage_modifiable)) c('tax_change', 'warn', 'Taxes can change', 'The owner can change the buy or sell tax later.');

  if (yes(r.is_proxy)) c('proxy', 'warn', 'Upgradeable contract', 'The code can be swapped for new code later.');
  else if (no(r.is_proxy)) c('proxy', 'pass', 'Not upgradeable', 'The code can’t be replaced.');

  if (yes(r.selfdestruct)) c('selfdestruct', 'fail', 'Can self-destruct', 'The contract can delete itself.');
  if (yes(r.external_call)) c('external_call', 'warn', 'Calls other contracts', 'Some behavior depends on outside contracts.');
  if (yes(r.trading_cooldown)) c('cooldown', 'warn', 'Trading cooldown', 'Wallets must wait between trades.');
  if (yes(r.anti_whale_modifiable)) c('anti_whale', 'warn', 'Wallet limits can change', 'The owner can change how much one wallet may hold or trade.');
  if (yes(r.honeypot_with_same_creator)) c('creator', 'fail', 'Creator made honeypots before', 'The same deployer has launched scam tokens.');

  if (r.holder_count) {
    const cex = r.is_in_cex?.listed === '1' ? r.is_in_cex.cex_list?.slice(0, 3).join(', ') : '';
    c('holders', 'info', `${fmt(r.holder_count)} holders`, cex ? `Listed on ${cex}.` : yes(r.is_in_dex) ? 'Trades on decentralized exchanges.' : 'Not found on major exchanges.');
  }

  const { score, verdict } = scoreChecks(checks);
  return { name: r.token_name || 'Unknown token', symbol: r.token_symbol || '', checks, score, verdict };
}
