// How strong must defences be in a battle fought smaller, so that it ends like the whole one? (28 Dec 2026, battleSetup.js scaleGroups)
//   node tools/defence-share.mjs <balance download> "Bifurcator_H" 400 "Doom Cube" 8 4 3 [whole,old,p0.5,p1]
//   attackers' design and number, defences' design and number, shrink (4 = quarter size), battles of each, ways to fight it:
//   whole; old = 1 defence in 4 at full strength; pX = every defence at 1 / 4^X of its health and shots (the game uses p0.5)
import { readFileSync } from 'node:fs';
import { Battle } from '../src/sim/battle.js';
import { makeBattleScenario, battleOptions, readBattle } from '../src/world/battleSetup.js';
import { upgradeWorld, designOf } from '../src/world/world.js';
const w=JSON.parse(readFileSync(process.argv[2])).world; upgradeWorld(w);
const id=(n)=>/^d\d+$/.test(n)?n:Object.keys(w.designs).find(k=>w.designs[k].name===n), of=(i)=>designOf(w,i);
const [att,na,def,nd,q,seeds,modes]=[process.argv[3],+process.argv[4],process.argv[5],+process.argv[6],+process.argv[7],+process.argv[8],(process.argv[9]||'whole,old,p0.5,p1').split(',')];
for(const mode of modes){let A=0,D=0,dl=0,sec=0,win=0,t0=Date.now();const f=mode==='whole'?1:q;
 for(let k=0;k<seeds;k++){const g=[{side:0,owner:12,design:id(att),n:na/f},{side:1,owner:5,design:id(def),n:mode==='old'?nd/f:nd,fixed:true}];
  const sn=makeBattleScenario(g,of,50+k);if(mode[0]==='p')for(const s of sn.ships)if(s.fixed){s.part=q**-Number(mode.slice(1));s.share=1/q;}
  const b=new Battle({designs:sn.designs,ships:sn.ships,seed:sn.seed,maxTime:900,...battleOptions(sn)});b.run();const r=readBattle(b,sn);
  A+=r.groups[0].survived/g[0].n;D+=r.groups[1].survived/g[1].n;dl+=r.groups[1].dealt*f;sec+=r.seconds;win+=r.attackerWon;}
 console.log(`${na} ${att} v ${nd} ${def} | ${mode} 1/${f}: attackers win ${win}/${seeds}, attackers left ${(100*A/seeds).toFixed(0)}%, defences left ${(100*D/seeds).toFixed(0)}%, defences dealt ${(dl/seeds/1e6).toFixed(1)}M, ${(sec/seeds).toFixed(0)} s, cpu ${((Date.now()-t0)/1000).toFixed(0)}s`);}
