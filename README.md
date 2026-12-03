<div align="center">

<img src=".github/assets/banner.png" alt="Contract Scanner, a free token safety check" width="100%" />

<br />

[![Live demo](https://img.shields.io/badge/live%20demo-contract--scanner--app.vercel.app-2ef2c5?style=flat-square&logo=vercel&logoColor=white)](https://contract-scanner-app.vercel.app)
[![License: MIT](https://img.shields.io/badge/license-MIT-6a7dff?style=flat-square)](LICENSE)
[![Chains](https://img.shields.io/badge/chains-7%20EVM-c86bff?style=flat-square)](#-supported-chains)
[![Dependencies](https://img.shields.io/badge/dependencies-0-22e58b?style=flat-square)](#-project-structure)
[![Tests](https://img.shields.io/badge/tests-node%20--test-ffb020?style=flat-square)](#-run-it-locally)
[![Follow on X](https://img.shields.io/badge/follow-%40starmexxx-000000?style=flat-square&logo=x&logoColor=white)](https://x.com/starmexxx)

**Paste a token address or its Solidity code and see which risky tricks it uses, one check at a time.**

### [🔍 Open the scanner →](https://contract-scanner-app.vercel.app)

<br />

<img src=".github/assets/demo-code.gif" alt="Scanning a honeypot contract: each check turns green or red and the risky lines light up" width="820" />

</div>

<br />

## ✨ What it does

Most token scams rely on the same handful of tricks: a contract that lets you buy but not sell, an owner who can print new tokens, fees that jump to 99% after launch. Contract Scanner looks for those tricks and explains each result in plain English.

- **Two ways in.** Paste a deployed token address to get on-chain results, or paste Solidity source to have it analyzed right in your browser.
- **One check at a time.** Every check animates from *checking…* to **PASS**, **WARN** or **FAIL**, and the score updates as it goes.
- **Points at the code.** In code mode, every problem links to the exact line, and the risky lines light up.
- **Shareable.** Each scan has a link that opens the same result.
- **No backend.** It's a static site. Code analysis never leaves your browser.

<br />

## 🔗 Scan by address

<div align="center">
<img src=".github/assets/demo-address.gif" alt="Scanning SHIB by address: every check passes" width="820" />
</div>

<br />

Address scans use the free [GoPlus Security](https://gopluslabs.io) token API, which simulates a buy and a sell and reads what the contract allows its owner to do.

| Check | Fails when |
| :---- | :--------- |
| 🍯 Honeypot | A simulated sale fails, or holders can't sell their full balance |
| 💸 Buy / sell tax | Either tax is above 10% (warning above 5%) |
| 🖨️ Minting | The contract can create new tokens and still has an owner |
| 👤 Ownership | The owner is hidden, or a renounce can be reversed |
| ✏️ Balance edits | The owner can change wallet balances |
| ⛔ Blacklist | Wallets can be blocked from trading *(warning)* |
| ⏸️ Pause | Transfers can be stopped for everyone *(warning)* |
| 🔁 Proxy | The code can be upgraded later *(warning)* |
| 💣 Self-destruct | The contract can delete itself |
| 🕵️ Creator history | The same deployer has launched honeypots before |

<br />

## 📄 Scan by code

The code analyzer runs locally. It strips comments and strings, finds every function and its modifiers, then looks for these patterns:

| Check | What it looks for | Result |
| :---- | :---------------- | :----- |
| Selling can be blocked | A `require` on a per-wallet list inside the sell path (`to == pair`) | FAIL |
| Owner can create tokens | An owner-only function that calls `_mint` or raises `totalSupply` | FAIL |
| Owner can rewrite balances | An owner-only function that assigns `_balances[x] =` | FAIL |
| Owner can set any fee | A fee setter without a `require(fee <= N)` cap | FAIL |
| Renounce is fake | `renounceOwnership` that saves the old owner somewhere | FAIL |
| `tx.origin` for access | Permission checks against `tx.origin` | FAIL |
| Self-destruct | Any call to `selfdestruct` | FAIL |
| Owner can block wallets | A bot/blacklist mapping checked in transfers | WARN |
| Trading switch | A `tradingEnabled`-style flag that gates transfers | WARN |
| Wallet limits | An owner setter for max wallet or max transaction | WARN |
| Pause / upgradeable | `Pausable`, `whenNotPaused`, upgradeable proxies | WARN |
| Compiler | Solidity below 0.8 without SafeMath | WARN |

Try the three built-in examples on the site: a **clean** fixed-supply token, a **taxed meme coin** with capped fees and a trading switch, and a **honeypot** that fails almost everything.

<br />

## 🧠 How it works

```mermaid
flowchart LR
    A["🔗 Address + chain"] --> B["GoPlus Security API<br/>simulated buy &amp; sell"]
    C["📄 Solidity code"] --> D["In-browser analyzer<br/>functions + 15 patterns"]
    B --> E["Checks<br/>PASS · WARN · FAIL"]
    D --> E
    E --> F["Score 0–100"]
    F --> G{"Verdict"}
    G -->|"85+"| H["✅ Looks safe"]
    G -->|"50–84"| I["⚠️ Be careful"]
    G -->|"below 50"| J["🚨 High risk"]
```

<details>
<summary><b>Scoring</b></summary>

<br />

Every score starts at 100. Each **FAIL** costs 22 points and each **WARN** costs 8. A confirmed honeypot or an owner who can rewrite balances caps the score at 12, however clean the rest looks.

</details>

<details>
<summary><b>What a scan looks like, step by step</b></summary>

<br />

```mermaid
sequenceDiagram
    participant U as You
    participant S as Scanner (browser)
    participant G as GoPlus API
    U->>S: Paste address, press Scan
    S->>G: GET /token_security/{chain}
    G-->>S: Contract facts
    loop Each check
        S->>S: Show "Checking…"
        S-->>U: PASS / WARN / FAIL + why
    end
    S-->>U: Score ring + verdict
```

</details>

<br />

## 🌐 Supported chains

Ethereum · BNB Chain · Base · Arbitrum · Polygon · Optimism · Avalanche

<br />

## 📁 Project structure

```text
contract-scanner/
├── site/
│   ├── index.html      # Page layout
│   ├── style.css       # Dark theme, animations
│   ├── app.js          # Scan flow, animated checklist, code viewer, share links
│   ├── analyzer.js     # Solidity pattern checks + scoring
│   ├── goplus.js       # Address checks via GoPlus Security
│   └── examples.js     # Built-in example tokens and contracts
├── tests/
│   └── analyzer.test.mjs
└── vercel.json
```

<br />

## 🛠 Run it locally

```bash
git clone https://github.com/STARMEXXX/contract-scanner.git
cd contract-scanner
python3 -m http.server 8080 -d site   # or: npx serve site
```

Then open http://localhost:8080. To run the tests:

```bash
npm test
```

<br />

## ⚠️ Limitations

The code checks are pattern-based. A determined scammer can hide a trick in a way these patterns don't recognize, and a safe contract can occasionally trip a warning. Treat the result as a first look, not an audit, and never as financial advice.

<br />

## 📄 License

Made by [@starmexxx](https://x.com/starmexxx). Released under the [MIT License](LICENSE). Address data comes from [GoPlus Security](https://gopluslabs.io).
