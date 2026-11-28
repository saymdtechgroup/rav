import React, { useEffect, useState } from 'react';
import {
  connectWithWalletProvider,
  getActiveWalletProvider,
  getDetectedWallets,
  isMobileBrowser,
  subscribeWalletDiscovery,
  SUPPORTED_WALLET_CATALOG,
  switchOrAddBscNetwork,
  type DetectedWallet,
  type Eip1193WalletProvider,
} from '../lib/walletProviders';

interface WalletConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  walletConnected: boolean;
  walletAddress: string;
  walletName: string;
  connectedChainId: number;
  targetChainId: number;
  bnbBalance: number;
  usdtBalance: number;
  ubtcBalance: number;
  onConnected: (
    provider: Eip1193WalletProvider,
    address: string,
    chainId: number,
    walletName: string
  ) => void;
  onNetworkSwitched: (chainId: number) => void;
  onDisconnect: () => void;
}

export const WalletConnectModal: React.FC<WalletConnectModalProps> = ({
  isOpen,
  onClose,
  walletConnected,
  walletAddress,
  walletName,
  connectedChainId,
  targetChainId,
  bnbBalance,
  usdtBalance,
  ubtcBalance,
  onConnected,
  onNetworkSwitched,
  onDisconnect,
}) => {
  const [detectedWallets, setDetectedWallets] = useState<DetectedWallet[]>([]);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [switchingNetwork, setSwitchingNetwork] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setDetectedWallets(getDetectedWallets());
    const unsub = subscribeWalletDiscovery(() => {
      setDetectedWallets(getDetectedWallets());
    });
    return () => unsub();
  }, [isOpen]);

  if (!isOpen) return null;

  const mobile = isMobileBrowser();
  const currentUrl = typeof window !== 'undefined' ? window.location.href : 'https://ubtcchain.tech';
  const expectedChain = targetChainId === 97 ? 97 : 56;
  const isCorrectNetwork = connectedChainId === expectedChain;

  const handleConnectDetected = async (wallet: DetectedWallet) => {
    setErrorMsg(null);
    setConnectingId(wallet.id);
    try {
      const { address, chainId } = await connectWithWalletProvider(wallet.provider, expectedChain);
      onConnected(wallet.provider, address, chainId, wallet.name);
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Wallet connection cancel hua ya reject kiya gaya. Dubara try karein.';
      setErrorMsg(msg);
    } finally {
      setConnectingId(null);
    }
  };

  const handleSwitchNetwork = async () => {
    const provider = getActiveWalletProvider();
    if (!provider) {
      setErrorMsg('Active wallet provider nahi mila. Pehle wallet reconnect karein.');
      return;
    }
    setErrorMsg(null);
    setSwitchingNetwork(true);
    try {
      const nextChainId = await switchOrAddBscNetwork(provider, expectedChain);
      onNetworkSwitched(nextChainId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network switch nahi ho paya.');
    } finally {
      setSwitchingNetwork(false);
    }
  };

  const handleCopyAddress = () => {
    if (!walletAddress) return;
    navigator.clipboard?.writeText(walletAddress);
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 2000);
  };

  const explorerBase = expectedChain === 97 ? 'https://testnet.bscscan.com' : 'https://bscscan.com';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#03050c]/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="bg-[#0b1f31] border border-[#1d3a4c] rounded-t-3xl sm:rounded-3xl w-full max-w-[460px] max-h-[92dvh] overflow-y-auto p-5 shadow-2xl space-y-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-modal-title"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="wallet-modal-title" className="text-lg font-bold text-white font-display">
              {walletConnected ? 'Connected Web3 Wallet' : 'Connect Real Web3 Wallet'}
            </h2>
            <p className="text-xs text-[#8fb0b8] mt-0.5">
              {walletConnected
                ? `${walletName || 'Web3 Wallet'} · BNB Smart Chain (BEP-20)`
                : 'MetaMask, Trust Wallet, Binance, OKX, Coinbase, SafePal, Bitget, Rabby ya kisi bhi EVM wallet se connect karein'}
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

        {/* Connected View */}
        {walletConnected && walletAddress ? (
          <div className="space-y-3">
            <div className="bg-[#081826] border border-[#34e0a1]/40 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#34e0a1] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#34e0a1] animate-pulse" />
                  <span>{walletName || 'Web3 Wallet'} Active</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono ${
                    isCorrectNetwork
                      ? 'bg-[#34e0a1]/15 text-[#34e0a1] border border-[#34e0a1]/30'
                      : 'bg-[#ffb347]/15 text-[#ffb347] border border-[#ffb347]/30'
                  }`}
                >
                  {connectedChainId === 56
                    ? 'BSC Mainnet (56)'
                    : connectedChainId === 97
                    ? 'BSC Testnet (97)'
                    : `Chain #${connectedChainId || '?'}`}
                </span>
              </div>

              <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                <code className="text-xs font-mono text-[#3ddbd0] break-all">{walletAddress}</code>
                <button
                  type="button"
                  onClick={handleCopyAddress}
                  className="px-2 py-1 rounded-lg bg-[#173246] hover:bg-[#1d3a4c] text-xs text-white font-semibold shrink-0 cursor-pointer"
                >
                  {copiedAddr ? '✓' : 'Copy'}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center font-mono">
                <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-xl p-2">
                  <span className="text-[10px] text-[#8fb0b8] block font-sans">BNB (Gas)</span>
                  <b className="text-xs text-white">{bnbBalance.toLocaleString('en-US', { maximumFractionDigits: 4 })}</b>
                </div>
                <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-xl p-2">
                  <span className="text-[10px] text-[#8fb0b8] block font-sans">BEP-20 USDT</span>
                  <b className="text-xs text-[#34e0a1]">{usdtBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>
                </div>
                <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-xl p-2">
                  <span className="text-[10px] text-[#8fb0b8] block font-sans">uBTC Ledger</span>
                  <b className="text-xs text-[#3ddbd0]">{ubtcBalance.toLocaleString('en-US')}</b>
                </div>
              </div>
            </div>

            {!isCorrectNetwork && (
              <button
                type="button"
                onClick={handleSwitchNetwork}
                disabled={switchingNetwork}
                className="w-full py-2.5 rounded-xl bg-[#ffb347] hover:brightness-110 text-[#04202a] font-bold text-xs transition-all cursor-pointer"
              >
                {switchingNetwork
                  ? 'Switching Network…'
                  : `Switch to ${expectedChain === 97 ? 'BSC Testnet (97)' : 'BNB Smart Chain (56)'}`}
              </button>
            )}

            <div className="flex items-center gap-2">
              <a
                href={`${explorerBase}/address/${walletAddress}`}
                target="_blank"
                rel="noreferrer"
                className="flex-1 text-center py-2.5 rounded-xl bg-[#173246] hover:bg-[#1d3a4c] text-[#3ddbd0] text-xs font-semibold border border-[#1d3a4c] transition-colors"
              >
                View on BscScan ↗
              </a>
              <button
                type="button"
                onClick={() => {
                  onDisconnect();
                  onClose();
                }}
                className="flex-1 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-bold transition-colors cursor-pointer"
              >
                Disconnect Wallet
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Detected Browser Extension Wallets (EIP-6963 + Injected) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-white">Detected in This Browser</span>
                <span className="text-[11px] text-[#34e0a1] font-mono">
                  {detectedWallets.length > 0 ? `${detectedWallets.length} Found` : 'None Detected'}
                </span>
              </div>

              {detectedWallets.length > 0 ? (
                <div className="space-y-2">
                  {detectedWallets.map((wallet) => (
                    <button
                      key={wallet.id}
                      type="button"
                      disabled={connectingId !== null}
                      onClick={() => void handleConnectDetected(wallet)}
                      className="w-full flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#0f2536] hover:bg-[#173246] border border-[#34e0a1]/40 transition-all cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {wallet.icon ? (
                          <img
                            src={wallet.icon}
                            alt={wallet.name}
                            className="w-8 h-8 rounded-xl object-contain bg-[#081826] p-1 shrink-0"
                          />
                        ) : (
                          <span className="w-8 h-8 rounded-xl bg-[#081826] border border-[#1d3a4c] grid place-items-center text-base shrink-0">
                            {wallet.badgeIcon}
                          </span>
                        )}
                        <div className="min-w-0">
                          <b className="text-sm text-white block truncate">{wallet.name}</b>
                          <span className="text-[11px] text-[#34e0a1] block">Ready · Click to Connect</span>
                        </div>
                      </div>
                      <span className="px-3 py-1 rounded-xl bg-[#0b7f86] text-white text-xs font-bold shrink-0">
                        {connectingId === wallet.id ? 'Connecting…' : 'Connect'}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="bg-[#081826] border border-[#ffb347]/35 rounded-2xl p-3 text-xs text-[#8fb0b8] space-y-1.5">
                  <b className="text-[#ffb347] block">Koi Web3 Wallet Extension Detect Nahi Hua</b>
                  <p className="leading-relaxed">
                    Is browser me MetaMask, Trust Wallet, OKX ya Binance Wallet extension install nahi hai. Koi fake/demo wallet connect nahi kiya jayega — niche se apna wallet install karein ya mobile par Wallet App DApp Browser me open karein.
                  </p>
                </div>
              )}
            </div>

            {/* Popular Wallets Directory (Desktop Install + Mobile Deep Links) */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-[#8fb0b8] block">
                {mobile ? 'Open in Mobile Wallet App (DApp Browser)' : 'Supported Wallets (Install or Open)'}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SUPPORTED_WALLET_CATALOG.map((item) => {
                  const matchedDetected = detectedWallets.find((dw) =>
                    item.matchKeywords.some((kw) => dw.name.toLowerCase().includes(kw))
                  );
                  if (matchedDetected) {
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={connectingId !== null}
                        onClick={() => void handleConnectDetected(matchedDetected)}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#0f2536] hover:bg-[#173246] border border-[#34e0a1]/40 text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="text-base shrink-0">{item.badgeIcon}</span>
                          <span className="text-xs font-semibold text-white truncate">{item.name}</span>
                        </span>
                        <span className="text-[10px] font-bold text-[#34e0a1] shrink-0">Installed</span>
                      </button>
                    );
                  }

                  const deepLink = item.getMobileDeepLink ? item.getMobileDeepLink(currentUrl) : '';
                  const targetHref = mobile && deepLink ? deepLink : item.installUrl;
                  const actionLabel = mobile && deepLink ? 'Open App ↗' : 'Install ↗';

                  return (
                    <a
                      key={item.id}
                      href={targetHref}
                      target={mobile && deepLink ? '_self' : '_blank'}
                      rel="noreferrer"
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#081826] hover:bg-[#0f2536] border border-[#1d3a4c] text-left transition-colors"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="text-base shrink-0">{item.badgeIcon}</span>
                        <span className="text-xs font-medium text-[#e6f4f5] truncate">{item.name}</span>
                      </span>
                      <span className="text-[10px] font-semibold text-[#3ddbd0] shrink-0">{actionLabel}</span>
                    </a>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-medium leading-relaxed">
            ⚠️ {errorMsg}
          </div>
        )}
      </div>
    </div>
  );
};
