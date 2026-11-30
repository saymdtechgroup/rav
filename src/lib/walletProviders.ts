export interface Eip1193WalletProvider {
  request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
  isMetaMask?: boolean;
  isTrust?: boolean;
  isTrustWallet?: boolean;
  isCoinbaseWallet?: boolean;
  isOkxWallet?: boolean;
  isBinance?: boolean;
  isRabby?: boolean;
  isSafePal?: boolean;
  isBitgetWallet?: boolean;
  isBitKeep?: boolean;
  isPhantom?: boolean;
  isBraveWallet?: boolean;
  isTokenPocket?: boolean;
  providers?: Eip1193WalletProvider[];
}

export interface DetectedWallet {
  id: string;
  name: string;
  rdns: string;
  icon?: string;
  badgeIcon: string;
  provider: Eip1193WalletProvider;
}

export interface SupportedWalletCatalogItem {
  id: string;
  name: string;
  badgeIcon: string;
  matchKeywords: string[];
  installUrl: string;
  getMobileDeepLink?: (currentUrl: string) => string;
}

interface Eip6963ProviderDetail {
  info: {
    uuid: string;
    name: string;
    icon: string;
    rdns: string;
  };
  provider: Eip1193WalletProvider;
}

let activeProvider: Eip1193WalletProvider | null = null;
const eip6963Registry = new Map<string, DetectedWallet>();
let eip6963Initialized = false;
const listeners = new Set<() => void>();

export function getActiveWalletProvider(): Eip1193WalletProvider | null {
  if (activeProvider) return activeProvider;
  if (typeof window !== 'undefined') {
    const win = window as unknown as { ethereum?: Eip1193WalletProvider };
    if (win.ethereum) return win.ethereum;
  }
  return null;
}

export function setActiveWalletProvider(provider: Eip1193WalletProvider | null) {
  activeProvider = provider;
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
}

export const SUPPORTED_WALLET_CATALOG: SupportedWalletCatalogItem[] = [
  {
    id: 'metamask',
    name: 'MetaMask',
    badgeIcon: '🦊',
    matchKeywords: ['metamask'],
    installUrl: 'https://metamask.io/download/',
    getMobileDeepLink: (url) => {
      const cleaned = url.replace(/^https?:\/\//i, '');
      return `https://metamask.app.link/dapp/${cleaned}`;
    },
  },
  {
    id: 'trust',
    name: 'Trust Wallet',
    badgeIcon: '🛡️',
    matchKeywords: ['trust'],
    installUrl: 'https://trustwallet.com/download',
    getMobileDeepLink: (url) =>
      `https://link.trustwallet.com/open_url?coin_id=20000714&url=${encodeURIComponent(url)}`,
  },
  {
    id: 'binance',
    name: 'Binance Wallet',
    badgeIcon: '🟡',
    matchKeywords: ['binance'],
    installUrl: 'https://www.binance.com/en/web3wallet',
  },
  {
    id: 'okx',
    name: 'OKX Wallet',
    badgeIcon: '⚫',
    matchKeywords: ['okx', 'okex'],
    installUrl: 'https://www.okx.com/web3',
    getMobileDeepLink: (url) => `okx://wallet/dapp/url?dappUrl=${encodeURIComponent(url)}`,
  },
  {
    id: 'coinbase',
    name: 'Coinbase Wallet',
    badgeIcon: '🔵',
    matchKeywords: ['coinbase'],
    installUrl: 'https://www.coinbase.com/wallet',
    getMobileDeepLink: (url) => `https://go.cb-wallet.com/dapp?url=${encodeURIComponent(url)}`,
  },
  {
    id: 'safepal',
    name: 'SafePal',
    badgeIcon: '🔐',
    matchKeywords: ['safepal'],
    installUrl: 'https://www.safepal.com/download',
  },
  {
    id: 'bitget',
    name: 'Bitget Wallet',
    badgeIcon: '💠',
    matchKeywords: ['bitget', 'bitkeep'],
    installUrl: 'https://web3.bitget.com/',
    getMobileDeepLink: (url) => `https://bkcode.vip?action=dapp&url=${encodeURIComponent(url)}`,
  },
  {
    id: 'rabby',
    name: 'Rabby Wallet',
    badgeIcon: '🐇',
    matchKeywords: ['rabby'],
    installUrl: 'https://rabby.io/',
  },
  {
    id: 'phantom',
    name: 'Phantom',
    badgeIcon: '👻',
    matchKeywords: ['phantom'],
    installUrl: 'https://phantom.app/',
  },
];

function inferWalletNameAndBadge(provider: Eip1193WalletProvider): { name: string; badgeIcon: string; rdns: string } {
  if (provider.isTrust || provider.isTrustWallet) {
    return { name: 'Trust Wallet', badgeIcon: '🛡️', rdns: 'com.trustwallet.app' };
  }
  if (provider.isOkxWallet) {
    return { name: 'OKX Wallet', badgeIcon: '⚫', rdns: 'com.okex.wallet' };
  }
  if (provider.isBinance) {
    return { name: 'Binance Wallet', badgeIcon: '🟡', rdns: 'com.binance.wallet' };
  }
  if (provider.isCoinbaseWallet) {
    return { name: 'Coinbase Wallet', badgeIcon: '🔵', rdns: 'com.coinbase.wallet' };
  }
  if (provider.isRabby) {
    return { name: 'Rabby Wallet', badgeIcon: '🐇', rdns: 'io.rabby' };
  }
  if (provider.isSafePal) {
    return { name: 'SafePal', badgeIcon: '🔐', rdns: 'io.safepal' };
  }
  if (provider.isBitgetWallet || provider.isBitKeep) {
    return { name: 'Bitget Wallet', badgeIcon: '💠', rdns: 'com.bitget.web3' };
  }
  if (provider.isPhantom) {
    return { name: 'Phantom', badgeIcon: '👻', rdns: 'app.phantom' };
  }
  if (provider.isBraveWallet) {
    return { name: 'Brave Wallet', badgeIcon: '🦁', rdns: 'com.brave.wallet' };
  }
  if (provider.isTokenPocket) {
    return { name: 'TokenPocket', badgeIcon: '💎', rdns: 'pro.tokenpocket' };
  }
  if (provider.isMetaMask) {
    return { name: 'MetaMask', badgeIcon: '🦊', rdns: 'io.metamask' };
  }
  return { name: 'Web3 Browser Wallet', badgeIcon: '👛', rdns: 'injected.ethereum' };
}

function getBadgeForName(name: string): string {
  const lower = name.toLowerCase();
  const match = SUPPORTED_WALLET_CATALOG.find((c) => c.matchKeywords.some((k) => lower.includes(k)));
  return match?.badgeIcon || '👛';
}

export function initWalletDiscovery() {
  if (typeof window === 'undefined' || eip6963Initialized) return;
  eip6963Initialized = true;

  const onAnnounce = (event: Event) => {
    const customEvent = event as CustomEvent<Eip6963ProviderDetail>;
    const detail = customEvent?.detail;
    if (!detail?.provider || typeof detail.provider.request !== 'function') return;
    const id = detail.info.rdns || detail.info.uuid || detail.info.name;
    eip6963Registry.set(id, {
      id,
      name: detail.info.name || 'Web3 Wallet',
      rdns: detail.info.rdns || id,
      icon: detail.info.icon,
      badgeIcon: getBadgeForName(detail.info.name || ''),
      provider: detail.provider,
    });
    listeners.forEach((cb) => cb());
  };

  window.addEventListener('eip6963:announceProvider', onAnnounce);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

export function subscribeWalletDiscovery(cb: () => void): () => void {
  initWalletDiscovery();
  listeners.add(cb);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('eip6963:requestProvider'));
  }
  return () => {
    listeners.delete(cb);
  };
}

export function getDetectedWallets(): DetectedWallet[] {
  initWalletDiscovery();
  const results: DetectedWallet[] = Array.from(eip6963Registry.values());
  const seenProviders = new Set<Eip1193WalletProvider>(results.map((r) => r.provider));
  const seenNames = new Set<string>(results.map((r) => r.name.toLowerCase()));

  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      ethereum?: Eip1193WalletProvider;
      trustwallet?: Eip1193WalletProvider;
      BinanceChain?: Eip1193WalletProvider;
      okxwallet?: Eip1193WalletProvider;
      phantom?: { ethereum?: Eip1193WalletProvider };
      bitkeep?: { ethereum?: Eip1193WalletProvider };
    };

    const candidates: Array<{ provider?: Eip1193WalletProvider; forcedName?: string; forcedBadge?: string; forcedRdns?: string }> = [];

    if (win.ethereum) {
      if (Array.isArray(win.ethereum.providers) && win.ethereum.providers.length > 0) {
        for (const p of win.ethereum.providers) {
          candidates.push({ provider: p });
        }
      }
      candidates.push({ provider: win.ethereum });
    }
    if (win.trustwallet) {
      candidates.push({ provider: win.trustwallet, forcedName: 'Trust Wallet', forcedBadge: '🛡️', forcedRdns: 'com.trustwallet.app' });
    }
    if (win.BinanceChain) {
      candidates.push({ provider: win.BinanceChain, forcedName: 'Binance Wallet', forcedBadge: '🟡', forcedRdns: 'com.binance.wallet' });
    }
    if (win.okxwallet) {
      candidates.push({ provider: win.okxwallet, forcedName: 'OKX Wallet', forcedBadge: '⚫', forcedRdns: 'com.okex.wallet' });
    }
    if (win.phantom?.ethereum) {
      candidates.push({ provider: win.phantom.ethereum, forcedName: 'Phantom', forcedBadge: '👻', forcedRdns: 'app.phantom' });
    }
    if (win.bitkeep?.ethereum) {
      candidates.push({ provider: win.bitkeep.ethereum, forcedName: 'Bitget Wallet', forcedBadge: '💠', forcedRdns: 'com.bitget.web3' });
    }

    for (const item of candidates) {
      const p = item.provider;
      if (!p || typeof p.request !== 'function') continue;
      if (seenProviders.has(p)) continue;

      const inferred = inferWalletNameAndBadge(p);
      const name = item.forcedName || inferred.name;
      const rdns = item.forcedRdns || inferred.rdns;
      if (seenNames.has(name.toLowerCase())) continue;

      seenProviders.add(p);
      seenNames.add(name.toLowerCase());
      results.push({
        id: rdns,
        name,
        rdns,
        badgeIcon: item.forcedBadge || inferred.badgeIcon,
        provider: p,
      });
    }
  }

  return results;
}

export async function switchOrAddBscNetwork(
  provider: Eip1193WalletProvider,
  targetChainId: number = 56
): Promise<number> {
  const isTestnet = targetChainId === 97;
  const targetNum = isTestnet ? 97 : 56;
  const hexChainId = isTestnet ? '0x61' : '0x38';

  try {
    const rawChain = (await provider.request({ method: 'eth_chainId' })) as string | number;
    const currentNum = typeof rawChain === 'string' && !rawChain.startsWith('0x')
      ? Number(rawChain)
      : Number(rawChain);
    if (currentNum === targetNum) {
      return targetNum;
    }
  } catch {
    // proceed to switch
  }

  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: hexChainId }],
    });
    return targetNum;
  } catch (err) {
    const anyErr = err as {
      code?: number;
      message?: string;
      error?: { code?: number; message?: string };
      info?: { error?: { code?: number; message?: string } };
      data?: { message?: string };
    };
    const code = anyErr?.code ?? anyErr?.error?.code ?? anyErr?.info?.error?.code;
    const rawMsg = String(
      anyErr?.message || anyErr?.error?.message || anyErr?.info?.error?.message || anyErr?.data?.message || ''
    );
    let serialized = '';
    try {
      serialized = JSON.stringify(err) || '';
    } catch {
      serialized = '';
    }
    const msg = `${rawMsg} ${serialized}`.toLowerCase();
    if (code === 4001 || msg.includes('user rejected') || msg.includes('user denied')) {
      throw new Error('Network switch cancelled in wallet.');
    }

    const shouldTryAdd =
      code === 4902 ||
      code === -32603 ||
      msg.includes('4902') ||
      msg.includes('unrecognized chain') ||
      msg.includes('unknown chain') ||
      msg.includes('try adding') ||
      msg.includes('not added');

    if (shouldTryAdd) {
      try {
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [
            isTestnet
              ? {
                  chainId: '0x61',
                  chainName: 'BNB Smart Chain Testnet',
                  nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
                  rpcUrls: ['https://data-seed-prebsc-1-s1.binance.org:8545/'],
                  blockExplorerUrls: ['https://testnet.bscscan.com'],
                }
              : {
                  chainId: '0x38',
                  chainName: 'BNB Smart Chain Mainnet',
                  nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
                  rpcUrls: ['https://bsc-dataseed.binance.org/'],
                  blockExplorerUrls: ['https://bscscan.com'],
                },
          ],
        });
        return targetNum;
      } catch (addErr) {
        const addMsg = String((addErr as { message?: string })?.message || '').toLowerCase();
        if (addMsg.includes('unrecognized chain') || addMsg.includes('unsupported')) {
          throw new Error(
            'Trust Wallet browser needs manual network switch: tap the top-right (⋯) menu -> EVM Network -> select BNB Smart Chain.'
          );
        }
        throw addErr;
      }
    }
    throw err;
  }
}

export async function connectWithWalletProvider(
  provider: Eip1193WalletProvider,
  targetChainId: number = 56
): Promise<{ address: string; chainId: number }> {
  const rawAccounts = (await provider.request({
    method: 'eth_requestAccounts',
  })) as string[] | undefined;

  const firstAccount = Array.isArray(rawAccounts) ? String(rawAccounts[0] || '').trim() : '';
  if (!/^0x[a-fA-F0-9]{40}$/.test(firstAccount)) {
    throw new Error('Wallet did not return a valid EVM address.');
  }

  setActiveWalletProvider(provider);

  let connectedChainId = targetChainId;
  try {
    const rawChain = (await provider.request({ method: 'eth_chainId' })) as string | number;
    const parsedChain = typeof rawChain === 'string' ? parseInt(rawChain, 16) : Number(rawChain);
    if (Number.isFinite(parsedChain) && parsedChain > 0) {
      connectedChainId = parsedChain;
    }
    if (connectedChainId !== (targetChainId === 97 ? 97 : 56)) {
      connectedChainId = await switchOrAddBscNetwork(provider, targetChainId);
    }
  } catch {
    // Keep wallet connected even if user skipped automatic BSC switch
  }

  return { address: firstAccount, chainId: connectedChainId };
}
