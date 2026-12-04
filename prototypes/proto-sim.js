/**
 * 视觉原型共享交互引擎（仅用于 prototypes/ 画面对比，不修改 src/ 游戏代码）
 */
window.createProtoApp = function createProtoApp(config) {
  const state = {
    denseHand: false,
    fullBackstage: false,
    turn: 2,
    maxTurns: 6,
    totalScore: 196,
    targetScore: 750,
    baseMult: 1.4,
    indepMult: 1.5,
    selectedUid: null,
    performing: false,
    members: [
      { id: 'member_taki', name: '椎名立希', enName: 'TAKI', cost: 3, lv: 1, color: '#6b7cff', role: 'DRUMS', passive: '每打3张牌抽1张', score: 15, locked: false, icon: 'drums' },
      { id: 'member_soyo', name: '长崎素世', enName: 'SOYO', cost: 3, lv: 2, color: '#f3c14b', role: 'BASS', passive: '离场牌×全队+0.3', score: 22, locked: false, icon: 'bass' },
      { id: 'member_anon', name: '千早爱音', enName: 'ANON', cost: 1, lv: 3, color: '#ff77a8', role: 'GUITAR', passive: '3号位合体2+4之和', score: 34, locked: false, icon: 'guitar' },
      { id: 'member_tomori', name: '高松灯', enName: 'TOMORI', cost: 4, lv: 2, color: '#70c4ff', role: 'VOCAL', passive: '保留牌→生成小石头', score: 26, locked: false, icon: 'mic' },
      { id: 'member_rana', name: '要乐奈', enName: 'RANA', cost: 4, lv: 1, color: '#4ee29b', role: 'LEAD', passive: '回合初随机锁位+芭菲', score: 18, locked: true, icon: 'pick' },
    ],
    backstageNormal: [
      { id: 'bs1', name: '粉红电吉他', color: 'prism', tag: '常驻', count: '1/1', desc: '每回合首张红牌额外抽1张' },
      { id: 'bs2', name: '气势', color: 'green', tag: '状态 ×2', count: null, desc: '每层使红牌加分额外 +2' },
      { id: 'bs3', name: '小石头', color: 'white', tag: '离场销毁', count: null, desc: '占1格后台的资源牌' },
      { id: 'bs4', name: '后台筹备', color: 'blue', tag: '存费', count: null, desc: '可被黄牌解放的燃料' },
    ],
    backstageFull: [
      { id: 'bs1', name: '粉红电吉他', color: 'prism', tag: '常驻', count: '1/1', desc: '每回合首张红牌额外抽1张' },
      { id: 'bs2', name: '紧张', color: 'purple', tag: '负面 ×2', count: null, desc: '演奏基础分 -6/层，结算后 -1' },
      { id: 'bs3', name: '红茶蓄力', color: 'yellow', tag: '常驻', count: '计数 3', desc: '每有牌离场计数+1' },
      { id: 'bs4', name: '小石头', color: 'white', tag: '离场销毁', count: null, desc: '占1格后台的资源牌' },
      { id: 'bs5', name: '气势', color: 'green', tag: '状态 ×1', count: null, desc: '每层使红牌加分额外 +2' },
      { id: 'bs6', name: '后台筹备', color: 'blue', tag: '存费', count: null, desc: '栈底燃料牌' },
    ],
    handBase: [
      { uid: 'c1', name: '全力弹奏', color: 'red', badge: '🎯 指定', deltaType: 'add', deltaVal: 5, text: '使 1 名角色本回合能力值 +5。', glow: false, retain: false, exhaust: false, enterBs: false, libCount: 0, discardCount: 0 },
      { uid: 'c2', name: '全力一击', color: 'red', badge: '弃1 · 🎯', deltaType: 'mul', deltaVal: 2, text: '弃置 1 张其他手牌，使 1 名角色本回合能力值 ×2。', glow: true, retain: false, exhaust: false, enterBs: false, libCount: 0, discardCount: 1 },
      { uid: 'c3', name: '后台筹备', color: 'blue', badge: '▲+后台', deltaType: null, deltaVal: 0, text: '抽 1 张牌，将本牌投入后台。', glow: false, retain: false, exhaust: false, enterBs: true, libCount: 0, discardCount: 0 },
      { uid: 'c4', name: '全开麦', color: 'yellow', badge: '▼-1后台 ▲+后台', deltaType: 'bmult', deltaVal: 0.6, text: '解放后台 1 张牌，投入后台。演奏时全队倍率 +0.6。', glow: true, retain: false, exhaust: false, enterBs: true, libCount: 1, discardCount: 0 },
      { uid: 'c5', name: '诗超绊', color: 'red', badge: '保留 · 清石头', deltaType: 'none', deltaVal: 0, text: '保留。消耗后台全部「小石头」，每张使灯能力值 ×1.5。', glow: true, retain: true, exhaust: false, enterBs: false, libCount: 0, discardCount: 0 },
    ],
    handExtra: [
      { uid: 'c6', name: '走后门', color: 'blue', badge: '▲+后台', deltaType: null, deltaVal: 0, text: '选择 1 张其他手牌投入后台。', glow: false, retain: false, exhaust: false, enterBs: true, libCount: 0, discardCount: 0 },
      { uid: 'c7', name: '灯光拉满', color: 'yellow', badge: '▼-2后台 ▲+后台', deltaType: 'imult', deltaVal: 1.5, text: '解放后台 2 张牌，投入后台。演奏时独立倍率 ×1.5。', glow: true, retain: false, exhaust: false, enterBs: true, libCount: 2, discardCount: 0 },
      { uid: 'c8', name: '抹茶芭菲', color: 'red', badge: '消耗 · 自动', deltaType: 'none', deltaVal: 0, text: '消耗。使要乐奈本回合能力值 ×1.5。', glow: true, retain: false, exhaust: true, enterBs: false, libCount: 0, discardCount: 0 },
      { uid: 'c9', name: '创可贴', color: 'blue', badge: '保留 · 贴膜', deltaType: null, deltaVal: 0, text: '保留。使 1 张其他手牌获得「保留」，抽 1 张牌。', glow: false, retain: true, exhaust: false, enterBs: false, libCount: 0, discardCount: 0 },
      { uid: 'c10', name: '惊世一跪', color: 'blue', badge: '保留 · 全解放', deltaType: null, deltaVal: 0, text: '保留。解放后台所有牌，每解放 1 张抽 1 张牌。', glow: true, retain: true, exhaust: false, enterBs: false, libCount: 6, discardCount: 0 },
    ],
  };

  function activeBackstage() {
    return state.fullBackstage ? state.backstageFull : state.backstageNormal;
  }

  function activeHand() {
    return state.denseHand ? [...state.handBase, ...state.handExtra] : [...state.handBase];
  }

  function isPlayable(card) {
    const bs = activeBackstage();
    if (card.libCount > 0 && bs.length < card.libCount) return { ok: false, reason: `后台不足 ${card.libCount} 张` };
    if (card.enterBs && card.libCount === 0 && bs.length >= 6) return { ok: false, reason: '后台 6/6 已满，需先解放' };
    if (card.discardCount > 0 && activeHand().length <= card.discardCount) return { ok: false, reason: '手牌不足弃置代价' };
    return { ok: true, reason: '' };
  }

  function getFormula() {
    const sumMembers = state.members.reduce((acc, m) => acc + m.score, 0);
    const bs = activeBackstage();
    const tension = bs.find((b) => b.name === '紧张');
    const penalty = tension ? 12 : 0;
    const baseScore = Math.max(0, sumMembers - penalty);
    const projected = Math.floor(baseScore * state.baseMult * state.indepMult);
    return { sumMembers, penalty, baseScore, baseMult: state.baseMult, indepMult: state.indepMult, projected };
  }

  function swapMember(idx, dir) {
    const target = idx + dir;
    if (target < 0 || target >= state.members.length) return;
    if (state.members[idx].locked || state.members[target].locked) {
      config.onToast?.('🔒 该角色本回合已锁位，无法换位！', true);
      return;
    }
    const tmp = state.members[idx];
    state.members[idx] = state.members[target];
    state.members[target] = tmp;
    config.render();
  }

  function highlightBackstageFor(card) {
    const slots = document.querySelectorAll('.bs-slot-card');
    slots.forEach((el) => el.classList.remove('is-lib-target', 'is-enter-hint', 'is-blocked-hint'));
    if (!card) return;
    const bs = activeBackstage();
    const lib = Math.min(card.libCount || 0, bs.length);
    for (let i = 0; i < lib; i++) {
      slots[i]?.classList.add('is-lib-target');
    }
    if (card.enterBs) {
      if (card.libCount === 0 && bs.length >= 6) {
        slots.forEach((el) => el.classList.add('is-blocked-hint'));
      } else {
        const emptySlot = document.querySelector('.bs-slot-empty');
        emptySlot?.classList.add('is-enter-hint');
      }
    }
  }

  function showAimLine(fromEl, toX, toY, valid = true) {
    let svg = document.getElementById('proto-aim-svg');
    if (!svg) return;
    const r = fromEl.getBoundingClientRect();
    const sx = r.left + r.width / 2;
    const sy = r.top + 18;
    const cx = (sx + toX) / 2;
    const cy = Math.min(sy, toY) - 90;
    svg.innerHTML = `
      <defs>
        <marker id="aim-arrow" markerWidth="10" markerHeight="10" refX="7" refY="3.5" orient="auto">
          <polygon points="0 0, 8 3.5, 0 7" fill="${valid ? '#ff3b5c' : '#94a3b8'}" />
        </marker>
      </defs>
      <path d="M ${sx} ${sy} Q ${cx} ${cy} ${toX} ${toY}" fill="none" stroke="${valid ? '#ff3b5c' : '#94a3b8'}" stroke-width="5" stroke-dasharray="10 7" stroke-linecap="round" marker-end="url(#aim-arrow)" />
    `;
  }

  function clearAimLine() {
    const svg = document.getElementById('proto-aim-svg');
    if (svg) svg.innerHTML = '';
  }

  function playCardOn(card, memberIdx) {
    const check = isPlayable(card);
    if (!check.ok) {
      config.onToast?.(`⛔ ${check.reason}`, true);
      return;
    }
    if (card.deltaType === 'add' && memberIdx !== undefined) {
      if (memberIdx === 2) {
        config.onToast?.('⛔ 「严苛的唱片星探」禁止红牌指定 3 号 C 位！', true);
        return;
      }
      state.members[memberIdx].score += card.deltaVal;
      config.onToast?.(`🎸 ${state.members[memberIdx].name} 能力值 +${card.deltaVal}！`);
    } else if (card.deltaType === 'mul' && memberIdx !== undefined) {
      if (memberIdx === 2) {
        config.onToast?.('⛔ 「严苛的唱片星探」禁止红牌指定 3 号 C 位！', true);
        return;
      }
      state.members[memberIdx].score = Math.floor(state.members[memberIdx].score * card.deltaVal);
      config.onToast?.(`⚡ ${state.members[memberIdx].name} 能力值 ×${card.deltaVal}（先加再乘）！`);
    } else if (card.deltaType === 'bmult') {
      state.baseMult = Number((state.baseMult + card.deltaVal).toFixed(2));
      config.onToast?.(`✨ 全队倍率 +${card.deltaVal}！`);
    } else if (card.deltaType === 'imult') {
      state.indepMult = Number((state.indepMult * card.deltaVal).toFixed(2));
      config.onToast?.(`🔥 独立乘区 ×${card.deltaVal}！`);
    } else {
      config.onToast?.(`▶ 演示打出【${card.name}】`);
    }
    config.render();
  }

  async function runPerformDemo() {
    if (state.performing) return;
    state.performing = true;
    const memberCards = [...document.querySelectorAll('.stage-member')];
    for (let i = 0; i < memberCards.length; i++) {
      memberCards.forEach((c) => c.classList.remove('is-spotlit'));
      memberCards[i].classList.add('is-spotlit');
      const pop = memberCards[i].querySelector('.member-pop');
      if (pop) {
        pop.textContent = `+${state.members[i].score}`;
        pop.classList.add('show');
      }
      await new Promise((r) => setTimeout(r, 260));
    }
    memberCards.forEach((c) => c.classList.remove('is-spotlit'));
    const f = getFormula();
    state.totalScore = Math.min(state.targetScore, state.totalScore + f.projected);
    const judge = document.getElementById('proto-judge');
    if (judge) {
      judge.textContent = f.projected >= 220 ? 'ALL PERFECT!!' : 'GREAT!!';
      judge.classList.add('show');
      setTimeout(() => judge.classList.remove('show'), 1400);
    }
    state.performing = false;
    config.render();
  }

  function memberIconSvg(type) {
    if (type === 'mic') return `<svg viewBox="0 0 24 24" class="m-svg"><path d="M12 2a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3zm7 9a1 1 0 1 0-2 0 5 5 0 0 1-10 0 1 1 0 1 0-2 0 7 7 0 0 0 6 6.92V20H8a1 1 0 1 0 0 2h8a1 1 0 1 0 0-2h-3v-2.08A7 7 0 0 0 19 11z" fill="currentColor"/></svg>`;
    if (type === 'guitar') return `<svg viewBox="0 0 24 24" class="m-svg"><path d="M19.7 3.3a1 1 0 0 0-1.4 0l-3.6 3.6a3.5 3.5 0 0 0-4.4 4.4L8.5 13a4.5 4.5 0 1 0 2.5 2.5l1.7-1.8a3.5 3.5 0 0 0 4.4-4.4l3.6-3.6a1 1 0 0 0 0-1.4l-1-1z" fill="currentColor"/></svg>`;
    if (type === 'drums') return `<svg viewBox="0 0 24 24" class="m-svg"><ellipse cx="12" cy="8" rx="8" ry="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 8v7c0 1.9 3.6 3.5 8 3.5s8-1.6 8-3.5V8M7 3l4 4m6-4-4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
    if (type === 'bass') return `<svg viewBox="0 0 24 24" class="m-svg"><path d="M6 19a3.5 3.5 0 0 1 0-5l5-5 4 4-5 5a3.5 3.5 0 0 1-4 1zM14 9l5-5m-2 0h2v2" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
    return `<svg viewBox="0 0 24 24" class="m-svg"><path d="M12 3c4.5 0 7 3.2 7 6.8 0 4.8-5.1 9.8-7 11.2-1.9-1.4-7-6.4-7-11.2C5 6.2 7.5 3 12 3z" fill="currentColor"/></svg>`;
  }

  return {
    state,
    activeBackstage,
    activeHand,
    isPlayable,
    getFormula,
    swapMember,
    highlightBackstageFor,
    showAimLine,
    clearAimLine,
    playCardOn,
    runPerformDemo,
    memberIconSvg,
  };
}
