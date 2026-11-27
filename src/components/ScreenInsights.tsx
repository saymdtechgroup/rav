import React, { useState } from 'react';

interface ScreenInsightsProps {
  onOpenBuy: () => void;
  onOpenPlan: () => void;
}

export const ScreenInsights: React.FC<ScreenInsightsProps> = ({ onOpenBuy, onOpenPlan }) => {
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  const faqs = [
    {
      q: 'How do I buy uBTC?',
      a: 'Connect your Web3 wallet (MetaMask, Trust Wallet, Phantom, Coinbase), enter the amount of ETH, USDT or USDC, and confirm the transaction. Your uBTC allocation is cryptographically reserved to your address.',
    },
    {
      q: 'When can I claim my uBTC tokens?',
      a: 'Token claiming opens immediately upon public listing at the launch phase. The exact claim portal date will be announced across official verified channels.',
    },
    {
      q: 'Which currencies are accepted?',
      a: 'ETH, USDT, USDC and BNB on Ethereum and BSC networks.',
    },
    {
      q: 'Has the smart contract been audited?',
      a: 'Yes, uBTC smart contracts are audited by top tier security firms, featuring locked team tokens and multi-sig treasury governance.',
    },
  ];

  return (
    <div className="flex-1 p-4 pb-6 overflow-y-auto space-y-4">
      <h2 className="text-2xl font-extrabold text-white font-display mt-1">Insights</h2>

      {/* Recommended for you */}
      <div>
        <h3 className="text-base font-bold text-white font-display mb-2.5">Recommended for you</h3>
        <div className="rec grid grid-cols-2 gap-2.5">
          <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 flex flex-col justify-between">
            <div>
              <b className="block text-sm font-semibold text-white">Buy Phase 1</b>
              <small className="block text-xs text-[#8fb0b8] min-h-[46px] my-1.5 leading-snug">
                Get uBTC at $0.50 before the next phase price rises.
              </small>
            </div>
            <div className="flex justify-between items-center mt-2">
              <button
                type="button"
                onClick={onOpenBuy}
                aria-label="Open buy modal"
                className="w-9 h-9 rounded-full bg-[#0b7f86] hover:brightness-110 active:scale-95 text-white grid place-items-center text-sm font-bold transition-all shadow cursor-pointer"
              >
                →
              </button>
              <span className="text-2xl select-none">🪙</span>
            </div>
          </div>

          <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 flex flex-col justify-between">
            <div>
              <b className="block text-sm font-semibold text-white">Plan your sales</b>
              <small className="block text-xs text-[#8fb0b8] min-h-[46px] my-1.5 leading-snug">
                Split your tokens across phases and listing for maximum ROI.
              </small>
            </div>
            <div className="flex justify-between items-center mt-2">
              <button
                type="button"
                onClick={onOpenPlan}
                aria-label="Open sell plan calculator"
                className="w-9 h-9 rounded-full bg-[#0b7f86] hover:brightness-110 active:scale-95 text-white grid place-items-center text-sm font-bold transition-all shadow cursor-pointer"
              >
                →
              </button>
              <span className="text-2xl select-none">📈</span>
            </div>
          </div>
        </div>
      </div>

      {/* Token Allocation (10x Hybrid Pro 21M Breakdown) */}
      <div>
        <div className="flex justify-between items-baseline mb-2">
          <h3 className="text-base font-bold text-white font-display">Token Allocation (4-Phase + Listing)</h3>
          <small className="text-xs text-[#8fb0b8] font-mono tabular-nums">21,000,000 uBTC total</small>
        </div>

        <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-4 flex gap-4 items-center">
          <div className="donut" role="img" aria-label="uBTC Token allocation donut chart" />
          <div className="lg flex-1 grid gap-1.5 text-xs">
            <div className="flex justify-between items-center gap-1.5">
              <span className="flex items-center gap-1.5 text-[#e6f4f5]">
                <i className="w-2.5 h-2.5 rounded-full bg-[#3ddbd0] inline-block" />
                Presale Fresh P1–4 (1M/1M/2M/4M + 7M Resale = 15M Vol)
              </span>
              <b className="text-[#8fb0b8] font-mono tabular-nums">8.00M (38.1%)</b>
            </div>
            <div className="flex justify-between items-center gap-1.5">
              <span className="flex items-center gap-1.5 text-[#e6f4f5]">
                <i className="w-2.5 h-2.5 rounded-full bg-[#ffb347] inline-block" />
                Fast-Track & Elite (+3%) Bonus Pool
              </span>
              <b className="text-[#8fb0b8] font-mono tabular-nums">1.50M (7.1%)</b>
            </div>
            <div className="flex justify-between items-center gap-1.5">
              <span className="flex items-center gap-1.5 text-[#e6f4f5]">
                <i className="w-2.5 h-2.5 rounded-full bg-[#35d68a] inline-block" />
                Exchange Listing Liquidity ($312.50)
              </span>
              <b className="text-[#8fb0b8] font-mono tabular-nums">1.00M (4.8%)</b>
            </div>
            <div className="flex justify-between items-center gap-1.5">
              <span className="flex items-center gap-1.5 text-[#e6f4f5]">
                <i className="w-2.5 h-2.5 rounded-full bg-[#6c7494] inline-block" />
                Ecosystem & Team Reserve (Locked)
              </span>
              <b className="text-[#8fb0b8] font-mono tabular-nums">10.5M (50.0%)</b>
            </div>
          </div>
        </div>

        {/* Hybrid Pro Key Rules Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2.5 text-xs">
          <div className="bg-[#0b1f31] border border-[#1d3a4c] rounded-xl p-2.5">
            <span className="text-[10px] text-[#8fb0b8] block">Entry Packages</span>
            <b className="text-white font-mono text-xs block mt-0.5">$10 – $1,000+</b>
            <span className="text-[10px] text-[#ffd700] block">Elite +3% Bonus uBTC</span>
          </div>
          <div className="bg-[#0b1f31] border border-[#1d3a4c] rounded-xl p-2.5">
            <span className="text-[10px] text-[#8fb0b8] block">P2–P4 Resale Split</span>
            <b className="text-[#34e0a1] font-mono text-xs block mt-0.5">80 / 10 / 10</b>
            <span className="text-[10px] text-[#8fb0b8] block">Seller · Sponsor · Pool</span>
          </div>
          <div className="bg-[#0b1f31] border border-[#1d3a4c] rounded-xl p-2.5">
            <span className="text-[10px] text-[#8fb0b8] block">Withdrawal Policy</span>
            <b className="text-white font-mono text-xs block mt-0.5">$10 Min · 5% Fee</b>
            <span className="text-[10px] text-[#3ddbd0] block">95% Net USDT Payout</span>
          </div>
          <div className="bg-[#0b1f31] border border-[#1d3a4c] rounded-xl p-2.5">
            <span className="text-[10px] text-[#8fb0b8] block">Hybrid Settlement</span>
            <b className="text-white font-mono text-xs block mt-0.5">BEP-20 + EIP-712</b>
            <span className="text-[10px] text-[#8fb0b8] block">Direct Wallet + Vouchers</span>
          </div>
        </div>
      </div>

      {/* Recent Purchases */}
      <div>
        <div className="flex justify-between items-baseline mb-2">
          <h3 className="text-base font-bold text-white font-display">Recent Purchases</h3>
          <span className="text-xs text-[#3ddbd0]">Live verified</span>
        </div>

        <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl px-4 py-2">
          <div className="tx flex items-center gap-3 py-2.5 border-b border-[#1d3a4c]">
            <span className="ai w-9 h-9 rounded-xl grid place-items-center font-bold text-xs bg-[#3ddbd0]/20 text-[#3ddbd0]">
              1
            </span>
            <div className="flex-1 min-w-0">
              <b className="block text-sm text-white font-semibold">Phase 1 purchase</b>
              <small className="text-xs text-[#8fb0b8] font-mono">0x7a3…9f2c</small>
            </div>
            <div className="text-right">
              <span className="text-[#34e0a1] font-bold text-sm block font-mono">+6,000 uBTC</span>
              <small className="text-xs text-[#8fb0b8] block">$3,000</small>
            </div>
          </div>

          <div className="tx flex items-center gap-3 py-2.5 border-b border-[#1d3a4c]">
            <span className="ai w-9 h-9 rounded-xl grid place-items-center font-bold text-xs bg-[#35d68a]/20 text-[#35d68a]">
              1
            </span>
            <div className="flex-1 min-w-0">
              <b className="block text-sm text-white font-semibold">Phase 1 purchase</b>
              <small className="text-xs text-[#8fb0b8] font-mono">0x91b…2d07</small>
            </div>
            <div className="text-right">
              <span className="text-[#34e0a1] font-bold text-sm block font-mono">+1,000 uBTC</span>
              <small className="text-xs text-[#8fb0b8] block">$500</small>
            </div>
          </div>

          <div className="tx flex items-center gap-3 py-2.5">
            <span className="ai w-9 h-9 rounded-xl grid place-items-center font-bold text-xs bg-[#3fc1ff]/20 text-[#3fc1ff]">
              1
            </span>
            <div className="flex-1 min-w-0">
              <b className="block text-sm text-white font-semibold">Phase 1 purchase</b>
              <small className="text-xs text-[#8fb0b8] font-mono">0x4ce…a81e</small>
            </div>
            <div className="text-right">
              <span className="text-[#34e0a1] font-bold text-sm block font-mono">+250 uBTC</span>
              <small className="text-xs text-[#8fb0b8] block">$125</small>
            </div>
          </div>
        </div>
      </div>

      {/* Roadmap */}
      <div>
        <h3 className="text-base font-bold text-white font-display mb-2.5">Roadmap</h3>
        <div className="space-y-2">
          <div className="acc flex items-center gap-3 bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3">
            <div className="ai w-10 h-10 rounded-xl grid place-items-center font-bold shrink-0 text-sm bg-[#3ddbd0]/20 text-[#3ddbd0]">
              Q4
            </div>
            <div className="flex-1 min-w-0">
              <b className="block text-sm font-semibold text-white">Presale · 2026</b>
              <small className="block text-xs text-[#8fb0b8]">
                Four presale phases (8M Fresh / 15M Vol): $0.50 (1M), $2.50 (1M+1M), $12.50 (2M+2M) and $62.50 (4M+4M). Smart contract audit published.
              </small>
            </div>
          </div>

          <div className="acc flex items-center gap-3 bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3">
            <div className="ai w-10 h-10 rounded-xl grid place-items-center font-bold shrink-0 text-sm bg-[#35d68a]/20 text-[#35d68a]">
              Q1
            </div>
            <div className="flex-1 min-w-0">
              <b className="block text-sm font-semibold text-white">Launch · 2027</b>
              <small className="block text-xs text-[#8fb0b8]">
                Token claim opens and uBTC lists on Uniswap & PancakeSwap. Planned listing price: $312.50.
              </small>
            </div>
          </div>

          <div className="acc flex items-center gap-3 bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3">
            <div className="ai w-10 h-10 rounded-xl grid place-items-center font-bold shrink-0 text-sm bg-[#ffb347]/20 text-[#ffb347]">
              Q2
            </div>
            <div className="flex-1 min-w-0">
              <b className="block text-sm font-semibold text-white">Utility · 2027</b>
              <small className="block text-xs text-[#8fb0b8]">
                Staking rewards and multi-chain micro-payment lightning bridges go live.
              </small>
            </div>
          </div>

          <div className="acc flex items-center gap-3 bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3">
            <div className="ai w-10 h-10 rounded-xl grid place-items-center font-bold shrink-0 text-sm bg-[#3fc1ff]/20 text-[#3fc1ff]">
              Q3
            </div>
            <div className="flex-1 min-w-0">
              <b className="block text-sm font-semibold text-white">Expansion · 2027</b>
              <small className="block text-xs text-[#8fb0b8]">
                Tier-1 CEX listings, debit card integration, and community governance voting.
              </small>
            </div>
          </div>
        </div>
      </div>

      {/* FAQ */}
      <div>
        <h3 className="text-base font-bold text-white font-display mb-2.5">FAQ</h3>
        <div className="space-y-2">
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={idx}
                className="bg-[#0f2536] border border-[#1d3a4c] rounded-xl overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full text-left p-3.5 flex justify-between items-center text-sm font-semibold text-white cursor-pointer hover:text-[#3ddbd0] transition-colors"
                >
                  <span>{faq.q}</span>
                  <span className="text-[#8fb0b8] font-bold text-base ml-2">
                    {isOpen ? '–' : '+'}
                  </span>
                </button>
                {isOpen && (
                  <p className="px-3.5 pb-3.5 pt-0 text-xs text-[#8fb0b8] leading-relaxed border-t border-[#1d3a4c]/50">
                    {faq.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <p className="fine text-[11.5px] text-[#8fb0b8] pt-2">
        Crypto assets are volatile and you can lose everything you put in. This page is not financial
        advice. Check the smart contract address and audit report before sending funds, and never
        share your seed phrase.
      </p>
    </div>
  );
};
