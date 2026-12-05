import { afterEach, describe, expect, it, vi } from 'vitest';
import { sound } from '../src/ui/audio';
import { liveSynth } from '../src/ui/live-audio';
import { calcScoreStepPitchHz } from '../src/ui/live-score-sfx';
import {
  ALL_LIVE_PRESET_IDS,
  AMBIENT_BACKING_GAIN,
  calcSlotTickFreqHz,
  calcSlotTickIntervalMs,
  deduplicateMemberTracks,
  LIVE_BGM_PRESETS,
  PERFORM_COUNTIN_GAIN,
  PERFORM_FADE_BACK_MS,
  PERFORM_PEAK_GAIN,
  resolveBattleBgmPreset,
  resolveLiveBpm,
  SIDECHAIN_DUCK_AMOUNT,
} from '../src/ui/live-presets';

interface MockAudioParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
}

function makeParam(initial = 1): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    setValueAtTime: vi.fn((v: number) => { param.value = v; }),
    linearRampToValueAtTime: vi.fn((v: number) => { param.value = v; }),
    exponentialRampToValueAtTime: vi.fn((v: number) => { param.value = v; }),
    setTargetAtTime: vi.fn((v: number) => { param.value = v; }),
    cancelScheduledValues: vi.fn(),
  };
  return param;
}

function installMockAudioWindow() {
  let compressorCount = 0;
  let oscillatorCount = 0;
  const gainNodes: Array<{ gain: MockAudioParam; connect: ReturnType<typeof vi.fn> }> = [];

  class MockAudioContext {
    sampleRate = 44100;
    currentTime = 1.0;
    state = 'running';
    destination = { kind: 'destination' };

    resume = vi.fn(async () => { this.state = 'running'; });
    createGain = vi.fn(() => {
      const node = { gain: makeParam(1), connect: vi.fn() };
      gainNodes.push(node);
      return node;
    });
    createDynamicsCompressor = vi.fn(() => {
      compressorCount += 1;
      return {
        threshold: makeParam(-10),
        knee: makeParam(8),
        ratio: makeParam(10),
        attack: makeParam(0.004),
        release: makeParam(0.14),
        connect: vi.fn(),
      };
    });
    createOscillator = vi.fn(() => {
      oscillatorCount += 1;
      return {
        type: 'sine',
        frequency: makeParam(440),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    });
    createBiquadFilter = vi.fn(() => ({
      type: 'lowpass',
      frequency: makeParam(1000),
      connect: vi.fn(),
    }));
    createBuffer = vi.fn((_ch: number, len: number, sr: number) => ({
      sampleRate: sr,
      getChannelData: () => new Float32Array(len),
    }));
    createBufferSource = vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }));
  }

  vi.stubGlobal('window', {
    AudioContext: MockAudioContext,
    setInterval: vi.fn(() => 101),
    clearInterval: vi.fn(),
    setTimeout: vi.fn(() => 202),
    clearTimeout: vi.fn(),
    addEventListener: vi.fn(),
  });

  return {
    getCompressorCount: () => compressorCount,
    getOscillatorCount: () => oscillatorCount,
    gainNodes,
  };
}

describe('P2-5b Live 视听 2.2 音频管线（常驻底衬 / Master 压限 / 老虎机咬合）', () => {
  afterEach(() => {
    liveSynth.stopBattleBacking(0);
    sound.muted = false;
    sound.resetForTest();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('5 套风格预设全部符合舒展型 BPM（108–148）且 2x 严格锁在 1.0x~1.06x', () => {
    expect(ALL_LIVE_PRESET_IDS).toEqual(['jrock', 'citypop', 'edm', 'wafu_rock', 'gothic_metal']);

    for (const id of ALL_LIVE_PRESET_IDS) {
      const preset = LIVE_BGM_PRESETS[id];
      expect(preset.baseBpm).toBeGreaterThanOrEqual(108);
      expect(preset.baseBpm).toBeLessThanOrEqual(148);

      const bpm1x = resolveLiveBpm(id, 1);
      const bpm2x = resolveLiveBpm(id, 2);
      const bpm5x = resolveLiveBpm(id, 5);
      expect(bpm1x).toBe(preset.baseBpm);
      expect(bpm2x / bpm1x).toBeGreaterThanOrEqual(1.0);
      expect(bpm2x / bpm1x).toBeLessThanOrEqual(1.06);
      expect(bpm5x / bpm1x).toBeLessThanOrEqual(1.07);
    }

    // 5 套预设在不同敌人/幕数/楼层均可触达
    expect(resolveBattleBgmPreset({ act: 1, floor: 1, enemyTier: 'normal' })).toBe('jrock');
    expect(resolveBattleBgmPreset({ act: 1, floor: 4, enemyTier: 'normal' })).toBe('citypop');
    expect(resolveBattleBgmPreset({ act: 1, floor: 7, enemyTier: 'normal' })).toBe('edm');
    expect(resolveBattleBgmPreset({ act: 1, floor: 5, enemyTier: 'elite' })).toBe('wafu_rock');
    expect(resolveBattleBgmPreset({ act: 1, floor: 10, enemyTier: 'boss' })).toBe('gothic_metal');
  });

  it('同轨去重分流器自动将重复乐器分流到空余轨或和声声部', () => {
    const res = deduplicateMemberTracks([
      { memberId: 'm1', preferredTrack: 'lead_guitar' },
      { memberId: 'm2', preferredTrack: 'lead_guitar' },
      { memberId: 'm3', preferredTrack: 'vocal' },
      { memberId: 'm4', preferredTrack: 'vocal' },
      { memberId: 'm5', preferredTrack: 'bass' },
    ]);
    const assignedSet = new Set(res.map((r) => r.assignedTrack));
    expect(assignedSet.size).toBe(5);
    expect(res[0]!.assignedTrack).toBe('lead_guitar');
    expect(res[1]!.assignedTrack).not.toBe('lead_guitar');

    // 超过 5 人强行复用时切入和声八度/五度声部
    const six = deduplicateMemberTracks([
      { memberId: 'a', preferredTrack: 'bass' },
      { memberId: 'b', preferredTrack: 'drums' },
      { memberId: 'c', preferredTrack: 'vocal' },
      { memberId: 'd', preferredTrack: 'rhythm_guitar' },
      { memberId: 'e', preferredTrack: 'lead_guitar' },
      { memberId: 'f', preferredTrack: 'vocal' },
    ]);
    expect(six[5]!.voiceVariant).toBe('harmony_oct');
  });

  it('老虎机滚字间隔严格随减速由密变疏（35ms → 120ms）且音高单调爬升', () => {
    expect(calcSlotTickIntervalMs(0)).toBe(35);
    expect(calcSlotTickIntervalMs(0.5)).toBeGreaterThan(35);
    expect(calcSlotTickIntervalMs(0.5)).toBeLessThan(120);
    expect(calcSlotTickIntervalMs(1)).toBe(120);

    let prevMs = 0;
    let prevHz = 0;
    for (let i = 0; i <= 10; i += 1) {
      const t = i / 10;
      const ms = calcSlotTickIntervalMs(t);
      const hz = calcSlotTickFreqHz(t);
      expect(ms).toBeGreaterThanOrEqual(prevMs);
      expect(hz).toBeGreaterThanOrEqual(prevHz);
      prevMs = ms;
      prevHz = hz;
    }
  });

  it('Master 压限总线 + 35% 常驻底衬 → 100% 逐人推亮 → 600ms 淡回 35% + 30% 侧链退让与单焦点滚字', () => {
    const spy = installMockAudioWindow();

    // 1. 进战启动 35% 常驻底衬，构建 Master Limiter 总线
    liveSynth.startBattleBacking('citypop', 1);
    const diag1 = sound.getBusDiagnostics();
    expect(diag1.hasMasterBus).toBe(true);
    expect(diag1.hasLimiter).toBe(true);
    expect(spy.getCompressorCount()).toBe(1);
    expect(liveSynth.getPlaybackState().mode).toBe('backing');
    expect(liveSynth.getPlaybackState().bgmLevel).toBe(AMBIENT_BACKING_GAIN);
    expect(liveSynth.getPlaybackState().presetId).toBe('citypop');

    // 2. 切入 Live 演出 → 推至起拍态 56%，再逐人激活 4+ 轨推亮至 100%
    liveSynth.enterLivePerform(2);
    expect(liveSynth.getPlaybackState().mode).toBe('perform');
    expect(liveSynth.getPlaybackState().bgmLevel).toBe(PERFORM_COUNTIN_GAIN);
    expect(liveSynth.getPlaybackState().bpm).toBe(resolveLiveBpm('citypop', 2));

    liveSynth.activateTrack('bass', 2);
    liveSynth.activateTrack('drums', 2);
    liveSynth.activateTrack('vocal', 3);
    liveSynth.activateTrack('lead_guitar', 3);
    expect(liveSynth.getPlaybackState().bgmLevel).toBe(PERFORM_PEAK_GAIN);
    expect(liveSynth.getPlaybackState().activeTrackCount).toBe(4);

    // 3. Sub-bass 重击触发瞬时 30% 侧链退让（bgmDuckGain → 0.70）
    const oscBefore = spy.getOscillatorCount();
    sound.playSubBassHit('heavy', 180);
    expect(spy.getOscillatorCount()).toBeGreaterThan(oscBefore);
    expect(sound.getBusDiagnostics().lastDuckGain).toBeCloseTo(1 - SIDECHAIN_DUCK_AMOUNT, 4);

    // 4. 单焦点老虎机滚字锁：pts 占据焦点时，其他数字滚字静默不抢声
    sound.setSlotFocus('pts', 1000);
    expect(sound.playSlotRollTick(0.2, 'base')).toBe(false);
    expect(sound.playSlotRollTick(0.2, 'pts')).toBe(true);
    sound.playSlotRollLand(true, 'pts');
    expect(sound.getBusDiagnostics().activeSlotFocus).toBeNull();

    // 5. 收尾 600ms 平滑淡回 35%（不掐断进入 stopped）
    liveSynth.fadeToBacking(PERFORM_FADE_BACK_MS);
    expect(liveSynth.getPlaybackState().mode).toBe('fading_back');
    expect(liveSynth.getPlaybackState().bgmLevel).toBe(AMBIENT_BACKING_GAIN);

    // 6. 离开战斗房间时彻底停止底衬
    liveSynth.stopBattleBacking(0);
    expect(liveSynth.getPlaybackState().mode).toBe('stopped');
  });

  it('P2-6b-2 四层结算音效分层（+分 / +倍 / ×倍 / 蓝红合算和弦）与音高爬升', () => {
    const spy = installMockAudioWindow();
    liveSynth.startBattleBacking('jrock', 1);

    // 1. 三层音区清晰分离（chips > add_mult > mul_mult）且随 stepIdx 单调爬升封顶
    for (const layer of ['chips', 'add_mult', 'mul_mult'] as const) {
      let prev = 0;
      for (let i = 0; i < 12; i += 1) {
        const hz = calcScoreStepPitchHz(layer, i);
        expect(hz).toBeGreaterThanOrEqual(prev);
        prev = hz;
      }
    }
    expect(calcScoreStepPitchHz('chips', 0)).toBeGreaterThan(calcScoreStepPitchHz('add_mult', 0));
    expect(calcScoreStepPitchHz('add_mult', 0)).toBeGreaterThan(calcScoreStepPitchHz('mul_mult', 0));

    // 2. +分（蓝域）与 +倍（红域加法）分别合成不同声部，不强行触发 Sub-bass 侧链压场
    const osc0 = spy.getOscillatorCount();
    liveSynth.playPerformBurstSfx('flat_bonus', 0);
    const oscAfterChips = spy.getOscillatorCount();
    expect(oscAfterChips - osc0).toBe(2);

    liveSynth.playPerformBurstSfx('add_mult', 2);
    const oscAfterAdd = spy.getOscillatorCount();
    expect(oscAfterAdd - oscAfterChips).toBe(2);

    // 3. ×倍（红域乘算）触发 Sub-bass 30% 侧链退让 + 多层强力 FM 和弦
    liveSynth.playPerformBurstSfx('mul_mult', 3, 2.0);
    const oscAfterMul = spy.getOscillatorCount();
    expect(oscAfterMul - oscAfterAdd).toBeGreaterThanOrEqual(5);
    expect(sound.getBusDiagnostics().lastDuckGain).toBeCloseTo(1 - SIDECHAIN_DUCK_AMOUNT, 4);

    // 4. 蓝×红合算碰撞和弦（高阶 tier >= 3）触发重低音 + 华丽多音和弦
    liveSynth.playCollideChord(4);
    const oscAfterCollide = spy.getOscillatorCount();
    expect(oscAfterCollide - oscAfterMul).toBeGreaterThanOrEqual(7);
    expect(sound.getBusDiagnostics().lastDuckGain).toBeCloseTo(1 - SIDECHAIN_DUCK_AMOUNT, 4);
  });
});
