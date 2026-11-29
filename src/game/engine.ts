/**
 * V4 游戏引擎骨架（纯逻辑，严禁引入任何 DOM / 浏览器 API）
 * Phase 0 阶段负责初始化可复现随机环境与回放日志。
 */
import { ReplayRecorder } from '../core/replay';
import { MultiStreamRng } from '../core/rng';

export interface EngineBootConfig {
  seed: string;
  devMode?: boolean;
}

export interface EngineState {
  version: 'v4';
  seed: string;
  devMode: boolean;
  act: 1 | 2 | 3;
  floor: number;
  gold: number;
  rehearsalPoints: number;
}

export class GameEngine {
  readonly rng: MultiStreamRng;
  readonly replay: ReplayRecorder;
  readonly state: EngineState;

  constructor(config: EngineBootConfig) {
    this.rng = new MultiStreamRng(config.seed);
    this.replay = new ReplayRecorder(config.seed);
    this.state = {
      version: 'v4',
      seed: config.seed,
      devMode: Boolean(config.devMode),
      act: 1,
      floor: 1,
      gold: 0,
      rehearsalPoints: 1,
    };
    this.replay.record('BOOT', { seed: config.seed, devMode: this.state.devMode });
  }
}
