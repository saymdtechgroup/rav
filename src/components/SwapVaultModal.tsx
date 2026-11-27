import React, { useState, useEffect } from 'react';
import { SOLIDITY_BLUEPRINTS, TOKEN_CONFIG } from '../data/solidityBlueprints';

export type SwapModalTab = 'vault' | 'wallet' | 'contracts';

interface SwapVaultModalProps {
  isOpen: boolean;
  initialTab?: SwapModalTab;
  onClose: () => void;
  usdtBalance: number;
  zusdBalance: number;
  ubtcBalance: number;
  walletConnected: boolean;
  onConnectWallet: () => void;
  onSwapVault: (direction: 'usdt_to_zusd' | 'zusd_to_usdt', amount: number) => void;
  onProceedToBuyUBTC: () => void;
}

export const SwapVaultModal: React.FC<SwapVaultModalProps> = ({
  isOpen,
  initialTab = 'vault',
  onClose,
  usdtBalance,
  zusdBalance,
  ubtcBalance,
  walletConnected,
  onConnectWallet,
  onSwapVault,
  onProceedToBuyUBTC,
}) => {
  const [activeTab, setActiveTab] = useState<SwapModalTab>(initialTab);
  const [direction, setDirection] = useState<'usdt_to_zusd' | 'zusd_to_usdt'>('usdt_to_zusd');
  const [amountInput, setAmountInput] = useState('100');
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [selectedContractId, setSelectedContractId] = useState<'zusd' | 'ubtc' | 'router'>('router');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setStatusMsg(null);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const parsedAmount = parseFloat(amountInput) || 0;
  const maxSourceBalance = direction === 'usdt_to_zusd' ? usdtBalance : zusdBalance;

  const handleExecuteSwap = () => {
    if (!walletConnected) {
      onConnectWallet();
      return;
    }
    if (parsedAmount <= 0) {
      setStatusMsg({ text: '0 se zyada valid amount enter karein.', isError: true });
      return;
    }
    if (parsedAmount > maxSourceBalance) {
      setStatusMsg({
        text:
          direction === 'usdt_to_zusd'
            ? `USDT balance kam hai (${usdtBalance.toLocaleString('en-US')} USDT).`
            : `zUSD balance kam hai (${zusdBalance.toLocaleString('en-US')} zUSD).`,
        isError: true,
      });
      return;
    }

    onSwapVault(direction, parsedAmount);
    setStatusMsg({
      text:
        direction === 'usdt_to_zusd'
          ? `✓ ${parsedAmount.toLocaleString('en-US')} USDT reserve me lock hua aur ${parsedAmount.toLocaleString('en-US')} zUSD aapke wallet me mint ho gaya!`
          : `✓ ${parsedAmount.toLocaleString('en-US')} zUSD burn hua aur ${parsedAmount.toLocaleString('en-US')} USDT aapke wallet me wapas aa gaya!`,
      isError: false,
    });
  };

  const handleWatchToken = async (tokenKey: 'zUSD' | 'uBTC') => {
    const token = TOKEN_CONFIG[tokenKey];
    const eth =
      typeof window !== 'undefined'
        ? (window as unknown as { ethereum?: { request: (args: unknown) => Promise<unknown> } }).ethereum
        : undefined;

    if (eth) {
      try {
        await eth.request({
          method: 'wallet_watchAsset',
          params: {
            type: 'ERC20',
            options: {
              address: token.contractAddress,
              symbol: token.symbol,
              decimals: token.decimals,
              image: token.image,
            },
          },
        });
        setStatusMsg({ text: `✓ ${token.symbol} Trust Wallet / MetaMask me add ho gaya!`, isError: false });
      } catch {
        setStatusMsg({
          text: `${token.symbol} info copy karke Trust Wallet > Add Custom Token (${TOKEN_CONFIG.networkName}) me paste karein.`,
          isError: false,
        });
      }
    } else {
      navigator.clipboard?.writeText(token.contractAddress);
      setStatusMsg({
        text: `${token.symbol} contract address copy ho gaya! Trust Wallet > "+" > Add Custom Token (${TOKEN_CONFIG.networkName}) me paste karein.`,
        isError: false,
      });
    }
  };

  const handleCopyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const activeBlueprint =
    SOLIDITY_BLUEPRINTS.find((b) => b.id === selectedContractId) || SOLIDITY_BLUEPRINTS[0];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#03050c]/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="bg-[#0b1f31] border border-[#1d3a4c] rounded-t-3xl sm:rounded-3xl w-full max-w-[540px] max-h-[92dvh] overflow-y-auto p-5 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="swap-vault-title"
      >
        {/* Header */}
        <div className="flex justify-between items-center mb-3">
          <div>
            <h2 id="swap-vault-title" className="text-lg font-bold text-white font-display">
              zUSD Vault & Trust Wallet Hub
            </h2>
            <p className="text-xs text-[#8fb0b8]">
              1:1 USDT ⇄ zUSD Peg · Instant uBTC Delivery · Solidity Blueprints
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full bg-[#173246] hover:bg-[#1d3a4c] text-[#8fb0b8] hover:text-white grid place-items-center text-sm transition-colors cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 bg-[#081826] p-1 rounded-xl border border-[#1d3a4c] mb-4">
          <button
            type="button"
            onClick={() => {
              setActiveTab('vault');
              setStatusMsg(null);
            }}
            className={`flex-1 py-2 px-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'vault' ? 'bg-[#0b7f86] text-white shadow' : 'text-[#8fb0b8] hover:text-white'
            }`}
          >
            USDT ⇄ zUSD Vault
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('wallet');
              setStatusMsg(null);
            }}
            className={`flex-1 py-2 px-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'wallet' ? 'bg-[#0b7f86] text-white shadow' : 'text-[#8fb0b8] hover:text-white'
            }`}
          >
            Trust Wallet Setup
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('contracts');
              setStatusMsg(null);
            }}
            className={`flex-1 py-2 px-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'contracts' ? 'bg-[#0b7f86] text-white shadow' : 'text-[#8fb0b8] hover:text-white'
            }`}
          >
            .sol Contracts
          </button>
        </div>

        {/* Live Balances Strip */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-xl p-2.5">
            <span className="text-[11px] text-[#8fb0b8] block">USDT Balance</span>
            <b className="text-sm font-bold text-white font-mono tabular-nums">
              {usdtBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })}
            </b>
          </div>
          <div className="bg-[#0f2536] border border-[#3ddbd0]/40 rounded-xl p-2.5">
            <span className="text-[11px] text-[#3ddbd0] block">zUSD Balance</span>
            <b className="text-sm font-bold text-[#3ddbd0] font-mono tabular-nums">
              {zusdBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })}
            </b>
          </div>
          <div className="bg-[#0f2536] border border-[#34e0a1]/40 rounded-xl p-2.5">
            <span className="text-[11px] text-[#34e0a1] block">uBTC Held</span>
            <b className="text-sm font-bold text-[#34e0a1] font-mono tabular-nums">
              {ubtcBalance.toLocaleString('en-US')}
            </b>
          </div>
        </div>

        {/* TAB 1: USDT <-> zUSD 1:1 SWAP VAULT */}
        {activeTab === 'vault' && (
          <div className="space-y-3">
            {/* Direction Segmented Control */}
            <div className="flex items-center gap-1 bg-[#0f2536] p-1 rounded-xl border border-[#1d3a4c]">
              <button
                type="button"
                onClick={() => {
                  setDirection('usdt_to_zusd');
                  setStatusMsg(null);
                }}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  direction === 'usdt_to_zusd'
                    ? 'bg-[#34e0a1] text-[#04202a] shadow'
                    : 'text-[#8fb0b8] hover:text-white'
                }`}
              >
                Deposit USDT → Mint zUSD
              </button>
              <button
                type="button"
                onClick={() => {
                  setDirection('zusd_to_usdt');
                  setStatusMsg(null);
                }}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  direction === 'zusd_to_usdt'
                    ? 'bg-[#3ddbd0] text-[#04202a] shadow'
                    : 'text-[#8fb0b8] hover:text-white'
                }`}
              >
                Redeem zUSD → Withdraw USDT
              </button>
            </div>

            {/* Amount Box */}
            <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5">
              <div className="flex justify-between items-center text-xs text-[#8fb0b8] mb-1.5">
                <span>{direction === 'usdt_to_zusd' ? 'You Deposit' : 'You Burn (Redeem)'}</span>
                <span className="font-mono tabular-nums">
                  Available: {maxSourceBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
                  {direction === 'usdt_to_zusd' ? 'USDT' : 'zUSD'}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  aria-label="Swap amount"
                  className="flex-1 min-w-0 bg-transparent border-0 text-white font-bold text-2xl font-mono tabular-nums outline-none"
                />
                <span className="bg-[#0b1f31] border border-[#1d3a4c] text-white rounded-full py-1.5 px-3 font-semibold text-xs shrink-0">
                  {direction === 'usdt_to_zusd' ? 'USDT' : 'zUSD'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5 mt-2.5 pt-2.5 border-t border-[#1d3a4c]/60">
                <div className="flex gap-1.5">
                  {[50, 100, 500].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmountInput(String(preset))}
                      className="px-2.5 py-1 rounded-lg bg-[#081826] hover:bg-[#173246] border border-[#1d3a4c] text-[11px] font-mono text-[#8fb0b8] hover:text-white cursor-pointer"
                    >
                      ${preset}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setAmountInput(String(maxSourceBalance))}
                    className="px-2.5 py-1 rounded-lg bg-[#081826] hover:bg-[#173246] border border-[#3ddbd0]/40 text-[11px] font-mono text-[#3ddbd0] cursor-pointer"
                  >
                    Max
                  </button>
                </div>
              </div>
            </div>

            {/* Receive Output */}
            <div className="bg-[#081826] border border-[#1d3a4c] rounded-2xl p-3.5">
              <div className="flex justify-between text-xs text-[#8fb0b8] mb-1">
                <span>You Receive (1:1 Zero Slippage)</span>
                <span className="text-[#34e0a1] font-mono">1 USDT = 1.00 zUSD</span>
              </div>
              <div className="flex items-center justify-between">
                <output className="text-2xl font-bold text-[#34e0a1] font-mono tabular-nums">
                  {parsedAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                </output>
                <span className="bg-[#0f2536] border border-[#3ddbd0]/30 text-[#3ddbd0] rounded-full py-1.5 px-3 font-semibold text-xs">
                  {direction === 'usdt_to_zusd' ? 'zUSD' : 'USDT'}
                </span>
              </div>
            </div>

            {/* 1-Click Mechanism Note */}
            <div className="bg-[#0f2536]/60 border border-[#1d3a4c] rounded-xl p-3 text-xs text-[#8fb0b8] leading-relaxed">
              <b className="text-white block mb-0.5">Ye Kaise Kaam Karta Hai:</b>
              {direction === 'usdt_to_zusd'
                ? 'zUSDVault smart contract aapke exact USDT ko 1:1 reserve me lock karta hai aur turant zUSD mint karke Trust Wallet me bhejta hai. Is zUSD se aap Phase 1/2/3 uBTC buy kar sakte hain.'
                : 'Aapka zUSD burn hota hai aur Reserve Vault se barabar USDT turant aapke Trust Wallet me transfer ho jaata hai.'}
            </div>

            {/* Primary Action */}
            <button
              type="button"
              onClick={handleExecuteSwap}
              className="w-full bg-[#0b7f86] hover:brightness-110 active:scale-[0.99] text-white rounded-2xl py-3.5 font-bold text-sm transition-all shadow-lg shadow-[#0b7f86]/30 cursor-pointer"
            >
              {!walletConnected
                ? 'Connect Wallet First'
                : direction === 'usdt_to_zusd'
                ? `Mint ${parsedAmount.toLocaleString('en-US')} zUSD (1:1 USDT)`
                : `Redeem ${parsedAmount.toLocaleString('en-US')} USDT`}
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onProceedToBuyUBTC();
              }}
              className="w-full bg-[#173246] hover:bg-[#1d3a4c] border border-[#3ddbd0]/40 text-[#3ddbd0] rounded-2xl py-2.5 font-semibold text-xs transition-all cursor-pointer"
            >
              Swap zUSD → uBTC & Send to Trust Wallet →
            </button>
          </div>
        )}

        {/* TAB 2: TRUST WALLET SETUP */}
        {activeTab === 'wallet' && (
          <div className="space-y-3">
            <div className="bg-[#081826] border border-[#1d3a4c] rounded-2xl p-3.5 text-xs text-[#8fb0b8] space-y-1">
              <div className="flex items-center justify-between">
                <b className="text-white text-sm">Recommended Network</b>
                <span className="font-mono text-[#34e0a1] font-semibold">{TOKEN_CONFIG.networkName}</span>
              </div>
              <p>
                Purchase complete hote hi <b className="text-white">uBTCPresaleRouter</b> contract seedhe buyer ke{' '}
                <b className="text-white">Trust Wallet</b> address par tokens transfer karta hai (~$0.05 gas fee).
              </p>
            </div>

            {(['zUSD', 'uBTC'] as const).map((key) => {
              const tk = TOKEN_CONFIG[key];
              return (
                <div
                  key={key}
                  className="bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <b className="text-sm text-white block">
                        {tk.name} ({tk.symbol})
                      </b>
                      <span className="text-[11px] text-[#8fb0b8] font-mono">
                        Decimals: {tk.decimals} · Standard: BEP-20 / ERC-20
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleWatchToken(key)}
                      className="px-3 py-1.5 rounded-xl bg-[#0b7f86] hover:brightness-110 text-white text-xs font-semibold cursor-pointer shrink-0"
                    >
                      + Add {tk.symbol} to Wallet
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 bg-[#081826] border border-[#1d3a4c] rounded-xl px-3 py-2">
                    <code className="text-[11px] font-mono text-[#3ddbd0] truncate">{tk.contractAddress}</code>
                    <button
                      type="button"
                      onClick={() => handleCopyText(key, tk.contractAddress)}
                      className="text-[11px] text-[#8fb0b8] hover:text-white font-semibold shrink-0 cursor-pointer"
                    >
                      {copiedKey === key ? '✓ Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              );
            })}

            <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 text-xs text-[#8fb0b8] space-y-1.5">
              <b className="text-white block">Trust Wallet me Manual Add karne ke 3 Steps:</b>
              <p>1. Trust Wallet open karein → upar right corner me <b className="text-white">+ (Manage Crypto)</b> dabayein.</p>
              <p>2. Network <b className="text-white">BNB Smart Chain</b> chunein aur upar wala Contract Address paste karein.</p>
              <p>3. Name/Symbol/Decimals (<b className="text-white">18</b>) auto-fill ho jayega → <b className="text-[#34e0a1]">Import</b> dabayein.</p>
            </div>
          </div>
        )}

        {/* TAB 3: SOLIDITY (.sol) BLUEPRINTS */}
        {activeTab === 'contracts' && (
          <div className="space-y-3">
            <div className="flex items-center gap-1 bg-[#0f2536] p-1 rounded-xl border border-[#1d3a4c]">
              {SOLIDITY_BLUEPRINTS.map((bp) => (
                <button
                  key={bp.id}
                  type="button"
                  onClick={() => setSelectedContractId(bp.id)}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-mono font-semibold transition-all cursor-pointer truncate ${
                    selectedContractId === bp.id
                      ? 'bg-[#3ddbd0] text-[#04202a]'
                      : 'text-[#8fb0b8] hover:text-white'
                  }`}
                >
                  {bp.filename.replace('contracts/', '')}
                </button>
              ))}
            </div>

            <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <b className="text-sm text-white block">{activeBlueprint.title}</b>
                  <p className="text-xs text-[#8fb0b8] mt-0.5">{activeBlueprint.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyText(`code-${activeBlueprint.id}`, activeBlueprint.code)}
                  className="px-3 py-1.5 rounded-xl bg-[#0b7f86] hover:brightness-110 text-white text-xs font-semibold shrink-0 cursor-pointer"
                >
                  {copiedKey === `code-${activeBlueprint.id}` ? '✓ Copied .sol' : 'Copy Code'}
                </button>
              </div>

              <pre className="bg-[#040d16] border border-[#1d3a4c] rounded-xl p-3 text-[11px] font-mono text-[#c8e6e8] overflow-x-auto max-h-[260px] leading-relaxed">
                <code>{activeBlueprint.code}</code>
              </pre>
            </div>

            <div className="bg-[#081826] border border-[#1d3a4c] rounded-xl p-3 text-xs text-[#8fb0b8] space-y-1">
              <b className="text-[#34e0a1] block">Dual-Wallet Deploy Order (Remix IDE / Hardhat):</b>
              <p>1. Apna <code className="text-white font-mono">uBTC.sol</code> deploy karein (pass <code className="text-white font-mono">treasuryWallet</code> &amp; <code className="text-white font-mono">initialOwner</code> — 21M supply Deposit Wallet me mint hogi).</p>
              <p>2. Deploy <code className="text-white font-mono">uBTCPresaleRouter.sol</code> (pass <code className="text-white font-mono">usdt</code>, <code className="text-white font-mono">ubtc</code>, <code className="text-white font-mono">depositWallet</code>, <code className="text-white font-mono">withdrawalWallet</code>, <code className="text-white font-mono">voucherSigner</code>, <code className="text-white font-mono">18</code>, <code className="text-white font-mono">initialOwner</code>).</p>
              <p>3. <b className="text-[#3ddbd0]">Owner</b> se <code className="text-white font-mono">uBTC.setPresaleRouter(Router)</code>, <b className="text-[#3ddbd0]">Deposit Wallet</b> se <code className="text-white font-mono">uBTC.approve(Router, 9_500_000e18)</code> aur <b className="text-[#34e0a1]">Withdrawal Wallet</b> se capped <code className="text-white font-mono">USDT.approve(Router, 25_000e18)</code> chalayein.</p>
              <p>4. DEX Listing par <code className="text-white font-mono">uBTC.setDexPair(pair)</code> + <code className="text-white font-mono">uBTC.openPublicTrading()</code> run karke 1% daily sell limit ke saath PancakeSwap khol dein.</p>
            </div>
          </div>
        )}

        {statusMsg && (
          <p
            className={`text-xs text-center mt-3 font-medium leading-relaxed ${
              statusMsg.isError ? 'text-[#ff5f6d]' : 'text-[#34e0a1]'
            }`}
          >
            {statusMsg.text}
          </p>
        )}
      </div>
    </div>
  );
};
