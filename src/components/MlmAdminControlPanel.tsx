import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { DEFAULT_MLM_CONFIG, DEFAULT_MLM_LEVEL_RULES } from '../data/rewardDefaults';
import { saveRewardConfigToDatabase } from '../lib/presaleDb';
import {
  executeRouterMlmTx,
  fetchRouterMlmRules,
  isValidEvmAddress,
  type RouterMlmRulesStatus,
} from '../lib/bscMonitor';
import type {
  MlmControlConfig,
  MlmLevelRule,
  PresaleGlobalConfig,
  RewardGlobalConfig,
} from '../types/presale';

interface MlmAdminControlPanelProps {
  firebaseUser: User | null;
  globalConfig: PresaleGlobalConfig;
  rewardConfig: RewardGlobalConfig;
  onUpdateRewardConfig: (next: RewardGlobalConfig) => void;
}

export const MlmAdminControlPanel: React.FC<MlmAdminControlPanelProps> = ({
  firebaseUser,
  globalConfig,
  rewardConfig,
  onUpdateRewardConfig,
}) => {
  const initialMlm: MlmControlConfig =
    rewardConfig.adminSettings?.mlmConfig || DEFAULT_MLM_CONFIG;

  const [draftMlm, setDraftMlm] = useState<MlmControlConfig>({
    ...initialMlm,
    levelRules: [...(initialMlm.levelRules || DEFAULT_MLM_LEVEL_RULES)],
  });
  const [savingDb, setSavingDb] = useState(false);
  const [syncingChain, setSyncingChain] = useState(false);
  const [onChainMlm, setOnChainMlm] = useState<RouterMlmRulesStatus | null>(null);
  const [banner, setBanner] = useState<{ text: string; isError: boolean } | null>(null);
  const [showAllLevels, setShowAllLevels] = useState(true);

  useEffect(() => {
    const incoming = rewardConfig.adminSettings?.mlmConfig || DEFAULT_MLM_CONFIG;
    setDraftMlm({
      ...incoming,
      levelRules: [...(incoming.levelRules || DEFAULT_MLM_LEVEL_RULES)],
    });
  }, [rewardConfig]);

  const loadOnChainStatus = async () => {
    const status = await fetchRouterMlmRules({
      chainId: Number(globalConfig.chainId) || 56,
      presaleContract: globalConfig.presaleContract,
    });
    setOnChainMlm(status);
  };

  useEffect(() => {
    void loadOnChainStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [globalConfig.chainId, globalConfig.presaleContract]);

  const totalRatePercent = useMemo(() => {
    return Number(
      draftMlm.levelRules
        .slice(0, draftMlm.maxActiveLevels)
        .filter((r) => r.enabled)
        .reduce((acc, r) => acc + (Number(r.ratePercent) || 0), 0)
        .toFixed(2)
    );
  }, [draftMlm.levelRules, draftMlm.maxActiveLevels]);

  const effectiveDirectsForLevel = (rule: MlmLevelRule) => {
    if (draftMlm.directUnlockRuleMode === 'progressive_directs') {
      const perDirect = Math.max(1, draftMlm.levelsPerDirect || 1);
      if (rule.level === 1) return rule.requiredDirects;
      return Math.ceil(rule.level / perDirect);
    }
    return rule.requiredDirects;
  };

  const applyDirectPreset = (preset: 'all_open' | '1_per_level' | '2_per_direct' | 'l1_free_rest_step') => {
    setBanner(null);
    if (preset === 'all_open') {
      setDraftMlm((prev) => ({
        ...prev,
        directUnlockRuleMode: 'per_level',
        levelRules: prev.levelRules.map((r) => ({ ...r, requiredDirects: 0 })),
      }));
    } else if (preset === '1_per_level') {
      setDraftMlm((prev) => ({
        ...prev,
        directUnlockRuleMode: 'per_level',
        levelRules: prev.levelRules.map((r) => ({ ...r, requiredDirects: r.level })),
      }));
    } else if (preset === '2_per_direct') {
      setDraftMlm((prev) => ({
        ...prev,
        directUnlockRuleMode: 'progressive_directs',
        levelsPerDirect: 2,
        levelRules: prev.levelRules.map((r) => ({
          ...r,
          requiredDirects: r.level === 1 ? 0 : Math.ceil(r.level / 2),
        })),
      }));
    } else if (preset === 'l1_free_rest_step') {
      setDraftMlm((prev) => ({
        ...prev,
        directUnlockRuleMode: 'per_level',
        levelRules: prev.levelRules.map((r) => ({
          ...r,
          requiredDirects: r.level === 1 ? 0 : r.level - 1,
        })),
      }));
    }
  };

  const updateLevelRule = (levelNum: number, patch: Partial<MlmLevelRule>) => {
    setDraftMlm((prev) => ({
      ...prev,
      levelRules: prev.levelRules.map((r) => (r.level === levelNum ? { ...r, ...patch } : r)),
    }));
  };

  const handleSaveToDatabase = async () => {
    if (!firebaseUser) {
      setBanner({ text: 'Admin session expired — please sign in again.', isError: true });
      return;
    }
    setSavingDb(true);
    setBanner(null);
    try {
      const nextPayload: RewardGlobalConfig = {
        ...rewardConfig,
        adminSettings: {
          ...rewardConfig.adminSettings,
          mlmConfig: draftMlm,
        },
      };
      const saved = await saveRewardConfigToDatabase(firebaseUser, nextPayload);
      onUpdateRewardConfig(saved);
      setBanner({
        text: '✓ MLM Full Control Rules PostgreSQL mein save ho gaye — Website, BuyModal & MLM Team par turant active!',
        isError: false,
      });
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Failed to save MLM rules.',
        isError: true,
      });
    } finally {
      setSavingDb(false);
    }
  };

  const handleSyncOnChain = async () => {
    if (!isValidEvmAddress(globalConfig.presaleContract)) {
      setBanner({
        text: 'Pehle upar Global Presale Router address save karein, phir on-chain sync hoga.',
        isError: true,
      });
      return;
    }
    setSyncingChain(true);
    setBanner(null);
    try {
      const l1Rule = draftMlm.levelRules.find((r) => r.level === 1);
      const effectiveL1Rate =
        draftMlm.mlmEnabled && l1Rule?.enabled !== false ? Number(l1Rule?.ratePercent ?? 8) : 0;
      const txHash = await executeRouterMlmTx({
        chainId: Number(globalConfig.chainId) || 56,
        presaleContract: globalConfig.presaleContract,
        mlmEnabled: draftMlm.mlmEnabled,
        minBuyUSD: draftMlm.minBuyPackageUSD,
        minSelfInvestUSD: draftMlm.minSelfInvestForMLMUSD,
        l1Percent: effectiveL1Rate,
        onFullVolume: draftMlm.commissionBasis === 'full_volume',
      });
      await loadOnChainStatus();
      setBanner({
        text: `✓ On-Chain Router MLM Rules Updated! Tx: ${txHash.slice(0, 14)}…`,
        isError: false,
      });
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'On-chain MLM sync failed.',
        isError: true,
      });
    } finally {
      setSyncingChain(false);
    }
  };

  const l1Rate = draftMlm.levelRules[0]?.ratePercent ?? 8;

  return (
    <div className="rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-white font-display">
              MLM Full Control Center (Eligibility, Direct Unlocks &amp; 20-Level Rates)
            </h3>
            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                draftMlm.mlmEnabled
                  ? 'bg-[#34e0a1]/15 border-[#34e0a1]/40 text-[#34e0a1]'
                  : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
              }`}
            >
              {draftMlm.mlmEnabled ? `ACTIVE · ${draftMlm.maxActiveLevels} LEVELS · ${totalRatePercent}% POOL` : 'MLM PAUSED'}
            </span>
          </div>
          <p className="text-xs text-[#8fb0b8] mt-0.5">
            Yahan se Admin decide aur change kar sakta hai: minimum kitne $ invest par MLM mile, kitne Directs par kitne Level open honge, aur har level ka %.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingDb}
            onClick={() => void handleSaveToDatabase()}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#0b7f86] to-[#3ddbd0] text-[#04202a] font-bold text-xs shadow-lg hover:brightness-110 cursor-pointer disabled:opacity-50"
          >
            {savingDb ? 'Saving…' : 'Save MLM Rules (DB Live)'}
          </button>
          <button
            type="button"
            disabled={syncingChain || !isValidEvmAddress(globalConfig.presaleContract)}
            onClick={() => void handleSyncOnChain()}
            title="Sync Master Switch, Min Buy, Min Self-Invest & L1 Rate directly to uBTCPresaleRouter smart contract"
            className="px-3.5 py-2 rounded-xl bg-[#173246] hover:bg-[#1f425b] border border-[#34e0a1]/40 text-[#34e0a1] font-semibold text-xs cursor-pointer disabled:opacity-40"
          >
            {syncingChain ? 'Signing Tx…' : 'Sync L1 & Min-Buy On-Chain'}
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs border ${
            banner.isError
              ? 'bg-rose-500/10 border-rose-500/40 text-rose-200'
              : 'bg-[#34e0a1]/10 border-[#34e0a1]/40 text-[#34e0a1]'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Core Eligibility & Entry Thresholds */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <label className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3 flex flex-col justify-between gap-2 cursor-pointer">
          <div>
            <span className="text-[11px] font-semibold text-white block">MLM System Master Switch</span>
            <span className="text-[10px] text-[#8fb0b8]">Poora MLM system ON ya OFF karein</span>
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className={`font-mono font-bold ${draftMlm.mlmEnabled ? 'text-[#34e0a1]' : 'text-rose-300'}`}>
              {draftMlm.mlmEnabled ? 'ENABLED (ON)' : 'DISABLED (OFF)'}
            </span>
            <input
              type="checkbox"
              checked={draftMlm.mlmEnabled}
              onChange={(e) => setDraftMlm((p) => ({ ...p, mlmEnabled: e.target.checked }))}
              className="w-4 h-4 accent-[#34e0a1]"
            />
          </div>
        </label>

        <label className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3 space-y-1.5">
          <span className="text-[11px] font-semibold text-[#3ddbd0] block">
            Min Buy / Entry Amount ($)
          </span>
          <input
            type="number"
            min={0}
            step="1"
            value={draftMlm.minBuyPackageUSD}
            onChange={(e) =>
              setDraftMlm((p) => ({
                ...p,
                minBuyPackageUSD: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="w-full rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2.5 py-1.5 text-white font-mono text-xs focus:outline-none focus:border-[#3ddbd0]"
          />
          <span className="text-[10px] text-[#8fb0b8] block">
            Buyer ko kam se kam itne $ buy karne honge (Default $10)
          </span>
        </label>

        <label className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3 space-y-1.5">
          <span className="text-[11px] font-semibold text-[#34e0a1] block">
            Min Self-Invest for MLM Benefit ($)
          </span>
          <input
            type="number"
            min={0}
            step="1"
            value={draftMlm.minSelfInvestForMLMUSD}
            onChange={(e) =>
              setDraftMlm((p) => ({
                ...p,
                minSelfInvestForMLMUSD: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="w-full rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2.5 py-1.5 text-white font-mono text-xs focus:outline-none focus:border-[#34e0a1]"
          />
          <span className="text-[10px] text-[#8fb0b8] block">
            Sponsor ko itna khud invest karna zaroori hai tabhi MLM milega ($0 = Free)
          </span>
        </label>

        <label className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3 space-y-1.5">
          <span className="text-[11px] font-semibold text-[#ffb347] block">
            Min Self uBTC Holding (Tokens)
          </span>
          <input
            type="number"
            min={0}
            step="1"
            value={draftMlm.minSelfHoldingUBTCForMLM}
            onChange={(e) =>
              setDraftMlm((p) => ({
                ...p,
                minSelfHoldingUBTCForMLM: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="w-full rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2.5 py-1.5 text-white font-mono text-xs focus:outline-none focus:border-[#ffb347]"
          />
          <span className="text-[10px] text-[#8fb0b8] block">
            Optional: Wallet mein min uBTC tokens hold check (0 = Disabled)
          </span>
        </label>
      </div>

      {/* Commission Basis, Max Active Levels & Direct Unlock Mode */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <label className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3 space-y-1.5">
          <span className="text-[11px] font-semibold text-white block">
            Max Active MLM Levels (1 – 20)
          </span>
          <input
            type="number"
            min={1}
            max={20}
            value={draftMlm.maxActiveLevels}
            onChange={(e) =>
              setDraftMlm((p) => ({
                ...p,
                maxActiveLevels: Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 1))),
              }))
            }
            className="w-full rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2.5 py-1.5 text-white font-mono text-xs focus:outline-none focus:border-[#3ddbd0]"
          />
          <span className="text-[10px] text-[#8fb0b8] block">
            Active pool total: <b className="text-[#34e0a1]">{totalRatePercent}%</b> across L1–L{draftMlm.maxActiveLevels}
          </span>
        </label>

        <label className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3 space-y-1.5">
          <span className="text-[11px] font-semibold text-white block">
            Commission Calculation Basis
          </span>
          <select
            value={draftMlm.commissionBasis}
            onChange={(e) =>
              setDraftMlm((p) => ({
                ...p,
                commissionBasis: e.target.value === 'full_volume' ? 'full_volume' : 'company_share',
              }))
            }
            className="w-full rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-[#3ddbd0]"
          >
            <option value="company_share">Company Share Only (Anti-Double-Payout Safe)</option>
            <option value="full_volume">Full Purchase Volume (100% Order USD)</option>
          </select>
          <span className="text-[10px] text-[#8fb0b8] block">
            Recommended: Company Share Only (seller resale par double commission na kate)
          </span>
        </label>

        <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3 flex flex-col justify-between gap-2">
          <div>
            <span className="text-[11px] font-semibold text-white block">
              Directs Unlock Mode ("Kitne Direct me Kitne Level")
            </span>
            <select
              value={draftMlm.directUnlockRuleMode}
              onChange={(e) =>
                setDraftMlm((p) => ({
                  ...p,
                  directUnlockRuleMode:
                    e.target.value === 'progressive_directs' ? 'progressive_directs' : 'per_level',
                }))
              }
              className="mt-1.5 w-full rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-[#3ddbd0]"
            >
              <option value="per_level">Custom Per-Level Directs (L1..L20 Alag-Alag)</option>
              <option value="progressive_directs">Progressive Formula (1 Direct = X Levels)</option>
            </select>
          </div>
          {draftMlm.directUnlockRuleMode === 'progressive_directs' && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[10px] text-[#3ddbd0]">1 Direct se kitne Levels khulein:</span>
              <input
                type="number"
                min={1}
                max={20}
                value={draftMlm.levelsPerDirect}
                onChange={(e) =>
                  setDraftMlm((p) => ({
                    ...p,
                    levelsPerDirect: Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 1))),
                  }))
                }
                className="w-16 rounded-lg bg-[#0b1f31] border border-[#3ddbd0]/40 px-2 py-1 text-white font-mono text-xs text-center"
              />
            </div>
          )}
        </div>
      </div>

      {/* Quick Presets & Plan-Lock Option */}
      <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[#8fb0b8] mr-1">Quick Direct-Unlock Presets:</span>
          <button
            type="button"
            onClick={() => applyDirectPreset('all_open')}
            className="px-2.5 py-1 rounded-lg bg-[#173246] hover:bg-[#1f425b] text-white text-[11px] cursor-pointer"
          >
            All 20 Open (0 Directs)
          </button>
          <button
            type="button"
            onClick={() => applyDirectPreset('1_per_level')}
            className="px-2.5 py-1 rounded-lg bg-[#173246] hover:bg-[#1f425b] text-[#3ddbd0] text-[11px] cursor-pointer"
          >
            1 Direct = 1 Level (L1..L20)
          </button>
          <button
            type="button"
            onClick={() => applyDirectPreset('2_per_direct')}
            className="px-2.5 py-1 rounded-lg bg-[#173246] hover:bg-[#1f425b] text-[#34e0a1] text-[11px] cursor-pointer"
          >
            1 Direct = 2 Levels (10 Directs = 20)
          </button>
          <button
            type="button"
            onClick={() => applyDirectPreset('l1_free_rest_step')}
            className="px-2.5 py-1 rounded-lg bg-[#173246] hover:bg-[#1f425b] text-[#ffb347] text-[11px] cursor-pointer"
          >
            L1 (0 Direct) + Step Directs
          </button>
        </div>

        <label className="flex items-center gap-2 text-[11px] text-[#c7dee0] cursor-pointer">
          <input
            type="checkbox"
            checked={draftMlm.requirePlanLockedForMLM}
            onChange={(e) =>
              setDraftMlm((p) => ({ ...p, requirePlanLockedForMLM: e.target.checked }))
            }
            className="w-3.5 h-3.5 accent-[#3ddbd0]"
          />
          <span>Require Sell Plan Locked for MLM</span>
        </label>
      </div>

      {/* On-Chain Router Status Bar */}
      <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="text-[#8fb0b8]">
          <b className="text-white">On-Chain Smart Contract State (`uBTCPresaleRouter`):</b>{' '}
          {onChainMlm?.deployed ? (
            <span className="font-mono text-[#34e0a1]">
              MLM: {onChainMlm.mlmEnabled ? 'ON' : 'OFF'} · Min Buy: ${onChainMlm.minBuyUSD} · Min Self-Invest: ${onChainMlm.minSelfInvestUSD} · L1: {onChainMlm.l1Percent}%
            </span>
          ) : (
            <span className="text-[#ffb347]">
              {onChainMlm?.error || 'Router deploy hone ke baad on-chain state live match dikhegi (abhi Draft L1: ' + l1Rate + '%).'}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowAllLevels((s) => !s)}
          className="text-[#3ddbd0] hover:underline font-semibold cursor-pointer"
        >
          {showAllLevels ? 'Hide 20-Level Table ▲' : 'Show & Edit All 20 Levels ▼'}
        </button>
      </div>

      {/* All 20 Levels Full Editor */}
      {showAllLevels && (
        <div className="overflow-x-auto rounded-xl border border-[#1d3a4c]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#081826] border-b border-[#1d3a4c] text-[#8fb0b8]">
                <th className="py-2.5 px-3 font-medium">Level</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium">Commission Rate (%)</th>
                <th className="py-2.5 px-3 font-medium">Directs Needed to Open</th>
                <th className="py-2.5 px-3 font-medium">Min Self-Invest Override ($)</th>
                <th className="py-2.5 px-3 font-medium text-right">Settlement Channel</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1d3a4c]/50">
              {draftMlm.levelRules.map((rule) => {
                const withinCap = rule.level <= draftMlm.maxActiveLevels;
                const reqDirectsShown = effectiveDirectsForLevel(rule);
                return (
                  <tr
                    key={rule.level}
                    className={`${
                      withinCap && rule.enabled ? 'bg-[#081826]/30' : 'bg-[#081826]/70 opacity-55'
                    }`}
                  >
                    <td className="py-2 px-3 font-mono font-bold text-white">
                      L{rule.level}
                      {rule.level === 1 && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-[#34e0a1]/15 text-[#34e0a1]">
                          Direct
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rule.enabled && withinCap}
                          disabled={!withinCap}
                          onChange={(e) => updateLevelRule(rule.level, { enabled: e.target.checked })}
                          className="w-3.5 h-3.5 accent-[#34e0a1]"
                        />
                        <span className="text-[11px] text-[#c7dee0]">
                          {!withinCap ? 'Above Cap' : rule.enabled ? 'Active' : 'Off'}
                        </span>
                      </label>
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={0}
                        max={50}
                        step="0.1"
                        value={rule.ratePercent}
                        onChange={(e) =>
                          updateLevelRule(rule.level, {
                            ratePercent: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-20 rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2 py-1 text-white font-mono text-xs focus:outline-none focus:border-[#3ddbd0]"
                      />
                    </td>
                    <td className="py-2 px-3">
                      {draftMlm.directUnlockRuleMode === 'progressive_directs' ? (
                        <span className="font-mono text-[#3ddbd0]">
                          {reqDirectsShown} Direct{reqDirectsShown === 1 ? '' : 's'} (Auto)
                        </span>
                      ) : (
                        <input
                          type="number"
                          min={0}
                          max={1000}
                          step="1"
                          value={rule.requiredDirects}
                          onChange={(e) =>
                            updateLevelRule(rule.level, {
                              requiredDirects: Math.max(0, Math.round(Number(e.target.value) || 0)),
                            })
                          }
                          className="w-20 rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2 py-1 text-white font-mono text-xs focus:outline-none focus:border-[#34e0a1]"
                        />
                      )}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={0}
                        step="1"
                        value={rule.minSelfInvestUSD}
                        onChange={(e) =>
                          updateLevelRule(rule.level, {
                            minSelfInvestUSD: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        placeholder="0 = global"
                        className="w-24 rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2 py-1 text-white font-mono text-xs focus:outline-none focus:border-[#ffb347]"
                      />
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-[11px]">
                      {rule.level === 1 ? (
                        <span className="text-[#34e0a1]">On-Chain (Router)</span>
                      ) : (
                        <span className="text-[#3fc1ff]">Backend EIP-712 Voucher</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
