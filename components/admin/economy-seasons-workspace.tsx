"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
  type ComponentPropsWithoutRef,
} from "react";
import {
  BarChart3,
  Info,
  Download,
  Gift,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Trophy,
  X,
} from "lucide-react";

import { rankingRewardLabels, rankingRewardPeriods, previousRankingPeriod, type RankingRewardPeriod } from "@/lib/ranking-reward-periods";
import type { RankingPrizeRules } from "@/lib/admin-ranking-rewards";
import { defaultRepeatReward, repeatRewardMultiplier, type RepeatRewardRule } from "@/lib/repeat-rewards";
import { applyEarningPreset, dailyCorrectAnswers, earningPresetRates, earningPresets } from "@/lib/economy-earning-presets";
import type { EconomyConfig } from "@/lib/economy-config";
import type { RuntimeXPConfig } from "@/lib/economy-runtime-config";

type RewardPreview = {
  winners: Array<{ uid: string; name: string; place: number; score: number; npAmount: number }>;
  eligibleCount: number;
  excludedCount: number;
  totalNP: number;
  alreadyFinalized: boolean;
  fingerprint: string;
};
type Config = {
  version: string;
  npConfig: Record<string, unknown>;
  xpConfig: Record<string, unknown>;
};
type Run = {
  id: string;
  reward_type: string;
  period_key: string;
  eligible_count: number;
  excluded_count: number;
  total_np: string;
  executed_at: string;
  recipients: Array<{
    userId: string;
    name: string | null;
    place: number;
    score: string;
    npAmount: number;
  }>;
};
type GiftRow = {
  id: string;
  index_number: string;
  name: string | null;
  amount: number;
  reason: string;
  batch_id: string | null;
  created_at: string;
};
type Learner = {
  uid: string;
  name: string;
  index_number: string;
  balance: number;
};
type Data = {
  wallet: { currency_supply: string; currency_earned: string } | null;
  prizeRules: RankingPrizeRules;
  dryRunReport: { approved_users: number; ineligible_users: number };
  config: Config;
  rewardRuns: Run[];
  gifts: GiftRow[];
  learners: Learner[];
};
type Tab =
  | "overview"
  | "rewards"
  | "rules"
  | "gifts"
  | "history"
  | "reports";
const tabs: Array<[Tab, string, typeof BarChart3]> = [
  ["overview", "Overview", BarChart3],
  ["rewards", "Rewards", Trophy],
  ["rules", "NP & XP Rules", Settings2],
  ["gifts", "Gift NP", Gift],
  ["history", "History", History],
  ["reports", "Reports", Download],
];
const control =
  "min-h-11 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/25";
const button =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold disabled:pointer-events-none disabled:opacity-40";
const card = "rounded-2xl border border-border bg-card p-5 shadow-sm";

export function EconomySeasonsWorkspace({ canReset }: { canReset: boolean }) {
  const [data, setData] = useState<Data | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [tab, setTab] = useState<Tab>("overview");
  const [currency, setCurrency] = useState<"np" | "xp">("np");
  const [activity, setActivity] = useState("Trial and Tutor");
  const selectedActivity = activityRules.find(rule => rule.label === activity && rule[currency].length) ?? activityRules[0];
  const [period, setPeriod] = useState<RankingRewardPeriod>("monthly");
  const [periodKey, setPeriodKey] = useState(() => previousRankingPeriod("monthly"));
  const [rewardPreview, setRewardPreview] = useState<RewardPreview | null>(null);
  const [payoutConfirmation, setPayoutConfirmation] = useState("");
  const [prizeRules, setPrizeRules] = useState<RankingPrizeRules | null>(null);
  const [npConfig, setNPConfig] = useState<Record<string, unknown>>({}),
    [xpConfig, setXPConfig] = useState<Record<string, unknown>>({}),
    [configReason, setConfigReason] = useState(""),
    [configPreview, setConfigPreview] = useState<
      Array<{ path: string; before: unknown; after: unknown }>
    >([]),
    [configConfirmation, setConfigConfirmation] = useState("");
  const repeatRule = { ...defaultRepeatReward, ...npConfig.repeatReward as RepeatRewardRule | undefined };
  const [giftPreview, setGiftPreview] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [learnerQuery, setLearnerQuery] = useState(""),
    [selectedLearnerIds, setSelectedLearnerIds] = useState<string[]>([]),
    [giftAmount, setGiftAmount] = useState(""),
    [giftReason, setGiftReason] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/economy-seasons", {
          cache: "no-store",
        }),
        body = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(body.error ?? "Unable to load Economy.");
      setData(body);
      setPrizeRules(body.prizeRules);
      setNPConfig(body.config.npConfig);
      setXPConfig(body.config.xpConfig);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to load Economy.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const saved = sessionStorage.getItem("mednexus-economy-tab") as Tab | null;
    if (saved && tabs.some(([id]) => id === saved)) setTab(saved);
  }, [load]);
  const choose = (next: Tab) => {
    setTab(next);
    sessionStorage.setItem("mednexus-economy-tab", next);
  };
  const request = async (body: Record<string, unknown>, key: string) => {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/economy-seasons", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
        result = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(result.error ?? "Economy operation failed.");
      if (result.prizeRules) setData(result);
      return result;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Economy operation failed.",
      );
      return null;
    } finally {
      setBusy("");
    }
  };
  const visibleLearners = useMemo(() => {
    const query = learnerQuery.trim().toLowerCase();
    if (!query) return data?.learners ?? [];
    return (data?.learners ?? []).filter(
      (learner) =>
        learner.name.toLowerCase().includes(query) ||
        learner.index_number.toLowerCase().includes(query),
    );
  }, [data?.learners, learnerQuery]);
  if (loading && !data)
    return (
      <div role="status" className="grid min-h-64 place-items-center">
        <Loader2 className="animate-spin text-primary" />
        <span className="sr-only">Loading Economy</span>
      </div>
    );
  if (!data)
    return (
      <div
        role="alert"
        className="rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive"
      >
        <p>{error || "Economy is unavailable."}</p>
        <button onClick={() => void load()} className={`${button} mt-4 border`}>
          <RefreshCw size={16} />
          Retry
        </button>
      </div>
    );
  const rule = (prizeRules ?? data.prizeRules)[period];
  const changePrizeRule = (next: typeof rule) => {
    setPrizeRules({ ...(prizeRules ?? data.prizeRules), [period]: next });
    setRewardPreview(null);
    setPayoutConfirmation("");
  };
  return (
    <main className="mx-auto w-full max-w-7xl space-y-5">
      <header className="border-b border-border pb-4">
        <nav
          aria-label="Economy sections"
          className="flex gap-1 overflow-x-auto"
        >
          {tabs.map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => choose(id)}
              aria-current={tab === id ? "page" : undefined}
              className={`flex min-h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-bold ${tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </nav>
      </header>
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700"
        >
          {notice}
        </div>
      )}
      {!canReset && (
        <div className="rounded-xl border bg-muted/30 p-3 text-sm text-muted-foreground">
          Economy changes require super administrator access. This workspace is
          read-only.
        </div>
      )}

      {tab === "overview" && (
        <div className="space-y-5">
          <section className={card}>
            <h2 className="text-2xl font-bold">Economy overview</h2>
            <dl className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3">
              <Stat label="Learners" value={data.dryRunReport.approved_users} />
              <Stat
                label="NP supply"
                value={Number(data.wallet?.currency_supply ?? 0).toLocaleString()}
              />
              <Stat
                label="NP awarded"
                value={Number(data.wallet?.currency_earned ?? 0).toLocaleString()}
              />
            </dl>
          </section>
          <div className="grid gap-4 md:grid-cols-3">
            <Summary
              title="Leaderboard rewards"
              text="Weekly, monthly and all-time"
              action={() => choose("rewards")}
            />
            <Summary
              title="Reward history"
              text={`${data.rewardRuns.length} finalized runs`}
              action={() => choose("history")}
            />
            <Summary
              title="Economy rules"
              text={`Active ${data.config.version}`}
              action={() => choose("rules")}
            />
          </div>
        </div>
      )}

      {tab === "rewards" && (
        <div className="space-y-4">
          <label className="block max-w-xs text-sm font-bold">
            Ranking period
            <select className={`${control} mt-1 w-full`} value={period} disabled={Boolean(busy)} onChange={(event) => {
              const next = event.target.value as RankingRewardPeriod;
              setPeriod(next);
              setPeriodKey(previousRankingPeriod(next));
              setRewardPreview(null);
              setPayoutConfirmation("");
            }}>
              {rankingRewardPeriods.map((item) => <option key={item} value={item}>{rankingRewardLabels[item]}</option>)}
            </select>
          </label>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className={card}>
              <h2 className="mb-3 text-lg font-bold">{rankingRewardLabels[period]} prizes</h2>
              <p className="mb-3 text-sm text-muted-foreground">School-wide rankings. Set a minimum question count and an NP prize for each place.</p>
              <Num label="Minimum eligible questions" value={rule.minimumQuestions} set={(minimumQuestions) => changePrizeRule({ ...rule, minimumQuestions })} />
              <div className="mt-4">
                <RewardTable title="NP per place" value={rule.prizes} set={(prizes) => changePrizeRule({ ...rule, prizes })} />
              </div>
              {canReset && <button type="button" disabled={Boolean(busy)} className={`${button} mt-4 bg-primary text-primary-foreground`} onClick={async () => {
                const saved = await request({ action: "update_reward_rules", period, ...rule }, "reward-rules");
                if (saved) {
                  setPrizeRules(saved.prizeRules);
                  setRewardPreview(null);
                  setPayoutConfirmation("");
                  setNotice("Reward rules saved.");
                }
              }}>Save reward rules</button>}
            </section>
            <section className={card}>
              <h2 className="text-lg font-bold">Preview payouts</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {period === "weekly" ? "Choose the Monday of a completed week (UTC)." :
                  period === "monthly" ? "Choose a completed calendar month (UTC)." :
                    "A one-time payout based on the lifetime leaderboard."}
              </p>
              {canReset && <div className="mt-4 flex flex-wrap gap-2">
                {period !== "alltime" && <input
                  aria-label={period === "monthly" ? "Completed month" : "Week starting Monday"}
                  type={period === "monthly" ? "month" : "date"}
                  max={previousRankingPeriod(period)}
                  value={periodKey}
                  className={control}
                  onChange={(event) => {
                    setPeriodKey(event.target.value);
                    setRewardPreview(null);
                    setPayoutConfirmation("");
                  }}
                />}
                <button type="button" className={`${button} border`} disabled={Boolean(busy) || !periodKey} onClick={async () => {
                  const result = await request({ action: "preview_rewards", period, periodKey }, "preview-rewards");
                  if (result) setRewardPreview(result);
                }}>Preview saved rules</button>
              </div>}
              {rewardPreview && (
                <div className="mt-4 space-y-3 rounded-xl bg-muted/40 p-4">
                  <dl className="grid grid-cols-3 gap-3">
                    <Stat label="Eligible" value={rewardPreview.eligibleCount} />
                    <Stat label="Excluded" value={rewardPreview.excludedCount} />
                    <Stat label="Total payout" value={`${rewardPreview.totalNP.toLocaleString()} NP`} />
                  </dl>
                  {rewardPreview.winners.map((winner) => (
                    <p key={winner.uid} className="text-sm">
                      #{winner.place} {winner.name} · {winner.score.toLocaleString()} XP · {winner.npAmount.toLocaleString()} NP
                    </p>
                  ))}
                  {rewardPreview.alreadyFinalized ? <p className="text-sm font-bold">Already finalized.</p> :
                    rewardPreview.totalNP === 0 ? <p className="text-sm">No eligible payouts under the saved rules.</p> : (
                      <>
                        <label className="block text-sm font-semibold">Type FINALIZE {periodKey}
                          <input value={payoutConfirmation} onChange={(event) => setPayoutConfirmation(event.target.value)} className={`${control} mt-1 w-full`} />
                        </label>
                        <button type="button" disabled={Boolean(busy) || payoutConfirmation !== `FINALIZE ${periodKey}`}
                          className={`${button} bg-primary text-primary-foreground`}
                          onClick={async () => {
                            const result = await request({ action: "award_rewards", period, periodKey, confirmation: payoutConfirmation, fingerprint: rewardPreview.fingerprint }, "award-rewards");
                            if (result) {
                              setRewardPreview(null);
                              setPayoutConfirmation("");
                              setNotice("Ranking rewards paid.");
                            }
                          }}>Finalize payouts</button>
                      </>
                    )}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {tab === "rules" && (
        <div className="space-y-5">
          {canReset && (
            <section className={card}>
              <h2 className="font-bold">Earning presets</h2>
              <p className="mt-1 text-sm text-muted-foreground">Based on the highest Store price and 20 new correct Trial answers per day. Estimates use base rewards.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {earningPresets.map((preset) => {
                  const np = npConfig as unknown as EconomyConfig;
                  const rates = earningPresetRates(np, preset);
                  return <button type="button" key={preset.name} className="rounded-xl border p-3 text-left hover:border-primary" onClick={() => {
                    const draft = applyEarningPreset(np, xpConfig as unknown as RuntimeXPConfig, preset);
                    setNPConfig(draft.np);
                    setXPConfig(draft.xp);
                    setConfigPreview([]);
                    setConfigConfirmation("");
                  }}>
                    <span className="block font-bold">{preset.name}</span>
                    <span className="block text-xs text-muted-foreground">{rates.npPerCorrect} NP and {rates.xpPerCorrect} XP per correct Trial answer</span>
                    <span className="block text-xs text-muted-foreground">About {Math.ceil(rates.answers / dailyCorrectAnswers)} days for {labelFor(rates.id)} ({rates.price.toLocaleString()} NP)</span>
                  </button>;
                })}
              </div>
            </section>
          )}
          <section className={card}>
            <h2 className="font-bold">Reward rules</h2>
            <div className="mt-3 inline-grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="group" aria-label="Reward currency">
              {(["np", "xp"] as const).map((points) => (
                <button key={points} type="button" aria-pressed={currency === points}
                  onClick={() => setCurrency(points)}
                  className="min-h-10 rounded-lg px-5 text-sm font-semibold aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm">
                  {points === "np" ? "Nexus Points (NP)" : "Experience (XP)"}
                </button>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Reward activity">
              {activityRules.filter(rule => rule[currency].length).map(({ label }) => <button key={label} type="button" aria-pressed={selectedActivity.label === label}
                onClick={() => setActivity(label)} className="min-h-10 rounded-lg border px-3 text-sm font-semibold aria-pressed:border-primary/40 aria-pressed:bg-primary/10 aria-pressed:text-primary">{label}</button>)}
            </div>
            <div className="mt-4 grid items-start gap-3 lg:grid-cols-2">
              {selectedActivity[currency].map(([name, path]) => {
                const config = currency === "np" ? npConfig : xpConfig;
                const setConfig = currency === "np" ? setNPConfig : setXPConfig;
                return <div key={path} className="rounded-xl border p-4">
                  <RuleLabel label={name} field={path} />
                  <ConfigFields path={`${selectedActivity.label}.${currency}.${path}`} value={getRuleValue(config, path)} set={(value) => {
                    setConfig(updateRuleValue(config, path.split("."), value));
                    setConfigPreview([]);
                    setConfigConfirmation("");
                  }} />
                </div>;
              })}
            </div>
          </section>
          <section className={card}>
            <h2 className="font-bold">Repeat-question rewards</h2>
            <p className="my-2 text-sm text-muted-foreground">The first correct answer earns 100%. Later correct answers share one NP and XP rule across scoring modes. Completion rewards have their own settings.</p>
            <div className="grid gap-3 md:grid-cols-3">
              {([
                ["percent", "Second correct answer (%)"],
                ["decayPercent", "Reduction per later repeat (%)"],
                ["maxRewardedRepeats", "Maximum rewarded repeats"],
              ] as const).map(([field, label]) => <div key={field}>
                <RuleLabel label={label} field={field} />
                <NumberInput aria-label={label} className={`${control} w-full`} value={repeatRule[field] ?? 0} set={(value) => {
                  setNPConfig({ ...npConfig, repeatReward: { ...repeatRule, [field]: value } });
                  setConfigPreview([]);
                  setConfigConfirmation("");
                }} />
              </div>)}
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-muted/40 p-3 sm:grid-cols-4">
              {["First correct", "Second correct", "Third correct", "Fourth correct"].map((label, index) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-semibold tabular-nums">{(100 * repeatRewardMultiplier(index, repeatRule)).toLocaleString(undefined, { maximumFractionDigits: 2 })}%</dd>
                </div>
              ))}
            </dl>
          </section>
          {canReset && (
            <section
              className={`${card} sticky bottom-3 border-primary/25 shadow-lg`}
            >
              <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
                <label className="text-sm font-bold">
                  Reason for this change (optional)
                  <input
                    value={configReason}
                    onChange={(event) => setConfigReason(event.target.value)}
                    placeholder="Example: Adjust Trial completion rewards"
                    className={`${control} mt-2 w-full`}
                  />
                </label>
                <button
                  onClick={async () => {
                    const result = await request(
                      { action: "preview_config", npConfig, xpConfig },
                      "config",
                    );
                    if (result) setConfigPreview(result.changes);
                  }}
                  className={`${button} self-end border border-primary/30 text-primary`}
                >
                  {busy === "config" ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Settings2 size={16} />
                  )}
                  Review changes
                </button>
              </div>
              {configPreview.length > 0 && (
                <div className="mt-4 rounded-xl bg-muted/40 p-4">
                  <p className="font-bold">
                    Review {configPreview.length} setting changes
                  </p>
                  <ul className="mt-2 max-h-52 space-y-1 overflow-auto text-xs">
                    {configPreview.map((change) => (
                      <li
                        key={change.path}
                        className="rounded-lg bg-background p-2"
                      >
                        <b>{humanizePath(change.path)}</b>
                        <span className="block text-muted-foreground">
                          {displayValue(change.before)} →{" "}
                          {displayValue(change.after)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
                    <input
                      value={configConfirmation}
                      onChange={(event) =>
                        setConfigConfirmation(event.target.value)
                      }
                      placeholder="Type ACTIVATE RULES"
                      className={control}
                    />
                    <button
                      disabled={
                        Boolean(busy) || configConfirmation !== "ACTIVATE RULES"
                      }
                      onClick={async () => {
                        if (
                          await request(
                            {
                              action: "activate_config",
                              npConfig,
                              xpConfig,
                              reason: configReason,
                              confirmation: configConfirmation,
                            },
                            "activate-config",
                          )
                        ) {
                          setConfigPreview([]);
                          setConfigReason("");
                          setConfigConfirmation("");
                          setNotice("New NP and XP rules are active.");
                        }
                      }}
                      className={`${button} bg-primary text-primary-foreground`}
                    >
                      Activate settings
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {tab === "gifts" && (
        <div className="space-y-5">
          <div>
            <section className={card}>
              <h3 className="font-bold">1. Select learners</h3>
              <div className="relative mt-3">
                <Search
                  size={16}
                  className="absolute left-3 top-3.5 text-muted-foreground"
                />
                <input
                  value={learnerQuery}
                  onChange={(event) => setLearnerQuery(event.target.value)}
                  placeholder="Search by learner name or index number"
                  className={`${control} w-full pl-10`}
                />
              </div>
              <div className="mt-3 grid max-h-[32rem] gap-2 overflow-auto md:grid-cols-2">
                {visibleLearners.map((learner) => (
                  <label
                    key={learner.uid}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-xl border p-3 text-left ${selectedLearnerIds.includes(learner.uid) ? "border-primary bg-primary/5" : "hover:bg-muted/40"}`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <input
                        type="checkbox"
                        checked={selectedLearnerIds.includes(learner.uid)}
                        onChange={() => {
                          setSelectedLearnerIds((current) =>
                            current.includes(learner.uid)
                              ? current.filter((id) => id !== learner.uid)
                              : [...current, learner.uid],
                          );
                          setGiftPreview(null);
                        }}
                        aria-label={`Select ${learner.name}`}
                        className="size-4 accent-primary"
                      />
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 font-bold text-primary">
                        {learner.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <b className="block truncate text-sm">{learner.name}</b>
                        <span className="text-xs text-muted-foreground">
                          {learner.index_number}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-xs">
                      <b className="block">
                        {learner.balance.toLocaleString()} NP
                      </b>
                      <span className="text-muted-foreground">
                        Current balance
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {selectedLearnerIds.length > 0 && (
                <div className="sticky bottom-3 z-20 mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-primary/25 bg-card p-3 shadow-lg">
                  <span className="shrink-0 rounded-full bg-primary/10 px-3 py-2 text-sm font-bold text-primary">
                    {selectedLearnerIds.length} selected
                  </span>
                  <input
                    aria-label="NP amount per learner"
                    inputMode="numeric"
                    placeholder="NP amount"
                    value={giftAmount}
                    onChange={(event) => {
                      if (/^\d*$/.test(event.target.value)) setGiftAmount(event.target.value);
                      setGiftPreview(null);
                    }}
                    className={`${control} w-32 shrink-0`}
                  />
                  <input
                    aria-label="Gift reason (optional)"
                    placeholder="Reason (optional)"
                    value={giftReason}
                    onChange={(event) => {
                      setGiftReason(event.target.value);
                      setGiftPreview(null);
                    }}
                    className={`${control} min-w-0 flex-1`}
                  />
                  {canReset && (
                    <button
                      disabled={
                        busy === "gifts" ||
                        busy === "send-gifts" ||
                        Number(giftAmount) < 1 ||
                        Number(giftAmount) > 100000
                      }
                      onClick={async () => {
                        const selectedGifts = data.learners
                          .filter((learner) =>
                            selectedLearnerIds.includes(learner.uid),
                          )
                          .map((learner) => ({
                            indexNumber: learner.index_number,
                            amount: Number(giftAmount),
                            reason: giftReason,
                          }));
                        const validation = await request(
                          {
                            action: "validate_gifts",
                            gifts: selectedGifts,
                          },
                          "gifts",
                        );
                        if (!validation) return;
                        if (!validation.valid) {
                          setGiftPreview(validation);
                          return;
                        }
                        if (
                          await request(
                            { action: "gift_np", gifts: selectedGifts },
                            "send-gifts",
                          )
                        ) {
                          setGiftPreview(null);
                          setGiftReason("");
                          setSelectedLearnerIds([]);
                          setNotice("NP gifts sent and recorded.");
                        }
                      }}
                      className={`${button} shrink-0 bg-primary text-primary-foreground`}
                    >
                      <Gift size={16} />
                      Send
                    </button>
                  )}
                </div>
              )}
              {giftPreview && <GiftPreview value={giftPreview} />}
            </section>
          </div>
        </div>
      )}

      {tab === "history" && (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <section className={card}>
              <h2 className="font-bold">Reward runs</h2>
              <div className="mt-3 max-h-[32rem] space-y-2 overflow-auto">
                {data.rewardRuns.length ? (
                  data.rewardRuns.map((run) => (
                    <details key={run.id} className="rounded-xl border p-3">
                      <summary className="flex cursor-pointer justify-between gap-3 text-sm">
                        <b className="capitalize">
                          {run.reward_type} · {run.period_key}
                        </b>
                        <b className="text-primary">
                          {Number(run.total_np).toLocaleString()} NP
                        </b>
                      </summary>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {run.eligible_count} eligible · {run.excluded_count}{" "}
                        excluded · {date(run.executed_at)}
                      </p>
                      <ol className="mt-2 space-y-1 text-xs">
                        {run.recipients.map((item) => (
                          <li key={item.name ?? item.userId}>
                            #{item.place} ·{" "}
                            {Number(item.score).toLocaleString()} XP ·{" "}
                            {item.npAmount} NP
                          </li>
                        ))}
                      </ol>
                    </details>
                  ))
                ) : (
                  <Empty text="No finalized rewards yet." />
                )}
              </div>
            </section>
            <section className={card}>
              <h2 className="font-bold">NP gifts</h2>
              <div className="mt-3 max-h-[32rem] space-y-2 overflow-auto">
                {data.gifts.length ? (
                  data.gifts.map((gift) => (
                    <div
                      key={gift.id}
                      className="flex items-start justify-between gap-3 rounded-xl border p-3"
                    >
                      <div className="min-w-0">
                        <b className="block truncate text-sm">
                          {gift.name ?? gift.index_number}
                        </b>
                        <p className="truncate text-xs text-muted-foreground">
                          {gift.index_number}{gift.reason ? ` · ${gift.reason}` : ""}
                        </p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {date(gift.created_at)}
                          {gift.batch_id ? " · Bulk gift" : ""}
                        </p>
                      </div>
                      <b className="shrink-0 text-sm text-emerald-600">
                        +{gift.amount.toLocaleString()} NP
                      </b>
                    </div>
                  ))
                ) : (
                  <Empty text="No NP gifts yet." />
                )}
              </div>
            </section>
          </div>

        </div>
      )}

      {tab === "reports" && (
        <section className={card}>
          <h2 className="text-lg font-bold">Economy report</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Export reward runs, NP gifts, balances, and economy totals.
          </p>
          <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Reward runs" value={data.rewardRuns.length} />
            <Stat label="NP gifts" value={data.gifts.length} />
            <Stat label="Learners" value={data.learners.length} />
          </dl>
          <a
            href="/api/admin/economy-seasons?download=1"
            className={`${button} mt-5 bg-primary text-primary-foreground`}
          >
            <Download size={16} />
            Download report
          </a>
        </section>
      )}

    </main>
  );
}

function Stat({
  label,
  value,
}: {
  label: string;
  value: string | number | undefined;
}) {
  return (
    <div>
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="font-bold tabular-nums">{value ?? "—"}</dd>
    </div>
  );
}
function Summary({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action: () => void;
}) {
  return (
    <button
      onClick={action}
      className={`${card} text-left hover:border-primary/30`}
    >
      <b>{title}</b>
      <p className="mt-1 text-sm text-muted-foreground">{text}</p>
      <span className="mt-4 block text-xs font-bold text-primary">Open →</span>
    </button>
  );
}
function Empty({ text }: { text: string }) {
  return (
    <p className="rounded-xl bg-muted/40 p-4 text-sm text-muted-foreground">
      {text}
    </p>
  );
}
function date(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
function NumberInput({ value, set, decimal = false, ...props }: Omit<ComponentPropsWithoutRef<"input">, "value" | "onChange"> & {
  value: number;
  set: (value: number) => void;
  decimal?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return <input {...props}
    inputMode={decimal ? "decimal" : "numeric"}
    value={draft !== null && (draft === "." ? 0 : Number(draft)) === value ? draft : String(value)}
    onBlur={() => setDraft(null)}
    onChange={(event) => {
      const next = event.target.value;
      if (!(decimal ? /^\d*(?:\.\d*)?$/ : /^\d*$/).test(next)) return;
      const number = next === "." ? 0 : Number(next);
      if (!Number.isFinite(number)) return;
      setDraft(next);
      set(number);
    }}
  />;
}
function Num({
  label,
  value,
  set,
}: {
  label: string;
  value: number;
  set: (value: number) => void;
}) {
  return (
    <label className="text-xs font-bold">
      {label}
      <NumberInput
        value={value}
        set={set}
        className={`${control} mt-1 w-full`}
      />
    </label>
  );
}
function RewardTable({
  title,
  value,
  set,
}: {
  title: string;
  value: number[];
  set: (value: number[]) => void;
}) {
  return (
    <div>
      <div className="flex justify-between">
        <b className="text-xs">{title}</b>
        <button
          type="button"
          onClick={() => set([...value, 0])}
          className="text-xs font-bold text-primary"
        >
          + Add place
        </button>
      </div>
      <div className="mt-2 grid gap-2">
        {value.map((amount, index) => (
          <div key={index} className="flex items-center gap-2">
            <span className="w-16 text-xs">Place {index + 1}</span>
            <NumberInput
              aria-label={`NP for place ${index + 1}`}
              value={amount}
              set={(next) => set(value.map((item, i) => i === index ? next : item))}
              className={`${control} flex-1`}
            />
            <span className="text-xs font-bold">NP</span>
            {value.length > 1 && (
              <button
                type="button"
                onClick={() => set(value.filter((_, i) => i !== index))}
              >
                <X size={15} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
const activityRules: Array<{ label: string; np: Array<[string, string]>; xp: Array<[string, string]> }> = [
  { label: "Trial and Tutor", np: [["Correct answer and bonuses", "questionRewards.trialTutor"], ["Incorrect answer", "trialIncorrectNP"], ["Enable rewards", "enabledEarningModes.mcq_trial_tutor"]], xp: [["Answer, streak and completion rewards", "trial"]] },
  { label: "Exam", np: [["Correct answer", "examCorrectNP"], ["Incorrect answer", "examIncorrectNP"], ["Accuracy multipliers", "examRewards.accuracyMultipliers"], ["Enable rewards", "enabledEarningModes.mcq_exam"]], xp: [["Answer, completion and accuracy rewards", "exam"]] },
  { label: "Review", np: [["Per finished review", "reviewCompletionNP"]], xp: [["Per finished review", "reviewCompletionXP"]] },
  { label: "Solo Games", np: [["Game rewards", "gameRewards.solo"], ["Enable rewards", "enabledEarningModes.mcq_solo_game"]], xp: [["Game rewards", "solo"]] },
  { label: "Multiplayer", np: [["Match rewards", "gameRewards.multiplayer"], ["Enable rewards", "enabledEarningModes.mcq_multiplayer_game"]], xp: [["Match rewards", "multiplayer"]] },
  { label: "Group Study", np: [["Group Study rewards", "gameRewards.groupStudy"]], xp: [["Group Study rewards", "groupStudy"]] },
  { label: "Daily login and bounties", np: [["Login", "dailyLogin"], ["Bounties", "bounties"], ["Enable login rewards", "enabledEarningModes.daily_login"], ["Enable bounties", "enabledEarningModes.mcq_bounty"]], xp: [["Login", "dailyLogin"], ["Bounties", "bounty"]] },
  { label: "Clinical ranks", np: [], xp: [["XP thresholds and rank-up NP", "clinicalRanks"]] },
];
const removedRewardFields = new Set(["dailyCap", "minimumAnswers", "minimumPlayers", "suddenDeathMinimumAnswers"]);
function getRuleValue(config: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], config);
}
function updateRuleValue(config: Record<string, unknown>, [key, ...rest]: string[], value: unknown): Record<string, unknown> {
  return { ...config, [key]: rest.length ? updateRuleValue(config[key] as Record<string, unknown>, rest, value) : value };
}

const fixedRuleKeys = new Set(["id", "type", "mode", "name"]);
function labelFor(key: string) {
  return key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (letter) => letter.toUpperCase())
    .replace(/\bNp\b/g, "NP")
    .replace(/\bXp\b/g, "XP");
}
function humanizePath(path: string) {
  return path
    .split(".")
    .filter((part) => !/^\d+$/.test(part))
    .map(labelFor)
    .join(" › ");
}
function displayValue(value: unknown) {
  if (typeof value === "boolean") return value ? "Enabled" : "Disabled";
  if (value === null) return "None";
  return String(value);
}
const ruleHelp: Record<string, string> = {
  percent: "Percentage of the full reward on the second correct answer. Set 0 to turn off all repeat rewards.",
  decayPercent: "Each later correct answer loses this percentage of the previous reward. With a 50% starting reward and a 50% reduction, the next reward is 25%. Set 0 to keep repeats at a flat rate.",
  dailyLogin: "Awarded once per eligible login day. Base is the daily amount. Milestones grant extra points for reaching the listed streak day.",
  bounties: "Daily challenges. Target is the progress required and reward is the NP paid once when the challenge is completed.",
  bounty: "XP paid once when the corresponding daily challenge is completed. The challenge targets are set under Nexus Points.",
  "enabledEarningModes.daily_login": "Turns daily login rewards on or off.",
  "enabledEarningModes.mcq_bounty": "Turns daily challenge progression and rewards on or off.",
  maxRewardedRepeats: "Number of repeat correct answers that can still earn points. 0 allows unlimited repeats. For example, 2 pays on the second and third correct answers.",
  correct: "Points for a correct answer before streak or completion bonuses.",
  incorrect: "Points given for an incorrect answer.",
  trialIncorrectNP: "NP awarded for submitting an incorrect Trial answer.",
  examCorrectNP: "Base NP per correct Exam answer before the accuracy multiplier.",
  examIncorrectNP: "Base NP per incorrect Exam answer before the accuracy multiplier.",
  correctAnswer: "Base points for one correct answer in this activity.",
  minimum: "How many correct answers in a row are needed for this bonus.",
  minimumAnswered: "How many answers are needed for this completion bonus.",
  minimumAccuracy: "The score percentage needed to qualify for this tier.",
  multiplier: "Number the base NP is multiplied by. 1.5 means 50% more.",
  completion: "Extra points when the activity is submitted.",
  streak5: "Extra XP per correct answer from the fifth correct answer in a row.",
  streak10: "Extra XP per correct answer from the tenth correct answer in a row.",
  reviewCompletionNP: "NP for finishing a Review session.",
  reviewCompletionXP: "XP for finishing a Review session.",
  minimumXP: "Lifetime XP needed to reach this clinical rank.",
};
function RuleLabel({ label, field }: { label: string; field: string }) {
  const help = ruleHelp[field] ?? ruleHelp[field.split(".").at(-1)!];
  return <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
    <span className="text-xs font-semibold">{label}</span>
    {help && <details className="contents">
      <summary className="flex cursor-pointer list-none items-center text-muted-foreground hover:text-primary" aria-label={`Help for ${label}`}>
        <Info size={14} aria-hidden="true" />
      </summary>
      <p className="basis-full rounded-md bg-muted px-2 py-1 text-xs leading-relaxed text-muted-foreground">{help}</p>
    </details>}
  </div>;
}

function ConfigFields({
  value,
  path,
  set,
}: {
  value: unknown;
  path: string;
  set: (value: unknown) => void;
}): ReactNode {
  if (typeof value === "boolean")
    return (
      <button
        type="button"
        role="switch"
        aria-checked={value}
        onClick={() => set(!value)}
        className={`flex min-h-11 w-full items-center justify-between rounded-xl border px-3 text-sm ${value ? "border-emerald-500/40 bg-emerald-500/5" : "bg-muted/30"}`}
      >
        <span>{value ? "Enabled" : "Disabled"}</span>
        <span
          className={`relative h-6 w-11 rounded-full ${value ? "bg-emerald-500" : "bg-muted-foreground/30"}`}
        >
          <span
            className={`absolute top-1 size-4 rounded-full bg-white transition-transform ${value ? "left-6" : "left-1"}`}
          />
        </span>
      </button>
    );
  if (typeof value === "number")
    return (
      <NumberInput
        aria-label={humanizePath(path)}
        decimal
        value={value}
        set={set}
        className={`${control} w-full tabular-nums`}
      />
    );
  if (typeof value === "string") {
    const key = path.split(".").at(-1) ?? "";
    return fixedRuleKeys.has(key) ? (
      <div className="rounded-xl bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
        {labelFor(value)}
      </div>
    ) : (
      <input
        aria-label={humanizePath(path)}
        value={value}
        onChange={(event) => set(event.target.value)}
        className={`${control} w-full`}
      />
    );
  }
  if (value === null)
    return (
      <div className="rounded-xl bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
        No limit
      </div>
    );
  if (Array.isArray(value))
    return (
      <div className="space-y-3">
        {value.map((item, index) => (
          <div
            key={
              typeof item === "object" && item && "id" in item
                ? String((item as { id: unknown }).id)
                : index
            }
            className="rounded-xl border bg-card p-3"
          >
            <p className="mb-3 text-xs font-bold text-muted-foreground">
              {typeof item === "object" && item && "name" in item
                ? String((item as { name: unknown }).name)
                : typeof item === "object" && item && "id" in item
                  ? labelFor(String((item as { id: unknown }).id))
                  : `Level ${index + 1}`}
            </p>
            <ConfigFields
              value={item}
              path={`${path}.${index}`}
              set={(next) =>
                set(
                  value.map((entry, itemIndex) =>
                    itemIndex === index ? next : entry,
                  ),
                )
              }
            />
          </div>
        ))}
      </div>
    );
  if (value && typeof value === "object")
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {Object.entries(value).filter(([key]) => !removedRewardFields.has(key)).map(([key, item]) => (
          <div
            key={key}
            className={
              Array.isArray(item) || (typeof item === "object" && item !== null)
                ? "sm:col-span-2"
                : ""
            }
          >
            <RuleLabel label={key === "percent" ? "Repeat reward (%)" : key === "maxRewardedRepeats" ? "Maximum rewarded repeats" : labelFor(key)} field={key} />
            <ConfigFields
              value={item}
              path={`${path}.${key}`}
              set={(next) =>
                set({ ...(value as Record<string, unknown>), [key]: next })
              }
            />
          </div>
        ))}
      </div>
    );
  return null;
}
function GiftPreview({ value }: { value: Record<string, unknown> }) {
  const errors = Array.isArray(value.errors)
    ? (value.errors as Array<{ row: number; error: string }>)
    : [];
  return (
    <div
      className={`mt-4 rounded-xl p-4 ${value.valid ? "bg-emerald-500/10" : "bg-destructive/10"}`}
    >
      <b>
        {value.valid
          ? `Ready to send ${Number(value.totalNP ?? 0).toLocaleString()} NP`
          : "Correct these rows"}
      </b>
      {errors.map((item) => (
        <p
          key={`${item.row}-${item.error}`}
          className="text-xs text-destructive"
        >
          Row {item.row}: {item.error}
        </p>
      ))}
    </div>
  );
}
