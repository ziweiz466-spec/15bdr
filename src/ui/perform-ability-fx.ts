/**
 * 演奏前「角色能力发动结算」UI 演播（仅结算影响角色能力值的被动/后台/遗物/任务/敌方修正，并同步变色与跳字提示）
 */
import type { MemberAbilityStep } from '../game/battle-types';
import type { SpeedMode } from './battle-hud';
import { liveSynth } from './live-audio';
import { formatCompactNumber } from './num-format';
import {
  updateScoreBoardInPlace,
  updateSingleMemberScoreInPlace,
  updateSourcesInPlace,
  updateStageMembersInPlace,
} from './perform-dom';
import { syncStageBackdropMode } from './perform-juice-fx';
import type { LivePlaybackController } from './perform-playback';
import { spawnDomainBubble } from './perform-spotlight-fx';

function formatDeltaBubble(delta: number, factor?: number): string {
  if (factor && factor !== 1) return `×${Number(factor.toFixed(2))}`;
  return delta > 0 ? `+${formatCompactNumber(delta)}` : `${formatCompactNumber(delta)}`;
}

/** 阶段 1.5：在结算角色基本分 1→5 之前，依次结算影响角色能力值的演奏期效果并更新卡面颜色/气泡提示 */
export async function runPrePerformAbilityPhase(opts: {
  root: HTMLElement;
  abilitySteps: readonly MemberAbilityStep[] | undefined;
  speed: SpeedMode;
  ctrl: LivePlaybackController;
}): Promise<void> {
  const { root, abilitySteps, speed, ctrl } = opts;
  if (!abilitySteps || abilitySteps.length === 0) return;

  const enterMs = speed >= 5 ? 0 : speed === 2 ? 95 : 170;
  const holdMs = speed >= 5 ? 0 : speed === 2 ? 240 : 420;
  const bubbleMs = speed >= 5 ? 160 : speed === 2 ? 430 : 650;

  syncStageBackdropMode(root, 'perform');

  for (const abStep of abilitySteps) {
    updateScoreBoardInPlace(root, {
      step: {
        block: abStep.sourceKind === 'enemy' ? 'enemy' : 'members',
        sourceId: abStep.sourceId,
        sourceName: abStep.sourceName,
        note: abStep.note,
      },
      activeStepEnemy: abStep.sourceKind === 'enemy',
      showSkipHint: speed < 5,
    });

    if (abStep.sourceKind === 'member') {
      updateSourcesInPlace(root, {});
      updateStageMembersInPlace(root, {
        popMemberId: abStep.sourceId,
        popText: `⚡ ${abStep.label}`,
      });
    } else if (abStep.sourceKind === 'backstage') {
      updateStageMembersInPlace(root, {});
      updateSourcesInPlace(root, { backstageUid: abStep.sourceId, popText: `⚡ ${abStep.label}` });
    } else if (abStep.sourceKind === 'relic') {
      updateStageMembersInPlace(root, {});
      updateSourcesInPlace(root, { relicId: abStep.sourceId });
      if (!ctrl.skipped) {
        const relicEl = root.querySelector<HTMLElement>(
          `#battle-relic-bar [data-relic-id="${CSS.escape(abStep.sourceId)}"]`,
        );
        spawnDomainBubble(relicEl, abStep.label, 'chips_add', { durationMs: bubbleMs });
      }
    } else if (abStep.sourceKind === 'quest') {
      updateStageMembersInPlace(root, {});
      updateSourcesInPlace(root, {});
      if (!ctrl.skipped) {
        const questEl = root.querySelector<HTMLElement>(
          `#battle-relic-bar .quest-hud-pill[data-quest-id="${CSS.escape(abStep.sourceId)}"]`,
        );
        spawnDomainBubble(questEl, abStep.label, 'chips_mul', { durationMs: bubbleMs });
      }
    } else {
      updateStageMembersInPlace(root, {});
      updateSourcesInPlace(root, {});
      if (!ctrl.skipped) {
        const enemyEl = root.querySelector<HTMLElement>('#enemy-panel');
        spawnDomainBubble(enemyEl, abStep.label, 'enemy_lock', { durationMs: bubbleMs });
      }
    }

    if (enterMs > 0) await ctrl.wait(enterMs);

    let hasBuff = false;
    let hasNerf = false;
    let firstSlot = 2;
    for (const target of abStep.targets) {
      const isNerf = target.delta < 0;
      if (isNerf) hasNerf = true;
      else {
        if (!hasBuff) firstSlot = target.slotIndex;
        hasBuff = true;
      }
      const cardEl = updateSingleMemberScoreInPlace(
        root,
        target.memberDefId,
        target.afterScore,
        isNerf ? 'nerf' : 'buff',
      );
      if (!ctrl.skipped && cardEl) {
        const tone = isNerf
          ? 'enemy_lock'
          : target.factor && target.factor !== 1
            ? 'chips_mul'
            : 'chips_add';
        spawnDomainBubble(cardEl, formatDeltaBubble(target.delta, target.factor), tone, {
          durationMs: bubbleMs,
        });
      }
    }

    if (!ctrl.skipped) {
      if (hasNerf && !hasBuff) liveSynth.playEnemyGlitch();
      else if (hasBuff) liveSynth.playChipsHit(firstSlot);
    }

    if (holdMs > 0) await ctrl.wait(holdMs);
  }

  updateStageMembersInPlace(root, {});
  updateSourcesInPlace(root, {});
  updateScoreBoardInPlace(root, { activeStepEnemy: false, showSkipHint: speed < 5 });
}
