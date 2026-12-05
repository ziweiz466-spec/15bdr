/**
 * D-026 MyGO!!!!! 五成员战斗台词气泡（单次能力暴涨 >= +12 或触发个人乘算时弹出）
 * 严格频控：每回合全队上限 2 条，单成员每回合至多 1 条，回合切换自动重置。
 */

export const MYGO_SPEECH_LINES: Readonly<Record<string, readonly string[]>> = {
  member_anon: ['C位当然是我的！', '这就是圣爱音的实力~', '大家都在看我呢！'],
  member_tomori: ['我想把此刻唱出来…', '大家一起，一辈子…', '这颗石头，很闪亮！'],
  member_soyo: ['一切都在计划之中。', '为什么要演奏春日影！', '稍微认真一点吧。'],
  member_taki: ['哈？节奏跟上啊！', '别拖后腿，加速了！', '曲子可是我写的！'],
  member_rana: ['抹茶芭菲！', '有趣的女人。', '再来一首！'],
};

export const BUBBLE_DELTA_THRESHOLD = 12;
export const BUBBLE_MAX_PER_TURN = 2;

export class SpeechBubbleLimiter {
  private lastTurn = -1;
  private teamCountThisTurn = 0;
  private readonly spokenMembersThisTurn = new Set<string>();
  private readonly lineCursor: Record<string, number> = {};

  reset(): void {
    this.lastTurn = -1;
    this.teamCountThisTurn = 0;
    this.spokenMembersThisTurn.clear();
  }

  /** 判断是否满足触发门槛与频控上限；通过时返回本次台词，否则返回 null */
  tryPickLine(
    turn: number,
    memberDefId: string,
    trigger: { delta: number; multed: boolean },
  ): string | null {
    if (trigger.delta < BUBBLE_DELTA_THRESHOLD && !trigger.multed) return null;
    if (turn !== this.lastTurn) {
      this.lastTurn = turn;
      this.teamCountThisTurn = 0;
      this.spokenMembersThisTurn.clear();
    }
    if (this.teamCountThisTurn >= BUBBLE_MAX_PER_TURN) return null;
    if (this.spokenMembersThisTurn.has(memberDefId)) return null;

    const lines = MYGO_SPEECH_LINES[memberDefId];
    if (!lines || lines.length === 0) return null;

    const idx = this.lineCursor[memberDefId] ?? 0;
    this.lineCursor[memberDefId] = (idx + 1) % lines.length;
    this.teamCountThisTurn += 1;
    this.spokenMembersThisTurn.add(memberDefId);
    return lines[idx]!;
  }
}

/** 在指定角色列（.member-col）上方弹出漫画风台词气泡，自动淡出销毁，绝不阻塞点击 */
export function spawnMemberSpeechBubble(memberCol: HTMLElement, text: string, accentColor?: string): void {
  memberCol.querySelector('.mygo-speech-bubble')?.remove();
  const bubble = document.createElement('div');
  bubble.className = 'mygo-speech-bubble';
  bubble.setAttribute('role', 'status');
  bubble.setAttribute('aria-live', 'polite');
  if (accentColor) bubble.style.setProperty('--bubble-accent', accentColor);
  bubble.textContent = text;
  memberCol.appendChild(bubble);

  window.setTimeout(() => {
    if (!bubble.isConnected) return;
    bubble.classList.add('is-leaving');
    window.setTimeout(() => bubble.remove(), 220);
  }, 1650);
}
