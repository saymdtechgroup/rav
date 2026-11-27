import React, { useMemo } from 'react';

export const BlockchainTrack: React.FC = () => {
  const blocks = useMemo(() => {
    const hexChars = '0123456789abcdef';
    const generateHash = () => {
      let q = '0x';
      for (let i = 0; i < 4; i++) q += hexChars[(Math.random() * 16) | 0];
      q += '…';
      for (let i = 0; i < 4; i++) q += hexChars[(Math.random() * 16) | 0];
      return q;
    };

    const initialBlock = 19482301;
    const items = [];
    for (let i = 0; i < 10; i++) {
      items.push({
        num: (initialBlock + i).toLocaleString('en-US'),
        hash: generateHash(),
        delay: (i * 0.35).toFixed(2),
      });
    }
    return items;
  }, []);

  return (
    <div className="chain w-full" aria-hidden="true">
      <div className="track flex items-center">
        {/* Render repeated list for continuous marquee loop */}
        {[...blocks, ...blocks, ...blocks].map((blk, idx) => (
          <div
            key={idx}
            className="blk select-none"
            style={{ animationDelay: `${blk.delay}s` }}
          >
            <b>Block #{blk.num}</b>
            <span>{blk.hash}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
