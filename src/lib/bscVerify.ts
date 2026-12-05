import { Contract, Interface, JsonRpcProvider, Wallet, formatUnits } from 'ethers';

const RPC_LIST: Record<number, string[]> = {
  56: [
    ...(process.env.BSC_RPC_URL ? [process.env.BSC_RPC_URL.trim()] : []),
    'https://bsc-dataseed.binance.org/',
    'https://bsc-dataseed1.defibit.io/',
    'https://bsc-dataseed1.ninicoin.io/',
  ],
  97: [
    ...(process.env.BSC_RPC_URL ? [process.env.BSC_RPC_URL.trim()] : []),
    'https://data-seed-prebsc-1-s1.binance.org:8545/',
    'https://bsc-testnet-rpc.publicnode.com',
  ],
};

const ROUTER_VERIFY_ABI = [
  'function usdtDecimals() view returns (uint8)',
  'function voucherSigner() view returns (address)',
  'function currentPhase() view returns (uint8)',
  'function userHeldUBTC(address user) view returns (uint256)',
  'function userTotalInvestedUSD18(address user) view returns (uint256)',
  'function lockedBonusUBTC(address user) view returns (uint256)',
  'function hasLockedSellPlan(address user) view returns (bool)',
  'function getUserQueueStatus(address user, uint8 phase) view returns (uint256 serialNumber, uint256 headSerialNumber, uint256 tokensAhead, uint256 remainingInOrder, uint256 initialInOrder)',
  'event PurchasedDirectUSDT(address indexed buyer, uint8 indexed phase, uint256 usdtPaid, uint256 ubtcDeliveredToWallet, uint256 eliteBonusLockedUBTC, uint256 depositWalletReceivedUSDT)',
  'event QueuedForSale(address indexed seller, uint8 indexed phase, uint256 indexed serialNumber, uint256 amountUBTC)',
  'event DirectSellerSettled(address indexed seller, address indexed buyer, uint8 indexed phase, uint256 serialNumber, uint256 sellerTokensSold, uint256 sellerNetPayoutUSDT, uint256 sponsorRoyaltyUSDT, uint256 communityPoolAddedUSDT)',
  'event FIFOOrderFilled(address indexed seller, address indexed buyer, uint8 indexed phase, uint256 serialNumber, uint256 sellerTokensSold, uint256 sellerNetPayoutUSDT, uint256 sponsorRoyaltyUSDT, uint256 communityPoolAddedUSDT)',
  'event ReferralCredited(address indexed referrer, address indexed buyer, uint256 commissionBasisUSDT, uint256 commissionUSDT)',
  'event ProceedsWithdrawn(address indexed user, uint256 grossUSDT, uint256 feeToDepositUSDT, uint256 netFromWithdrawalUSDT)',
  'event VoucherWithdrawn(address indexed user, uint256 indexed nonce, uint256 grossUSDT, uint256 feeToDepositUSDT, uint256 netFromWithdrawalUSDT)',
  'event EliteBonusClaimed(address indexed user, uint256 amountUBTC)',
  'event UnfilledEscrowReclaimed(address indexed seller, uint256 totalReclaimedUBTC)',
];

const ERC20_BALANCE_ABI = ['function balanceOf(address owner) view returns (uint256)'];

const routerIface = new Interface(ROUTER_VERIFY_ABI);

export type VerifiableRouterEvent =
  | 'PurchasedDirectUSDT'
  | 'QueuedForSale'
  | 'ProceedsWithdrawn'
  | 'VoucherWithdrawn'
  | 'EliteBonusClaimed'
  | 'UnfilledEscrowReclaimed';

export function isValidTxHash(hash: string): boolean {
  return /^0x[a-fA-F0-9]{64}$/.test(String(hash || '').trim());
}

export function isValidAddress(addr: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(String(addr || '').trim());
}

async function withRpcProvider<T>(chainId: number, fn: (provider: JsonRpcProvider) => Promise<T>): Promise<T> {
  const urls = RPC_LIST[chainId === 97 ? 97 : 56] || RPC_LIST[56];
  let lastErr: unknown = null;
  for (const url of urls) {
    if (!url) continue;
    try {
      const provider = new JsonRpcProvider(url, chainId === 97 ? 97 : 56, { staticNetwork: true });
      return await fn(provider);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('BSC RPC verification node unreachable.');
}

export interface VerifiedRouterReceipt {
  txHash: string;
  from: string;
  blockNumber: number;
  usdtDecimals: number;
  purchased?: {
    buyer: string;
    phase: number;
    usdtPaidUSD: number;
    ubtcDelivered: number;
    eliteBonusLocked: number;
    depositWalletReceivedUSD: number;
  };
  referralCredited?: {
    referrer: string;
    buyer: string;
    commissionBasisUSD: number;
    commissionUSD: number;
  };
  sellerSettledUSD?: number;
  companyGrossUSD?: number;
  queued?: {
    seller: string;
    totalQueuedUBTC: number;
    phases: Array<{ phase: number; serialNumber: number; amountUBTC: number }>;
  };
  proceedsWithdrawn?: {
    user: string;
    grossUSDT: number;
    feeUSDT: number;
    netUSDT: number;
  };
  voucherWithdrawn?: {
    user: string;
    nonce: string;
    grossUSDT: number;
    feeUSDT: number;
    netUSDT: number;
  };
  eliteClaimed?: {
    user: string;
    amountUBTC: number;
  };
  reclaimed?: {
    seller: string;
    totalReclaimedUBTC: number;
  };
}

export async function verifyRouterTxOnBsc(params: {
  chainId: number;
  txHash: string;
  presaleContract: string;
  expectedEvent: VerifiableRouterEvent;
  expectedActorWallet?: string;
}): Promise<VerifiedRouterReceipt> {
  const cleanHash = String(params.txHash || '').trim();
  if (!isValidTxHash(cleanHash)) {
    throw new Error('Valid BSC transaction hash (0x...) is required.');
  }
  const routerAddr = String(params.presaleContract || '').trim();
  if (!isValidAddress(routerAddr)) {
    throw new Error('Presale Router contract address is not configured.');
  }

  return withRpcProvider(params.chainId, async (provider) => {
    let receipt = await provider.getTransactionReceipt(cleanHash);
    if (!receipt) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        receipt = await provider.getTransactionReceipt(cleanHash);
        if (receipt) break;
      }
    }
    if (!receipt) {
      throw new Error('Transaction receipt not found on BSC yet. Please wait a few seconds and retry.');
    }
    if (receipt.status !== 1) {
      throw new Error('Transaction reverted on BSC (status = 0).');
    }
    if (!receipt.to || receipt.to.toLowerCase() !== routerAddr.toLowerCase()) {
      throw new Error('Transaction target does not match the configured Presale Router contract.');
    }

    let usdtDecimals = 18;
    try {
      const routerRead = new Contract(routerAddr, ROUTER_VERIFY_ABI, provider);
      usdtDecimals = Number(await routerRead.usdtDecimals()) || 18;
    } catch {
      usdtDecimals = 18;
    }

    const result: VerifiedRouterReceipt = {
      txHash: cleanHash,
      from: receipt.from,
      blockNumber: receipt.blockNumber,
      usdtDecimals,
    };

    const queuedPhases: Array<{ phase: number; serialNumber: number; amountUBTC: number }> = [];
    let queuedSeller = '';
    let queuedTotalUBTC = 0;
    let sellerSettledUSD = 0;

    for (const log of receipt.logs) {
      if (String(log.address || '').toLowerCase() !== routerAddr.toLowerCase()) continue;
      try {
        const parsed = routerIface.parseLog({ topics: [...log.topics], data: log.data });
        if (!parsed) continue;
        if (parsed.name === 'PurchasedDirectUSDT') {
          result.purchased = {
            buyer: String(parsed.args[0]),
            phase: Number(parsed.args[1]),
            usdtPaidUSD: Number(formatUnits(BigInt(parsed.args[2]), usdtDecimals)),
            ubtcDelivered: Number(formatUnits(BigInt(parsed.args[3]), 18)),
            eliteBonusLocked: Number(formatUnits(BigInt(parsed.args[4]), 18)),
            depositWalletReceivedUSD: Number(formatUnits(BigInt(parsed.args[5]), usdtDecimals)),
          };
        } else if (parsed.name === 'DirectSellerSettled' || parsed.name === 'FIFOOrderFilled') {
          const sellerNet = Number(formatUnits(BigInt(parsed.args[5]), usdtDecimals));
          const royalty = Number(formatUnits(BigInt(parsed.args[6]), usdtDecimals));
          const poolAdd = Number(formatUnits(BigInt(parsed.args[7]), usdtDecimals));
          sellerSettledUSD += sellerNet + royalty + poolAdd;
        } else if (parsed.name === 'ReferralCredited') {
          result.referralCredited = {
            referrer: String(parsed.args[0]),
            buyer: String(parsed.args[1]),
            commissionBasisUSD: Number(formatUnits(BigInt(parsed.args[2]), usdtDecimals)),
            commissionUSD: Number(formatUnits(BigInt(parsed.args[3]), usdtDecimals)),
          };
        } else if (parsed.name === 'QueuedForSale') {
          queuedSeller = String(parsed.args[0]);
          const amt = Number(formatUnits(BigInt(parsed.args[3]), 18));
          queuedTotalUBTC += amt;
          queuedPhases.push({
            phase: Number(parsed.args[1]),
            serialNumber: Number(parsed.args[2]),
            amountUBTC: amt,
          });
        } else if (parsed.name === 'ProceedsWithdrawn') {
          result.proceedsWithdrawn = {
            user: String(parsed.args[0]),
            grossUSDT: Number(formatUnits(BigInt(parsed.args[1]), usdtDecimals)),
            feeUSDT: Number(formatUnits(BigInt(parsed.args[2]), usdtDecimals)),
            netUSDT: Number(formatUnits(BigInt(parsed.args[3]), usdtDecimals)),
          };
        } else if (parsed.name === 'VoucherWithdrawn') {
          result.voucherWithdrawn = {
            user: String(parsed.args[0]),
            nonce: BigInt(parsed.args[1]).toString(),
            grossUSDT: Number(formatUnits(BigInt(parsed.args[2]), usdtDecimals)),
            feeUSDT: Number(formatUnits(BigInt(parsed.args[3]), usdtDecimals)),
            netUSDT: Number(formatUnits(BigInt(parsed.args[4]), usdtDecimals)),
          };
        } else if (parsed.name === 'EliteBonusClaimed') {
          result.eliteClaimed = {
            user: String(parsed.args[0]),
            amountUBTC: Number(formatUnits(BigInt(parsed.args[1]), 18)),
          };
        } else if (parsed.name === 'UnfilledEscrowReclaimed') {
          result.reclaimed = {
            seller: String(parsed.args[0]),
            totalReclaimedUBTC: Number(formatUnits(BigInt(parsed.args[1]), 18)),
          };
        }
      } catch {
        // ignore unknown logs
      }
    }

    if (queuedPhases.length > 0) {
      result.queued = {
        seller: queuedSeller,
        totalQueuedUBTC: queuedTotalUBTC,
        phases: queuedPhases,
      };
    }

    if (result.purchased) {
      result.sellerSettledUSD = Number(sellerSettledUSD.toFixed(2));
      const companyFromReceipt = Number(
        (result.purchased.depositWalletReceivedUSD + (result.referralCredited?.commissionUSD || 0)).toFixed(2)
      );
      result.companyGrossUSD =
        companyFromReceipt > 0
          ? companyFromReceipt
          : Math.max(0, Number((result.purchased.usdtPaidUSD - sellerSettledUSD).toFixed(2)));
    }

    const expectedWallet = String(params.expectedActorWallet || '').trim().toLowerCase();
    if (params.expectedEvent === 'PurchasedDirectUSDT') {
      if (!result.purchased) throw new Error('PurchasedDirectUSDT event missing from transaction.');
      if (expectedWallet && result.purchased.buyer.toLowerCase() !== expectedWallet) {
        throw new Error('Buyer address in BSC transaction does not match connected wallet.');
      }
    } else if (params.expectedEvent === 'QueuedForSale') {
      if (!result.queued) throw new Error('QueuedForSale event missing from transaction.');
      if (expectedWallet && result.queued.seller.toLowerCase() !== expectedWallet) {
        throw new Error('Seller address in BSC transaction does not match connected wallet.');
      }
    } else if (params.expectedEvent === 'ProceedsWithdrawn') {
      if (!result.proceedsWithdrawn) throw new Error('ProceedsWithdrawn event missing from transaction.');
      if (expectedWallet && result.proceedsWithdrawn.user.toLowerCase() !== expectedWallet) {
        throw new Error('Recipient address in ProceedsWithdrawn does not match wallet.');
      }
    } else if (params.expectedEvent === 'VoucherWithdrawn') {
      if (!result.voucherWithdrawn) throw new Error('VoucherWithdrawn event missing from transaction.');
      if (expectedWallet && result.voucherWithdrawn.user.toLowerCase() !== expectedWallet) {
        throw new Error('Recipient address in VoucherWithdrawn does not match wallet.');
      }
    } else if (params.expectedEvent === 'EliteBonusClaimed') {
      if (!result.eliteClaimed) throw new Error('EliteBonusClaimed event missing from transaction.');
    } else if (params.expectedEvent === 'UnfilledEscrowReclaimed') {
      if (!result.reclaimed) throw new Error('UnfilledEscrowReclaimed event missing from transaction.');
    }

    return result;
  });
}

export function getVoucherSignerInfo(): { configured: boolean; address: string } {
  const pk = (process.env.VOUCHER_SIGNER_PRIVATE_KEY || '').trim();
  if (!pk) return { configured: false, address: '' };
  try {
    const normalized = pk.startsWith('0x') ? pk : `0x${pk}`;
    const wallet = new Wallet(normalized);
    return { configured: true, address: wallet.address };
  } catch {
    return { configured: false, address: '' };
  }
}

export async function signWithdrawVoucherEip712(params: {
  chainId: number;
  presaleContract: string;
  recipient: string;
  grossUSD: number;
}): Promise<{
  grossAmountRaw: string;
  grossUSD: number;
  nonce: string;
  deadline: number;
  signature: string;
  signerAddress: string;
}> {
  const pk = (process.env.VOUCHER_SIGNER_PRIVATE_KEY || '').trim();
  if (!pk) {
    throw new Error(
      'Voucher Signer is not configured on the server yet (set VOUCHER_SIGNER_PRIVATE_KEY in server .env).'
    );
  }
  if (!isValidAddress(params.presaleContract)) {
    throw new Error('Presale Router contract address is not configured.');
  }
  if (!isValidAddress(params.recipient)) {
    throw new Error('Valid recipient wallet address (0x...) is required.');
  }
  if (!Number.isFinite(params.grossUSD) || params.grossUSD < 10) {
    throw new Error('Minimum on-chain voucher withdrawal is $10.00 USDT.');
  }

  const normalizedPk = pk.startsWith('0x') ? pk : `0x${pk}`;
  const signer = new Wallet(normalizedPk);
  const activeChainId = params.chainId === 97 ? 97 : 56;
  const routerAddr = params.presaleContract.trim();

  let usdtDecimals = 18;
  try {
    await withRpcProvider(activeChainId, async (provider) => {
      const routerRead = new Contract(routerAddr, ROUTER_VERIFY_ABI, provider);
      usdtDecimals = Number(await routerRead.usdtDecimals()) || 18;
      const onChainSigner = String(await routerRead.voucherSigner()).toLowerCase();
      if (onChainSigner && onChainSigner !== signer.address.toLowerCase()) {
        throw new Error(
          `Server VOUCHER_SIGNER_PRIVATE_KEY (${signer.address}) does not match Router voucherSigner (${onChainSigner}).`
        );
      }
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('does not match')) {
      throw err;
    }
  }

  const fixedUsd = Number(params.grossUSD.toFixed(2));
  const [whole = '0', frac = ''] = fixedUsd.toFixed(2).split('.');
  const paddedFrac = frac.padEnd(usdtDecimals, '0').slice(0, usdtDecimals);
  const grossAmountRaw = (
    BigInt(whole) * (BigInt(10) ** BigInt(usdtDecimals)) +
    BigInt(paddedFrac || '0')
  ).toString();

  const nonce = `${Date.now()}${Math.floor(1000 + Math.random() * 9000)}`;
  const deadline = Math.floor(Date.now() / 1000) + 15 * 60; // 15 min window

  const domain = {
    name: 'uBTCHybridProRouter',
    version: '1',
    chainId: activeChainId,
    verifyingContract: routerAddr,
  };

  const types = {
    WithdrawVoucher: [
      { name: 'recipient', type: 'address' },
      { name: 'usdtAmount', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
    ],
  };

  const value = {
    recipient: params.recipient.trim(),
    usdtAmount: BigInt(grossAmountRaw),
    nonce: BigInt(nonce),
    deadline: BigInt(deadline),
  };

  const signature = await signer.signTypedData(domain, types, value);

  return {
    grossAmountRaw,
    grossUSD: fixedUsd,
    nonce,
    deadline,
    signature,
    signerAddress: signer.address,
  };
}

export interface WalletPresaleOnChainSummary {
  walletAddress: string;
  currentPhase: number;
  userHeldUBTC: number;
  userTotalInvestedUSD: number;
  ubtcWalletBalance: number;
  lockedBonusUBTC: number;
  hasLockedSellPlan: boolean;
  phaseInitials: [number, number, number, number];
}

export async function readWalletPresaleStateOnBsc(params: {
  chainId: number;
  presaleContract: string;
  ubtcContract?: string;
  walletAddress: string;
}): Promise<WalletPresaleOnChainSummary> {
  const walletAddr = String(params.walletAddress || '').trim();
  const routerAddr = String(params.presaleContract || '').trim();
  if (!isValidAddress(walletAddr)) {
    throw new Error('Valid wallet address is required.');
  }
  if (!isValidAddress(routerAddr)) {
    throw new Error('Presale Router contract address is not configured.');
  }

  return withRpcProvider(params.chainId, async (provider) => {
    const routerRead = new Contract(routerAddr, ROUTER_VERIFY_ABI, provider);
    const ubtcRead = isValidAddress(params.ubtcContract || '')
      ? new Contract(String(params.ubtcContract).trim(), ERC20_BALANCE_ABI, provider)
      : null;

    const [
      curPhaseRaw,
      heldRaw,
      investedRaw,
      bonusRaw,
      hasLockedRaw,
      walletBalRaw,
      p0,
      p1,
      p2,
      p3,
    ] = await Promise.all([
      routerRead.currentPhase(),
      routerRead.userHeldUBTC(walletAddr),
      routerRead.userTotalInvestedUSD18(walletAddr).catch(() => BigInt(0)),
      routerRead.lockedBonusUBTC(walletAddr),
      routerRead.hasLockedSellPlan(walletAddr),
      ubtcRead ? ubtcRead.balanceOf(walletAddr).catch(() => BigInt(0)) : Promise.resolve(BigInt(0)),
      routerRead.getUserQueueStatus(walletAddr, 0),
      routerRead.getUserQueueStatus(walletAddr, 1),
      routerRead.getUserQueueStatus(walletAddr, 2),
      routerRead.getUserQueueStatus(walletAddr, 3),
    ]);

    const fmt18 = (v: unknown) => Number(Number(formatUnits(BigInt((v as bigint) || 0), 18)).toFixed(4));
    const fmt2 = (v: unknown) => Number(Number(formatUnits(BigInt((v as bigint) || 0), 18)).toFixed(2));

    return {
      walletAddress: walletAddr,
      currentPhase: Number(curPhaseRaw || 0),
      userHeldUBTC: fmt18(heldRaw),
      userTotalInvestedUSD: fmt2(investedRaw),
      ubtcWalletBalance: fmt18(walletBalRaw),
      lockedBonusUBTC: fmt18(bonusRaw),
      hasLockedSellPlan: Boolean(hasLockedRaw),
      phaseInitials: [fmt18(p0[4]), fmt18(p1[4]), fmt18(p2[4]), fmt18(p3[4])],
    };
  });
}

export interface OnChainPurchaseEventRecord {
  txHash: string;
  blockNumber: number;
  buyer: string;
  phase: number;
  usdtPaidUSD: number;
  ubtcDelivered: number;
  depositWalletReceivedUSD: number;
  referrerOnChain: string;
  companyGrossUSD: number;
  referralCredited?: {
    referrer: string;
    buyer: string;
    commissionBasisUSD: number;
    commissionUSD: number;
  };
}

export async function fetchOnChainUserReferrer(params: {
  chainId: number;
  presaleContract: string;
  walletAddress: string;
}): Promise<string> {
  const routerAddr = String(params.presaleContract || '').trim();
  const buyerAddr = String(params.walletAddress || '').trim();
  if (!isValidAddress(routerAddr) || !isValidAddress(buyerAddr)) {
    return '';
  }
  try {
    return await withRpcProvider(params.chainId, async (provider) => {
      const routerRead = new Contract(
        routerAddr,
        ['function userReferrer(address) view returns (address)'],
        provider
      );
      const ref = String(await routerRead.userReferrer(buyerAddr));
      return isValidAddress(ref) && ref.toLowerCase() !== '0x0000000000000000000000000000000000000000'
        ? ref
        : '';
    });
  } catch {
    return '';
  }
}

export async function fetchRecentPurchasesFromBsc(params: {
  chainId: number;
  presaleContract: string;
  lookbackBlocks?: number;
  fromBlock?: number;
}): Promise<{ latestBlock: number; purchases: OnChainPurchaseEventRecord[] }> {
  const routerAddr = String(params.presaleContract || '').trim();
  if (!isValidAddress(routerAddr)) {
    return { latestBlock: 0, purchases: [] };
  }

  const urls = Array.from(
    new Set([
      params.chainId === 97 ? 'https://bsc-testnet-rpc.publicnode.com' : 'https://bsc-rpc.publicnode.com',
      ...(process.env.BSC_RPC_URL ? [process.env.BSC_RPC_URL.trim()] : []),
      params.chainId === 97 ? 'https://data-seed-prebsc-1-s1.binance.org:8545/' : 'https://1rpc.io/bnb',
      params.chainId === 97 ? '' : 'https://bsc.meowrpc.com',
    ].filter(Boolean))
  );

  let rpcUrl = '';
  let latestBlock = 0;
  for (const url of urls) {
    try {
      const provider = new JsonRpcProvider(url, params.chainId === 97 ? 97 : 56, { staticNetwork: true, batchMaxCount: 1 });
      const head = await provider.getBlockNumber();
      if (head <= 0) continue;
      const safeHead = Math.max(0, head - 15);
      // Probe eth_getLogs on a 4,500-block window so nodes with tight range caps are validated accurately
      const probeFrom = Math.max(0, safeHead - 4_500);
      const probeResp = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_getLogs',
          params: [
            {
              address: routerAddr,
              fromBlock: '0x' + probeFrom.toString(16),
              toBlock: '0x' + safeHead.toString(16),
            },
          ],
        }),
      }).then((r) => r.json());
      if (probeResp?.error || !Array.isArray(probeResp?.result)) {
        continue;
      }
      latestBlock = safeHead;
      rpcUrl = url;
      break;
    } catch {
      // try next rpc
    }
  }

  if (!rpcUrl || latestBlock <= 0) {
    throw new Error('No BSC RPC node supporting eth_getLogs is currently reachable.');
  }

  const provider = new JsonRpcProvider(rpcUrl, params.chainId === 97 ? 97 : 56, { staticNetwork: true, batchMaxCount: 1 });
  const routerRead = new Contract(
    routerAddr,
    [
      'function usdtDecimals() view returns (uint8)',
      'function userReferrer(address) view returns (address)',
    ],
    provider
  );

  let usdtDecimals = 18;
  try {
    usdtDecimals = Number(await routerRead.usdtDecimals()) || 18;
  } catch {
    usdtDecimals = 18;
  }

  const startBlock =
    params.fromBlock && params.fromBlock > 0
      ? Math.min(params.fromBlock, latestBlock)
      : Math.max(0, latestBlock - (params.lookbackBlocks ?? 450_000));

  const chunks: Array<[number, number]> = [];
  const chunkSize = 4_500;
  for (let to = latestBlock; to >= startBlock; to -= chunkSize) {
    const from = Math.max(startBlock, to - chunkSize + 1);
    chunks.push([from, to]);
    if (from === 0) break;
  }

  type RawLogItem = { topics: string[]; data: string; transactionHash: string; blockNumber: string };

  const fetchChunkLogs = async (from: number, to: number): Promise<RawLogItem[]> => {
    let currentTo = to;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (currentTo < from) return [];
      try {
        const resp = await fetch(rpcUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_getLogs',
            params: [
              {
                address: routerAddr,
                fromBlock: '0x' + from.toString(16),
                toBlock: '0x' + currentTo.toString(16),
              },
            ],
          }),
        }).then((r) => r.json());
        if (!resp?.error && Array.isArray(resp?.result)) {
          return resp.result as RawLogItem[];
        }
        const errMsg = String(resp?.error?.message || '');
        const lowerErr = errMsg.toLowerCase();
        if (lowerErr.includes('beyond current head') && attempt < 2) {
          const headMatch = errMsg.match(/head\s+(\d+)/i);
          const reportedHead = headMatch ? Number(headMatch[1]) : 0;
          currentTo = reportedHead > 0 ? Math.max(from, reportedHead - 10) : Math.max(from, currentTo - 120);
          continue;
        }
        if (currentTo - from > 500) {
          const mid = Math.floor((from + currentTo) / 2);
          const [left, right] = await Promise.all([
            fetchChunkLogs(from, mid),
            fetchChunkLogs(mid + 1, currentTo),
          ]);
          return [...left, ...right];
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
          continue;
        }
      } catch {
        if (currentTo - from > 500) {
          const mid = Math.floor((from + currentTo) / 2);
          const [left, right] = await Promise.all([
            fetchChunkLogs(from, mid),
            fetchChunkLogs(mid + 1, currentTo),
          ]);
          return [...left, ...right];
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        }
      }
    }
    return [];
  };

  const rawLogs: RawLogItem[] = [];
  for (let i = 0; i < chunks.length; i += 3) {
    const batch = chunks.slice(i, i + 3).map(([from, to]) => fetchChunkLogs(from, to));
    const settled = await Promise.all(batch);
    for (const arr of settled) rawLogs.push(...arr);
  }

  if (rawLogs.length === 0) {
    return { latestBlock, purchases: [] };
  }

  const byTx = new Map<
    string,
    {
      blockNumber: number;
      purchased?: {
        buyer: string;
        phase: number;
        usdtPaidUSD: number;
        ubtcDelivered: number;
        depositWalletReceivedUSD: number;
      };
      sellerSettledUSD: number;
      referralCredited?: {
        referrer: string;
        buyer: string;
        commissionBasisUSD: number;
        commissionUSD: number;
      };
    }
  >();

  for (const log of rawLogs) {
    try {
      const parsed = routerIface.parseLog({ topics: [...log.topics], data: log.data });
      if (!parsed) continue;
      const txHash = String(log.transactionHash || '').toLowerCase();
      if (!txHash) continue;
      const entry = byTx.get(txHash) || {
        blockNumber: parseInt(String(log.blockNumber || '0x0'), 16) || 0,
        sellerSettledUSD: 0,
      };
      if (parsed.name === 'PurchasedDirectUSDT') {
        entry.purchased = {
          buyer: String(parsed.args[0]),
          phase: Number(parsed.args[1]),
          usdtPaidUSD: Number(formatUnits(BigInt(parsed.args[2]), usdtDecimals)),
          ubtcDelivered: Number(formatUnits(BigInt(parsed.args[3]), 18)),
          depositWalletReceivedUSD: Number(formatUnits(BigInt(parsed.args[5]), usdtDecimals)),
        };
      } else if (parsed.name === 'DirectSellerSettled' || parsed.name === 'FIFOOrderFilled') {
        const sellerNet = Number(formatUnits(BigInt(parsed.args[5]), usdtDecimals));
        const royalty = Number(formatUnits(BigInt(parsed.args[6]), usdtDecimals));
        const poolAdd = Number(formatUnits(BigInt(parsed.args[7]), usdtDecimals));
        entry.sellerSettledUSD += sellerNet + royalty + poolAdd;
      } else if (parsed.name === 'ReferralCredited') {
        entry.referralCredited = {
          referrer: String(parsed.args[0]),
          buyer: String(parsed.args[1]),
          commissionBasisUSD: Number(formatUnits(BigInt(parsed.args[2]), usdtDecimals)),
          commissionUSD: Number(formatUnits(BigInt(parsed.args[3]), usdtDecimals)),
        };
      }
      byTx.set(txHash, entry);
    } catch {
      // ignore unparsed logs
    }
  }

  const purchases: OnChainPurchaseEventRecord[] = [];
  const buyerRefCache = new Map<string, string>();

  for (const [txHash, item] of byTx.entries()) {
    if (!item.purchased) continue;
    const buyerLower = item.purchased.buyer.toLowerCase();
    let refOnChain = item.referralCredited?.referrer || buyerRefCache.get(buyerLower) || '';
    if (!refOnChain) {
      try {
        refOnChain = String(await routerRead.userReferrer(item.purchased.buyer));
        buyerRefCache.set(buyerLower, refOnChain);
      } catch {
        refOnChain = '';
      }
    }

    const companyFromReceipt = Number(
      (item.purchased.depositWalletReceivedUSD + (item.referralCredited?.commissionUSD || 0)).toFixed(2)
    );
    const companyGrossUSD =
      companyFromReceipt > 0
        ? companyFromReceipt
        : Math.max(0, Number((item.purchased.usdtPaidUSD - item.sellerSettledUSD).toFixed(2)));

    purchases.push({
      txHash,
      blockNumber: item.blockNumber,
      buyer: item.purchased.buyer,
      phase: item.purchased.phase,
      usdtPaidUSD: item.purchased.usdtPaidUSD,
      ubtcDelivered: item.purchased.ubtcDelivered,
      depositWalletReceivedUSD: item.purchased.depositWalletReceivedUSD,
      referrerOnChain: refOnChain,
      companyGrossUSD,
      referralCredited: item.referralCredited,
    });
  }

  purchases.sort((a, b) => a.blockNumber - b.blockNumber);
  return { latestBlock, purchases };
}

