import React from 'react';

interface Coin3DProps {
  size?: number;
  frontText?: string;
  backText?: string;
  className?: string;
  style?: React.CSSProperties;
}

export const Coin3D: React.FC<Coin3DProps> = ({
  size = 132,
  frontText = 'µB',
  backText = '21M',
  className = '',
  style = {},
}) => {
  // Generate 19 layers for 3D extrusion effect
  const edges = Array.from({ length: 19 }, (_, k) => {
    const isAlt = k % 2 === 1;
    const zOffset = ((k - 9) * 0.0062).toFixed(4);
    return (
      <i
        key={k}
        className={`ce ${isAlt ? 'o' : ''}`}
        style={{ transform: `translateZ(calc(var(--s) * ${zOffset}))` }}
      />
    );
  });

  return (
    <div
      className={`coinhost ${className}`}
      data-s={size}
      style={
        {
          '--s': `${size}px`,
          ...style,
        } as React.CSSProperties
      }
    >
      <div className="cw">
        <div className="cn">
          {edges}
          <div className="cf select-none">
            {frontText}
          </div>
          <div className="cf bk select-none">
            {backText}
          </div>
        </div>
      </div>
    </div>
  );
};
