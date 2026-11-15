/** V2 第一幕单局壳：选人结果 → 10 层路线 → 战斗/事件/商店/休整。 */
import { createRng } from '../../core/rng';
import { V2Combat } from './combat';
import { V2_STARTER_DECK } from './combat-cards';
import { V2_ACT1_ENEMIES } from './enemies';
import { V2_GENERIC_IDS } from './generic-cards';
import { routeNode, type V2Route, type V2RouteNode } from './route';

export type V2RunPhase = 'route' | 'combat' | 'event' | 'shop' | 'rest' | 'reward' | 'result';

export interface V2RunState {
  phase: V2RunPhase;
  layer: number;
  nodeId: string | null;
  result: 'won' | 'lost' | null;
}

export class V2Run {
  readonly route: V2Route;
  team: string[];
  phase: V2RunPhase = 'route';
  layer = 0;
  nodeId: string | null = null;
  combat: V2Combat | null = null;
  result: 'won' | 'lost' | null = null;
  deck: string[] = [...V2_STARTER_DECK];
  rewardOptions: string[] = [];
  points = 1;
  levels: Record<string, number> = {};

  constructor(route: V2Route, team: string[]) {
    this.route = route;
    this.team = team;
  }

  get currentNode(): V2RouteNode | undefined {
    return this.nodeId ? routeNode(this.route, this.nodeId) : undefined;
  }

  enter(nodeId: string): boolean {
    if (this.phase !== 'route') return false;
    const node = routeNode(this.route, nodeId);
    if (!node || node.layer !== this.layer) return false;
    this.nodeId = nodeId;
    if (node.kind === 'warmup' || node.kind === 'battle' || node.kind === 'elite' || node.kind === 'boss') {
      this.phase = 'combat';
      const enemy = node.enemyId ? V2_ACT1_ENEMIES.find((item) => item.id === node.enemyId) : undefined;
      this.combat = new V2Combat(`run:${this.route.seed}:${node.id}`, targetOf(node), this.deck, enemy, this.levels, this.team);
    } else if (node.kind === 'rest') {
      this.phase = 'rest';
    } else if (node.kind === 'shop') {
      this.phase = 'shop';
    } else {
      this.phase = 'event';
    }
    return true;
  }

  /** 解锁角色 LV1：消耗 1 排练点。 */
  unlockLevel(id: string): boolean {
    if (this.points < 1 || !this.team.includes(id) || (this.levels[id] ?? 0) >= 1) return false;
    this.points -= 1;
    this.levels[id] = 1;
    return true;
  }

  /** 战斗结束/事件离开后推进到下一层；普通战胜利先进入选牌。 */
  finishNode(): boolean {
    if (this.phase === 'result') return false;
    if (this.combat) {
      this.team = [...this.combat.members].sort((a, b) => a.pos - b.pos).map((member) => member.id);
    }
    if (this.phase === 'combat') {
      if (this.combat?.status === 'lost') {
        this.result = 'lost';
        this.phase = 'result';
        return true;
      }
      if (this.combat?.status !== 'won') return false;
      const kind = this.currentNode?.kind;
      if (kind === 'elite') this.points += 1;
      if (kind === 'boss') this.points += 2;
    }
    if (this.phase === 'rest') this.points += 2;
    if (this.phase === 'event') this.points += 1;
    const node = this.currentNode;
    if (node?.kind === 'boss') {
      this.result = 'won';
      this.phase = 'result';
      return true;
    }
    if (this.phase === 'combat') {
      this.phase = 'reward';
      const rng = createRng(`reward:${this.route.seed}:${node?.id ?? 'x'}`);
      this.rewardOptions = rng.shuffle(V2_GENERIC_IDS).slice(0, 3);
      return true;
    }
    this.advance();
    return true;
  }

  chooseReward(cardId: string | null): boolean {
    if (this.phase !== 'reward') return false;
    if (cardId && !this.rewardOptions.includes(cardId)) return false;
    if (cardId) this.deck.push(cardId);
    this.advance();
    return true;
  }

  private advance(): void {
    this.layer = Math.min(this.route.layers.length - 1, this.layer + 1);
    this.nodeId = null;
    this.combat = null;
    this.rewardOptions = [];
    this.phase = 'route';
  }

  state(): V2RunState {
    return { phase: this.phase, layer: this.layer, nodeId: this.nodeId, result: this.result };
  }
}

function targetOf(node: V2RouteNode): number {
  return node.enemyId ? enemyTarget(node.enemyId) : 320;
}

function enemyTarget(id: string): number {
  return V2_ACT1_ENEMIES.find((enemy) => enemy.id === id)?.target ?? 320;
}
