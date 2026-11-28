import { BrowserProvider, Contract, Interface, type Eip1193Provider } from 'ethers';
import { getActiveWalletProvider } from './walletProviders';

export interface BscReserveTelemetry {
  networkLabel: string;
  chainId: number;
  rpcUsed: string;
  explorerBaseUrl: string;
  usdtDecimals: number;
  ubtcDecimals: number;
  withdrawalBNB: number | null;
  withdrawalUSDT: number | null;
  withdrawalUSDTAllowance: number | null;
  isUSDTAllowanceUnlimited: boolean;
  depositBNB: number | null;
  depositUSDT: number | null;
  depositUBTC: number | null;
  depositUBTCAllowance: number | null;
  isUBTCAllowanceUnlimited: boolean;
  fetchedAt: string;
  error?: string;
}

export interface UbtcOnChainAdminStatus {
  deployed: boolean;
  owner: string;
  treasuryWallet: string;
  presaleRouter: string;
  dexPair: string;
  publicTrading: boolean;
  privateTraderCount: number;
  depositExempt: boolean;
  traderStatuses: Record<string, boolean>;
  error?: string;
}

export const UBTC_ADMIN_ABI = [
  'function owner() view returns (address)',
  'function treasuryWallet() view returns (address)',
  'function presaleRouter() view returns (address)',
  'function dexPair() view returns (address)',
  'function publicTrading() view returns (bool)',
  'function privateTraderCount() view returns (uint256)',
  'function privateTrader(address) view returns (bool)',
  'function isExempt(address) view returns (bool)',
  'function setTreasury(address newTreasury) external',
  'function setExempt(address wallet, bool exempt) external',
  'function setPresaleRouter(address router) external',
  'function setDexPair(address pair) external',
  'function setPrivateTrader(address wallet, bool enabled) external',
  'function openPublicTrading() external',
];

const ubtcIface = new Interface(UBTC_ADMIN_ABI);

export interface RouterPhaseSalesBreakdown {
  phase: number;
  priceUSD: number;
  companyCapUBTC: number;
  companySoldUBTC: number;
  userQueuedRemainingUBTC: number;
  userSoldUBTC: number;
  companyRaisedUSDT: number;
  userSalesUSDT: number;
  totalVolumeUSDT: number;
}

export interface RouterSalesAnalytics {
  deployed: boolean;
  activePhase: number;
  companySoldTotalUBTC: number;
  userSoldTotalUBTC: number;
  companyRaisedTotalUSDT: number;
  userSalesTotalUSDT: number;
  referralPaidTotalUSDT: number;
  poolUSDT: number;
  phases: RouterPhaseSalesBreakdown[];
  error?: string;
}

export interface RouterMlmRulesStatus {
  deployed: boolean;
  mlmEnabled: boolean;
  minBuyUSD: number;
  minSelfInvestUSD: number;
  l1Percent: number;
  onFullVolume: boolean;
  error?: string;
}

const ROUTER_TRACKER_ABI = [
  'function getAdminSalesTracker() view returns (uint8 activePhase, uint256 companySoldTotalUBTC, uint256 userSoldTotalUBTC, uint256 companyRaisedTotalUSDT, uint256 userSalesTotalUSDT, uint256 referralPaidTotalUSDT, uint256 poolUSDT)',
  'function getPhaseBreakdown(uint8 phase) view returns (uint256 priceUSD18, uint256 companyCapUBTC, uint256 companySoldUBTC, uint256 userQueuedRemainingUBTC, uint256 userSoldUBTC, uint256 companyRaisedUSDT, uint256 userSalesUSDT, uint256 totalVolumeUSDT)',
  'function getMlmRules() view returns (bool enabled, uint256 minBuy18, uint256 minSelfInvest18, uint256 l1Bps, bool onFullVolume)',
  'function setMlmRules(bool _mlmEnabled, uint256 _minBuyUSD18, uint256 _minSelfInvestForMLMUSD18, uint256 _l1ReferralBps, bool _l1CommissionOnFullVolume) external',
];

const routerTrackerIface = new Interface(ROUTER_TRACKER_ABI);

const BSC_RPC_ENDPOINTS: Record<number, { label: string; explorer: string; rpcs: string[] }> = {
  56: {
    label: 'BNB Smart Chain Mainnet (BEP-20)',
    explorer: 'https://bscscan.com',
    rpcs: [
      'https://bsc-dataseed.binance.org/',
      'https://bsc-dataseed1.defibit.io/',
      'https://bsc-dataseed1.ninicoin.io/',
    ],
  },
  97: {
    label: 'BNB Smart Chain Testnet (BEP-20)',
    explorer: 'https://testnet.bscscan.com',
    rpcs: [
      'https://data-seed-prebsc-1-s1.binance.org:8545/',
      'https://bsc-testnet-rpc.publicnode.com',
    ],
  },
};

export function isValidEvmAddress(addr: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(String(addr || '').trim());
}

function padAddress32(addr: string): string {
  return addr.trim().toLowerCase().replace(/^0x/, '').padStart(64, '0');
}

function parseHexUint(hex: string): bigint {
  if (!hex || hex === '0x' || hex === '0x0') return BigInt(0);
  try {
    return BigInt(hex);
  } catch {
    return BigInt(0);
  }
}

function formatBigIntUnits(raw: bigint, decimals: number, precision = 2): number {
  const safeDec = Math.max(0, Math.min(36, decimals));
  let base = BigInt(1);
  for (let i = 0; i < safeDec; i += 1) {
    base *= BigInt(10);
  }
  const whole = raw / base;
  if (precision <= 0 || safeDec === 0) {
    return Number(whole.toString());
  }
  const frac = raw % base;
  const fracStr = frac.toString().padStart(safeDec, '0').slice(0, precision);
  return Number(`${whole.toString()}.${fracStr}`);
}

function isUnlimitedRaw(raw: bigint, decimals: number): boolean {
  let cap = BigInt(1_000_000_000_000); // 1 Trillion whole tokens threshold
  for (let i = 0; i < Math.min(36, Math.max(0, decimals)); i += 1) {
    cap *= BigInt(10);
  }
  return raw >= cap;
}

async function rpcCallWithFallback(
  chainId: number,
  method: string,
  params: unknown[]
): Promise<{ result: string; rpcUsed: string }> {
  const meta = BSC_RPC_ENDPOINTS[chainId] || BSC_RPC_ENDPOINTS[56];
  let lastErr: unknown = null;

  for (const rpcUrl of meta.rpcs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const json = (await res.json()) as { result?: string; error?: { message?: string } };
      if (json && typeof json.result === 'string') {
        return { result: json.result, rpcUsed: rpcUrl };
      }
      if (json?.error?.message) {
        lastErr = new Error(json.error.message);
      }
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('BSC RPC unreachable');
}

async function callErc20Decimals(chainId: number, tokenAddr: string, fallback = 18): Promise<number> {
  if (!isValidEvmAddress(tokenAddr)) return fallback;
  try {
    const { result } = await rpcCallWithFallback(chainId, 'eth_call', [
      { to: tokenAddr.trim(), data: '0x313ce567' },
      'latest',
    ]);
    const parsed = Number(parseHexUint(result));
    return parsed > 0 && parsed <= 36 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

async function callErc20Balance(chainId: number, tokenAddr: string, holderAddr: string): Promise<bigint> {
  const data = `0x70a08231${padAddress32(holderAddr)}`;
  const { result } = await rpcCallWithFallback(chainId, 'eth_call', [
    { to: tokenAddr.trim(), data },
    'latest',
  ]);
  return parseHexUint(result);
}

async function callErc20Allowance(
  chainId: number,
  tokenAddr: string,
  ownerAddr: string,
  spenderAddr: string
): Promise<bigint> {
  const data = `0xdd62ed3e${padAddress32(ownerAddr)}${padAddress32(spenderAddr)}`;
  const { result } = await rpcCallWithFallback(chainId, 'eth_call', [
    { to: tokenAddr.trim(), data },
    'latest',
  ]);
  return parseHexUint(result);
}

async function callNativeBnbBalance(chainId: number, holderAddr: string): Promise<{ raw: bigint; rpcUsed: string }> {
  const { result, rpcUsed } = await rpcCallWithFallback(chainId, 'eth_getBalance', [
    holderAddr.trim(),
    'latest',
  ]);
  return { raw: parseHexUint(result), rpcUsed };
}

export interface WalletOnChainBalances {
  bnbBalance: number;
  usdtBalance: number;
  ubtcOnChainBalance: number;
}

export async function fetchWalletTokenBalances(params: {
  chainId: number;
  walletAddress: string;
  usdtContract: string;
  ubtcContract: string;
}): Promise<WalletOnChainBalances> {
  if (!isValidEvmAddress(params.walletAddress)) {
    return { bnbBalance: 0, usdtBalance: 0, ubtcOnChainBalance: 0 };
  }
  const activeChainId = params.chainId === 97 ? 97 : 56;
  const hasUsdt = isValidEvmAddress(params.usdtContract);
  const hasUbtc = isValidEvmAddress(params.ubtcContract);

  const [bnbRes, usdtDec, ubtcDec] = await Promise.all([
    callNativeBnbBalance(activeChainId, params.walletAddress).catch(() => ({ raw: BigInt(0), rpcUsed: '' })),
    hasUsdt ? callErc20Decimals(activeChainId, params.usdtContract, 18) : Promise.resolve(18),
    hasUbtc ? callErc20Decimals(activeChainId, params.ubtcContract, 18) : Promise.resolve(18),
  ]);

  const [usdtRaw, ubtcRaw] = await Promise.all([
    hasUsdt
      ? callErc20Balance(activeChainId, params.usdtContract, params.walletAddress).catch(() => BigInt(0))
      : Promise.resolve(BigInt(0)),
    hasUbtc
      ? callErc20Balance(activeChainId, params.ubtcContract, params.walletAddress).catch(() => BigInt(0))
      : Promise.resolve(BigInt(0)),
  ]);

  return {
    bnbBalance: formatBigIntUnits(bnbRes.raw, 18, 4),
    usdtBalance: formatBigIntUnits(usdtRaw, usdtDec, 2),
    ubtcOnChainBalance: formatBigIntUnits(ubtcRaw, ubtcDec, 2),
  };
}

export async function fetchBscReserveTelemetry(params: {
  chainId: number;
  usdtContract: string;
  ubtcContract: string;
  presaleContract: string;
  depositWallet: string;
  withdrawalWallet: string;
}): Promise<BscReserveTelemetry> {
  const activeChainId = params.chainId === 97 ? 97 : 56;
  const meta = BSC_RPC_ENDPOINTS[activeChainId] || BSC_RPC_ENDPOINTS[56];

  const hasUsdt = isValidEvmAddress(params.usdtContract);
  const hasUbtc = isValidEvmAddress(params.ubtcContract);
  const hasRouter = isValidEvmAddress(params.presaleContract);
  const hasWithdrawal = isValidEvmAddress(params.withdrawalWallet);
  const hasDeposit = isValidEvmAddress(params.depositWallet);

  let rpcUsed = meta.rpcs[0];
  let usdtDecimals = 18;
  let ubtcDecimals = 18;

  try {
    const [usdtDec, ubtcDec] = await Promise.all([
      hasUsdt ? callErc20Decimals(activeChainId, params.usdtContract, 18) : Promise.resolve(18),
      hasUbtc ? callErc20Decimals(activeChainId, params.ubtcContract, 18) : Promise.resolve(18),
    ]);
    usdtDecimals = usdtDec;
    ubtcDecimals = ubtcDec;

    let withdrawalBNB: number | null = null;
    let withdrawalUSDT: number | null = null;
    let withdrawalUSDTAllowance: number | null = null;
    let isUSDTAllowanceUnlimited = false;

    let depositBNB: number | null = null;
    let depositUSDT: number | null = null;
    let depositUBTC: number | null = null;
    let depositUBTCAllowance: number | null = null;
    let isUBTCAllowanceUnlimited = false;

    const tasks: Promise<void>[] = [];

    if (hasWithdrawal) {
      tasks.push(
        callNativeBnbBalance(activeChainId, params.withdrawalWallet).then(({ raw, rpcUsed: used }) => {
          rpcUsed = used;
          withdrawalBNB = formatBigIntUnits(raw, 18, 4);
        })
      );
      if (hasUsdt) {
        tasks.push(
          callErc20Balance(activeChainId, params.usdtContract, params.withdrawalWallet).then((raw) => {
            withdrawalUSDT = formatBigIntUnits(raw, usdtDecimals, 2);
          })
        );
        if (hasRouter) {
          tasks.push(
            callErc20Allowance(
              activeChainId,
              params.usdtContract,
              params.withdrawalWallet,
              params.presaleContract
            ).then((raw) => {
              isUSDTAllowanceUnlimited = isUnlimitedRaw(raw, usdtDecimals);
              withdrawalUSDTAllowance = isUSDTAllowanceUnlimited
                ? 999_999_999
                : formatBigIntUnits(raw, usdtDecimals, 2);
            })
          );
        }
      }
    }

    if (hasDeposit) {
      tasks.push(
        callNativeBnbBalance(activeChainId, params.depositWallet).then(({ raw, rpcUsed: used }) => {
          rpcUsed = used;
          depositBNB = formatBigIntUnits(raw, 18, 4);
        })
      );
      if (hasUsdt) {
        tasks.push(
          callErc20Balance(activeChainId, params.usdtContract, params.depositWallet).then((raw) => {
            depositUSDT = formatBigIntUnits(raw, usdtDecimals, 2);
          })
        );
      }
      if (hasUbtc) {
        tasks.push(
          callErc20Balance(activeChainId, params.ubtcContract, params.depositWallet).then((raw) => {
            depositUBTC = formatBigIntUnits(raw, ubtcDecimals, 2);
          })
        );
        if (hasRouter) {
          tasks.push(
            callErc20Allowance(
              activeChainId,
              params.ubtcContract,
              params.depositWallet,
              params.presaleContract
            ).then((raw) => {
              isUBTCAllowanceUnlimited = isUnlimitedRaw(raw, ubtcDecimals);
              depositUBTCAllowance = isUBTCAllowanceUnlimited
                ? 999_999_999
                : formatBigIntUnits(raw, ubtcDecimals, 2);
            })
          );
        }
      }
    }

    await Promise.all(tasks);

    return {
      networkLabel: meta.label,
      chainId: activeChainId,
      rpcUsed,
      explorerBaseUrl: meta.explorer,
      usdtDecimals,
      ubtcDecimals,
      withdrawalBNB,
      withdrawalUSDT,
      withdrawalUSDTAllowance,
      isUSDTAllowanceUnlimited,
      depositBNB,
      depositUSDT,
      depositUBTC,
      depositUBTCAllowance,
      isUBTCAllowanceUnlimited,
      fetchedAt: new Date().toLocaleTimeString(),
    };
  } catch (err) {
    return {
      networkLabel: meta.label,
      chainId: activeChainId,
      rpcUsed,
      explorerBaseUrl: meta.explorer,
      usdtDecimals,
      ubtcDecimals,
      withdrawalBNB: null,
      withdrawalUSDT: null,
      withdrawalUSDTAllowance: null,
      isUSDTAllowanceUnlimited: false,
      depositBNB: null,
      depositUSDT: null,
      depositUBTC: null,
      depositUBTCAllowance: null,
      isUBTCAllowanceUnlimited: false,
      fetchedAt: new Date().toLocaleTimeString(),
      error: err instanceof Error ? err.message : 'Unable to query BSC RPC.',
    };
  }
}

async function ethCallDecoded(
  chainId: number,
  contractAddr: string,
  fnName: string,
  args: unknown[] = []
): Promise<unknown> {
  const data = ubtcIface.encodeFunctionData(fnName, args);
  const { result } = await rpcCallWithFallback(chainId, 'eth_call', [
    { to: contractAddr.trim(), data },
    'latest',
  ]);
  const decoded = ubtcIface.decodeFunctionResult(fnName, result);
  return decoded[0];
}

export async function fetchUbtcOnChainAdminStatus(params: {
  chainId: number;
  ubtcContract: string;
  depositWallet: string;
  privateTraders: string[];
}): Promise<UbtcOnChainAdminStatus> {
  const empty: UbtcOnChainAdminStatus = {
    deployed: false,
    owner: '',
    treasuryWallet: '',
    presaleRouter: '',
    dexPair: '',
    publicTrading: false,
    privateTraderCount: 0,
    depositExempt: false,
    traderStatuses: {},
  };

  if (!isValidEvmAddress(params.ubtcContract)) {
    return { ...empty, error: 'Valid uBTC contract address required.' };
  }

  const activeChainId = params.chainId === 97 ? 97 : 56;
  try {
    const { result: code } = await rpcCallWithFallback(activeChainId, 'eth_getCode', [
      params.ubtcContract.trim(),
      'latest',
    ]);
    if (!code || code === '0x' || code === '0x0') {
      return { ...empty, error: 'uBTC contract is not deployed on this network yet.' };
    }

    const [owner, publicTrading, privateTraderCountRaw, dexPair, presaleRouter] = await Promise.all([
      ethCallDecoded(activeChainId, params.ubtcContract, 'owner').catch(() => ''),
      ethCallDecoded(activeChainId, params.ubtcContract, 'publicTrading').catch(() => null),
      ethCallDecoded(activeChainId, params.ubtcContract, 'privateTraderCount').catch(() => BigInt(0)),
      ethCallDecoded(activeChainId, params.ubtcContract, 'dexPair').catch(() => ''),
      ethCallDecoded(activeChainId, params.ubtcContract, 'presaleRouter').catch(() => ''),
    ]);

    if (publicTrading === null) {
      return {
        ...empty,
        error: 'This address does not match the updated uBTC.sol contract — deploy the latest uBTC.sol from Remix and save the address.',
      };
    }

    const treasuryWallet = await ethCallDecoded(activeChainId, params.ubtcContract, 'treasuryWallet').catch(
      () => ''
    );
    const depositExempt = isValidEvmAddress(params.depositWallet)
      ? Boolean(
          await ethCallDecoded(activeChainId, params.ubtcContract, 'isExempt', [
            params.depositWallet.trim(),
          ]).catch(() => false)
        )
      : false;

    const traderStatuses: Record<string, boolean> = {};
    await Promise.all(
      params.privateTraders
        .filter((w) => isValidEvmAddress(w))
        .map(async (w) => {
          const active = await ethCallDecoded(activeChainId, params.ubtcContract, 'privateTrader', [
            w.trim(),
          ]).catch(() => false);
          traderStatuses[w.toLowerCase()] = Boolean(active);
        })
    );

    return {
      deployed: true,
      owner: String(owner || ''),
      treasuryWallet: String(treasuryWallet || ''),
      presaleRouter: String(presaleRouter || ''),
      dexPair: String(dexPair || ''),
      publicTrading: Boolean(publicTrading),
      privateTraderCount: Number(privateTraderCountRaw || 0),
      depositExempt,
      traderStatuses,
    };
  } catch (err) {
    return {
      ...empty,
      error: err instanceof Error ? err.message : 'Failed to inspect uBTC contract.',
    };
  }
}

export async function executeUbtcAdminTx(params: {
  chainId: number;
  ubtcContract: string;
  method:
    | 'setPrivateTrader'
    | 'setExempt'
    | 'setTreasury'
    | 'setPresaleRouter'
    | 'setDexPair'
    | 'openPublicTrading';
  args: unknown[];
}): Promise<string> {
  const eth = getActiveWalletProvider();

  if (!eth) {
    throw new Error('Please connect your Web3 wallet first (MetaMask, Trust Wallet, OKX, Binance, etc.).');
  }
  if (!isValidEvmAddress(params.ubtcContract)) {
    throw new Error('Please enter and save a valid uBTC contract address first.');
  }

  const targetChainId = params.chainId === 97 ? 97 : 56;
  const targetHex = targetChainId === 97 ? '0x61' : '0x38';

  try {
    await eth.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: targetHex }],
    });
  } catch (switchErr) {
    const code = (switchErr as { code?: number })?.code;
    if (code === 4001) {
      throw new Error('Network switch cancelled by user.');
    }
  }

  const provider = new BrowserProvider(eth as unknown as Eip1193Provider);
  await provider.send('eth_requestAccounts', []);
  const signer = await provider.getSigner();
  const contract = new Contract(params.ubtcContract.trim(), UBTC_ADMIN_ABI, signer);

  const tx = await contract[params.method](...params.args);
  await tx.wait(1);
  return String(tx.hash);
}

export async function fetchRouterSalesAnalytics(params: {
  chainId: number;
  presaleContract: string;
  usdtDecimals?: number;
}): Promise<RouterSalesAnalytics> {
  const empty: RouterSalesAnalytics = {
    deployed: false,
    activePhase: 0,
    companySoldTotalUBTC: 0,
    userSoldTotalUBTC: 0,
    companyRaisedTotalUSDT: 0,
    userSalesTotalUSDT: 0,
    referralPaidTotalUSDT: 0,
    poolUSDT: 0,
    phases: [],
  };

  if (!isValidEvmAddress(params.presaleContract)) {
    return { ...empty, error: 'On-chain sales tracker activates once a valid Presale Router address is saved.' };
  }

  const activeChainId = params.chainId === 97 ? 97 : 56;
  const usdtDec = params.usdtDecimals ?? 18;

  try {
    const { result: code } = await rpcCallWithFallback(activeChainId, 'eth_getCode', [
      params.presaleContract.trim(),
      'latest',
    ]);
    if (!code || code === '0x' || code === '0x0') {
      return { ...empty, error: 'Presale Router is not deployed on this network yet.' };
    }

    const trackerData = routerTrackerIface.encodeFunctionData('getAdminSalesTracker', []);
    const { result: trackerRes } = await rpcCallWithFallback(activeChainId, 'eth_call', [
      { to: params.presaleContract.trim(), data: trackerData },
      'latest',
    ]);
    const t = routerTrackerIface.decodeFunctionResult('getAdminSalesTracker', trackerRes);

    const phaseRows = await Promise.all(
      [0, 1, 2, 3].map(async (phase) => {
        const pData = routerTrackerIface.encodeFunctionData('getPhaseBreakdown', [phase]);
        const { result: pRes } = await rpcCallWithFallback(activeChainId, 'eth_call', [
          { to: params.presaleContract.trim(), data: pData },
          'latest',
        ]);
        const p = routerTrackerIface.decodeFunctionResult('getPhaseBreakdown', pRes);
        return {
          phase,
          priceUSD: formatBigIntUnits(BigInt(p[0]), 18, 2),
          companyCapUBTC: formatBigIntUnits(BigInt(p[1]), 18, 2),
          companySoldUBTC: formatBigIntUnits(BigInt(p[2]), 18, 2),
          userQueuedRemainingUBTC: formatBigIntUnits(BigInt(p[3]), 18, 2),
          userSoldUBTC: formatBigIntUnits(BigInt(p[4]), 18, 2),
          companyRaisedUSDT: formatBigIntUnits(BigInt(p[5]), usdtDec, 2),
          userSalesUSDT: formatBigIntUnits(BigInt(p[6]), usdtDec, 2),
          totalVolumeUSDT: formatBigIntUnits(BigInt(p[7]), usdtDec, 2),
        };
      })
    );

    return {
      deployed: true,
      activePhase: Number(t[0] || 0),
      companySoldTotalUBTC: formatBigIntUnits(BigInt(t[1]), 18, 2),
      userSoldTotalUBTC: formatBigIntUnits(BigInt(t[2]), 18, 2),
      companyRaisedTotalUSDT: formatBigIntUnits(BigInt(t[3]), usdtDec, 2),
      userSalesTotalUSDT: formatBigIntUnits(BigInt(t[4]), usdtDec, 2),
      referralPaidTotalUSDT: formatBigIntUnits(BigInt(t[5]), usdtDec, 2),
      poolUSDT: formatBigIntUnits(BigInt(t[6]), usdtDec, 2),
      phases: phaseRows,
    };
  } catch (err) {
    return {
      ...empty,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to read Router tracker data — deploy the latest uBTCPresaleRouter.sol.',
    };
  }
}

export async function fetchRouterMlmRules(params: {
  chainId: number;
  presaleContract: string;
}): Promise<RouterMlmRulesStatus> {
  const empty: RouterMlmRulesStatus = {
    deployed: false,
    mlmEnabled: true,
    minBuyUSD: 10,
    minSelfInvestUSD: 10,
    l1Percent: 8,
    onFullVolume: false,
  };

  if (!isValidEvmAddress(params.presaleContract)) {
    return { ...empty, error: 'On-chain MLM state will appear once a valid Router address is saved.' };
  }

  const activeChainId = params.chainId === 97 ? 97 : 56;
  try {
    const { result: code } = await rpcCallWithFallback(activeChainId, 'eth_getCode', [
      params.presaleContract.trim(),
      'latest',
    ]);
    if (!code || code === '0x' || code === '0x0') {
      return { ...empty, error: 'Router contract is not deployed on this network.' };
    }

    const callData = routerTrackerIface.encodeFunctionData('getMlmRules', []);
    const { result: resHex } = await rpcCallWithFallback(activeChainId, 'eth_call', [
      { to: params.presaleContract.trim(), data: callData },
      'latest',
    ]);
    const decoded = routerTrackerIface.decodeFunctionResult('getMlmRules', resHex);
    return {
      deployed: true,
      mlmEnabled: Boolean(decoded[0]),
      minBuyUSD: formatBigIntUnits(BigInt(decoded[1]), 18, 2),
      minSelfInvestUSD: formatBigIntUnits(BigInt(decoded[2]), 18, 2),
      l1Percent: Number(decoded[3]) / 100,
      onFullVolume: Boolean(decoded[4]),
    };
  } catch (err) {
    return {
      ...empty,
      error: err instanceof Error ? err.message : 'Unable to read on-chain MLM rules.',
    };
  }
}

export async function executeRouterMlmTx(params: {
  chainId: number;
  presaleContract: string;
  mlmEnabled: boolean;
  minBuyUSD: number;
  minSelfInvestUSD: number;
  l1Percent: number;
  onFullVolume: boolean;
}): Promise<string> {
  const eth = getActiveWalletProvider();

  if (!eth) {
    throw new Error('Please connect your Web3 wallet first.');
  }
  if (!isValidEvmAddress(params.presaleContract)) {
    throw new Error('Please save a valid Presale Router contract address first.');
  }

  const targetChainId = params.chainId === 97 ? 97 : 56;
  const targetHex = targetChainId === 97 ? '0x61' : '0x38';

  try {
    await eth.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: targetHex }],
    });
  } catch (switchErr) {
    const code = (switchErr as { code?: number })?.code;
    if (code === 4001) {
      throw new Error('Network switch cancelled by user.');
    }
  }

  const provider = new BrowserProvider(eth as unknown as Eip1193Provider);
  await provider.send('eth_requestAccounts', []);
  const signer = await provider.getSigner();
  const contract = new Contract(params.presaleContract.trim(), ROUTER_TRACKER_ABI, signer);

  const toWei = (usd: number) => BigInt(Math.max(0, Math.round(usd * 100))) * BigInt('10000000000000000');
  const bps = Math.max(0, Math.min(2000, Math.round(params.l1Percent * 100)));

  const tx = await contract.setMlmRules(
    params.mlmEnabled,
    toWei(params.minBuyUSD),
    toWei(params.minSelfInvestUSD),
    bps,
    params.onFullVolume
  );
  await tx.wait(1);
  return String(tx.hash);
}


