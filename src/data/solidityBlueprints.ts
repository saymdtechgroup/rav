import ubtcRouterSol from '../../contracts/uBTCPresaleRouter.sol?raw';
import ubtcTokenSol from '../../contracts/uBTC.sol?raw';
import zusdVaultSol from '../../contracts/zUSD.sol?raw';

export interface SolidityContractDoc {
  id: 'zusd' | 'ubtc' | 'router';
  filename: string;
  title: string;
  summary: string;
  code: string;
}

export const TOKEN_CONFIG = {
  networkName: 'BNB Smart Chain (BEP-20)',
  chainIdHex: '0x38',
  zUSD: {
    symbol: 'zUSD',
    name: 'zUSD Stable Dollar',
    decimals: 18,
    contractAddress: '0x94c2A1f8d3E5b70F12a9C84B2E17d635c4B89102',
    image: 'https://cdn-icons-png.flaticon.com/512/14446/14446252.png',
  },
  uBTC: {
    symbol: 'uBTC',
    name: 'MicroBitcoin',
    decimals: 18,
    contractAddress: '0x773bbAcbD4cfee6Bde38944669Bd0af748E211B8',
    image: 'https://cdn-icons-png.flaticon.com/512/2592/2592231.png',
  },
};

export const SOLIDITY_BLUEPRINTS: SolidityContractDoc[] = [
  {
    id: 'router',
    filename: 'contracts/uBTCPresaleRouter.sol',
    title: 'Full Remix-Ready Dual-Wallet Presale Router (BEP-20 + EIP-712)',
    summary:
      'Complete contract: 8M Fresh Supply (1M/1M/2M/4M @ $0.50/$2.50/$12.50/$62.50) + 7M Seller Resale = 15M Vol, $312.50 Listing, Multi-Batch Incremental Escrow Lock & Current-Tail FIFO Serials, 50/50 Direct Buyer, 80/10/10 Split & EIP-712.',
    code: ubtcRouterSol,
  },
  {
    id: 'ubtc',
    filename: 'contracts/uBTC.sol',
    title: 'Full Remix-Ready uBTC Token (21M Cap + Pre-Launch Lock + 1% Daily Sell Limit)',
    summary:
      '21M fixed supply BEP-20 token: PresaleRouter & DepositWallet exempt during presale, PancakeSwap V2/V3/SmartRouter lock until openPublicTrading(), aur launch ke baad 1%/day anti-dump sell limit.',
    code: ubtcTokenSol,
  },
  {
    id: 'zusd',
    filename: 'contracts/zUSD.sol',
    title: 'Optional: zUSD Stablecoin & 1:1 USDT Reserve Vault',
    summary:
      'Optional stablecoin + 1:1 USDT reserve vault agar future me zUSD mint/redeem chalu karna ho.',
    code: zusdVaultSol,
  },
];
