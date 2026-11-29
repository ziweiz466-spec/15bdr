import { generateMap } from '../src/game/run/map';
import { content } from '../src/content';

const eventById = new Map(content.events.map((event) => [event.id, event]));
const first = new Map<string, number>();
const second = new Map<string, number>();
const tags = new Map<string, number>();
const tagPairs = new Map<string, number>();
const TOTAL = 1000;

for (let seed = 0; seed < TOTAL; seed++) {
  const nodes = generateMap(seed).flat().filter((node) => node.kind === 'event');
  if (nodes[0]?.eventId) first.set(nodes[0].eventId, (first.get(nodes[0].eventId) ?? 0) + 1);
  if (nodes[1]?.eventId) second.set(nodes[1].eventId, (second.get(nodes[1].eventId) ?? 0) + 1);
  for (const node of nodes) {
    const event = node.eventId ? eventById.get(node.eventId) : undefined;
    if (event) tags.set(event.tag, (tags.get(event.tag) ?? 0) + 1);
  }
  if (nodes.length === 2 && nodes[0]?.eventId && nodes[1]?.eventId) {
    const a = eventById.get(nodes[0].eventId)?.tag ?? '?';
    const b = eventById.get(nodes[1].eventId)?.tag ?? '?';
    const key = [a, b].sort().join(' / ');
    tagPairs.set(key, (tagPairs.get(key) ?? 0) + 1);
  }
}

const sorted = (map: Map<string, number>) =>
  [...map.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`);

console.log(`seeds: ${TOTAL}`);
console.log('\n[第一事件]');
console.log(sorted(first).join('\n'));
console.log('\n[第二事件]');
console.log(sorted(second).join('\n'));
console.log('\n[标签出现次数]');
console.log(sorted(tags).join('\n'));
console.log('\n[两条事件标签组合]');
console.log(sorted(tagPairs).join('\n'));
