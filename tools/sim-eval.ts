/**
 * D-044 双模式蒙特卡洛数值评估模型 + 静态换算基线控制台看板
 * 用法：
 *   npm run sim:eval -- --mode=static
 *   npm run sim:eval -- --mode=a --runs=1000
 *   npm run sim:eval -- --mode=seeded --runs=500
 *   npm run sim:eval -- --mode=a --card=yellow_big_amp --runs=1000
 *   npm run sim:eval -- --mode=a --member=member_anon --star=1 --runs=1000
 *   npm run sim:eval -- --mode=b --runs=2000
 */
import { evaluateCardIsolation, evaluateMemberIsolation, runModeASweep } from '../src/game/monte-carlo-mode-a';
import { runSeededModeASweep, SEEDED_MODE_A_PRESETS, evaluateSeededCardIsolation } from '../src/game/monte-carlo-seeded-a';
import type { SimPlayerProfile } from '../src/game/act1-sim-policy';
import { runModeBEcosystemMonitor } from '../src/game/monte-carlo-mode-b';
import type { ModeBPuritySliceStats } from '../src/game/monte-carlo-mode-b-purity';
import { evaluateAllCommonCardsStatic } from '../src/game/value-baseline';

function getArg(prefix: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function printStaticReport(): void {
  const act1 = evaluateAllCommonCardsStatic(1);
  console.log('\n==================== [静态价值换算基线 (54张通用池 · Act 1)] ====================');
  console.log('Top 10 高净值卡:');
  for (const row of act1.slice(0, 10)) {
    console.log(
      `  ${row.name.padEnd(10)} (${row.rarity.padEnd(8)}/${row.color.padEnd(6)}) 净值:${String(row.netValue).padStart(6)} | 收益:${String(row.rawGain).padStart(5)} | 代价:${String(row.costDelta).padStart(5)}`,
    );
  }
  console.log('Bot 10 低净值卡:');
  for (const row of [...act1].reverse().slice(0, 10)) {
    console.log(
      `  ${row.name.padEnd(10)} (${row.rarity.padEnd(8)}/${row.color.padEnd(6)}) 净值:${String(row.netValue).padStart(6)} | 收益:${String(row.rawGain).padStart(5)} | 代价:${String(row.costDelta).padStart(5)}`,
    );
  }
}

function printModeAReport(runs: number, cardId?: string, memberId?: string, star = 1): void {
  if (cardId) {
    const r = evaluateCardIsolation(cardId, { runs });
    console.log('\n==================== [模式 A · 单卡隔离回归] ====================');
    console.log(
      `${r.name} (${r.id}) | N=${r.runs} | 基线:${pct(r.baselineWinRate)} -> 实验:${pct(r.treatmentWinRate)} (ΔWin:${pct(r.deltaWinRate)}) | ΔTurnsSaved:${r.deltaTurnsSaved.toFixed(2)} | DeadHand:${pct(r.deadHandRate)} | Overkill:${pct(r.overkillRatio)} | Fitness:${r.fitness.toFixed(2)} | 状态:${r.status} [${r.alerts.join(',') || 'OK'}]`,
    );
    return;
  }
  if (memberId) {
    const r = evaluateMemberIsolation(memberId, { runs, star: (star === 2 || star === 3 ? star : 1) });
    console.log('\n==================== [模式 A · 单角色隔离回归] ====================');
    console.log(
      `${r.name} ${r.copiesOrStar}★ (${r.id}) | N=${r.runs} | 基线:${pct(r.baselineWinRate)} -> 实验:${pct(r.treatmentWinRate)} (ΔWin:${pct(r.deltaWinRate)}) | ΔTurnsSaved:${r.deltaTurnsSaved.toFixed(2)} | DeadHand:${pct(r.deadHandRate)} | Fitness:${r.fitness.toFixed(2)} | 状态:${r.status}`,
    );
    return;
  }

  const sweep = runModeASweep({ runs, includeMembers: true });
  console.log(`\n==================== [模式 A · 54 通用卡 & 25 核心隔离回归 (N=${sweep.runsPerSubject})] ====================`);
  console.log(`对照组基准胜率: ${pct(sweep.baselineWinRate)} | 超模告警: ${sweep.overpoweredCards.length} 张 | 废卡告警: ${sweep.underpoweredCards.length} 张`);
  console.log('--- 通用卡 Fitness Top 8 ---');
  for (const r of sweep.cards.slice(0, 8)) {
    console.log(
      `  ${r.name.padEnd(10)} Fit:${String(r.fitness).padStart(6)} | ΔWin:${pct(r.deltaWinRate).padStart(6)} | ΔTurn:${r.deltaTurnsSaved.toFixed(2).padStart(5)} | Dead:${pct(r.deadHandRate).padStart(5)} | Static:${String(r.staticNetValueAct1 ?? 0).padStart(5)} | ${r.status}`,
    );
  }
  console.log('--- 通用卡 Fitness Bot 8 ---');
  for (const r of [...sweep.cards].reverse().slice(0, 8)) {
    console.log(
      `  ${r.name.padEnd(10)} Fit:${String(r.fitness).padStart(6)} | ΔWin:${pct(r.deltaWinRate).padStart(6)} | ΔTurn:${r.deltaTurnsSaved.toFixed(2).padStart(5)} | Dead:${pct(r.deadHandRate).padStart(5)} | Static:${String(r.staticNetValueAct1 ?? 0).padStart(5)} | ${r.status}`,
    );
  }
  if (sweep.overpoweredCards.length > 0) {
    console.log(`⚠️ 超模告警卡: ${sweep.overpoweredCards.map((c) => `${c.name}(Fit ${c.fitness}/Δ${pct(c.deltaWinRate)})`).join(' | ')}`);
  }
  if (sweep.underpoweredCards.length > 0) {
    console.log(`⚠️ 废卡告警卡: ${sweep.underpoweredCards.map((c) => `${c.name}(Δ${pct(c.deltaWinRate)}/Dead ${pct(c.deadHandRate)})`).join(' | ')}`);
  }
  console.log('--- 25 核心角色 1★ Fitness Top 5 / Bot 5 ---');
  for (const m of [...sweep.members.slice(0, 5), ...[...sweep.members].reverse().slice(0, 5)]) {
    console.log(
      `  ${m.name.padEnd(8)} (${m.rarity.padEnd(3)}/${m.colorOrBand.padEnd(9)}) Fit:${String(m.fitness).padStart(6)} | ΔWin:${pct(m.deltaWinRate).padStart(6)} | Dead:${pct(m.deadHandRate).padStart(5)} | ${m.status}`,
    );
  }
}

function printPuritySliceTable(title: string, slices: readonly ModeBPuritySliceStats[]): void {
  console.log(title);
  for (const s of slices) {
    console.log(
      `  ${s.label} | 局数:${String(s.runs).padStart(4)} (进A2:${s.reachedAct2Runs}/进A3:${s.reachedAct3Runs}) | Act2通关(入A2口径):${pct(s.act2ClearRateEntered).padStart(6)} [全样本:${pct(s.act2ClearRateAll)}] | Act3通关(入A2口径):${pct(s.act3ClearRateEnteredAct2).padStart(6)} [全样本:${pct(s.act3ClearRateAll)}]`,
    );
    console.log(
      `    Act2得分 全战P50/P85/P90:${s.act2BattleScores.p50}/${s.act2BattleScores.p85}/${s.act2BattleScores.p90}(N=${s.act2BattleScores.count}) 峰值:${s.act2PeakBattleScores.p50}/${s.act2PeakBattleScores.p85}/${s.act2PeakBattleScores.p90} | Act3得分 全战:${s.act3BattleScores.p50}/${s.act3BattleScores.p85}/${s.act3BattleScores.p90}(N=${s.act3BattleScores.count}) 峰值:${s.act3PeakBattleScores.p50}/${s.act3PeakBattleScores.p85}/${s.act3PeakBattleScores.p90} 等效6T:${s.act3Extrapolated6TScores.p50}/${s.act3Extrapolated6TScores.p85}/${s.act3Extrapolated6TScores.p90}`,
    );
    console.log(
      `    辅助均值: 终局牌库 ${s.avgDeckSize.toFixed(1)} 张 | 持有遗物 ${s.avgRelics.toFixed(2)} 件 (独立乘区 ${s.avgIndepMultRelics.toFixed(2)} 件) | 删卡花费 ${s.avgRemoveGoldSpent.toFixed(1)} 金 vs 买遗物花费 ${s.avgRelicGoldSpent.toFixed(1)} 金`,
    );
  }
}

function printModeBReport(runs: number, profile: SimPlayerProfile): void {
  const b = runModeBEcosystemMonitor({ runs, maxAct: 3, profile });
  console.log(`\n==================== [模式 B · 整局生态监控看板 (N=${b.totalRuns} · profile=${b.profile} · Act 1–3)] ====================`);
  console.log(
    `通关漏斗: Act1=${pct(b.act1ClearRate)} | Act2=${pct(b.act2ClearRate)} | Act3=${pct(b.act3ClearRate)} | 均抵达: Act${b.avgActReached.toFixed(2)} (F${b.avgTotalFloorReached.toFixed(1)}) | 均耗体:${b.avgStaminaUsedAll.toFixed(2)}`,
  );
  console.log(
    `通关卡组/经济均值: 卡组 ${b.avgDeckSizeOnWin.toFixed(1)} 张 | 累计金币 ${b.avgGoldEarnedOnWin} | 遗物 ${b.avgRelicsOnWin.toFixed(1)} 件`,
  );
  console.log(
    `全样本辅助均值: 终局牌库 ${b.avgDeckSizeAll.toFixed(1)} 张 | 持有遗物 ${b.avgRelicsAll.toFixed(2)} 件 (独立乘区 ${b.avgIndepMultRelicsAll.toFixed(2)} 件) | 删卡花费 ${b.avgRemoveGoldAll.toFixed(1)} 金 vs 买遗物花费 ${b.avgRelicGoldAll.toFixed(1)} 金`,
  );
  console.log(
    `Act2/3 败北 6 回合总分中位数: Act2=${b.act2DefeatTurn6.medianTurn6Score} (N=${b.act2DefeatTurn6.defeatCount}, Boss=${b.act2DefeatTurn6.bossMedianTurn6Score}/N=${b.act2DefeatTurn6.bossDefeatCount}) | Act3=${b.act3DefeatTurn6.medianTurn6Score} (N=${b.act3DefeatTurn6.defeatCount}, Boss=${b.act3DefeatTurn6.bossMedianTurn6Score}/N=${b.act3DefeatTurn6.bossDefeatCount})`,
  );

  printPuritySliceTable('--- 构筑纯度分层切片（按终局卡组划分） ---', b.puritySlicesFinal);
  printPuritySliceTable('--- 构筑纯度分层切片（按进 Act 2 时卡组划分） ---', b.puritySlicesAct2Entry);

  console.log('--- 初始 4 类卡第 2 / 第 3 幕留存率 ---');
  for (const cat of b.starterCategoryRetention) {
    console.log(
      `  ${cat.label.padEnd(26)} Act2留存(${b.act2ReachedRuns}局): ${pct(cat.act2RetentionRate).padStart(6)} | Act3留存(${b.act3ReachedRuns}局): ${pct(cat.act3RetentionRate).padStart(6)}`,
    );
  }

  console.log('--- 紫牌致死率与紫牌流胜率（目标 15%~30%） ---');
  const p = b.purpleStats;
  console.log(
    `  败北含紫牌占比: ${pct(p.purplePresentOnDefeatRate)} (${p.purplePresentOnDefeatCount}/${p.totalDefeats}) | 紫牌致死占比: ${pct(p.purpleCausedDefeatRate)} (全样本 ${pct(p.purpleLethalityOverallRate)}) | 紫牌流胜率: ${pct(p.purpleArchetypeWinRate)} (${p.purpleArchetypeWins}/${p.purpleArchetypeRuns}) [${p.purpleWinBandStatus}]`,
  );

  console.log('--- 25 核心角色 3★ 通关率（健康 45%~65%，<30% 缺弹药告警；附成型切片3★胜率） ---');
  for (const m of b.memberThreeStarStats) {
    console.log(
      `  ${m.name.padEnd(8)} (${m.bandId.padEnd(9)}/${m.rarity.padEnd(3)}) 持有:${String(m.runsOwned).padStart(4)}(${pct(m.ownedWinRate).padStart(5)}) | 3★:${String(m.runsThreeStar).padStart(3)} 胜:${String(m.winsThreeStar).padStart(3)} (${pct(m.threeStarWinRate).padStart(6)}) | 成型3★:${String(m.pureWinsThreeStar).padStart(2)}/${String(m.pureRunsThreeStar).padStart(2)}(${pct(m.pureThreeStarWinRate).padStart(5)}) [${m.healthStatus}]`,
    );
  }
  if (b.lowAmmoMembers.length > 0) {
    console.log(`⚠️ 缺流派弹药告警(<30%): ${b.lowAmmoMembers.map((m) => `${m.name}(${pct(m.threeStarWinRate)})`).join(' | ')}`);
  }
}

function printSeededModeAReport(runs: number, cardId?: string): void {
  if (cardId) {
    const preset = SEEDED_MODE_A_PRESETS.find((p) => p.cardId === cardId);
    if (!preset) {
      console.log(`⚠️ 未找到 ${cardId} 的 Seeded Mode A 预设`);
      return;
    }
    const r = evaluateSeededCardIsolation(preset, { runs });
    console.log('\n==================== [Seeded Mode A · 单卡种子卡组回归] ====================');
    console.log(
      `${r.name} [${r.archetype}/${r.role === 'amp_loop' ? '增幅回路' : '桥接'}] (目标:${r.targetScore}) | N=${r.runs} | 基线:${pct(r.baselineWinRate)} -> 实验:${pct(r.treatmentWinRate)} (ΔWin:${pct(r.deltaWinRate)}) | ΔTurnsSaved:${r.deltaTurnsSaved.toFixed(2)} | DeadHand:${pct(r.deadHandRate)} | Fitness:${r.fitness.toFixed(2)} | 状态:${r.status} [${r.alerts.join(',') || 'OK'}]`,
    );
    return;
  }
  const report = runSeededModeASweep({ runs });
  console.log(`\n==================== [Seeded Mode A · V6.1 12+2 协同卡种子卡组回归 (N=${report.runsPerSubject})] ====================`);
  console.log(`超模告警: ${report.overpoweredCards.length} 张 | 废卡告警: ${report.underpoweredCards.length} 张`);
  for (const r of report.results) {
    const roleLabel = r.role === 'amp_loop' ? '增幅' : '桥接';
    console.log(
      `  ${r.name.padEnd(10)} [${r.archetype.padEnd(5)}/${roleLabel}|T${r.targetScore}] 基线:${pct(r.baselineWinRate).padStart(5)} -> 实验:${pct(r.treatmentWinRate).padStart(5)} (ΔWin:${pct(r.deltaWinRate).padStart(6)}) | Fit:${String(r.fitness).padStart(6)} | Dead:${pct(r.deadHandRate).padStart(5)} | ${r.status} ${r.alerts.length ? `[${r.alerts.join(',')}]` : ''}`,
    );
  }
}

const mode = getArg('--mode=') ?? 'all';
const runsArg = Number(getArg('--runs=') ?? '');
const profileArg = (getArg('--profile=') ?? 'balanced') as SimPlayerProfile;
const cardId = getArg('--card=');
const memberId = getArg('--member=');
const starArg = Number(getArg('--star=') ?? '1');
const startMs = Date.now();

if (mode === 'static' || mode === 'all') printStaticReport();
if (mode === 'a' || mode === 'all') printModeAReport(Number.isFinite(runsArg) && runsArg >= 10 ? runsArg : 1000, cardId, memberId, starArg);
if (mode === 'seeded' || mode === 'all') printSeededModeAReport(Number.isFinite(runsArg) && runsArg >= 10 ? runsArg : 500, cardId);
if (mode === 'b' || mode === 'all') printModeBReport(Number.isFinite(runsArg) && runsArg >= 10 ? runsArg : 2000, profileArg);

console.log(`\n⏱️ 评估完成，总耗时：${((Date.now() - startMs) / 1000).toFixed(2)} 秒`);
