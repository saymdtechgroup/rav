import React, { useEffect, useState } from 'react';
import { PHASES, PublicPresaleStats } from '../types/presale';

interface BlockchainTrackProps {
  curPhase?: number;
  chainId?: number;
  publicStats?: PublicPresaleStats | null;
}

export const BlockchainTrack: React.FC<BlockchainTrackProps> = ({
  curPhase = 0,
  chainId = 56,
  publicStats = null,
}) => {
  const [latestBlock, setLatestBlock] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const rpcUrl =
      chainId === 97
        ? 'https://data-seed-prebsc-1-s1.binance.org:8545/'
        : 'https://bsc-dataseed.binance.org/';

    const fetchBlock = async () => {
      try {
        const res = await fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { result?: string };
        if (active && data?.result) {
          const parsed = parseInt(data.result, 16);
          if (Number.isFinite(parsed) && parsed > 0) {
            setLatestBlock(parsed);
          }
        }
      } catch {
        // ignore transient RPC errors
      }
    };

    void fetchBlock();
    const timer = window.setInterval(() => void fetchBlock(), 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [chainId]);

  const activePhase = PHASES[Math.min(3, Math.max(0, curPhase))];
  const networkShort = chainId === 97 ? 'BSC Testnet (97)' : 'BSC Mainnet (56)';
  const totalTurnover = publicStats?.totalTurnoverUSD || 0;
  const totalHolders = publicStats?.totalHolders || 0;

  const items = [
    {
      title: latestBlock ? `BSC #${latestBlock.toLocaleString('en-US')}` : networkShort,
      sub: 'Live RPC Verified',
    },
    {
      title: `${activePhase.name} · $${activePhase.price.toFixed(2)}`,
      sub: curPhase > 3 ? 'Presale Complete' : 'Active Round',
    },
    {
      title: `Turnover $${totalTurnover.toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
      sub: `${totalHolders.toLocaleString('en-US')} Verified Wallets`,
    },
    {
      title: 'Listing Target $312.50',
      sub: '21,000,000 Max Supply',
    },
    {
      title: '80 / 10 / 10 Split',
      sub: 'FIFO + Direct Fast-Track',
    },
  ];

  return (
    <div className="chain w-full" aria-hidden="true">
      <div className="track flex items-center">
        {[...items, ...items, ...items].map((item, idx) => (
          <div
            key={idx}
            className="blk select-none"
            style={{ animationDelay: `${(idx % 5) * 0.35}s` }}
          >
            <b>{item.title}</b>
            <span>{item.sub}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
