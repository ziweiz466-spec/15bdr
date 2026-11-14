export interface CombatIntroInfo {
  kind: 'normal' | 'elite' | 'boss';
  name: string;
  targetScore: number;
  turnLimit: number;
  effectLines: string[];
  members: string[];
}

export type IntroSpeed = 'normal' | 'fast' | 'turbo';

const KIND_LABEL: Record<CombatIntroInfo['kind'], string> = {
  normal: '演出',
  elite: '精英',
  boss: 'BOSS',
};

const DURATION: Record<IntroSpeed, number> = { normal: 1900, fast: 1100, turbo: 600 };

/**
 * 开局进场状态机：敌人告示 → 点击/空格跳过 → 进入战斗。
 * 只负责表现层，不修改战斗状态。
 */
export function runCombatIntro(info: CombatIntroInfo, speed: IntroSpeed): Promise<void> {
  return new Promise((resolve) => {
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

    const band = document.createElement('div');
    band.className = 'intro-band';
    band.innerHTML = info.members.map((name, index) => `<span style="transition-delay:${index * 45}ms">${name}</span>`).join('');
    overlay.querySelector('.intro-card')?.append(band);

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.clearTimeout(bandTimer);
      window.removeEventListener('keydown', onKey);
      overlay.remove();
      resolve();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.code === 'Enter' || event.code === 'Escape') {
        event.preventDefault();
        finish();
      }
    };
    const bandTimer = window.setTimeout(() => band.classList.add('show'), DURATION[speed] * 0.55);
    const timer = window.setTimeout(finish, DURATION[speed]);
    overlay.addEventListener('click', finish);
    window.addEventListener('keydown', onKey);
    document.body.append(overlay);
  });
}
