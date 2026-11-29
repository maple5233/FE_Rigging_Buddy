const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const sandbox={window:{}};vm.createContext(sandbox);
for(const file of ['model.js','data/professions.js','data/class-rules.js','core/actions.js'])vm.runInContext(fs.readFileSync(`${__dirname}/${file}`,'utf8'),sandbox);
const model=sandbox.window.RiggingModel,source=fs.readFileSync(`${__dirname}/core/seed.js`,'utf8');
const growthFunction=source.slice(source.indexOf('  function computeGrowth('),source.indexOf('  /* Every class and ride'));
const eventFunctions=source.slice(source.indexOf('  function eventOf('),source.indexOf('  // The level shown on a queue row:'));
const section=source.slice(source.indexOf('  function rankContext('),source.indexOf('  function queueRows('));
const context={growth:[65,65,30,95,65,50,60,30,55],guarantee:0},actual=['HP','力量','技巧','幸运','魅力'];
const who={id:'c041',person:'PID_ハルヴィン'},state={part3:true,route:'kai'};
const condition={level:61,part3:true,profession:'战车兵',ride:{id:'RID_黒馬',level:5}};
async function fixture(saved=new Map(),blocked=false){
  const engine=await import('./core/seed-engine.js');let writes=0;
  const game=JSON.parse(fs.readFileSync(`${__dirname}/data/seed-game.json`));
  const jobs=new Map(Object.entries(game.jobs).filter(([,job])=>job.kind==='class').map(([id,job])=>[job.name,id]));
  const ctx={model,engine,UNCAPPED:32767,ready:()=>true,game,jobs,personId:c=>c.person,window:sandbox.window,actions:sandbox.window.RiggingActions,localStorage:{
    getItem:k=>{if(blocked)throw Error('disabled');return saved.get(k)??null;},
    setItem:(k,v)=>{if(blocked)throw Error('full');writes++;saved.set(k,v);}
  }};
  vm.createContext(ctx);vm.runInContext(growthFunction+eventFunctions+section+'\nglobalThis.rank=growthRank;globalThis.context=rankContext;',ctx);
  return {rank:ctx.rank,context:ctx.context,game,saved,writes:()=>writes};
}
const key=(rule,c)=>`rigging-buddy:conditional-rank:v1:${c.guarantee}:${c.growth.join(',')}:${model.stats.map(stat=>rule.weights[stat]||0).join(',')}`;

test('conditional percentile is 1–100, ties use their midpoint, and cached samples load without rewriting',async()=>{
  const rule=model.scorePreset('physical');
  for(const [points,expected] of [[14,50],[0,100],[21,1]]){
    const cached=await fixture(new Map([[key(rule,context),JSON.stringify(Array(2000).fill(points))]]));
    assert.equal(cached.rank(rule,context,actual),expected);assert.equal(cached.writes(),0);
  }
});
test('fixed samples persist by effective growth, guarantee and expectation weights, ignoring grade thresholds',async()=>{
  const rule=model.scorePreset('physical'),f=await fixture(),rank=f.rank(rule,context,actual),k=key(rule,context);
  assert.equal(f.saved.size,1);assert.equal(f.writes(),1);const encoded=f.saved.get(k),samples=JSON.parse(encoded);
  assert.equal(samples.length,2000);assert.ok(samples.every((v,i)=>v>=0&&v<=21&&(!i||v>=samples[i-1])));
  assert.equal(f.rank({...rule,satisfied:1,excellent:2},context,actual),rank);assert.equal(f.writes(),1);
  f.rank({...rule,weights:{速度:1}},context,actual);assert.equal(f.saved.size,2);
  f.rank(rule,{...context,guarantee:2},actual);assert.equal(f.saved.size,3);
  const changed={...context,growth:context.growth.map((v,i)=>i===4?v+5:v)};
  f.rank(rule,changed,actual);assert.equal(f.saved.size,4);
  const reloaded=await fixture(f.saved);assert.equal(reloaded.rank(rule,context,actual),rank);assert.equal(reloaded.writes(),0);
  const regenerated=await fixture();assert.equal(regenerated.rank(rule,context,actual),rank);assert.equal(regenerated.saved.get(k),encoded);
  const unavailable=await fixture(new Map(),true);assert.equal(unavailable.rank(rule,context,actual),rank);
});
test('malformed cache is replaced, old personal baselines are ignored, and historical ranks do not require a seed',async()=>{
  const rule=model.scorePreset('physical'),f=await fixture(),rank=f.rank(rule,context,actual),k=key(rule,context);
  for(const invalid of ['{',JSON.stringify([0.5]),JSON.stringify(Array(2000).fill(9999)),JSON.stringify(Array.from({length:2000},(_,i)=>21-i/2000))]){
    const fixed=await fixture(new Map([[k,invalid]]));assert.equal(fixed.rank(rule,context,actual),rank);assert.equal(fixed.writes(),1);
  }
  const stale=await fixture(new Map([['rigging-buddy:personal-rank:v1:old',JSON.stringify(Array(2000).fill(0))]]));
  assert.equal(stale.rank(rule,context,actual),rank);assert.equal(stale.writes(),1);
  assert.equal(f.rank(null,context,actual),null);assert.equal(f.rank(rule,null,actual),null);assert.equal(f.rank(rule,context),null);
  assert.equal(f.context(state,who,{...condition,profession:null}),null);
  assert.equal(f.context(state,{id:'missing'},condition),null);
});
test('history and forecasts derive the same full conditions, including chariot multiplier, friendship, level and part',async()=>{
  const f=await fixture(),equipped=f.context(state,who,condition);
  assert.deepEqual(Array.from(equipped.growth),context.growth);assert.equal(equipped.guarantee,0);
  const bare=f.context(state,who,{...condition,ride:null});
  for(let i=0;i<9;i++)assert.equal(equipped.growth[i]-bare.growth[i],2*f.game.rides.RID_黒馬.growth[4][i]);
  assert.notDeepEqual(Array.from(f.context(state,who,{...condition,ride:{id:'RID_黒馬',level:1}}).growth),context.growth);
  assert.notDeepEqual(Array.from(f.context(state,who,{...condition,level:34}).growth),Array.from(f.context(state,who,{...condition,level:35}).growth));
  assert.equal(f.context(state,who,{...condition,part3:false}).guarantee,2);
  assert.notDeepEqual(Array.from(f.context(state,who,{...condition,profession:'贤士',ride:null}).growth),context.growth);
});
test('actual weighted points rank monotonically against identical conditions, including +2',async()=>{
  const f=await fixture(),rule=model.scorePreset('physical');
  const level62=f.rank(rule,context,actual),level63=f.rank(rule,context,['HP','力量','速度','技巧','防守','魅力']);
  assert.ok(level63>level62,`${level63} should exceed ${level62}`);
  let previous=0;
  for(const raised of [[],['HP'],['HP','力量'],actual,['HP','力量','速度','技巧','防守','魅力'],model.stats]){
    const rank=f.rank(rule,context,raised);assert.ok(rank>=previous);previous=rank;
  }
  assert.ok(f.rank(rule,context,['速度'],['速度'])>=f.rank(rule,context,['速度']));
  const {simulateLevel}=await import('./core/seed-engine.js');let state=0x529b17a3;const points=[];
  for(let n=0;n<2000;n++){state=(Math.imul(state,1664525)+1013904223)>>>0;const out=simulateLevel(state&0x7fffffff,{...context,room:Array(9).fill(32767)});points.push(Math.round(out.gains.reduce((sum,value,i)=>sum+value*(rule.weights[f.game.stats[i]]||0),0)*1000)/1000);}
  points.sort((a,b)=>a-b);assert.deepEqual(JSON.parse([...f.saved.values()][0]),points);
});
