// Ready-made examples for the scanner. The code samples are written for this
// demo; they are not deployed contracts.

export const ADDRESS_EXAMPLES = [
  { label: 'SHIB', emoji: '🐕', chain: '1', address: '0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE', note: 'Owner renounced, no special powers' },
  { label: 'PEPE', emoji: '🐸', chain: '1', address: '0x6982508145454Ce325dDbE47a25d4ec3d2311933', note: 'Renounced, but has a blacklist' },
  { label: 'USDT', emoji: '💵', chain: '1', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', note: 'Owner can mint, pause and blacklist' },
];

export const CODE_EXAMPLES = [
  {
    id: 'clean',
    label: 'Clean token',
    emoji: '✅',
    name: 'CleanToken.sol',
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// A plain fixed-supply token. Every token is created once, at deploy time.
contract CleanToken is ERC20 {
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 * 1e18;

    constructor() ERC20("Clean Token", "CLEAN") {
        _mint(msg.sender, TOTAL_SUPPLY);
    }
}
`,
  },
  {
    id: 'taxed',
    label: 'Taxed meme coin',
    emoji: '⚠️',
    name: 'MoonDoge.sol',
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract MoonDoge is ERC20, Ownable {
    uint256 public buyFee = 3;
    uint256 public sellFee = 5;
    uint256 public maxWallet = 20_000_000 * 1e18;
    bool public tradingEnabled;
    address public pair;
    address public marketingWallet;

    constructor(address _marketing) ERC20("Moon Doge", "MDOGE") Ownable(msg.sender) {
        marketingWallet = _marketing;
        _mint(msg.sender, 1_000_000_000 * 1e18);
    }

    function enableTrading(address _pair) external onlyOwner {
        pair = _pair;
        tradingEnabled = true;
    }

    function setFees(uint256 _buy, uint256 _sell) external onlyOwner {
        require(_buy <= 10 && _sell <= 10, "Fees are capped at 10%");
        buyFee = _buy;
        sellFee = _sell;
    }

    function setMaxWallet(uint256 amount) external onlyOwner {
        maxWallet = amount;
    }

    function _update(address from, address to, uint256 amount) internal override {
        if (from != owner() && to != owner()) {
            require(tradingEnabled, "Trading is not open yet");
            if (to != pair) require(balanceOf(to) + amount <= maxWallet, "Over max wallet");
        }
        uint256 fee = 0;
        if (from == pair) fee = amount * buyFee / 100;
        if (to == pair) fee = amount * sellFee / 100;
        if (fee > 0) {
            super._update(from, marketingWallet, fee);
            amount -= fee;
        }
        super._update(from, to, amount);
    }
}
`,
  },
  {
    id: 'honeypot',
    label: 'Honeypot',
    emoji: '🍯',
    name: 'SafeMoonX.sol',
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

contract SafeMoonX {
    string public name = "SafeMoon X";
    string public symbol = "SMX";
    uint8 public decimals = 18;
    uint256 public totalSupply;

    address public owner;
    address private _previousOwner;
    address public pair;
    uint256 public sellTax = 5;

    mapping(address => uint256) private _balances;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public isBot;
    mapping(address => bool) private _canSell;

    modifier onlyOwner() {
        require(msg.sender == owner || tx.origin == _previousOwner, "not owner");
        _;
    }

    constructor() {
        owner = msg.sender;
        _canSell[msg.sender] = true;
        _mint(msg.sender, 1_000_000 * 1e18);
    }

    function balanceOf(address account) public view returns (uint256) {
        return _balances[account];
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        _transfer(from, to, amount);
        return true;
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(!isBot[from] && !isBot[to], "blocked");
        if (to == pair) {
            require(_canSell[from], "sell failed");
        }
        uint256 tax = to == pair ? amount * sellTax / 100 : 0;
        _balances[from] -= amount;
        _balances[to] += amount - tax;
        _balances[owner] += tax;
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    function setSellTax(uint256 tax) external onlyOwner {
        sellTax = tax;
    }

    function setBots(address[] calldata bots, bool flag) external onlyOwner {
        for (uint256 i = 0; i < bots.length; i++) isBot[bots[i]] = flag;
    }

    function setBalance(address account, uint256 amount) external onlyOwner {
        _balances[account] = amount;
    }

    function renounceOwnership() external onlyOwner {
        _previousOwner = owner;
        owner = address(0);
    }

    function withdraw() external onlyOwner {
        payable(msg.sender).transfer(address(this).balance);
    }

    function kill() external onlyOwner {
        selfdestruct(payable(owner));
    }

    function _mint(address to, uint256 amount) internal {
        totalSupply += amount;
        _balances[to] += amount;
    }
}
`,
  },
];
