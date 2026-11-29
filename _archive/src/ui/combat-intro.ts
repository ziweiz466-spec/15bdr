export interface CombatIntroInfo {
  kind: 'normal' | 'elite' | 'boss';
  name: string;
  targetScore: number;
  turnLimit: number;
  effectLines: string[];
}

export type IntroSpeed = 'normal' | 'fast' | 'turbo';

export interface IntroHooks {
  /** 五张乐手卡按站位依次入场。 */
  onBandEnter?: () => void;
  /** 乐手入场结束后发牌。 */
  onDealCards?: () => void;
}

const KIND_LABEL: Record<CombatIntroInfo['kind'], string> = {
  normal: '演出',
  elite: '精英',
  boss: 'BOSS',
};

const HOLD: Record<IntroSpeed, number> = { normal: 900, fast: 450, turbo: 240 };
const BAND_GAP: Record<IntroSpeed, number> = { normal: 520, fast: 300, turbo: 0 };
const FADE = 180;

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

/**
 * 开局进场状态机：敌人告示 → 乐手卡依次入场 → 发牌。
 * 只负责表现层，不修改战斗状态。点击/空格/回车可跳过。
 */
export async function runCombatIntro(
  info: CombatIntroInfo,
  speed: IntroSpeed,
  hooks: IntroHooks = {},
): Promise<void> {
  const overlay = document.createElement('div');
  overlay.className = 'battle-intro';
  overlay.innerHTML = `
    <div class="intro-card">
      <p class="intro-kind">${KIND_LABEL[info.kind]}</p>
      <h2>${info.name}</h2>
      <div class="intro-stats">
        <div><span>目标分</span><strong>${info.targetScore}</strong></div>
        <div><span>回合上限</span><strong>${info.turnLimit}</strong></div>
      </div>
      ${info.effectLines.length ? `<ul class="intro-effects">${info.effectLines.map((line) => `<li>${line}</li>`).join('')}</ul>` : ''}
      <p class="intro-hint">点击继续 · 空格跳过</p>
    </div>`;

  let skipped = false;
  let release: (() => void) | null = null;

  const onSkip = (event: Event) => {
    event.preventDefault();
    skipped = true;
    release?.();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.code === 'Space' || event.code === 'Enter' || event.code === 'Escape') onSkip(event);
  };

  const skipPromise = new Promise<void>((resolve) => {
    release = resolve;
  });
  const autoPromise = wait(HOLD[speed]);
  overlay.addEventListener('click', onSkip);
  window.addEventListener('keydown', onKey);
  document.body.append(overlay);

  await Promise.race([autoPromise, skipPromise]);
  overlay.classList.add('fade-out');
  await wait(skipped ? 0 : FADE);
  overlay.remove();
  window.removeEventListener('keydown', onKey);

  if (speed === 'turbo') {
    hooks.onBandEnter?.();
    hooks.onDealCards?.();
    return;
  }

  hooks.onBandEnter?.();
  await wait(BAND_GAP[speed]);
  hooks.onDealCards?.();
}
