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
  'event PurchasedDirectUSDT(address indexed buyer, uint8 indexed phase, uint256 usdtPaid, uint256 ubtcDeliveredToWallet, uint256 eliteBonusLockedUBTC, uint256 depositWalletReceivedUSDT)',
  'event QueuedForSale(address indexed seller, uint8 indexed phase, uint256 indexed serialNumber, uint256 amountUBTC)',
  'event DirectSellerSettled(address indexed seller, address indexed buyer, uint8 indexed phase, uint256 serialNumber, uint256 sellerTokensSold, uint256 sellerNetPayoutUSDT, uint256 sponsorRoyaltyUSDT, uint256 communityPoolAddedUSDT)',
  'event ReferralCredited(address indexed referrer, address indexed buyer, uint256 commissionBasisUSDT, uint256 commissionUSDT)',
  'event ProceedsWithdrawn(address indexed user, uint256 grossUSDT, uint256 feeToDepositUSDT, uint256 netFromWithdrawalUSDT)',
  'event VoucherWithdrawn(address indexed user, uint256 indexed nonce, uint256 grossUSDT, uint256 feeToDepositUSDT, uint256 netFromWithdrawalUSDT)',
  'event EliteBonusClaimed(address indexed user, uint256 amountUBTC)',
  'event UnfilledEscrowReclaimed(address indexed seller, uint256 totalReclaimedUBTC)',
];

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
  };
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
