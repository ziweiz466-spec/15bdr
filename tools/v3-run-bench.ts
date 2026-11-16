/** V3 主线第一幕 200 种子贪心自动跑分。 */
﻿import { fillDraftWithBand } from '../src/game/draft/draft';
import { runAutoAct1 } from '../src/game/autoplay/autoplay';
const team = fillDraftWithBand('b5');
const N=200; const hist=new Array(11).fill(0); let wins=0; let firstLoss=0;
for(let seed=0; seed<N; seed++){
  const r=runAutoAct1({seed,bandId:'b5',characterIds:team,policy:'greedy',maxSteps:1200,autoTrain:true});
  hist[Math.min(10,r.layer)]++;
  if(r.won)wins++;
}
console.log(JSON.stringify({ N, wins, winRate: `${((wins / N) * 100).toFixed(1)}%`, layerHistogram: hist }));
