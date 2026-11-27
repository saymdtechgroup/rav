import React, { useEffect, useState } from 'react';
import {
  CelebrityClubConfig,
  FastTrackMilestone,
  LegRatioConfig,
  RankRewardTier,
  RewardAdminSettings,
  RewardGlobalConfig,
} from '../types/presale';

interface RewardAdminPanelProps {
  rewardConfig: RewardGlobalConfig;
  isSaving: boolean;
  onSaveConfig: (next: RewardGlobalConfig) => Promise<void>;
  onResetDefaults: () => Promise<void>;
  onCloseAdmin: () => void;
}

export const RewardAdminPanel: React.FC<RewardAdminPanelProps> = ({
  rewardConfig,
  isSaving,
  onSaveConfig,
  onResetDefaults,
  onCloseAdmin,
}) => {
  const [localRatio, setLocalRatio] = useState<LegRatioConfig>({ ...rewardConfig.legRatio });
  const [localTiers, setLocalTiers] = useState<RankRewardTier[]>([...rewardConfig.rankTiers]);
  const [localSettings, setLocalSettings] = useState<RewardAdminSettings>({
    ...rewardConfig.adminSettings,
    salaryMaintenancePercent: rewardConfig.adminSettings.salaryMaintenancePercent ?? 20,
    salaryDurationMonths: rewardConfig.adminSettings.salaryDurationMonths ?? 12,
    instantFirstSalaryOnAchieve: rewardConfig.adminSettings.instantFirstSalaryOnAchieve ?? true,
    enforceWeakerLegMaintenance: rewardConfig.adminSettings.enforceWeakerLegMaintenance ?? true,
    weakerLegMinPercent: rewardConfig.adminSettings.weakerLegMinPercent ?? 60,
  });
  const [localFastTrack, setLocalFastTrack] = useState<FastTrackMilestone[]>([
    ...rewardConfig.fastTrackMilestones,
  ]);
  const [localClub, setLocalClub] = useState<CelebrityClubConfig>({
    ...rewardConfig.celebrityClub,
  });

  useEffect(() => {
    setLocalRatio({ ...rewardConfig.legRatio });
    setLocalTiers([...rewardConfig.rankTiers]);
    setLocalSettings({ ...rewardConfig.adminSettings });
    setLocalFastTrack([...rewardConfig.fastTrackMilestones]);
    setLocalClub({ ...rewardConfig.celebrityClub });
  }, [rewardConfig]);

  const [isAddingRank, setIsAddingRank] = useState(false);
  const [newRank, setNewRank] = useState<Partial<RankRewardTier>>({
    rankTitle: '',
    badgeIcon: '⭐',
    badgeColor: '#3ddbd0',
    requiredDirects: 120,
    requiredTeamVolumeUSD: 5000000,
    monthlySalaryUSD: 300000,
    cashRewardUSD: 300000,
    giftTitle: 'Private Jet Flying Hours / Luxury Yacht',
    giftIcon: '🛥️',
    globalPoolSharePercent: 3.5,
  });

  const [isAddingSprint, setIsAddingSprint] = useState(false);
  const [newSprint, setNewSprint] = useState<Partial<FastTrackMilestone>>({
    label: '30-Day Elite Sprint',
    windowDays: 30,
    requiredDirects: 15,
    requiredVolumeUSD: 100000,
    rewardTokensUBTC: 10000,
  });

  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmEraseGifts, setConfirmEraseGifts] = useState(false);
  const [notification, setNotification] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const ratioSum =
    (Number(localRatio.legAPercent) || 0) +
    (Number(localRatio.legBPercent) || 0) +
    (Number(localRatio.otherLegsPercent) || 0);
  const isRatioValid = ratioSum === 100;

  const presets: { label: string; ratio: LegRatioConfig; desc: string }[] = [
    {
      label: '40 : 40 : 20',
      ratio: { legAPercent: 40, legBPercent: 40, otherLegsPercent: 20, ruleName: 'Standard 40:40:20 Rule' },
      desc: 'Balanced MLM standard',
    },
    {
      label: '50 : 30 : 20',
      ratio: { legAPercent: 50, legBPercent: 30, otherLegsPercent: 20, ruleName: 'Power Leader 50:30:20' },
      desc: 'Strong power-leg builders',
    },
    {
      label: '50 : 50 : 0',
      ratio: { legAPercent: 50, legBPercent: 50, otherLegsPercent: 0, ruleName: 'Binary 2-Legs (50:50)' },
      desc: '2 equal strong legs',
    },
    {
      label: '33 : 33 : 34',
      ratio: { legAPercent: 33, legBPercent: 33, otherLegsPercent: 34, ruleName: 'Tri-Leg Balanced (33:33:34)' },
      desc: 'Equal 3-team volume',
    },
    {
      label: '60 : 20 : 20',
      ratio: { legAPercent: 60, legBPercent: 20, otherLegsPercent: 20, ruleName: 'Single Strong Leg (60:20:20)' },
      desc: 'Higher single leg tolerance',
    },
  ];

  const handleTierChange = (
    index: number,
    field: keyof RankRewardTier,
    value: string | number
  ) => {
    setLocalTiers((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      if (field === 'monthlySalaryUSD') {
        next[index].cashRewardUSD = Number(value) || 0;
      }
      return next;
    });
  };

  const handleDeleteTier = (id: string) => {
    if (localTiers.length <= 1) {
      setNotification({ type: 'err', text: 'Kam se kam 1 Rank Tier hona zaroori hai.' });
      return;
    }
    setLocalTiers((prev) =>
      prev.filter((t) => t.id !== id).map((t, idx) => ({ ...t, rankNumber: idx + 1 }))
    );
  };

  const handleCreateTierSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRank.rankTitle) {
      setNotification({ type: 'err', text: 'Kripya Rank Title bhariye.' });
      return;
    }
    const salary = Number(newRank.monthlySalaryUSD) || 0;
    const reqVol = Number(newRank.requiredTeamVolumeUSD) || 10000;
    const created: RankRewardTier = {
      id: `rank-${Date.now()}`,
      rankNumber: localTiers.length + 1,
      rankTitle: newRank.rankTitle.trim(),
      badgeIcon: newRank.badgeIcon || '⭐',
      badgeColor: newRank.badgeColor || '#3ddbd0',
      requiredDirects: Number(newRank.requiredDirects) || 1,
      requiredTeamVolumeUSD: reqVol,
      monthlySalaryUSD: salary,
      cashRewardUSD: salary,
      giftTitle: newRank.giftTitle || '',
      giftIcon: newRank.giftIcon || '🎁',
      globalPoolSharePercent: Number(newRank.globalPoolSharePercent) || 0,
      status: 'locked',
      progressPercent: 0,
      maintenanceVolumeUSD: Math.round(reqVol * ((localSettings.salaryMaintenancePercent || 20) / 100)),
    };
    setLocalTiers((prev) => [...prev, created]);
    setIsAddingRank(false);
    setNewRank({
      rankTitle: '',
      badgeIcon: '⭐',
      badgeColor: '#3ddbd0',
      requiredDirects: 120,
      requiredTeamVolumeUSD: 5000000,
      monthlySalaryUSD: 300000,
      cashRewardUSD: 300000,
      giftTitle: 'Private Jet Flying Hours / Luxury Yacht',
      giftIcon: '🛥️',
      globalPoolSharePercent: 3.5,
    });
    setNotification({
      type: 'ok',
      text: `Rank "${created.rankTitle}" list me add ho gaya — ab "Save Rules to PostgreSQL" par click karein.`,
    });
  };

  const handleSprintChange = (
    index: number,
    field: keyof FastTrackMilestone,
    value: string | number
  ) => {
    setLocalFastTrack((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleDeleteSprint = (id: string) => {
    setLocalFastTrack((prev) => prev.filter((m) => m.id !== id));
  };

  const handleCreateSprintSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSprint.label) return;
    const created: FastTrackMilestone = {
      id: `ft-${Date.now()}`,
      label: newSprint.label.trim(),
      windowDays: Math.max(1, Number(newSprint.windowDays) || 7),
      requiredDirects: Math.max(0, Number(newSprint.requiredDirects) || 1),
      requiredVolumeUSD: Math.max(0, Number(newSprint.requiredVolumeUSD) || 1000),
      rewardTokensUBTC: Math.max(0, Number(newSprint.rewardTokensUBTC) || 50),
    };
    setLocalFastTrack((prev) => [...prev, created]);
    setIsAddingSprint(false);
  };

  const handleSaveAll = async () => {
    if (!isRatioValid) {
      setNotification({
        type: 'err',
        text: `Leg Ratio ka total 100% hona chahiye! Abhi total ${ratioSum}% hai.`,
      });
      return;
    }
    try {
      await onSaveConfig({
        rankTiers: localTiers,
        legRatio: localRatio,
        adminSettings: { ...localSettings, legRatio: localRatio },
        fastTrackMilestones: localFastTrack,
        celebrityClub: localClub,
      });
      setNotification({
        type: 'ok',
        text: 'Sabhi Ranks, Monthly Salary, Royalty %, Fast-Track aur Celebrity Club rules PostgreSQL me save ho gaye!',
      });
      setTimeout(() => setNotification(null), 5000);
    } catch (err) {
      setNotification({
        type: 'err',
        text: err instanceof Error ? err.message : 'PostgreSQL save failed.',
      });
    }
  };

  const handleConfirmReset = async () => {
    setConfirmReset(false);
    try {
      await onResetDefaults();
      setNotification({
        type: 'ok',
        text: 'PostgreSQL me sabhi reward rules factory default par reset ho gaye!',
      });
      setTimeout(() => setNotification(null), 4000);
    } catch (err) {
      setNotification({
        type: 'err',
        text: err instanceof Error ? err.message : 'Reset failed.',
      });
    }
  };

  return (
    <div className="bg-[#071927] border border-[#ffd700]/50 rounded-2xl p-4 sm:p-5 shadow-lg space-y-4 relative overflow-hidden">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1d3a4c]">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#ffd700]/15 border border-[#ffd700]/30 grid place-items-center text-xl shrink-0">
            ⚙️
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-white leading-tight">
                Admin Reward & Salary Governance (PostgreSQL)
              </h2>
              <span className="text-[10px] font-semibold bg-[#34e0a1]/15 text-[#34e0a1] border border-[#34e0a1]/30 px-2 py-0.5 rounded-full">
                Global DB Sync
              </span>
            </div>
            <p className="text-xs text-[#8fb0b8] mt-0.5 leading-tight">
              Har rank salary, royalty %, maintenance, fast-track sprints aur celebrity club rules PostgreSQL me globally save hote hain.
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0 flex-wrap">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              disabled={isSaving}
              className="px-3 py-1.5 rounded-xl text-xs font-medium bg-[#0b1f31] text-[#8fb0b8] hover:text-white border border-[#1d3a4c] cursor-pointer"
            >
              Reset Defaults
            </button>
          ) : (
            <div className="flex items-center gap-1 bg-[#0b1f31] px-2 py-1 rounded-xl border border-rose-500/40">
              <span className="text-[10px] text-rose-300">Reset DB?</span>
              <button
                type="button"
                onClick={() => void handleConfirmReset()}
                className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500 text-white cursor-pointer"
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2 py-0.5 rounded text-[10px] bg-[#173246] text-white cursor-pointer"
              >
                No
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleSaveAll()}
            disabled={!isRatioValid || isSaving}
            className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all shadow cursor-pointer inline-flex items-center gap-1 ${
              isRatioValid && !isSaving
                ? 'bg-gradient-to-r from-[#ffd700] to-[#34e0a1] text-[#04202a] hover:brightness-105 active:scale-95'
                : 'bg-[#173246] text-[#8fb0b8] opacity-60 cursor-not-allowed'
            }`}
          >
            <span>💾</span>
            <span>{isSaving ? 'Saving to PostgreSQL…' : 'Save Rules to PostgreSQL'}</span>
          </button>

          <button
            type="button"
            onClick={onCloseAdmin}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#173246] text-white border border-[#2b4c66] cursor-pointer"
          >
            ✕ Exit
          </button>
        </div>
      </div>

      {/* Notification Banner */}
      {notification && (
        <div
          className={`p-2.5 rounded-xl text-xs font-medium flex items-center justify-between border ${
            notification.type === 'ok'
              ? 'bg-[#34e0a1]/15 border-[#34e0a1]/40 text-[#34e0a1]'
              : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <span>{notification.type === 'ok' ? '⚡' : '⚠️'}</span>
            <span>{notification.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="text-white text-xs ml-2 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* SECTION 1: SALARY SYSTEM, ROYALTY POOL % & MAINTENANCE CONTROLS */}
      <div className="bg-[#0b1f31] p-3.5 sm:p-4 rounded-2xl border border-[#3ddbd0]/40 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 pb-2 border-b border-[#1d3a4c]/60">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
              <span>💵</span>
              <span>Salary, Royalty Pool & Maintenance Settings</span>
            </h3>
            <p className="text-[11px] text-[#8fb0b8] mt-0.5">
              Sabhi percentage, gift toggle aur volume rules yahan se control karein.
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[#34e0a1] bg-[#34e0a1]/15 px-2.5 py-0.5 rounded-full border border-[#34e0a1]/30">
            Maintenance: {localSettings.salaryMaintenancePercent}% Required
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {/* Monthly Maintenance % */}
          <div className="bg-[#081826] p-3 rounded-xl border border-[#1d3a4c] space-y-2">
            <div className="flex justify-between items-center text-xs">
              <span className="text-white font-medium">Monthly Maintenance %</span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  value={localSettings.salaryMaintenancePercent}
                  onChange={(e) =>
                    setLocalSettings((prev) => ({
                      ...prev,
                      salaryMaintenancePercent: Math.max(1, Math.min(100, Number(e.target.value) || 20)),
                    }))
                  }
                  className="w-14 px-1.5 py-0.5 text-center bg-[#0b1f31] border border-[#1d3a4c] text-[#34e0a1] font-bold text-xs rounded"
                />
                <span className="text-xs text-white">%</span>
              </div>
            </div>
            <input
              type="range"
              min="5"
              max="50"
              value={Math.min(50, Math.max(5, localSettings.salaryMaintenancePercent))}
              onChange={(e) =>
                setLocalSettings((prev) => ({
                  ...prev,
                  salaryMaintenancePercent: Number(e.target.value),
                }))
              }
              className="w-full accent-[#34e0a1] cursor-pointer"
            />
            <p className="text-[10px] text-[#8fb0b8] leading-tight">
              Agle mahino ki salary lene ke liye rank target ka kitna % business maintain karna hoga.
            </p>
          </div>

          {/* Global Royalty Pool % & Min uBTC Holding */}
          <div className="bg-[#081826] p-3 rounded-xl border border-[#1d3a4c] space-y-2">
            <div className="flex justify-between items-center text-xs">
              <span className="text-white font-medium">Global Royalty Pool %</span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min="0"
                  max="25"
                  step="0.5"
                  value={localSettings.globalPresaleRoyaltyPoolPercent}
                  onChange={(e) =>
                    setLocalSettings((prev) => ({
                      ...prev,
                      globalPresaleRoyaltyPoolPercent: Math.max(0, Math.min(25, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-14 px-1.5 py-0.5 text-center bg-[#0b1f31] border border-[#1d3a4c] text-[#3ddbd0] font-bold text-xs rounded"
                />
                <span className="text-xs text-white">%</span>
              </div>
            </div>
            <div className="flex justify-between items-center text-xs pt-1 border-t border-[#1d3a4c]/50">
              <span className="text-[#8fb0b8]">Min Hold Req (uBTC)</span>
              <input
                type="number"
                min="0"
                step="10"
                value={localSettings.minHoldingUBTCForRank}
                onChange={(e) =>
                  setLocalSettings((prev) => ({
                    ...prev,
                    minHoldingUBTCForRank: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-20 px-1.5 py-0.5 text-center bg-[#0b1f31] border border-[#1d3a4c] text-white font-bold text-xs rounded"
              />
            </div>
          </div>

          {/* Salary Duration & Volume Mode */}
          <div className="bg-[#081826] p-3 rounded-xl border border-[#1d3a4c] space-y-2">
            <div>
              <span className="text-[11px] text-[#8fb0b8] block mb-1">Salary Payout Duration</span>
              <select
                value={localSettings.salaryDurationMonths}
                onChange={(e) =>
                  setLocalSettings((prev) => ({
                    ...prev,
                    salaryDurationMonths: Number(e.target.value),
                  }))
                }
                className="w-full bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-1 text-xs text-white font-medium"
              >
                <option value={12}>12 Months Continuous</option>
                <option value={24}>24 Months Continuous</option>
                <option value={36}>36 Months Continuous</option>
                <option value={0}>Lifetime Ongoing</option>
              </select>
            </div>
            <div>
              <span className="text-[11px] text-[#8fb0b8] block mb-1">Team Volume Mode</span>
              <select
                value={localSettings.volumeCalculationMode}
                onChange={(e) =>
                  setLocalSettings((prev) => ({
                    ...prev,
                    volumeCalculationMode: e.target.value === 'cumulative' ? 'cumulative' : 'fresh_per_rank',
                  }))
                }
                className="w-full bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-1 text-xs text-white font-medium"
              >
                <option value="fresh_per_rank">Fresh Volume Per Rank</option>
                <option value="cumulative">Cumulative Total Volume</option>
              </select>
            </div>
          </div>

          {/* Instant 1st Salary Toggle */}
          <div className="bg-[#081826] p-3 rounded-xl border border-[#1d3a4c] flex flex-col justify-between">
            <span className="text-xs text-white font-medium block">Instant 1st Salary on Rank Unlock</span>
            <label className="flex items-center gap-2 mt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={localSettings.instantFirstSalaryOnAchieve}
                onChange={(e) =>
                  setLocalSettings((prev) => ({
                    ...prev,
                    instantFirstSalaryOnAchieve: e.target.checked,
                  }))
                }
                className="w-4 h-4 accent-[#34e0a1] cursor-pointer"
              />
              <span className="text-xs text-white">
                {localSettings.instantFirstSalaryOnAchieve ? 'Enabled (Instant 1st Salary)' : 'Disabled'}
              </span>
            </label>
          </div>

          {/* Physical Gifts Master Switch */}
          <div className="bg-[#081826] p-3 rounded-xl border border-[#1d3a4c] flex flex-col justify-between sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={localSettings.enablePhysicalGifts !== false}
                  onChange={(e) =>
                    setLocalSettings((prev) => ({
                      ...prev,
                      enablePhysicalGifts: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 accent-[#3ddbd0] cursor-pointer"
                />
                <span className="text-xs text-white font-medium">
                  {localSettings.enablePhysicalGifts !== false ? 'Show Luxury Physical Gifts' : 'Pure Salary Only (Gifts Off)'}
                </span>
              </label>

              {!confirmEraseGifts ? (
                <button
                  type="button"
                  onClick={() => setConfirmEraseGifts(true)}
                  className="text-[11px] text-rose-400 hover:underline cursor-pointer font-semibold"
                >
                  🗑️ Erase All Gifts
                </button>
              ) : (
                <div className="flex items-center gap-1">
                  <span className="text-[10px] text-rose-300">Erase all?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmEraseGifts(false);
                      setLocalTiers((prev) => prev.map((t) => ({ ...t, giftTitle: '', giftIcon: '' })));
                      setLocalSettings((prev) => ({ ...prev, enablePhysicalGifts: false }));
                      setNotification({ type: 'ok', text: 'All physical gifts cleared locally — click Save Rules to apply in PostgreSQL.' });
                    }}
                    className="px-2 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEraseGifts(false)}
                    className="px-2 py-0.5 rounded bg-[#173246] text-white text-[10px] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: LEG RATIO & WEAKER LEG MAINTENANCE */}
      <div className="bg-[#0b1f31] p-3.5 sm:p-4 rounded-2xl border border-[#1d3a4c] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 pb-2 border-b border-[#1d3a4c]/60">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
              <span>⚖️</span>
              <span>Leg Ratio & Weaker Leg Maintenance</span>
            </h3>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums ${
              isRatioValid
                ? 'bg-[#34e0a1]/15 text-[#34e0a1] border-[#34e0a1]/40'
                : 'bg-rose-500/15 text-rose-400 border-rose-500/40'
            }`}
          >
            Sum: {ratioSum}% {isRatioValid ? '✓ Valid' : '⚠️ Must be 100%'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          {presets.map((p) => {
            const active =
              localRatio.legAPercent === p.ratio.legAPercent &&
              localRatio.legBPercent === p.ratio.legBPercent &&
              localRatio.otherLegsPercent === p.ratio.otherLegsPercent;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => setLocalRatio({ ...p.ratio })}
                className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-[#0b7f86]/30 border-[#3ddbd0] text-white'
                    : 'bg-[#081826] border-[#1d3a4c] text-[#8fb0b8] hover:text-white'
                }`}
              >
                <span className="text-xs font-bold block text-white tabular-nums">{p.label}</span>
                <span className="text-[10px] text-[#8fb0b8] truncate block mt-0.5">{p.desc}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div className="bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c] flex items-center justify-between text-xs">
            <span className="text-white">Leg A (Strongest)</span>
            <input
              type="number"
              min="0"
              max="100"
              value={localRatio.legAPercent}
              onChange={(e) =>
                setLocalRatio((prev) => ({ ...prev, legAPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))
              }
              className="w-16 px-2 py-0.5 text-center bg-[#0b1f31] border border-[#1d3a4c] text-[#3ddbd0] font-bold rounded"
            />
          </div>
          <div className="bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c] flex items-center justify-between text-xs">
            <span className="text-white">Leg B (Second)</span>
            <input
              type="number"
              min="0"
              max="100"
              value={localRatio.legBPercent}
              onChange={(e) =>
                setLocalRatio((prev) => ({ ...prev, legBPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))
              }
              className="w-16 px-2 py-0.5 text-center bg-[#0b1f31] border border-[#1d3a4c] text-[#3ddbd0] font-bold rounded"
            />
          </div>
          <div className="bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c] flex items-center justify-between text-xs">
            <span className="text-white">Other Legs</span>
            <input
              type="number"
              min="0"
              max="100"
              value={localRatio.otherLegsPercent}
              onChange={(e) =>
                setLocalRatio((prev) => ({ ...prev, otherLegsPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))
              }
              className="w-16 px-2 py-0.5 text-center bg-[#0b1f31] border border-[#1d3a4c] text-[#34e0a1] font-bold rounded"
            />
          </div>
        </div>

        <div className="bg-[#081826] p-3 rounded-xl border border-[#3ddbd0]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={localSettings.enforceWeakerLegMaintenance !== false}
              onChange={(e) =>
                setLocalSettings((prev) => ({ ...prev, enforceWeakerLegMaintenance: e.target.checked }))
              }
              className="w-4 h-4 accent-[#34e0a1] cursor-pointer"
            />
            <span className="text-white font-medium">Require Weaker Leg Monthly Maintenance</span>
          </label>

          {localSettings.enforceWeakerLegMaintenance !== false && (
            <div className="flex items-center gap-2">
              <span className="text-[#8fb0b8]">Min Weaker Leg %:</span>
              <input
                type="number"
                min="0"
                max="90"
                step="5"
                value={localSettings.weakerLegMinPercent ?? 60}
                onChange={(e) =>
                  setLocalSettings((prev) => ({
                    ...prev,
                    weakerLegMinPercent: Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                  }))
                }
                className="w-16 px-2 py-0.5 text-center bg-[#0b1f31] border border-[#1d3a4c] text-[#34e0a1] font-bold rounded"
              />
              <span className="text-[10px] text-[#3ddbd0]">
                (Power Cap: {100 - (localSettings.weakerLegMinPercent ?? 60)}%)
              </span>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 3: RANK SALARY, ROYALTY % & DIRECTS MANAGER */}
      <div className="bg-[#0b1f31] p-3.5 sm:p-4 rounded-2xl border border-[#1d3a4c] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#1d3a4c]/60">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
              <span>👑</span>
              <span>Rank Tiers Manager ({localTiers.length} Ranks)</span>
            </h3>
            <p className="text-[11px] text-[#8fb0b8] mt-0.5">
              Directs, Fresh Volume, Monthly Salary, Royalty Pool % aur Gift har rank ke liye yahan edit karein.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsAddingRank((prev) => !prev)}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0b7f86] text-white hover:bg-[#0e9fa7] cursor-pointer self-start sm:self-auto"
          >
            {isAddingRank ? '✕ Cancel' : '➕ Add Rank'}
          </button>
        </div>

        {isAddingRank && (
          <form onSubmit={handleCreateTierSubmit} className="p-3 rounded-xl bg-[#081826] border border-[#3ddbd0] space-y-2.5 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <input
                type="text"
                required
                placeholder="Rank Title *"
                value={newRank.rankTitle || ''}
                onChange={(e) => setNewRank((prev) => ({ ...prev, rankTitle: e.target.value }))}
                className="px-2 py-1.5 bg-[#0b1f31] border border-[#1d3a4c] rounded-lg text-white sm:col-span-2"
              />
              <input
                type="number"
                required
                min="0"
                placeholder="Directs"
                value={newRank.requiredDirects ?? ''}
                onChange={(e) => setNewRank((prev) => ({ ...prev, requiredDirects: Number(e.target.value) }))}
                className="px-2 py-1.5 bg-[#0b1f31] border border-[#1d3a4c] rounded-lg text-[#3ddbd0] font-bold"
              />
              <input
                type="number"
                required
                min="0"
                placeholder="Volume $"
                value={newRank.requiredTeamVolumeUSD ?? ''}
                onChange={(e) => setNewRank((prev) => ({ ...prev, requiredTeamVolumeUSD: Number(e.target.value) }))}
                className="px-2 py-1.5 bg-[#0b1f31] border border-[#1d3a4c] rounded-lg text-[#3ddbd0] font-bold"
              />
              <input
                type="number"
                required
                min="0"
                placeholder="Salary $/mo"
                value={newRank.monthlySalaryUSD ?? ''}
                onChange={(e) => setNewRank((prev) => ({ ...prev, monthlySalaryUSD: Number(e.target.value) }))}
                className="px-2 py-1.5 bg-[#0b1f31] border border-[#1d3a4c] rounded-lg text-[#34e0a1] font-bold"
              />
              <input
                type="number"
                min="0"
                step="0.1"
                placeholder="Royalty %"
                value={newRank.globalPoolSharePercent ?? 0}
                onChange={(e) => setNewRank((prev) => ({ ...prev, globalPoolSharePercent: Number(e.target.value) }))}
                className="px-2 py-1.5 bg-[#0b1f31] border border-[#1d3a4c] rounded-lg text-white"
              />
              <input
                type="text"
                placeholder="Gift Title"
                value={newRank.giftTitle || ''}
                onChange={(e) => setNewRank((prev) => ({ ...prev, giftTitle: e.target.value }))}
                className="px-2 py-1.5 bg-[#0b1f31] border border-[#1d3a4c] rounded-lg text-white sm:col-span-3"
              />
              <button type="submit" className="px-3 py-1.5 rounded-lg font-bold bg-[#0b7f86] text-white cursor-pointer">
                + Add Rank
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2">
          {localTiers.map((tier, index) => {
            const maintenanceTarget = Math.round(
              tier.requiredTeamVolumeUSD * ((localSettings.salaryMaintenancePercent || 20) / 100)
            );
            return (
              <div
                key={tier.id}
                className="p-2.5 rounded-xl bg-[#081826] border border-[#1d3a4c] flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs"
              >
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={tier.badgeIcon}
                    onChange={(e) => handleTierChange(index, 'badgeIcon', e.target.value)}
                    className="w-8 h-8 rounded-lg bg-[#0b1f31] border border-[#1d3a4c] text-center text-base shrink-0"
                    title="Badge Emoji"
                  />
                  <div>
                    <span className="text-[10px] text-[#8fb0b8] block">Rank {index + 1}</span>
                    <input
                      type="text"
                      value={tier.rankTitle}
                      onChange={(e) => handleTierChange(index, 'rankTitle', e.target.value)}
                      className="bg-transparent border-b border-[#1d3a4c] text-white font-bold text-xs py-0.5 focus:border-[#3ddbd0] outline-none w-36"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 flex-1">
                  <div>
                    <span className="text-[10px] text-[#8fb0b8] block">Directs</span>
                    <input
                      type="number"
                      min="0"
                      value={tier.requiredDirects}
                      onChange={(e) => handleTierChange(index, 'requiredDirects', Number(e.target.value))}
                      className="w-full bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-0.5 text-white font-semibold tabular-nums text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-[#8fb0b8] block">Volume ($)</span>
                    <input
                      type="number"
                      min="0"
                      step="500"
                      value={tier.requiredTeamVolumeUSD}
                      onChange={(e) => handleTierChange(index, 'requiredTeamVolumeUSD', Number(e.target.value))}
                      className="w-full bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-0.5 text-[#3ddbd0] font-semibold tabular-nums text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-[#8fb0b8] block">Salary ($/mo)</span>
                    <input
                      type="number"
                      min="0"
                      step="50"
                      value={tier.monthlySalaryUSD || tier.cashRewardUSD}
                      onChange={(e) => handleTierChange(index, 'monthlySalaryUSD', Number(e.target.value))}
                      className="w-full bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-0.5 text-[#34e0a1] font-semibold tabular-nums text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-[#8fb0b8] block">Royalty %</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={tier.globalPoolSharePercent}
                      onChange={(e) => handleTierChange(index, 'globalPoolSharePercent', Number(e.target.value))}
                      className="w-full bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-0.5 text-[#ffd700] font-semibold tabular-nums text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-[#8fb0b8] block">
                      {localSettings.salaryMaintenancePercent}% Maint.
                    </span>
                    <span className="text-xs font-bold text-[#ffd700] tabular-nums block mt-0.5">
                      ${maintenanceTarget.toLocaleString()}/mo
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 self-end lg:self-auto">
                  {localSettings.enablePhysicalGifts !== false ? (
                    <div className="flex items-center gap-1 bg-[#0b1f31] px-2 py-1 rounded border border-[#1d3a4c]">
                      <input
                        type="text"
                        value={tier.giftIcon || ''}
                        onChange={(e) => handleTierChange(index, 'giftIcon', e.target.value)}
                        className="w-5 bg-transparent text-center text-sm"
                        placeholder="🎁"
                      />
                      <input
                        type="text"
                        placeholder="No gift"
                        value={tier.giftTitle || ''}
                        onChange={(e) => handleTierChange(index, 'giftTitle', e.target.value)}
                        className="bg-transparent text-[11px] text-white w-24 sm:w-28 truncate focus:outline-none"
                      />
                    </div>
                  ) : (
                    <span className="text-[10px] text-[#8fb0b8] bg-[#0b1f31] px-2 py-1 rounded border border-[#1d3a4c]">
                      Pure Salary
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDeleteTier(tier.id)}
                    className="w-7 h-7 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 grid place-items-center cursor-pointer text-xs shrink-0"
                    title="Delete rank"
                  >
                    🗑️
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION 4: FAST-TRACK TOKEN SPRINTS MANAGER */}
      <div className="bg-[#0b1f31] p-3.5 sm:p-4 rounded-2xl border border-[#1d3a4c] space-y-3">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1d3a4c]/60">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
              <span>⚡</span>
              <span>Fast-Track Token Sprints ({localFastTrack.length})</span>
            </h3>
            <p className="text-[11px] text-[#8fb0b8]">Bonus uBTC sprint targets & days customize karein.</p>
          </div>
          <button
            type="button"
            onClick={() => setIsAddingSprint((prev) => !prev)}
            className="px-3 py-1 rounded-xl text-xs font-semibold bg-[#0b7f86] text-white cursor-pointer"
          >
            {isAddingSprint ? '✕ Cancel' : '➕ Add Sprint'}
          </button>
        </div>

        {isAddingSprint && (
          <form onSubmit={handleCreateSprintSubmit} className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-[#081826] p-3 rounded-xl border border-[#3ddbd0] text-xs">
            <input
              type="text"
              required
              placeholder="Sprint Label"
              value={newSprint.label || ''}
              onChange={(e) => setNewSprint((p) => ({ ...p, label: e.target.value }))}
              className="px-2 py-1 bg-[#0b1f31] border border-[#1d3a4c] rounded text-white sm:col-span-2"
            />
            <input
              type="number"
              min="1"
              placeholder="Days"
              value={newSprint.windowDays ?? 30}
              onChange={(e) => setNewSprint((p) => ({ ...p, windowDays: Number(e.target.value) }))}
              className="px-2 py-1 bg-[#0b1f31] border border-[#1d3a4c] rounded text-white"
            />
            <input
              type="number"
              min="0"
              placeholder="Directs"
              value={newSprint.requiredDirects ?? 10}
              onChange={(e) => setNewSprint((p) => ({ ...p, requiredDirects: Number(e.target.value) }))}
              className="px-2 py-1 bg-[#0b1f31] border border-[#1d3a4c] rounded text-white"
            />
            <input
              type="number"
              min="0"
              placeholder="Volume $"
              value={newSprint.requiredVolumeUSD ?? 10000}
              onChange={(e) => setNewSprint((p) => ({ ...p, requiredVolumeUSD: Number(e.target.value) }))}
              className="px-2 py-1 bg-[#0b1f31] border border-[#1d3a4c] rounded text-white"
            />
            <button type="submit" className="px-2 py-1 rounded bg-[#0b7f86] text-white font-bold cursor-pointer">
              + Add
            </button>
          </form>
        )}

        <div className="space-y-2">
          {localFastTrack.map((m, idx) => (
            <div key={m.id} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c] text-xs">
              <input
                type="text"
                value={m.label}
                onChange={(e) => handleSprintChange(idx, 'label', e.target.value)}
                className="bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-1 text-white font-semibold"
              />
              <div>
                <span className="text-[9px] text-[#8fb0b8] block">Days</span>
                <input
                  type="number"
                  min="1"
                  value={m.windowDays}
                  onChange={(e) => handleSprintChange(idx, 'windowDays', Number(e.target.value))}
                  className="w-full bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-0.5 text-white"
                />
              </div>
              <div>
                <span className="text-[9px] text-[#8fb0b8] block">Directs</span>
                <input
                  type="number"
                  min="0"
                  value={m.requiredDirects}
                  onChange={(e) => handleSprintChange(idx, 'requiredDirects', Number(e.target.value))}
                  className="w-full bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-0.5 text-white"
                />
              </div>
              <div>
                <span className="text-[9px] text-[#8fb0b8] block">Volume ($)</span>
                <input
                  type="number"
                  min="0"
                  value={m.requiredVolumeUSD}
                  onChange={(e) => handleSprintChange(idx, 'requiredVolumeUSD', Number(e.target.value))}
                  className="w-full bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-0.5 text-[#3ddbd0]"
                />
              </div>
              <div>
                <span className="text-[9px] text-[#8fb0b8] block">Reward (uBTC)</span>
                <input
                  type="number"
                  min="0"
                  value={m.rewardTokensUBTC}
                  onChange={(e) => handleSprintChange(idx, 'rewardTokensUBTC', Number(e.target.value))}
                  className="w-full bg-[#0b1f31] border border-[#1d3a4c] rounded px-2 py-0.5 text-[#ffd700] font-bold"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handleDeleteSprint(m.id)}
                  className="px-2.5 py-1 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30 cursor-pointer"
                >
                  🗑️
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* SECTION 5: FOUNDING 50 CELEBRITY CLUB MANAGER */}
      <div className="bg-[#0b1f31] p-3.5 sm:p-4 rounded-2xl border border-[#ffd700]/30 space-y-3">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1d3a4c]/60">
          <h3 className="text-xs sm:text-sm font-bold text-[#ffd700] flex items-center gap-1.5">
            <span>🌟</span>
            <span>Celebrity Club Settings</span>
          </h3>
          <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
            <input
              type="checkbox"
              checked={localClub.enabled}
              onChange={(e) => setLocalClub((c) => ({ ...c, enabled: e.target.checked }))}
              className="w-4 h-4 accent-[#ffd700] cursor-pointer"
            />
            <span>{localClub.enabled ? 'Active' : 'Disabled'}</span>
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          <div>
            <span className="text-[10px] text-[#8fb0b8] block">Max Slots</span>
            <input
              type="number"
              min="1"
              value={localClub.maxSlots}
              onChange={(e) => setLocalClub((c) => ({ ...c, maxSlots: Math.max(1, Number(e.target.value) || 1) }))}
              className="w-full bg-[#081826] border border-[#1d3a4c] rounded px-2 py-1 text-white font-bold"
            />
          </div>
          <div>
            <span className="text-[10px] text-[#8fb0b8] block">Filled Slots</span>
            <input
              type="number"
              min="0"
              max={localClub.maxSlots}
              value={localClub.filledSlots}
              onChange={(e) =>
                setLocalClub((c) => ({
                  ...c,
                  filledSlots: Math.max(0, Math.min(c.maxSlots, Number(e.target.value) || 0)),
                }))
              }
              className="w-full bg-[#081826] border border-[#1d3a4c] rounded px-2 py-1 text-[#3ddbd0] font-bold"
            />
          </div>
          <div>
            <span className="text-[10px] text-[#8fb0b8] block">Min Hold (uBTC)</span>
            <input
              type="number"
              min="0"
              value={localClub.minHoldingUBTC}
              onChange={(e) => setLocalClub((c) => ({ ...c, minHoldingUBTC: Math.max(0, Number(e.target.value) || 0) }))}
              className="w-full bg-[#081826] border border-[#1d3a4c] rounded px-2 py-1 text-white font-bold"
            />
          </div>
          <div>
            <span className="text-[10px] text-[#8fb0b8] block">Min Business ($)</span>
            <input
              type="number"
              min="0"
              step="500"
              value={localClub.minBusinessUSD}
              onChange={(e) => setLocalClub((c) => ({ ...c, minBusinessUSD: Math.max(0, Number(e.target.value) || 0) }))}
              className="w-full bg-[#081826] border border-[#1d3a4c] rounded px-2 py-1 text-[#3ddbd0] font-bold"
            />
          </div>
          <div>
            <span className="text-[10px] text-[#8fb0b8] block">Turnover Pool %</span>
            <input
              type="number"
              min="0"
              max="50"
              step="0.5"
              value={localClub.turnoverPoolPercent}
              onChange={(e) =>
                setLocalClub((c) => ({ ...c, turnoverPoolPercent: Math.max(0, Math.min(50, Number(e.target.value) || 0)) }))
              }
              className="w-full bg-[#081826] border border-[#1d3a4c] rounded px-2 py-1 text-[#34e0a1] font-bold"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
