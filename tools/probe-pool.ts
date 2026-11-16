import { createRun } from '../src/game/run/run';
import { chooseNode } from '../src/game/run/run';
const r=createRun({seed:6,bandId:'b1',characterIds:['b1-a','b1-b','b1-c','b1-d','b1-e']});
console.log(r.rewardOptions);
console.log(r.deckCardIds.slice(0,3));
