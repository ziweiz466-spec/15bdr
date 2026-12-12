/**
 * V5.2 局外体力超时续打纯逻辑（D-037 #4）
 * 当普通/精英/Boss 战到达当前 maxTurns 仍未达标时，若仍有局外体力，自动消耗 1 点体力并追加 1 回合。
 * 严禁依赖 DOM / 浏览器 API。
 */
import type { ReplayRecorder } from '../core/replay';
import { shouldRetreatOnTimeout } from './battle-affixes';
import type { BattleState, PerformResult } from './battle-types';
import { onRelicStaminaOvertime } from './relic-hooks-extra';
import { tryTriggerMiracleTicket } from './relic-hooks-v6';

export interface OvertimeResolveHooks {
  onConsumeStamina?: () => boolean;
  onRestoreStamina?: (amount: number) => number;
  onConsumeRelic?: (relicId: string) => void;
  replay?: ReplayRecorder;
}

/**
 * 判定超时后的战斗分支：
 * - `retreat`：特殊脱战词缀（如 street_speedrun）不耗体力安全撤离
 * - `overtime`：成功消耗 1 点体力并追加 1 回合（maxTurns += 1）
 * - `defeat`：无可用体力，判定失败
 */
export function resolveTimeoutOutcome(
  state: BattleState,
  result: PerformResult,
  hooks?: OvertimeResolveHooks,
): 'retreat' | 'overtime' | 'defeat' {
  if (shouldRetreatOnTimeout(state.specialAffix)) {
    state.phase = 'retreat';
    return 'retreat';
  }

  let available = state.staminaRemaining ?? 0;
  let miracleNotice: string | undefined;
  if (available <= 0) {
    const miracle = tryTriggerMiracleTicket(state, hooks);
    if (!miracle.triggered) {
      state.phase = 'defeat';
      return 'defeat';
    }
    available = state.staminaRemaining ?? 0;
    miracleNotice = `🎫 ${miracle.relicName ?? '奇迹安可券'}触发！恢复 ${miracle.restored} 点体力，追加回合独立倍率 ×1.5`;
  }

  if (hooks?.onConsumeStamina && !hooks.onConsumeStamina()) {
    state.staminaRemaining = 0;
    state.phase = 'defeat';
    return 'defeat';
  }

  const nextStamina = Math.max(0, available - 1);
  state.staminaRemaining = nextStamina;
  state.maxTurns += 1;
  state.overtimeTurnsUsed = (state.overtimeTurnsUsed ?? 0) + 1;
  onRelicStaminaOvertime(state);

  const message =
    miracleNotice ??
    `⚡ 体力续命！消耗 1 点体力，追加第 ${state.maxTurns} 回合（剩余体力 ${nextStamina}）`;
  state.lastOvertimeEvent = {
    turn: state.turn,
    staminaLeft: nextStamina,
    newMaxTurns: state.maxTurns,
    message,
  };
  result.staminaConsumed = true;
  result.staminaRemaining = nextStamina;
  result.overtimeGranted = true;
  result.overtimeNotice = message;

  hooks?.replay?.record(
    'STAMINA_OVERTIME',
    { turn: state.turn, newMaxTurns: state.maxTurns, staminaRemaining: nextStamina },
    state.turn,
  );
  return 'overtime';
}
