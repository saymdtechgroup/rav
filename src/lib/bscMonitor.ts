import { BrowserProvider, Contract, Interface, type Eip1193Provider } from 'ethers';
import { getActiveWalletProvider, switchOrAddBscNetwork } from './walletProviders';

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
  'function getPhaseQueueLength(uint8 phase) view returns (uint256)',
  'function phaseHeadIndex(uint8 phase) view returns (uint256)',
  'function phaseQueue(uint8 phase, uint256 index) view returns (uint256 serialNumber, address seller, uint256 initialAmount, uint256 remainingAmount, uint64 lockedAt)',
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

export interface OnChainFifoOrder {
  id: string;
  orderNumber: number;
  sellerAddress: string;
  wallet: string;
  amount: number;
  remainingAmount: number;
  phaseId: number;
  price: number;
  timestamp: string;
  isUser: boolean;
  status: 'queued' | 'filling' | 'filled';
  tokensFilled: number;
}

export interface OnChainFifoSnapshot {
  loaded: boolean;
  ordersByPhase: Record<number, OnChainFifoOrder[]>;
  queueLengthByPhase: Record<number, number>;
  headIndexByPhase: Record<number, number>;
}

const ONCHAIN_PHASE_PRICES = [0.5, 2.5, 12.5, 62.5];

function maskAddressShort(addr: string): string {
  const clean = String(addr || '').trim();
  if (clean.length <= 12) return clean;
  return `${clean.slice(0, 6)}…${clean.slice(-4)}`;
}

export async function fetchOnChainFifoQueues(params: {
  chainId: number;
  presaleContract: string;
  viewerWallet?: string;
  maxPerPhase?: number;
}): Promise<OnChainFifoSnapshot> {
  const empty: OnChainFifoSnapshot = {
    loaded: false,
    ordersByPhase: { 0: [], 1: [], 2: [], 3: [] },
    queueLengthByPhase: { 0: 0, 1: 0, 2: 0, 3: 0 },
    headIndexByPhase: { 0: 0, 1: 0, 2: 0, 3: 0 },
  };

  if (!isValidEvmAddress(params.presaleContract)) {
    return empty;
  }

  const activeChainId = params.chainId === 97 ? 97 : 56;
  const routerAddr = params.presaleContract.trim();
  const viewerLower = isValidEvmAddress(params.viewerWallet || '')
    ? String(params.viewerWallet).trim().toLowerCase()
    : '';
  const limitPerPhase = Math.max(10, Math.min(200, params.maxPerPhase ?? 100));

  try {
    const ordersByPhase: Record<number, OnChainFifoOrder[]> = { 0: [], 1: [], 2: [], 3: [] };
    const queueLengthByPhase: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    const headIndexByPhase: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };

    await Promise.all(
      [0, 1, 2, 3].map(async (phase) => {
        const lenData = routerTrackerIface.encodeFunctionData('getPhaseQueueLength', [phase]);
        const headData = routerTrackerIface.encodeFunctionData('phaseHeadIndex', [phase]);
        const [lenCall, headCall] = await Promise.all([
          rpcCallWithFallback(activeChainId, 'eth_call', [{ to: routerAddr, data: lenData }, 'latest']),
          rpcCallWithFallback(activeChainId, 'eth_call', [{ to: routerAddr, data: headData }, 'latest']),
        ]);

        const qLen = Number(routerTrackerIface.decodeFunctionResult('getPhaseQueueLength', lenCall.result)[0] || 0);
        const headIdx = Number(routerTrackerIface.decodeFunctionResult('phaseHeadIndex', headCall.result)[0] || 0);
        queueLengthByPhase[phase] = qLen;
        headIndexByPhase[phase] = headIdx;

        if (qLen <= 0) return;

        const startIdx = qLen <= limitPerPhase ? 0 : Math.max(0, Math.min(headIdx, qLen - limitPerPhase));
        const endIdx = Math.min(qLen, startIdx + limitPerPhase);
        const indices: number[] = [];
        for (let idx = startIdx; idx < endIdx; idx += 1) {
          indices.push(idx);
        }

        const rows = await Promise.all(
          indices.map(async (idx) => {
            const qData = routerTrackerIface.encodeFunctionData('phaseQueue', [phase, idx]);
            const { result: qHex } = await rpcCallWithFallback(activeChainId, 'eth_call', [
              { to: routerAddr, data: qData },
              'latest',
            ]);
            const dec = routerTrackerIface.decodeFunctionResult('phaseQueue', qHex);
            const serialNumber = Number(dec[0] || idx + 1);
            const sellerAddress = String(dec[1] || '');
            const initialAmount = formatBigIntUnits(BigInt(dec[2] || 0), 18, 4);
            const remainingAmount = formatBigIntUnits(BigInt(dec[3] || 0), 18, 4);
            const lockedSec = Number(dec[4] || 0);
            const tokensFilled = Math.max(0, Number((initialAmount - remainingAmount).toFixed(4)));
            const isUser = Boolean(viewerLower && sellerAddress.toLowerCase() === viewerLower);

            let status: OnChainFifoOrder['status'] = 'queued';
            if (initialAmount > 0 && remainingAmount <= 0.0001) {
              status = 'filled';
            } else if (tokensFilled > 0 || idx === headIdx) {
              status = tokensFilled > 0 ? 'filling' : 'queued';
            }

            const dateStr =
              lockedSec > 0
                ? new Date(lockedSec * 1000).toISOString().replace('T', ' ').substring(0, 16)
                : `On-Chain Slot #${serialNumber}`;

            return {
              id: `onchain-p${phase}-s${serialNumber}`,
              orderNumber: serialNumber,
              sellerAddress,
              wallet: maskAddressShort(sellerAddress),
              amount: initialAmount,
              remainingAmount,
              phaseId: phase,
              price: ONCHAIN_PHASE_PRICES[phase] || 0.5,
              timestamp: dateStr,
              isUser,
              status,
              tokensFilled,
            };
          })
        );

        ordersByPhase[phase] = rows.filter((r) => r.amount > 0);
      })
    );

    return {
      loaded: true,
      ordersByPhase,
      queueLengthByPhase,
      headIndexByPhase,
    };
  } catch {
    return empty;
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

export const LIVE_CONTRACT_DEFAULTS = {
  ubtcContract: '0x773bbAcbD4cfee6Bde38944669Bd0af748E211B8',
  presaleContract: '0xC9fb32FCF23a99da0049BD2f7DeE79d31a490112',
  usdtContract: '0x55d398326f99059fF775485246999027B3197955',
} as const;

export const ERC20_TX_ABI = [
  'function decimals() view returns (uint8)',
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) external returns (bool)',
];

export const ROUTER_FULL_ABI = [
  'function currentPhase() view returns (uint8)',
  'function listingBonusUnlocked() view returns (bool)',
  'function depositWallet() view returns (address)',
  'function withdrawalWallet() view returns (address)',
  'function voucherSigner() view returns (address)',
  'function usdtDecimals() view returns (uint8)',
  'function userHeldUBTC(address user) view returns (uint256)',
  'function userTotalInvestedUSD18(address user) view returns (uint256)',
  'function lockedBonusUBTC(address user) view returns (uint256)',
  'function hasLockedSellPlan(address user) view returns (bool)',
  'function supportsIncrementalLock() view returns (bool)',
  'function userTotalEscrowedUBTC(address user) view returns (uint256)',
  'function userInitialQueuedUBTC(address user, uint8 phase) view returns (uint256)',
  'function getUserOrderSerials(address user, uint8 phase) view returns (uint256[])',
  'function claimableUSDT(address user) view returns (uint256)',
  'function userQueuedUBTC(address user, uint8 phase) view returns (uint256)',
  'function getUserQueueStatus(address user, uint8 phase) view returns (uint256 serialNumber, uint256 headSerialNumber, uint256 tokensAhead, uint256 remainingInOrder, uint256 initialInOrder)',
  'function buyWithUSDT(uint256 usdtAmount, address directSeller, address referrer) external',
  'function lockAndQueueSellPlan(uint256 phase1Amount, uint256 phase2Amount, uint256 phase3Amount, uint256 phase4Amount) external',
  'function withdrawEarnedUSDT() external',
  'function withdrawWithVoucher(uint256 grossAmount, uint256 nonce, uint256 deadline, bytes signature) external',
  'function claimEliteBonusUBTC() external',
  'function reclaimUnfilledAfterListing() external',
  'function advancePhase() external',
  'function unlockListingBonus() external',
  'function setDepositWallet(address newDepositWallet) external',
  'function setWithdrawalWallet(address newWithdrawalWallet) external',
  'function setVoucherSigner(address newSigner) external',
  'event PurchasedDirectUSDT(address indexed buyer, uint8 indexed phase, uint256 usdtPaid, uint256 ubtcDeliveredToWallet, uint256 eliteBonusLockedUBTC, uint256 depositWalletReceivedUSDT)',
  'event QueuedForSale(address indexed seller, uint8 indexed phase, uint256 indexed serialNumber, uint256 amountUBTC)',
  'event FIFOOrderFilled(address indexed seller, address indexed buyer, uint8 indexed phase, uint256 serialNumber, uint256 tokensSold, uint256 sellerNetPayoutUSDT, uint256 sponsorRoyaltyUSDT, uint256 communityPoolAddedUSDT)',
  'event DirectSellerSettled(address indexed seller, address indexed buyer, uint8 indexed phase, uint256 serialNumber, uint256 sellerTokensSold, uint256 sellerNetPayoutUSDT, uint256 sponsorRoyaltyUSDT, uint256 communityPoolAddedUSDT)',
  'event ReferralCredited(address indexed referrer, address indexed buyer, uint256 commissionBasisUSDT, uint256 commissionUSDT)',
  'event ProceedsWithdrawn(address indexed user, uint256 grossUSDT, uint256 feeToDepositUSDT, uint256 netFromWithdrawalUSDT)',
  'event VoucherWithdrawn(address indexed user, uint256 indexed nonce, uint256 grossUSDT, uint256 feeToDepositUSDT, uint256 netFromWithdrawalUSDT)',
  'event EliteBonusClaimed(address indexed user, uint256 amountUBTC)',
  'event UnfilledEscrowReclaimed(address indexed seller, uint256 totalReclaimedUBTC)',
];

const routerFullIface = new Interface(ROUTER_FULL_ABI);

async function getConnectedEthersSigner(chainId: number) {
  const eth = getActiveWalletProvider();
  if (!eth) {
    throw new Error('Please connect your Web3 wallet first (MetaMask, Trust Wallet, OKX, Binance, etc.).');
  }

  const targetChainId = chainId === 97 ? 97 : 56;
  await switchOrAddBscNetwork(eth, targetChainId);

  const provider = new BrowserProvider(eth as unknown as Eip1193Provider);
  await provider.send('eth_requestAccounts', []);
  const signer = await provider.getSigner();
  const address = await signer.getAddress();
  return { provider, signer, address, chainId: targetChainId };
}

function toRawUnits(amount: number, decimals: number): bigint {
  const safeDec = Math.max(0, Math.min(18, decimals));
  const fixedStr = Number(amount).toFixed(Math.min(6, safeDec));
  const [wholePart = '0', fracPart = ''] = fixedStr.split('.');
  const paddedFrac = fracPart.padEnd(safeDec, '0').slice(0, safeDec);
  return BigInt(wholePart || '0') * (BigInt(10) ** BigInt(safeDec)) + BigInt(paddedFrac || '0');
}

async function waitForAllowanceSync(
  chainId: number,
  tokenAddr: string,
  ownerAddr: string,
  spenderAddr: string,
  requiredRaw: bigint
): Promise<boolean> {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    try {
      const current = await callErc20Allowance(chainId, tokenAddr, ownerAddr, spenderAddr);
      if (current >= requiredRaw) {
        // Give wallet provider's internal RPC node a brief extra beat to sync the mined approval block
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return true;
      }
    } catch {
      // retry polling
    }
  }
  return false;
}

function extractReadableEvmError(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string') {
    const lower = err.toLowerCase();
    if (lower.includes('user rejected') || lower.includes('user denied') || lower.includes('cancelled')) {
      return 'Transaction cancelled in wallet.';
    }
    return err.trim() || fallback;
  }
  const anyErr = err as {
    code?: number | string;
    shortMessage?: string;
    reason?: string;
    message?: string;
    data?: { message?: string };
    error?: { message?: string; data?: { message?: string } };
    cause?: { message?: string; shortMessage?: string; reason?: string };
    info?: { error?: { message?: string; data?: { message?: string } } };
  };
  if (anyErr.code === 4001 || anyErr.code === 'ACTION_REJECTED') {
    return 'Transaction cancelled in wallet.';
  }
  const msg =
    anyErr.reason ||
    anyErr.shortMessage ||
    anyErr.info?.error?.data?.message ||
    anyErr.info?.error?.message ||
    anyErr.error?.data?.message ||
    anyErr.error?.message ||
    anyErr.data?.message ||
    anyErr.cause?.reason ||
    anyErr.cause?.shortMessage ||
    anyErr.cause?.message ||
    anyErr.message ||
    fallback;
  const lower = String(msg).toLowerCase();
  if (lower.includes('user rejected') || lower.includes('user denied')) {
    return 'Transaction cancelled in wallet.';
  }
  if (lower.includes('insufficient funds for gas') || lower.includes('insufficient funds for intrinsic')) {
    return 'Insufficient BNB in wallet to pay BSC network gas fee.';
  }
  return String(msg);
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
  if (!isValidEvmAddress(params.presaleContract)) {
    throw new Error('Please save a valid Presale Router contract address first.');
  }

  const { signer } = await getConnectedEthersSigner(params.chainId);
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

export interface OnChainBuyResult {
  txHash: string;
  approvalTxHash?: string;
  buyerAddress: string;
  phase: number;
  usdtPaid: number;
  ubtcDelivered: number;
  eliteBonusLocked: number;
  depositReceivedUSDT: number;
  sellerTokensSold: number;
  sellerNetPayoutUSD: number;
  referralCreditedUSD: number;
}

export async function executeBuyWithUSDTOnChain(params: {
  chainId: number;
  usdtContract: string;
  presaleContract: string;
  usdtAmountUSD: number;
  directSeller?: string;
  referrer?: string;
  onProgress?: (msg: string) => void;
}): Promise<OnChainBuyResult> {
  if (!isValidEvmAddress(params.presaleContract)) {
    throw new Error('Presale Router contract address is not configured.');
  }
  if (!isValidEvmAddress(params.usdtContract)) {
    throw new Error('USDT contract address is not configured.');
  }
  if (!Number.isFinite(params.usdtAmountUSD) || params.usdtAmountUSD <= 0) {
    throw new Error('Enter a valid USDT amount greater than 0.');
  }

  try {
    const { provider, signer, address, chainId } = await getConnectedEthersSigner(params.chainId);
    const routerAddr = params.presaleContract.trim();
    const usdtAddr = params.usdtContract.trim();
    const zeroAddr = '0x0000000000000000000000000000000000000000';

    const cleanDirectSeller =
      params.directSeller && isValidEvmAddress(params.directSeller) && params.directSeller.toLowerCase() !== address.toLowerCase()
        ? params.directSeller.trim()
        : zeroAddr;
    const cleanReferrer =
      params.referrer && isValidEvmAddress(params.referrer) && params.referrer.toLowerCase() !== address.toLowerCase()
        ? params.referrer.trim()
        : zeroAddr;

    const usdtDec = await callErc20Decimals(chainId, usdtAddr, 18);
    const exactRaw = toRawUnits(params.usdtAmountUSD, usdtDec);
    if (exactRaw <= BigInt(0)) {
      throw new Error('Purchase amount is too small.');
    }

    const [balRaw, allowRaw, bnbBalRaw] = await Promise.all([
      callErc20Balance(chainId, usdtAddr, address),
      callErc20Allowance(chainId, usdtAddr, address, routerAddr),
      provider.getBalance(address).catch(() => BigInt(1)),
    ]);

    if (bnbBalRaw < BigInt('100000000000000')) {
      throw new Error('Insufficient BNB in wallet for BSC gas fees (need at least ~0.0003 BNB).');
    }

    if (balRaw < exactRaw) {
      const humanBal = formatBigIntUnits(balRaw, usdtDec, 2);
      throw new Error(`Insufficient BEP-20 USDT balance in wallet ($${humanBal.toFixed(2)} available).`);
    }

    const usdtContract = new Contract(usdtAddr, ERC20_TX_ABI, signer);
    const routerContract = new Contract(routerAddr, ROUTER_FULL_ABI, signer);

    let approvalTxHash: string | undefined;
    let allowanceSynced = allowRaw >= exactRaw;
    if (allowRaw < exactRaw) {
      params.onProgress?.(`Step 1/2: Confirm exact ${params.usdtAmountUSD} USDT approval in your wallet…`);
      const approveTx = await usdtContract.approve(routerAddr, exactRaw);
      approvalTxHash = String(approveTx.hash);
      await approveTx.wait(1);
      params.onProgress?.('Approval confirmed on BSC! Syncing allowance before Step 2/2…');
      allowanceSynced = await waitForAllowanceSync(chainId, usdtAddr, address, routerAddr, exactRaw);
    }

    params.onProgress?.('Step 2/2: Confirm Buy uBTC transaction in your wallet…');
    let buyTx;
    try {
      buyTx = await routerContract.buyWithUSDT(exactRaw, cleanDirectSeller, cleanReferrer);
    } catch (buyErr) {
      const msgLower = extractReadableEvmError(buyErr, '').toLowerCase();
      if (msgLower.includes('cancelled') || msgLower.includes('rejected') || msgLower.includes('denied')) {
        throw buyErr;
      }
      if (allowanceSynced) {
        // Wallet internal RPC occasionally lags behind mined approval during eth_estimateGas; retry with explicit safe gas limit
        buyTx = await routerContract.buyWithUSDT(exactRaw, cleanDirectSeller, cleanReferrer, {
          gasLimit: BigInt(450000),
        });
      } else {
        throw buyErr;
      }
    }
    const receipt = await buyTx.wait(1);
    const txHash = String(buyTx.hash);

    let phase = 0;
    let usdtPaid = params.usdtAmountUSD;
    let ubtcDelivered = 0;
    let eliteBonusLocked = 0;
    let depositReceivedUSDT = 0;
    let sellerTokensSold = 0;
    let sellerNetPayoutUSD = 0;
    let referralCreditedUSD = 0;

    for (const log of receipt?.logs || []) {
      if (String(log.address || '').toLowerCase() !== routerAddr.toLowerCase()) continue;
      try {
        const parsed = routerFullIface.parseLog({ topics: [...log.topics], data: log.data });
        if (!parsed) continue;
        if (parsed.name === 'PurchasedDirectUSDT') {
          phase = Number(parsed.args[1]);
          usdtPaid = formatBigIntUnits(BigInt(parsed.args[2]), usdtDec, 2);
          ubtcDelivered = formatBigIntUnits(BigInt(parsed.args[3]), 18, 4);
          eliteBonusLocked = formatBigIntUnits(BigInt(parsed.args[4]), 18, 4);
          depositReceivedUSDT = formatBigIntUnits(BigInt(parsed.args[5]), usdtDec, 2);
        } else if (parsed.name === 'DirectSellerSettled' || parsed.name === 'FIFOOrderFilled') {
          sellerTokensSold += formatBigIntUnits(BigInt(parsed.args[4]), 18, 4);
          sellerNetPayoutUSD += formatBigIntUnits(BigInt(parsed.args[5]), usdtDec, 2);
        } else if (parsed.name === 'ReferralCredited') {
          referralCreditedUSD += formatBigIntUnits(BigInt(parsed.args[3]), usdtDec, 2);
        }
      } catch {
        // ignore unrelated logs
      }
    }

    return {
      txHash,
      approvalTxHash,
      buyerAddress: address,
      phase,
      usdtPaid,
      ubtcDelivered,
      eliteBonusLocked,
      depositReceivedUSDT,
      sellerTokensSold,
      sellerNetPayoutUSD,
      referralCreditedUSD,
    };
  } catch (err) {
    throw new Error(extractReadableEvmError(err, 'On-chain purchase failed.'));
  }
}

export interface OnChainLockResult {
  txHash: string;
  approvalTxHash?: string;
  sellerAddress: string;
  serialsByPhase: Record<number, number>;
}

export async function executeLockSellPlanOnChain(params: {
  chainId: number;
  ubtcContract: string;
  presaleContract: string;
  phase1Amount: number;
  phase2Amount: number;
  phase3Amount: number;
  phase4Amount: number;
  onProgress?: (msg: string) => void;
}): Promise<OnChainLockResult> {
  if (!isValidEvmAddress(params.presaleContract) || !isValidEvmAddress(params.ubtcContract)) {
    throw new Error('uBTC or Presale Router contract address is missing.');
  }

  try {
    const { signer, address, chainId } = await getConnectedEthersSigner(params.chainId);
    const routerAddr = params.presaleContract.trim();
    const ubtcAddr = params.ubtcContract.trim();

    const p1 = Math.max(0, Math.floor(params.phase1Amount));
    const p2 = Math.max(0, Math.floor(params.phase2Amount));
    const p3 = Math.max(0, Math.floor(params.phase3Amount));
    const p4 = Math.max(0, Math.floor(params.phase4Amount));
    const totalWhole = p1 + p2 + p3 + p4;
    if (totalWhole <= 0) {
      throw new Error('Allocate at least 1 uBTC into Phase 1–4 before locking escrow on-chain.');
    }

    const p1Raw = toRawUnits(p1, 18);
    const p2Raw = toRawUnits(p2, 18);
    const p3Raw = toRawUnits(p3, 18);
    const p4Raw = toRawUnits(p4, 18);
    const totalRaw = p1Raw + p2Raw + p3Raw + p4Raw;

    const [ubtcBalRaw, ubtcAllowRaw] = await Promise.all([
      callErc20Balance(chainId, ubtcAddr, address),
      callErc20Allowance(chainId, ubtcAddr, address, routerAddr),
    ]);

    if (ubtcBalRaw < totalRaw) {
      const humanBal = formatBigIntUnits(ubtcBalRaw, 18, 2);
      throw new Error(`Insufficient uBTC in wallet (${humanBal.toLocaleString('en-US')} uBTC found, ${totalWhole.toLocaleString('en-US')} needed).`);
    }

    const ubtcContract = new Contract(ubtcAddr, ERC20_TX_ABI, signer);
    const routerContract = new Contract(routerAddr, ROUTER_FULL_ABI, signer);

    // Compulsory >= 10% DEX Listing & <= 10% Cumulative Live Cap guard verified directly against BSC Router state
    const [
      onChainHeldRaw,
      curPhaseOnChainRaw,
      hasLockedRaw,
      supportsIncrRaw,
      totalEscrowedRaw,
      q0,
      q1,
      q2,
      q3,
    ] = await Promise.all([
      routerContract.userHeldUBTC(address).catch(() => BigInt(0)),
      routerContract.currentPhase().catch(() => 0),
      routerContract.hasLockedSellPlan(address).catch(() => false),
      routerContract.supportsIncrementalLock().catch(() => false),
      routerContract.userTotalEscrowedUBTC(address).catch(() => BigInt(0)),
      routerContract.getUserQueueStatus(address, 0).catch(() => null),
      routerContract.getUserQueueStatus(address, 1).catch(() => null),
      routerContract.getUserQueueStatus(address, 2).catch(() => null),
      routerContract.getUserQueueStatus(address, 3).catch(() => null),
    ]);

    if (Boolean(hasLockedRaw) && !Boolean(supportsIncrRaw)) {
      throw new Error(
        `Active Presale Router (${routerAddr}) is v1 and allows only 1 Escrow Lock per wallet. Deploy the updated v2 uBTCPresaleRouter.sol from Admin Panel (.sol Contracts) and save its address in Admin Config to queue additional token batches on-chain!`
      );
    }

    const prevP1 = formatBigIntUnits(BigInt(q0?.[4] || 0), 18, 4);
    const prevP2 = formatBigIntUnits(BigInt(q1?.[4] || 0), 18, 4);
    const prevP3 = formatBigIntUnits(BigInt(q2?.[4] || 0), 18, 4);
    const prevP4 = formatBigIntUnits(BigInt(q3?.[4] || 0), 18, 4);
    const prevTotalEscrow = Math.max(
      formatBigIntUnits(BigInt(totalEscrowedRaw || 0), 18, 4),
      prevP1 + prevP2 + prevP3 + prevP4
    );

    const walletBalWhole = formatBigIntUnits(ubtcBalRaw, 18, 4);
    const onChainHeldWhole = Math.max(
      formatBigIntUnits(BigInt(onChainHeldRaw || 0), 18, 4),
      walletBalWhole + prevTotalEscrow
    );
    const minDexHoldWhole =
      onChainHeldWhole >= 10 ? Math.max(1, Math.ceil(onChainHeldWhole * 0.10)) : onChainHeldWhole > 0 ? 1 : 0;
    const maxAdditionalEscrowAllowed = Math.max(0, onChainHeldWhole - prevTotalEscrow - minDexHoldWhole);
    if (totalWhole > maxAdditionalEscrowAllowed) {
      throw new Error(
        `Compulsory DEX Rule: Minimum 10% (${minDexHoldWhole.toLocaleString('en-US')} uBTC) must stay in your wallet for DEX Listing (${prevTotalEscrow.toLocaleString('en-US')} uBTC already escrowed). Max new escrow allowed: ${maxAdditionalEscrowAllowed.toLocaleString('en-US')} uBTC.`
      );
    }
    const curPhaseIdx = Number(curPhaseOnChainRaw || 0);
    const prevCurPhaseInitial =
      curPhaseIdx === 0
        ? prevP1
        : curPhaseIdx === 1
        ? prevP2
        : curPhaseIdx === 2
        ? prevP3
        : curPhaseIdx === 3
        ? prevP4
        : 0;
    const liveDelta = curPhaseIdx === 0 ? p1 : curPhaseIdx === 1 ? p2 : curPhaseIdx === 2 ? p3 : curPhaseIdx === 3 ? p4 : 0;
    const maxLiveWhole = Math.floor(onChainHeldWhole * 0.10);
    if (prevCurPhaseInitial + liveDelta > maxLiveWhole) {
      const remainingLiveRoom = Math.max(0, maxLiveWhole - prevCurPhaseInitial);
      throw new Error(
        `Live Phase Sale cannot exceed 10% total (${maxLiveWhole.toLocaleString('en-US')} uBTC max; ${prevCurPhaseInitial.toLocaleString('en-US')} uBTC already locked, ${remainingLiveRoom.toLocaleString('en-US')} uBTC remaining room).`
      );
    }

    let approvalTxHash: string | undefined;
    let allowanceSynced = ubtcAllowRaw >= totalRaw;
    if (ubtcAllowRaw < totalRaw) {
      params.onProgress?.(`Step 1/2: Approve ${totalWhole.toLocaleString('en-US')} uBTC for Presale Escrow…`);
      const appTx = await ubtcContract.approve(routerAddr, totalRaw);
      approvalTxHash = String(appTx.hash);
      await appTx.wait(1);
      params.onProgress?.('uBTC approval confirmed! Syncing before Escrow Lock…');
      allowanceSynced = await waitForAllowanceSync(chainId, ubtcAddr, address, routerAddr, totalRaw);
    }

    params.onProgress?.('Step 2/2: Confirm irreversible Sell Plan Escrow Lock in wallet…');
    let lockTx;
    try {
      lockTx = await routerContract.lockAndQueueSellPlan(p1Raw, p2Raw, p3Raw, p4Raw);
    } catch (lockErr) {
      const msgLower = extractReadableEvmError(lockErr, '').toLowerCase();
      if (msgLower.includes('cancelled') || msgLower.includes('rejected') || msgLower.includes('denied')) {
        throw lockErr;
      }
      if (allowanceSynced) {
        lockTx = await routerContract.lockAndQueueSellPlan(p1Raw, p2Raw, p3Raw, p4Raw, {
          gasLimit: BigInt(450000),
        });
      } else {
        throw lockErr;
      }
    }
    const receipt = await lockTx.wait(1);
    const serialsByPhase: Record<number, number> = {};

    for (const log of receipt?.logs || []) {
      if (String(log.address || '').toLowerCase() !== routerAddr.toLowerCase()) continue;
      try {
        const parsed = routerFullIface.parseLog({ topics: [...log.topics], data: log.data });
        if (parsed?.name === 'QueuedForSale') {
          serialsByPhase[Number(parsed.args[1])] = Number(parsed.args[2]);
        }
      } catch {
        // ignore
      }
    }

    return {
      txHash: String(lockTx.hash),
      approvalTxHash,
      sellerAddress: address,
      serialsByPhase,
    };
  } catch (err) {
    throw new Error(extractReadableEvmError(err, 'Failed to lock sell plan on-chain.'));
  }
}

export interface UserPhaseQueueStatus {
  phase: number;
  serialNumber: number;
  headSerialNumber: number;
  tokensAhead: number;
  remainingInOrder: number;
  initialInOrder: number;
}

export interface UserRouterOnChainState {
  loaded: boolean;
  currentPhase: number;
  listingBonusUnlocked: boolean;
  userHeldUBTC: number;
  userTotalInvestedUSD: number;
  lockedBonusUBTC: number;
  hasLockedSellPlan: boolean;
  supportsIncrementalLock?: boolean;
  claimableUSDT: number;
  phases: UserPhaseQueueStatus[];
}

export async function fetchUserRouterState(params: {
  chainId: number;
  presaleContract: string;
  usdtContract: string;
  walletAddress: string;
}): Promise<UserRouterOnChainState> {
  const empty: UserRouterOnChainState = {
    loaded: false,
    currentPhase: 0,
    listingBonusUnlocked: false,
    userHeldUBTC: 0,
    userTotalInvestedUSD: 0,
    lockedBonusUBTC: 0,
    hasLockedSellPlan: false,
    supportsIncrementalLock: false,
    claimableUSDT: 0,
    phases: [],
  };

  if (!isValidEvmAddress(params.presaleContract) || !isValidEvmAddress(params.walletAddress)) {
    return empty;
  }

  const activeChainId = params.chainId === 97 ? 97 : 56;
  const routerAddr = params.presaleContract.trim();
  const userAddr = params.walletAddress.trim();

  const callView = async (fnName: string, args: unknown[] = []) => {
    const data = routerFullIface.encodeFunctionData(fnName, args);
    const { result } = await rpcCallWithFallback(activeChainId, 'eth_call', [
      { to: routerAddr, data },
      'latest',
    ]);
    return routerFullIface.decodeFunctionResult(fnName, result);
  };

  try {
    const usdtDec = isValidEvmAddress(params.usdtContract)
      ? await callErc20Decimals(activeChainId, params.usdtContract, 18)
      : 18;

    const [
      curPhaseRes,
      bonusUnlockedRes,
      heldRes,
      investedRes,
      lockedBonusRes,
      hasLockedRes,
      supportsIncrRes,
      claimableRes,
      ...phaseRes
    ] = await Promise.all([
      callView('currentPhase'),
      callView('listingBonusUnlocked'),
      callView('userHeldUBTC', [userAddr]),
      callView('userTotalInvestedUSD18', [userAddr]).catch(() => [BigInt(0)]),
      callView('lockedBonusUBTC', [userAddr]),
      callView('hasLockedSellPlan', [userAddr]),
      callView('supportsIncrementalLock').catch(() => [false]),
      callView('claimableUSDT', [userAddr]),
      ...[0, 1, 2, 3].map((p) => callView('getUserQueueStatus', [userAddr, p])),
    ]);

    const phases: UserPhaseQueueStatus[] = phaseRes.map((dec, idx) => ({
      phase: idx,
      serialNumber: Number(dec[0] || 0),
      headSerialNumber: Number(dec[1] || 0),
      tokensAhead: formatBigIntUnits(BigInt(dec[2] || 0), 18, 2),
      remainingInOrder: formatBigIntUnits(BigInt(dec[3] || 0), 18, 2),
      initialInOrder: formatBigIntUnits(BigInt(dec[4] || 0), 18, 2),
    }));

    return {
      loaded: true,
      currentPhase: Number(curPhaseRes[0] || 0),
      listingBonusUnlocked: Boolean(bonusUnlockedRes[0]),
      userHeldUBTC: formatBigIntUnits(BigInt(heldRes[0] || 0), 18, 4),
      userTotalInvestedUSD: formatBigIntUnits(BigInt(investedRes[0] || 0), 18, 2),
      lockedBonusUBTC: formatBigIntUnits(BigInt(lockedBonusRes[0] || 0), 18, 4),
      hasLockedSellPlan: Boolean(hasLockedRes[0]),
      supportsIncrementalLock: Boolean(supportsIncrRes[0]),
      claimableUSDT: formatBigIntUnits(BigInt(claimableRes[0] || 0), usdtDec, 2),
      phases,
    };
  } catch {
    return empty;
  }
}

export async function executeWithdrawEarnedUSDTOnChain(params: {
  chainId: number;
  presaleContract: string;
  usdtContract: string;
}): Promise<{ txHash: string; grossUSDT: number; feeUSDT: number; netUSDT: number }> {
  if (!isValidEvmAddress(params.presaleContract)) {
    throw new Error('Presale Router contract address is not configured.');
  }
  const { signer, chainId } = await getConnectedEthersSigner(params.chainId);
  const routerAddr = params.presaleContract.trim();
  const usdtDec = isValidEvmAddress(params.usdtContract)
    ? await callErc20Decimals(chainId, params.usdtContract, 18)
    : 18;

  const routerContract = new Contract(routerAddr, ROUTER_FULL_ABI, signer);
  try {
    const tx = await routerContract.withdrawEarnedUSDT();
    const receipt = await tx.wait(1);
    let grossUSDT = 0;
    let feeUSDT = 0;
    let netUSDT = 0;
    for (const log of receipt?.logs || []) {
      if (String(log.address || '').toLowerCase() !== routerAddr.toLowerCase()) continue;
      try {
        const parsed = routerFullIface.parseLog({ topics: [...log.topics], data: log.data });
        if (parsed?.name === 'ProceedsWithdrawn') {
          grossUSDT = formatBigIntUnits(BigInt(parsed.args[1]), usdtDec, 2);
          feeUSDT = formatBigIntUnits(BigInt(parsed.args[2]), usdtDec, 2);
          netUSDT = formatBigIntUnits(BigInt(parsed.args[3]), usdtDec, 2);
        }
      } catch {
        // ignore
      }
    }
    return { txHash: String(tx.hash), grossUSDT, feeUSDT, netUSDT };
  } catch (err) {
    throw new Error(extractReadableEvmError(err, 'On-chain USDT withdrawal failed.'));
  }
}

export async function executeWithdrawWithVoucherOnChain(params: {
  chainId: number;
  presaleContract: string;
  usdtContract: string;
  grossAmountRaw: string;
  nonce: string;
  deadline: number;
  signature: string;
}): Promise<{ txHash: string; grossUSDT: number; feeUSDT: number; netUSDT: number }> {
  if (!isValidEvmAddress(params.presaleContract)) {
    throw new Error('Presale Router contract address is not configured.');
  }
  const { signer, chainId } = await getConnectedEthersSigner(params.chainId);
  const routerAddr = params.presaleContract.trim();
  const usdtDec = isValidEvmAddress(params.usdtContract)
    ? await callErc20Decimals(chainId, params.usdtContract, 18)
    : 18;

  const routerContract = new Contract(routerAddr, ROUTER_FULL_ABI, signer);
  try {
    const tx = await routerContract.withdrawWithVoucher(
      BigInt(params.grossAmountRaw),
      BigInt(params.nonce),
      BigInt(params.deadline),
      params.signature
    );
    const receipt = await tx.wait(1);
    let grossUSDT = 0;
    let feeUSDT = 0;
    let netUSDT = 0;
    for (const log of receipt?.logs || []) {
      if (String(log.address || '').toLowerCase() !== routerAddr.toLowerCase()) continue;
      try {
        const parsed = routerFullIface.parseLog({ topics: [...log.topics], data: log.data });
        if (parsed?.name === 'VoucherWithdrawn') {
          grossUSDT = formatBigIntUnits(BigInt(parsed.args[2]), usdtDec, 2);
          feeUSDT = formatBigIntUnits(BigInt(parsed.args[3]), usdtDec, 2);
          netUSDT = formatBigIntUnits(BigInt(parsed.args[4]), usdtDec, 2);
        }
      } catch {
        // ignore
      }
    }
    return { txHash: String(tx.hash), grossUSDT, feeUSDT, netUSDT };
  } catch (err) {
    throw new Error(extractReadableEvmError(err, 'Voucher withdrawal transaction failed.'));
  }
}

export async function executeClaimEliteBonusOnChain(params: {
  chainId: number;
  presaleContract: string;
}): Promise<{ txHash: string; amountUBTC: number }> {
  if (!isValidEvmAddress(params.presaleContract)) {
    throw new Error('Presale Router contract address is not configured.');
  }
  const { signer } = await getConnectedEthersSigner(params.chainId);
  const routerAddr = params.presaleContract.trim();
  const routerContract = new Contract(routerAddr, ROUTER_FULL_ABI, signer);
  try {
    const tx = await routerContract.claimEliteBonusUBTC();
    const receipt = await tx.wait(1);
    let amountUBTC = 0;
    for (const log of receipt?.logs || []) {
      if (String(log.address || '').toLowerCase() !== routerAddr.toLowerCase()) continue;
      try {
        const parsed = routerFullIface.parseLog({ topics: [...log.topics], data: log.data });
        if (parsed?.name === 'EliteBonusClaimed') {
          amountUBTC = formatBigIntUnits(BigInt(parsed.args[1]), 18, 4);
        }
      } catch {
        // ignore
      }
    }
    return { txHash: String(tx.hash), amountUBTC };
  } catch (err) {
    throw new Error(extractReadableEvmError(err, 'Failed to claim Elite +3% Bonus uBTC.'));
  }
}

export async function executeReclaimUnfilledOnChain(params: {
  chainId: number;
  presaleContract: string;
}): Promise<{ txHash: string; reclaimedUBTC: number }> {
  if (!isValidEvmAddress(params.presaleContract)) {
    throw new Error('Presale Router contract address is not configured.');
  }
  const { signer } = await getConnectedEthersSigner(params.chainId);
  const routerAddr = params.presaleContract.trim();
  const routerContract = new Contract(routerAddr, ROUTER_FULL_ABI, signer);
  try {
    const tx = await routerContract.reclaimUnfilledAfterListing();
    const receipt = await tx.wait(1);
    let reclaimedUBTC = 0;
    for (const log of receipt?.logs || []) {
      if (String(log.address || '').toLowerCase() !== routerAddr.toLowerCase()) continue;
      try {
        const parsed = routerFullIface.parseLog({ topics: [...log.topics], data: log.data });
        if (parsed?.name === 'UnfilledEscrowReclaimed') {
          reclaimedUBTC = formatBigIntUnits(BigInt(parsed.args[1]), 18, 4);
        }
      } catch {
        // ignore
      }
    }
    return { txHash: String(tx.hash), reclaimedUBTC };
  } catch (err) {
    throw new Error(extractReadableEvmError(err, 'Failed to reclaim unfilled escrow tokens.'));
  }
}

export async function executeRouterOwnerTx(params: {
  chainId: number;
  presaleContract: string;
  method: 'advancePhase' | 'unlockListingBonus' | 'setDepositWallet' | 'setWithdrawalWallet' | 'setVoucherSigner';
  args: unknown[];
}): Promise<string> {
  if (!isValidEvmAddress(params.presaleContract)) {
    throw new Error('Please save a valid Presale Router contract address first.');
  }
  const { signer } = await getConnectedEthersSigner(params.chainId);
  const contract = new Contract(params.presaleContract.trim(), ROUTER_FULL_ABI, signer);
  try {
    const tx = await contract[params.method](...params.args);
    await tx.wait(1);
    return String(tx.hash);
  } catch (err) {
    throw new Error(extractReadableEvmError(err, `Router ${params.method} transaction failed.`));
  }
}

export async function executeUsdtApproveRouterTx(params: {
  chainId: number;
  usdtContract: string;
  presaleContract: string;
  budgetUSD: number;
}): Promise<string> {
  if (!isValidEvmAddress(params.usdtContract) || !isValidEvmAddress(params.presaleContract)) {
    throw new Error('Valid USDT and Presale Router contract addresses required.');
  }
  if (!Number.isFinite(params.budgetUSD) || params.budgetUSD <= 0) {
    throw new Error('Enter a valid USDT allowance budget greater than 0.');
  }
  const { signer, chainId } = await getConnectedEthersSigner(params.chainId);
  const usdtDec = await callErc20Decimals(chainId, params.usdtContract.trim(), 18);
  const raw = toRawUnits(params.budgetUSD, usdtDec);
  const contract = new Contract(params.usdtContract.trim(), ERC20_TX_ABI, signer);
  try {
    const tx = await contract.approve(params.presaleContract.trim(), raw);
    await tx.wait(1);
    return String(tx.hash);
  } catch (err) {
    throw new Error(extractReadableEvmError(err, 'USDT approve transaction failed.'));
  }
}



