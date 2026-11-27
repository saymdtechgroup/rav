import React from 'react';
import { Coin3D } from './Coin3D';
import { PHASES, ScreenId } from '../types/presale';

interface ScreenGoalProps {
  curPhase: number;
  selectedGoal: number;
  onSelectGoal: (index: number) => void;
  onContinue: () => void;
}

export const ScreenGoal: React.FC<ScreenGoalProps> = ({
  curPhase,
  selectedGoal,
  onSelectGoal,
  onContinue,
}) => {
  const getPhaseStatus = (i: number) => {
    if (i < curPhase) return 'done';
    if (i === curPhase) return 'live';
    return 'lock';
  };

  const goalsData = [
    { icon: '⚡', title: 'Buy in Phase 1', phaseIndex: 0 },
    { icon: '🚀', title: 'Buy in Phase 2', phaseIndex: 1 },
    { icon: '💎', title: 'Buy in Phase 3', phaseIndex: 2 },
    { icon: '👑', title: 'Buy in Phase 4', phaseIndex: 3 },
    { icon: '🔒', title: 'Hold until listing', desc: 'Planned listing price $312.50' },
    { icon: '📈', title: 'Plan my sales', desc: 'Split your tokens across phases' },
  ];

  const getGoalDescription = (k: number) => {
    if (k > 3) return goalsData[k].desc;
    const p = PHASES[k];
    const s = getPhaseStatus(k);
    if (s === 'lock') return `Locked · opens after ${PHASES[k - 1].name} closes`;
    if (s === 'done') return 'Sold out';
    return `$${p.price.toFixed(2)} per token · ${p.tokensAllocated.toLocaleString('en-US')} tokens · Live`;
  };

  return (
    <div className="flex-1 p-4 pb-5 flex flex-col justify-between overflow-y-auto">
      <div>
        {/* Step indicator */}
        <div className="steps flex items-center justify-center my-2 mb-4">
          <i className="d ok w-7 h-7 rounded-full grid place-items-center not-italic text-xs font-bold bg-[#0b7f86] text-white">✓</i>
          <u className="w-16 h-0.5 bg-[#0b7f86] block" />
          <i className="d ok w-7 h-7 rounded-full grid place-items-center not-italic text-xs font-bold bg-[#0b7f86] text-white">✓</i>
          <u className="w-16 h-0.5 bg-[#0b7f86] block" />
          <i className="d cur w-7 h-7 rounded-full grid place-items-center not-italic text-xs font-bold bg-[#0b1f31] border-2 border-[#0b7f86] text-[#3ddbd0]">3</i>
        </div>

        {/* 3D Coin with dual orbital rings */}
        <Coin3D size={132} frontText="µB" backText="21M" />

        <h1 className="t text-2xl font-extrabold text-center mt-2 mb-1 text-white font-display">
          Select Your Goal
        </h1>
        <p className="sub text-[#8fb0b8] text-center text-sm mb-5">
          Choose how you want to join the uBTC presale
        </p>

        {/* Goal options */}
        <div className="space-y-2.5">
          {goalsData.map((g, idx) => {
            const isPhase = idx < 4;
            const isLocked = isPhase && getPhaseStatus(idx) === 'lock';
            const isDone = isPhase && getPhaseStatus(idx) === 'done';
            const isSelected = selectedGoal === idx;
            const disabled = isPhase && getPhaseStatus(idx) !== 'live';

            return (
              <button
                key={idx}
                type="button"
                disabled={disabled}
                onClick={() => !disabled && onSelectGoal(idx)}
                className={`w-full text-left flex items-center gap-3 p-3.5 rounded-2xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-gradient-to-r from-[#0b7f86] to-[#2aa8a8] border-transparent shadow-lg shadow-[#0b7f86]/30'
                    : 'bg-[#0f2536] border-[#1d3a4c] hover:border-[#3ddbd0]/40'
                } ${disabled ? 'opacity-55 cursor-not-allowed hover:border-[#1d3a4c]' : ''}`}
              >
                <span
                  className={`w-10 h-10 rounded-xl grid place-items-center text-lg shrink-0 transition-colors ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-[#173246] text-[#3ddbd0]'
                  }`}
                >
                  {disabled ? (isDone ? '✔' : '🔒') : g.icon}
                </span>

                <span className="flex-1 min-w-0">
                  <b className="block text-sm font-semibold text-white">{g.title}</b>
                  <small className={`block text-xs ${isSelected ? 'text-[#d6fff9]' : 'text-[#8fb0b8]'}`}>
                    {getGoalDescription(idx)}
                  </small>
                </span>

                {isSelected && (
                  <span className="ml-auto w-6 h-6 rounded-full bg-white text-[#0b7f86] grid place-items-center text-xs font-black shrink-0 shadow">
                    ✓
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Continue button */}
      <div className="pt-4 mt-auto">
        <button
          type="button"
          onClick={onContinue}
          className="btn cont w-full bg-[#0b7f86] hover:brightness-110 active:scale-[0.99] text-white rounded-full py-3.5 px-5 font-semibold text-base flex items-center justify-between transition-all shadow-lg shadow-[#0b7f86]/35 cursor-pointer"
        >
          <i className="w-7 h-7 rounded-full bg-white/20 grid place-items-center not-italic text-sm">✓</i>
          <span>Continue</span>
          <i className="w-7 h-7 rounded-full bg-white/20 grid place-items-center not-italic text-sm">»</i>
        </button>
      </div>
    </div>
  );
};
