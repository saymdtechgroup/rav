import React, { useState } from 'react';
import { PHASES, SellPlan, UserProfile } from '../types/presale';

interface ScreenProfileProps {
  walletConnected: boolean;
  walletAddress: string;
  onToggleWallet: () => void;
  sellPlan: SellPlan;
  curPhase: number;
  userProfile: UserProfile;
  onUpdateProfile: (name: string, email: string) => void;
  onOpenPlan: () => void;
  authEmail?: string | null;
  isAnonymous?: boolean;
  onSignInGoogle?: () => void;
  onSignOutGoogle?: () => void;
}

export const ScreenProfile: React.FC<ScreenProfileProps> = ({
  walletConnected,
  walletAddress,
  onToggleWallet,
  sellPlan,
  curPhase,
  userProfile,
  onUpdateProfile,
  onOpenPlan,
  authEmail,
  isAnonymous = false,
  onSignInGoogle,
  onSignOutGoogle,
}) => {
  const [nameInput, setNameInput] = useState(userProfile.name);
  const [emailInput, setEmailInput] = useState(userProfile.email);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  // Calculations
  const held = sellPlan.tokensHeld;
  const buyPrice = sellPlan.buyPrice;
  const totalCost = held * buyPrice;
  const boughtPhase = sellPlan.boughtPhase ?? 0;

  // Plan allocations
  const qLive = sellPlan.sellLive ?? Math.round(held * 0.1);
  const qPhase2 = boughtPhase < 1 ? (sellPlan.sellPhase2 ?? 0) : 0;
  const qPhase3 = boughtPhase < 2 ? (sellPlan.sellPhase3 ?? 0) : 0;
  const qPhase4 = boughtPhase < 3 ? (sellPlan.sellPhase4 ?? 0) : 0;
  const qListing = sellPlan.sellListing ?? 0;

  const effectiveListingPrice = sellPlan.listingPrice >= 100 && sellPlan.listingPrice !== 5000 ? sellPlan.listingPrice : 312.5;
  const livePrice = PHASES[boughtPhase]?.price || 0.50;
  const vLive = qLive * livePrice;
  const vPhase2 = qPhase2 * PHASES[1].price;
  const vPhase3 = qPhase3 * PHASES[2].price;
  const vPhase4 = qPhase4 * PHASES[3].price;
  const vListing = qListing * effectiveListingPrice;

  const totalAssigned = qLive + qPhase2 + qPhase3 + qPhase4 + qListing;
  const totalProceeds = vLive + vPhase2 + vPhase3 + vPhase4 + vListing;
  const costSold = totalAssigned * buyPrice;
  const netReturn = totalProceeds - costSold;
  const pctReturn = costSold > 0 ? (netReturn / costSold) * 100 : 0;
  const unassigned = Math.max(0, held - totalAssigned);

  // Split percentages
  const pctLive = held > 0 ? Math.min(100, (qLive / held) * 100) : 0;
  const pctP2 = held > 0 && boughtPhase < 1 ? Math.min(100, (qPhase2 / held) * 100) : 0;
  const pctP3 = held > 0 && boughtPhase < 2 ? Math.min(100, (qPhase3 / held) * 100) : 0;
  const pctP4 = held > 0 && boughtPhase < 3 ? Math.min(100, (qPhase4 / held) * 100) : 0;
  const pctList = held > 0 ? Math.min(100, (qListing / held) * 100) : 0;
  const pctUn = held > 0 ? Math.min(100, (unassigned / held) * 100) : 0;

  const handleCopyWallet = () => {
    if (!walletConnected) {
      setStatusMsg({ text: 'Connect your wallet first.', isError: true });
      return;
    }
    navigator.clipboard.writeText(walletAddress);
    setCopied(true);
    setStatusMsg({ text: 'Address copied to clipboard.', isError: false });
    setTimeout(() => setCopied(false), 2500);
  };

  const handleSaveDetails = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile(nameInput, emailInput);
    setStatusMsg({ text: 'Details saved to your wallet record.', isError: false });
    setTimeout(() => setStatusMsg(null), 3000);
  };

  const getPhaseStatus = (i: number) => {
    if (i < curPhase) return 'done';
    if (i === curPhase) return 'live';
    return 'lock';
  };

  return (
    <div className="flex-1 p-4 pb-6 overflow-y-auto space-y-4">
      {/* Wallet-First Cloud Sync Card */}
      <div className="card bg-gradient-to-r from-[#0b2638] to-[#0f2536] border border-[#34e0a1]/35 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <b className="text-sm text-white font-semibold block">
            {authEmail
              ? `Cloud Sync Active · ${authEmail}`
              : isAnonymous
              ? 'Wallet Sync Active (No Gmail Required)'
              : 'Connect Wallet for Automatic Ledger Sync'}
          </b>
          <small className="text-xs text-[#8fb0b8] block mt-0.5">
            {isAnonymous
              ? walletConnected && walletAddress
                ? `Web3 wallet session (${walletAddress.slice(0, 6)}…${walletAddress.slice(-4)}) auto-saves buys, locked plans & referrals.`
                : 'Anonymous ledger session active — connect your Web3 wallet to bind your address.'
              : 'MetaMask, Trust Wallet, Binance, OKX & all EVM wallets sync automatically without Gmail.'}
          </small>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {authEmail ? (
            <button
              type="button"
              onClick={onSignOutGoogle}
              className="px-3 py-2 rounded-xl bg-[#173246] hover:bg-[#1d3a4c] text-[#8fb0b8] hover:text-white text-xs font-semibold border border-[#1d3a4c] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign Out
            </button>
          ) : (
            onSignInGoogle && (
              <button
                type="button"
                onClick={onSignInGoogle}
                className="px-3 py-2 rounded-xl bg-[#173246] hover:bg-[#1d3a4c] text-[#3ddbd0] text-xs font-semibold border border-[#1d3a4c] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Google Backup (Optional)
              </button>
            )
          )}
        </div>
      </div>

      {/* Wallet Connect Banner if disconnected */}
      {!walletConnected && (
        <div className="card cta2 bg-gradient-to-br from-[#0b7f86]/30 to-[#0f2536] border border-[#3ddbd0]/35 rounded-2xl p-4 flex flex-col gap-2">
          <b className="text-base text-white font-semibold">Connect your wallet</b>
          <small className="text-xs text-[#8fb0b8]">
            Connect to view your genuine on-chain uBTC holdings, queue positions, and rewards.
          </small>
          <button
            type="button"
            onClick={onToggleWallet}
            className="btn w-full bg-[#0b7f86] hover:brightness-110 active:scale-[0.99] text-white rounded-xl py-2.5 font-semibold text-sm transition-all shadow-md cursor-pointer mt-1"
          >
            Connect wallet
          </button>
        </div>
      )}

      {/* Profile Hero Card */}
      <div className="phero relative bg-[#0f2536] border border-[#1d3a4c] rounded-3xl overflow-hidden text-center pb-5 pt-0 px-4">
        {/* Banner */}
        <div className="pban h-24 -mx-4 relative bg-gradient-to-r from-[#0b6670] to-[#0b2f46]">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_30%,rgba(61,219,208,0.55),transparent_55%),radial-gradient(circle_at_85%_10%,rgba(52,224,161,0.35),transparent_50%)]" />
        </div>

        {/* Orbit Avatar */}
        <div className="pavw relative" title="User Name Initial Avatar">
          <div className="pav">
            <span>{nameInput ? nameInput.charAt(0).toUpperCase() : '👤'}</span>
          </div>
        </div>

        <b className="pn text-2xl font-bold text-white font-display block mt-1">
          {nameInput || 'Investor'}
        </b>
        <small className="text-[11px] text-[#8fb0b8] block">
          Profile Avatar (Initial letter of your name)
        </small>

        {/* Short address chip */}
        <div className="my-2">
          {walletConnected ? (
            <span className="pw inline-flex items-center gap-2 bg-[#0b1f31] border border-[#1d3a4c] rounded-full py-1 px-3">
              <code className="text-xs text-[#3ddbd0] font-mono">
                {walletAddress.slice(0, 6)}…{walletAddress.slice(-4)}
              </code>
              <button
                type="button"
                onClick={handleCopyWallet}
                className="w-6 h-6 rounded-full bg-[#173246] hover:bg-[#3ddbd0] hover:text-[#04202a] text-[#8fb0b8] grid place-items-center text-xs transition-colors cursor-pointer"
                aria-label="Copy wallet address"
              >
                {copied ? '✓' : '⧉'}
              </button>
            </span>
          ) : (
            <span className="text-xs text-[#8fb0b8] block">Wallet not connected</span>
          )}
        </div>

        <span
          className={`pill inline-block px-3 py-0.5 rounded-full text-xs font-semibold ${
            walletConnected ? 'live bg-[#34e0a1]/15 text-[#34e0a1]' : 'bg-[#173246] text-[#8fb0b8]'
          }`}
        >
          {walletConnected ? 'Connected' : 'Not connected'}
        </span>
      </div>

      {/* KPI Stats Grid */}
      <div className="kpis grid grid-cols-3 gap-2">
        <div className="kpi bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3 text-center">
          <small className="block text-[11px] text-[#8fb0b8]">Tokens held</small>
          <b className="block text-sm sm:text-base font-bold text-white font-display mt-0.5">
            {held.toLocaleString('en-US')} uBTC
          </b>
        </div>
        <div className="kpi bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3 text-center">
          <small className="block text-[11px] text-[#8fb0b8]">Invested</small>
          <b className="block text-sm sm:text-base font-bold text-white font-display mt-0.5">
            ${totalCost.toLocaleString('en-US', { maximumFractionDigits: 2 })}
          </b>
        </div>
        <div className="kpi bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3 text-center">
          <small className="block text-[11px] text-[#8fb0b8]">Proj. Total Payout</small>
          <b className="block text-sm sm:text-base font-bold text-[#34e0a1] font-display mt-0.5">
            ${totalProceeds.toLocaleString('en-US', { maximumFractionDigits: 2 })}
          </b>
        </div>
      </div>

      {/* Projected Net Return Card */}
      <div className="card ret bg-gradient-to-b from-[#0b7f86]/25 to-[#0f2536] border border-[#3ddbd0]/30 rounded-2xl p-4">
        <div className="rl text-xs text-[#8fb0b8] flex flex-wrap items-center justify-between gap-1">
          <span>Projected Net Profit (Excl. Invested Capital)</span>
          <span className="text-[11px] font-mono text-[#3ddbd0]">
            ${totalProceeds.toLocaleString('en-US', { maximumFractionDigits: 2 })} − $
            {costSold.toLocaleString('en-US', { maximumFractionDigits: 2 })} invested
          </span>
        </div>
        <div
          className={`pnet font-display font-extrabold text-3xl mt-1.5 ${
            netReturn >= 0 ? 'text-[#34e0a1]' : 'text-[#ff5f6d]'
          }`}
        >
          {netReturn < 0 ? '−' : '+'}$
          {Math.abs(netReturn).toLocaleString('en-US', { maximumFractionDigits: 2 })}
        </div>
        <small className="block text-xs text-[#8fb0b8] mt-0.5">
          Pure profit after deducting your ${costSold.toLocaleString('en-US', { maximumFractionDigits: 2 })} invested amount ({pctReturn >= 0 ? '+' : '−'}
          {Math.round(Math.abs(pctReturn)).toLocaleString('en-US')}% projected, not guaranteed)
        </small>

        {/* Proportional Split Bar */}
        <div className="split flex h-3.5 rounded-full overflow-hidden bg-[#173246] my-3">
          <i
            style={{ width: `${pctLive}%`, backgroundColor: '#34e0a1' }}
            className="block h-full transition-all duration-300"
            title={`Live Sale: ${qLive} uBTC (${pctLive.toFixed(0)}%)`}
          />
          {boughtPhase < 1 && (
            <i
              style={{ width: `${pctP2}%`, backgroundColor: '#3ddbd0' }}
              className="block h-full transition-all duration-300"
              title={`Phase 2: ${qPhase2} uBTC (${pctP2.toFixed(0)}%)`}
            />
          )}
          {boughtPhase < 2 && (
            <i
              style={{ width: `${pctP3}%`, backgroundColor: '#3fc1ff' }}
              className="block h-full transition-all duration-300"
              title={`Phase 3: ${qPhase3} uBTC (${pctP3.toFixed(0)}%)`}
            />
          )}
          {boughtPhase < 3 && (
            <i
              style={{ width: `${pctP4}%`, backgroundColor: '#a78bfa' }}
              className="block h-full transition-all duration-300"
              title={`Phase 4: ${qPhase4} uBTC (${pctP4.toFixed(0)}%)`}
            />
          )}
          <i
            style={{ width: `${pctList}%`, backgroundColor: '#ffb347' }}
            className="block h-full transition-all duration-300"
            title={`Listing: ${qListing} uBTC (${pctList.toFixed(0)}%)`}
          />
          {pctUn > 0 && (
            <i
              style={{ width: `${pctUn}%`, backgroundColor: '#3a5568' }}
              className="block h-full transition-all duration-300"
              title={`Unassigned: ${unassigned} uBTC`}
            />
          )}
        </div>

        {/* Legend */}
        <div className="lgd flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-[#8fb0b8] mb-3">
          <span className="flex items-center gap-1.5">
            <i className="w-2 h-2 rounded-sm bg-[#34e0a1] inline-block" /> Live ({pctLive.toFixed(0)}%)
          </span>
          {boughtPhase < 1 && (
            <span className="flex items-center gap-1.5">
              <i className="w-2 h-2 rounded-sm bg-[#3ddbd0] inline-block" /> Phase 2 ({pctP2.toFixed(0)}%)
            </span>
          )}
          {boughtPhase < 2 && (
            <span className="flex items-center gap-1.5">
              <i className="w-2 h-2 rounded-sm bg-[#3fc1ff] inline-block" /> Phase 3 ({pctP3.toFixed(0)}%)
            </span>
          )}
          {boughtPhase < 3 && (
            <span className="flex items-center gap-1.5">
              <i className="w-2 h-2 rounded-sm bg-[#a78bfa] inline-block" /> Phase 4 ({pctP4.toFixed(0)}%)
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <i className="w-2 h-2 rounded-sm bg-[#ffb347] inline-block" /> Listing ({pctList.toFixed(0)}%)
          </span>
          {pctUn > 0 && (
            <span className="flex items-center gap-1.5">
              <i className="w-2 h-2 rounded-sm bg-[#3a5568] inline-block" /> Unassigned
            </span>
          )}
        </div>

        {/* Allocation breakdown rows */}
        <div className="space-y-1.5 text-xs text-[#8fb0b8] pt-1 border-t border-[#1d3a4c]/60">
          <div className="flex justify-between">
            <span>Live Sale Allotment (Max 10%)</span>
            <b className="text-[#34e0a1] font-mono">{qLive.toLocaleString('en-US')} uBTC (${vLive.toLocaleString('en-US', { maximumFractionDigits: 0 })})</b>
          </div>
          <div className="flex justify-between">
            <span>Future Phases Queued</span>
            <b className="text-white font-mono">{(totalAssigned - qLive).toLocaleString('en-US')} uBTC</b>
          </div>
          <div className="flex justify-between">
            <span>Total Assigned to Sale</span>
            <b className="text-white font-mono">{Math.min(totalAssigned, held).toLocaleString('en-US')} uBTC</b>
          </div>
          <div className="flex justify-between">
            <span>Not assigned yet</span>
            <b className="text-white font-mono">{unassigned.toLocaleString('en-US')} uBTC</b>
          </div>
        </div>
      </div>

      {/* Your Journey Timeline */}
      <div>
        <div className="flex justify-between items-center mb-2.5">
          <h3 className="text-base font-bold text-white font-display flex items-center gap-2">
            <span>Your journey</span>
            {sellPlan.planLocked && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#ffd700]/20 text-[#ffd700] border border-[#ffd700]/40 font-mono">
                🔒 Locked
              </span>
            )}
          </h3>
          <button
            type="button"
            onClick={onOpenPlan}
            className={`text-xs hover:underline cursor-pointer ${
              sellPlan.planLocked ? 'text-[#ffd700] font-semibold' : 'text-[#3ddbd0]'
            }`}
          >
            {sellPlan.planLocked ? '🔒 View Locked Plan' : 'Edit plan'}
          </button>
        </div>

        <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-4">
          <div className="tl pl-2">
            {/* Bought phase */}
            <div className="ti done">
              <div className="tt flex justify-between items-center gap-2">
                <b className="text-sm font-semibold text-white">Bought · Phase {boughtPhase + 1}</b>
                <span className="pill done text-[11px] px-2 py-0.5 rounded-full bg-[#3ddbd0]/15 text-[#3ddbd0] font-semibold">
                  Done
                </span>
              </div>
              <small className="text-xs text-[#8fb0b8] block mt-0.5">
                {held.toLocaleString('en-US')} uBTC × ${buyPrice.toFixed(2)}
              </small>
              <div className="tv font-bold text-xs text-white mt-1">
                ${totalCost.toLocaleString('en-US', { maximumFractionDigits: 2 })} invested
              </div>
            </div>

            {/* Live Sale (Max 10% Cap) */}
            <div className="ti live">
              <div className="tt flex justify-between items-center gap-2">
                <b className="text-sm font-semibold text-white">Live Phase Sale (Max 10% Cap)</b>
                <span className="pill live text-[11px] px-2 py-0.5 rounded-full bg-[#34e0a1]/15 text-[#34e0a1] font-semibold">
                  Active Live
                </span>
              </div>
              <small className="text-xs text-[#8fb0b8] block mt-0.5">
                {qLive.toLocaleString('en-US')} uBTC ({pctLive.toFixed(0)}%) × ${livePrice.toFixed(2)}
              </small>
              <div className="tv font-bold text-xs text-white mt-1">
                ${vLive.toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </div>
            </div>

            {/* Sell in Phase 2 (if bought in Phase 1) */}
            {boughtPhase < 1 && (
              <div
                className={`ti ${
                  getPhaseStatus(1) === 'live'
                    ? 'live'
                    : getPhaseStatus(1) === 'done'
                    ? 'done'
                    : ''
                }`}
              >
                <div className="tt flex justify-between items-center gap-2">
                  <b className="text-sm font-semibold text-white">Sell in Phase 2</b>
                  {getPhaseStatus(1) === 'live' ? (
                    <span className="pill live text-[11px] px-2 py-0.5 rounded-full bg-[#34e0a1]/15 text-[#34e0a1] font-semibold">
                      Open
                    </span>
                  ) : getPhaseStatus(1) === 'done' ? (
                    <span className="pill done text-[11px] px-2 py-0.5 rounded-full bg-[#3ddbd0]/15 text-[#3ddbd0] font-semibold">
                      Closed
                    </span>
                  ) : (
                    <span className="pill text-[11px] px-2 py-0.5 rounded-full bg-[#173246] text-[#8fb0b8] font-semibold">
                      Locked
                    </span>
                  )}
                </div>
                <small className="text-xs text-[#8fb0b8] block mt-0.5">
                  {qPhase2.toLocaleString('en-US')} uBTC × $2.50
                  {getPhaseStatus(1) === 'lock' ? ' · opens after Phase 1 closes' : ''}
                </small>
                <div className="tv font-bold text-xs text-white mt-1">
                  ${vPhase2.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                </div>
              </div>
            )}

            {/* Sell in Phase 3 */}
            {boughtPhase < 2 && (
              <div
                className={`ti ${
                  getPhaseStatus(2) === 'live'
                    ? 'live'
                    : getPhaseStatus(2) === 'done'
                    ? 'done'
                    : ''
                }`}
              >
                <div className="tt flex justify-between items-center gap-2">
                  <b className="text-sm font-semibold text-white">Sell in Phase 3</b>
                  {getPhaseStatus(2) === 'live' ? (
                    <span className="pill live text-[11px] px-2 py-0.5 rounded-full bg-[#34e0a1]/15 text-[#34e0a1] font-semibold">
                      Open
                    </span>
                  ) : getPhaseStatus(2) === 'done' ? (
                    <span className="pill done text-[11px] px-2 py-0.5 rounded-full bg-[#3ddbd0]/15 text-[#3ddbd0] font-semibold">
                      Closed
                    </span>
                  ) : (
                    <span className="pill text-[11px] px-2 py-0.5 rounded-full bg-[#173246] text-[#8fb0b8] font-semibold">
                      Locked
                    </span>
                  )}
                </div>
                <small className="text-xs text-[#8fb0b8] block mt-0.5">
                  {qPhase3.toLocaleString('en-US')} uBTC × $12.50
                  {getPhaseStatus(2) === 'lock' ? ' · opens after Phase 2 closes' : ''}
                </small>
                <div className="tv font-bold text-xs text-white mt-1">
                  ${vPhase3.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                </div>
              </div>
            )}

            {/* Sell in Phase 4 */}
            {boughtPhase < 3 && (
              <div
                className={`ti ${
                  getPhaseStatus(3) === 'live'
                    ? 'live'
                    : getPhaseStatus(3) === 'done'
                    ? 'done'
                    : ''
                }`}
              >
                <div className="tt flex justify-between items-center gap-2">
                  <b className="text-sm font-semibold text-white">Sell in Phase 4</b>
                  {getPhaseStatus(3) === 'live' ? (
                    <span className="pill live text-[11px] px-2 py-0.5 rounded-full bg-[#34e0a1]/15 text-[#34e0a1] font-semibold">
                      Open
                    </span>
                  ) : getPhaseStatus(3) === 'done' ? (
                    <span className="pill done text-[11px] px-2 py-0.5 rounded-full bg-[#3ddbd0]/15 text-[#3ddbd0] font-semibold">
                      Closed
                    </span>
                  ) : (
                    <span className="pill text-[11px] px-2 py-0.5 rounded-full bg-[#173246] text-[#8fb0b8] font-semibold">
                      Locked
                    </span>
                  )}
                </div>
                <small className="text-xs text-[#8fb0b8] block mt-0.5">
                  {qPhase4.toLocaleString('en-US')} uBTC × $62.50
                  {getPhaseStatus(3) === 'lock' ? ' · opens after Phase 3 closes' : ''}
                </small>
                <div className="tv font-bold text-xs text-white mt-1">
                  ${vPhase4.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                </div>
              </div>
            )}

            {/* Sell at listing */}
            <div className="ti">
              <div className="tt flex justify-between items-center gap-2">
                <b className="text-sm font-semibold text-white">Sell at listing</b>
                <span className="pill text-[11px] px-2 py-0.5 rounded-full bg-[#173246] text-[#8fb0b8] font-semibold">
                  {curPhase > 3 ? 'Next' : 'Later'}
                </span>
              </div>
              <small className="text-xs text-[#8fb0b8] block mt-0.5">
                {qListing.toLocaleString('en-US')} uBTC × ${effectiveListingPrice.toLocaleString('en-US')} · after presale
              </small>
              <div className="tv font-bold text-xs text-white mt-1">
                ${vListing.toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </div>
            </div>

            {/* Unassigned tokens */}
            {unassigned > 0 && (
              <div className="ti">
                <div className="tt flex justify-between items-center gap-2">
                  <b className="text-sm font-semibold text-[#8fb0b8]">Not assigned</b>
                </div>
                <small className="text-xs text-[#8fb0b8] block mt-0.5">
                  {unassigned.toLocaleString('en-US')} uBTC tokens stay in your cold storage wallet
                </small>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Personal Details Form */}
      <div>
        <h3 className="text-base font-bold text-white font-display mb-2.5">Personal details</h3>
        <form
          onSubmit={handleSaveDetails}
          className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-4 space-y-3"
        >
          <div>
            <label className="block text-xs text-[#8fb0b8] mb-1">Name</label>
            <div className="inp flex items-center bg-[#0b1f31] border border-[#1d3a4c] rounded-xl px-3 py-1 focus-within:border-[#3ddbd0]">
              <input
                type="text"
                value={nameInput}
                onChange={(e) => {
                  setNameInput(e.target.value);
                  onUpdateProfile(e.target.value, emailInput);
                }}
                placeholder="Your name"
                className="w-full bg-transparent border-0 text-white text-sm py-2 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#8fb0b8] mb-1">Email (optional)</label>
            <div className="inp flex items-center bg-[#0b1f31] border border-[#1d3a4c] rounded-xl px-3 py-1 focus-within:border-[#3ddbd0]">
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-transparent border-0 text-white text-sm py-2 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#8fb0b8] mb-1">Wallet address</label>
            <div className="wal bg-[#0b1f31] border border-[#1d3a4c] rounded-xl p-3 text-xs font-mono text-[#3ddbd0] break-all">
              {walletConnected ? walletAddress : 'Not connected. Connect your wallet to see your address.'}
            </div>
          </div>

          <button
            type="submit"
            className="btn w-full bg-[#0b7f86] hover:brightness-110 active:scale-[0.99] text-white rounded-xl py-3 font-semibold text-sm transition-all shadow-md cursor-pointer mt-1"
          >
            Save details
          </button>

          {statusMsg && (
            <p
              className={`text-xs text-center mt-2 ${
                statusMsg.isError ? 'text-[#ff5f6d]' : 'text-[#34e0a1]'
              }`}
            >
              {statusMsg.text}
            </p>
          )}
        </form>
      </div>

      {/* Security Tip */}
      <div className="sec flex gap-3 items-start bg-[#3ddbd0]/10 border border-[#3ddbd0]/25 rounded-2xl p-3 text-xs text-[#8fb0b8]">
        <span className="text-base select-none">🔒</span>
        <span>
          Never share your seed phrase or private key. uBTC official team will never ask for your recovery phrase.
        </span>
      </div>

      <p className="fine text-[11.5px] text-[#8fb0b8]">
        Returns shown here are projections based on your sell plan, the phase prices and the planned
        listing price. They are not guaranteed, and the price you actually sell at can differ. Your
        details are saved locally on this device.
      </p>
    </div>
  );
};
