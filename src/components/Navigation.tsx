import React from 'react';
import { ScreenId } from '../types/presale';

interface NavigationProps {
  currentScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
}

export const Navigation: React.FC<NavigationProps> = ({ currentScreen, onNavigate }) => {
  return (
    <nav className="bn sticky bottom-0 z-20 flex justify-around bg-[#0f2536] border-t border-[#1d3a4c] py-2 px-1">
      {/* Goal */}
      <button
        type="button"
        onClick={() => onNavigate('goal')}
        className={`relative flex-1 text-center text-xs py-1 transition-colors cursor-pointer ${
          currentScreen === 'goal' ? 'text-[#3ddbd0] font-semibold on' : 'text-[#8fb0b8] hover:text-[#e6f4f5]'
        }`}
      >
        <span className="block h-6 mb-1">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mx-auto" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="5" />
            <circle cx="12" cy="12" r="1.2" fill="currentColor" />
          </svg>
        </span>
        Goal
      </button>

      {/* Home */}
      <button
        type="button"
        onClick={() => onNavigate('home')}
        className={`relative flex-1 text-center text-xs py-1 transition-colors cursor-pointer ${
          currentScreen === 'home' ? 'text-[#3ddbd0] font-semibold on' : 'text-[#8fb0b8] hover:text-[#e6f4f5]'
        }`}
      >
        <span className="block h-6 mb-1">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mx-auto" aria-hidden="true">
            <path d="M3 11.5 12 4l9 7.5" />
            <path d="M5.5 10v9.5h13V10" />
            <path d="M10 19.5v-5h4v5" />
          </svg>
        </span>
        Home
      </button>

      {/* FIFO */}
      <button
        type="button"
        onClick={() => onNavigate('fifo')}
        className={`relative flex-1 text-center text-xs py-1 transition-colors cursor-pointer ${
          currentScreen === 'fifo' ? 'text-[#3ddbd0] font-semibold on' : 'text-[#8fb0b8] hover:text-[#e6f4f5]'
        }`}
      >
        <span className="block h-6 mb-1">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mx-auto" aria-hidden="true">
            <path d="M4 6h16" />
            <path d="M4 12h16" />
            <path d="M4 18h10" />
            <path d="M18 15l3 3-3 3" />
          </svg>
        </span>
        FIFO
      </button>

      {/* Team */}
      <button
        type="button"
        onClick={() => onNavigate('mlm')}
        className={`relative flex-1 text-center text-xs py-1 transition-colors cursor-pointer ${
          currentScreen === 'mlm' ? 'text-[#3ddbd0] font-semibold on' : 'text-[#8fb0b8] hover:text-[#e6f4f5]'
        }`}
      >
        <span className="block h-6 mb-1">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mx-auto" aria-hidden="true">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        </span>
        Team
      </button>

      {/* Rewards */}
      <button
        type="button"
        onClick={() => onNavigate('rewards')}
        className={`relative flex-1 text-center text-xs py-1 transition-colors cursor-pointer ${
          currentScreen === 'rewards' ? 'text-[#3ddbd0] font-semibold on' : 'text-[#8fb0b8] hover:text-[#e6f4f5]'
        }`}
      >
        <span className="block h-6 mb-1">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mx-auto" aria-hidden="true">
            <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
            <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
            <path d="M4 22h16" />
            <path d="M10 14.66V17c0 .55-.45 1-1 1H7" />
            <path d="M14 14.66V17c0 .55.45 1 1 1h2" />
            <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
          </svg>
        </span>
        Rewards
      </button>

      {/* Insights */}
      <button
        type="button"
        onClick={() => onNavigate('insights')}
        className={`relative flex-1 text-center text-xs py-1 transition-colors cursor-pointer ${
          currentScreen === 'insights' ? 'text-[#3ddbd0] font-semibold on' : 'text-[#8fb0b8] hover:text-[#e6f4f5]'
        }`}
      >
        <span className="block h-6 mb-1">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mx-auto" aria-hidden="true">
            <path d="M4 20h16" />
            <rect x="5" y="12" width="3.2" height="8" rx="1" />
            <rect x="10.4" y="6" width="3.2" height="14" rx="1" />
            <rect x="15.8" y="9.5" width="3.2" height="10.5" rx="1" />
          </svg>
        </span>
        Insights
      </button>

      {/* Profile */}
      <button
        type="button"
        onClick={() => onNavigate('profile')}
        className={`relative flex-1 text-center text-xs py-1 transition-colors cursor-pointer ${
          currentScreen === 'profile' ? 'text-[#3ddbd0] font-semibold on' : 'text-[#8fb0b8] hover:text-[#e6f4f5]'
        }`}
      >
        <span className="block h-6 mb-1">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mx-auto" aria-hidden="true">
            <path d="M12 2.5 20 7v10l-8 4.5L4 17V7z" />
            <circle cx="12" cy="10" r="2.6" />
            <path d="M7.6 17c.8-2.4 2.5-3.6 4.4-3.6s3.6 1.2 4.4 3.6" />
            <circle cx="20" cy="7" r="1.5" fill="currentColor" stroke="none" />
          </svg>
        </span>
        Profile
      </button>
    </nav>
  );
};
