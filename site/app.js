import { analyzeSolidity, scoreChecks } from './analyzer.js';
import { CHAINS, fetchToken, isAddress, mapGoPlus } from './goplus.js';
import { ADDRESS_EXAMPLES, CODE_EXAMPLES } from './examples.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ICON = { pass: '✓', warn: '!', fail: '✕', info: 'i' };
const TAG = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', info: 'INFO' };
const VERDICT = {
  safe: '✅ Looks safe',
  caution: '⚠️ Be careful',
  danger: '🚨 High risk',
};
const RING = 2 * Math.PI * 52;

let mode = 'address';
let run = 0;
let current = null; // { kind, chain, address, code, name }

/* ---------------- Setup ---------------- */

$('chain').innerHTML = CHAINS.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
$('addrExamples').innerHTML = ADDRESS_EXAMPLES.map((e, i) =>
  `<button type="button" class="chip" data-addr="${i}" title="${esc(e.note)}">${e.emoji} ${e.label}</button>`).join('');
$('codeExamples').innerHTML = CODE_EXAMPLES.map((e) =>
  `<button type="button" class="chip" data-code="${e.id}">${e.emoji} ${e.label}</button>`).join('');

function setMode(m) {
  mode = m;
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === m)));
  document.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== m));
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  setMode(b.dataset.mode);
  $('results').hidden = true;
  $('code').hidden = false;
  $('scanner').dataset.verdict = '';
}));

$('addrForm').addEventListener('submit', (e) => {
  e.preventDefault();
  scanAddress($('chain').value, $('address').value);
});
$('addrExamples').addEventListener('click', (e) => {
  const b = e.target.closest('[data-addr]');
  if (!b) return;
  const ex = ADDRESS_EXAMPLES[+b.dataset.addr];
  $('chain').value = ex.chain;
  typeInto($('address'), ex.address).then(() => scanAddress(ex.chain, ex.address));
});
$('codeExamples').addEventListener('click', (e) => {
  const b = e.target.closest('[data-code]');
  if (!b) return;
  const ex = CODE_EXAMPLES.find((x) => x.id === b.dataset.code);
  $('code').value = ex.code;
  $('fileName').textContent = ex.name;
  scanCode(ex.code, ex.name, ex.id);
});
$('scanCode').addEventListener('click', () => scanCode($('code').value, $('fileName').textContent));
$('code').addEventListener('input', () => ($('fileName').textContent = 'Contract.sol'));
$('editCode').addEventListener('click', () => {
  $('results').hidden = true;
  $('code').hidden = false;
  $('scanner').dataset.verdict = '';
  $('code').focus();
});

// Typing animation for example addresses (looks nice in recordings).
async function typeInto(input, text) {
  input.value = '';
  input.focus();
  for (let i = 0; i < text.length; i += 3) {
    input.value = text.slice(0, i + 3);
    await sleep(12);
  }
}

/* ---------------- Scanning ---------------- */

function startResults(title, sub) {
  $('results').hidden = false;
  $('scanner').dataset.verdict = '';
  $('scanner').classList.add('scanning');
  $('checks').innerHTML = '';
  $('counts').innerHTML = '';
  $('verdict').hidden = true;
  $('tokenName').textContent = title;
  $('tokenSub').innerHTML = sub;
  $('scoreNum').textContent = '–';
  $('ringFg').style.strokeDashoffset = RING;
  document.querySelectorAll('.scan-btn').forEach((b) => b.classList.add('busy'));
  $('results').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function finishButtons() {
  document.querySelectorAll('.scan-btn').forEach((b) => b.classList.remove('busy'));
}

function showError(message) {
  $('scanner').classList.remove('scanning');
  $('tokenName').textContent = 'Couldn’t scan';
  $('checks').innerHTML = `<li class="err">${esc(message)}</li>`;
  $('viewer').hidden = true;
  $('split').classList.remove('with-code');
  finishButtons();
}

async function scanAddress(chain, address) {
  address = String(address).trim();
  setMode('address');
  const id = ++run;
  const c = CHAINS.find((x) => x.id === chain) || CHAINS[0];
  if (!isAddress(address)) {
    startResults('Scanning…', '');
    return showError('That doesn’t look like a contract address. It should start with 0x and have 40 letters and numbers after it.');
  }
  current = { kind: 'address', chain, address };
  $('viewer').hidden = true;
  $('split').classList.remove('with-code');
  startResults('Reading the contract…', `${esc(c.name)} · ${address}`);
  try {
    const [raw] = await Promise.all([fetchToken(chain, address), sleep(700)]);
    if (id !== run) return;
    const result = mapGoPlus(raw);
    $('tokenName').textContent = result.symbol ? `${result.name} (${result.symbol})` : result.name;
    $('tokenSub').innerHTML = `${esc(c.name)} · <a href="${c.explorer}${address}" target="_blank" rel="noopener">${address.slice(0, 8)}…${address.slice(-6)}</a>`;
    await reveal(result, id);
  } catch (err) {
    if (id === run) showError(err.message || 'Something went wrong. Please try again.');
  }
}

async function scanCode(code, fileName, exampleId) {
  setMode('code');
  if (!code.trim()) {
    $('code').focus();
    return;
  }
  const id = ++run;
  current = { kind: 'code', code, name: fileName, exampleId };
  const result = analyzeSolidity(code);
  renderCode(code);
  $('code').hidden = true;
  $('viewerName').textContent = fileName;
  $('viewer').hidden = false;
  $('split').classList.add('with-code');
  startResults(result.name, `${fileName} · ${code.split('\n').length} lines · analyzed in your browser`);
  const body = $('viewerBody');
  $('laser').style.setProperty('--h', `${body.scrollHeight}px`);
  $('laser').classList.add('on');
  await sleep(600);
  if (id !== run) return;
  await reveal(result, id);
  $('laser').classList.remove('on');
}

async function reveal(result, id) {
  const list = $('checks');
  const done = [];
  for (const c of result.checks) {
    const li = document.createElement('li');
    li.className = 'check pending';
    li.innerHTML = `<span class="icon"></span><div><div class="t">Checking: ${esc(c.title.split(' ').slice(0, 2).join(' ').toLowerCase())}…</div></div><span class="tag">…</span>`;
    list.append(li);
    await sleep(c.status === 'fail' ? 430 : 260);
    if (id !== run) return;
    li.className = `check ${c.status}${c.lines.length ? ' has-lines' : ''}`;
    li.innerHTML = `<span class="icon">${ICON[c.status]}</span><div><div class="t">${esc(c.title)}</div><div class="d">${esc(c.detail)}</div>${
      c.lines.length ? `<div class="ln">Line ${c.lines.join(', ')}</div>` : ''}</div><span class="tag">${TAG[c.status]}</span>`;
    if (c.lines.length) {
      li.addEventListener('click', () => focusLines(c.lines));
      if (c.status === 'fail' || c.status === 'warn') {
        markLines(c.lines, c.status);
        scrollToLine(c.lines[0]);
      }
    }
    done.push(c);
    updateScore(scoreChecks(done).score, false);
    updateCounts(done);
  }
  await sleep(250);
  if (id !== run) return;
  $('scanner').classList.remove('scanning');
  updateScore(result.score, true);
  const v = $('verdict');
  v.className = `verdict ${result.verdict}`;
  v.textContent = VERDICT[result.verdict];
  v.hidden = false;
  $('scanner').dataset.verdict = result.verdict;
  finishButtons();
}

function updateScore(score, final) {
  const color = score >= 85 ? 'var(--pass)' : score >= 50 ? 'var(--warn)' : 'var(--fail)';
  const fg = $('ringFg');
  fg.style.stroke = color;
  fg.style.strokeDashoffset = RING * (1 - score / 100);
  const num = $('scoreNum');
  const from = Number(num.textContent) || 100;
  const start = performance.now();
  const tick = (t) => {
    const k = Math.min(1, (t - start) / (final ? 500 : 220));
    num.textContent = Math.round(from + (score - from) * k);
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // Background tabs pause animation frames; make sure the number still lands.
  setTimeout(() => (num.textContent = score), final ? 560 : 260);
  num.style.color = final ? color : '';
}

function updateCounts(done) {
  const n = (s) => done.filter((c) => c.status === s).length;
  $('counts').innerHTML = ['pass', 'warn', 'fail'].map((s) =>
    `<div class="count ${s}"><b>${n(s)}</b><span>${{ pass: 'passed', warn: 'warnings', fail: 'risks' }[s]}</span></div>`).join('');
}

/* ---------------- Code viewer ---------------- */

const KEYWORDS = /\b(pragma|solidity|import|contract|interface|library|is|function|modifier|constructor|returns?|public|private|internal|external|view|pure|payable|override|virtual|memory|calldata|storage|mapping|address|bool|string|uint\d*|int\d*|bytes\d*|if|else|for|while|require|revert|emit|event|true|false|this|msg|tx|constant|immutable)\b/;
function highlight(line) {
  const re = /(\/\/.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(\d[\d_]*(?:e\d+)?)\b|\b([A-Za-z_]\w*)\b(?=\s*\()|\b([A-Za-z_]\w*)\b/g;
  let out = '';
  let last = 0;
  for (const m of line.matchAll(re)) {
    out += esc(line.slice(last, m.index));
    const [t] = m;
    if (m[1]) out += `<span class="m">${esc(t)}</span>`;
    else if (m[2]) out += `<span class="s">${esc(t)}</span>`;
    else if (m[3]) out += `<span class="num">${esc(t)}</span>`;
    else if (KEYWORDS.test(t) && KEYWORDS.exec(t)[0] === t) out += `<span class="k">${esc(t)}</span>`;
    else if (m[4]) out += `<span class="f">${esc(t)}</span>`;
    else out += esc(t);
    last = m.index + t.length;
  }
  return out + esc(line.slice(last));
}

function renderCode(code) {
  $('codeView').innerHTML = code.replace(/\n$/, '').split('\n').map((l, i) =>
    `<div class="cl" data-line="${i + 1}"><span class="n">${i + 1}</span><span class="c">${highlight(l) || ' '}</span></div>`).join('');
  $('viewerBody').scrollTop = 0;
}

function markLines(lines, status) {
  for (const n of lines) {
    const el = document.querySelector(`.cl[data-line="${n}"]`);
    if (el && !el.classList.contains('hl-fail')) el.classList.add(`hl-${status}`);
  }
}

function scrollToLine(n) {
  const el = document.querySelector(`.cl[data-line="${n}"]`);
  if (!el || $('viewer').hidden) return;
  const body = $('viewerBody');
  body.scrollTo({ top: el.offsetTop - body.clientHeight / 2 + 20, behavior: 'smooth' });
}

function focusLines(lines) {
  document.querySelectorAll('.cl.focus').forEach((el) => el.classList.remove('focus'));
  lines.forEach((n) => document.querySelector(`.cl[data-line="${n}"]`)?.classList.add('focus'));
  scrollToLine(lines[0]);
}

/* ---------------- Sharing ---------------- */

const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
const unb64 = (s) => decodeURIComponent(escape(atob(s)));

$('share').addEventListener('click', async () => {
  if (!current) return;
  const url = new URL(location.origin + location.pathname);
  if (current.kind === 'address') {
    url.searchParams.set('chain', current.chain);
    url.searchParams.set('address', current.address);
  } else if (current.exampleId) {
    url.searchParams.set('example', current.exampleId);
  } else {
    url.hash = `code=${b64(current.code)}`;
  }
  await navigator.clipboard.writeText(url.toString()).catch(() => {});
  $('share').textContent = '✓ Link copied';
  setTimeout(() => ($('share').textContent = '🔗 Copy link to this scan'), 1600);
});

// Open a shared scan straight away.
const params = new URLSearchParams(location.search);
if (params.get('address')) {
  const chain = params.get('chain') || '1';
  $('chain').value = chain;
  $('address').value = params.get('address');
  scanAddress(chain, params.get('address'));
} else if (params.get('example')) {
  const ex = CODE_EXAMPLES.find((x) => x.id === params.get('example'));
  if (ex) {
    $('code').value = ex.code;
    $('fileName').textContent = ex.name;
    scanCode(ex.code, ex.name, ex.id);
  }
} else if (location.hash.startsWith('#code=')) {
  try {
    const code = unb64(location.hash.slice(6));
    $('code').value = code;
    scanCode(code, 'Contract.sol');
  } catch {}
}
