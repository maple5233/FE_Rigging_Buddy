const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('./core/evaluation.mjs');
const event=(growth=Array(9).fill(0),guarantee=0)=>({growth,guarantee,room:Array(9).fill(32767)});
function fixture(overrides={}) {
  const input={mode:'natural',seed:123,start:44,end:47,join:1,weights:[0,0,0,5,0,0,0,0,0],satisfied:2,excellent:4,targets:[{stat:3,current:20,target:21}],beam:300,maxExams:10,perLevel:4,allowCivilian:false,examCandidates:[{profession:'斗士',tier:1}],...overrides};
  const events=Array.from({length:input.end-input.start},()=>event([0,0,0,100,0,0,0,0,0]));
  input.route=overrides.route||[{profession:'猎兵',from:input.start,early:input.start,unlocked:true,events}];
  input.civilian=overrides.civilian||{profession:'平民',events};return input;
}

test('45 boundary counts growth to 45 once; overall reranks identical seeds at B',async()=>{
  const {naturalEvaluation}=await load();const input=fixture();const result=naturalEvaluation(input);
  assert.equal(result.pre.count,1);assert.equal(result.post.count,2);assert.equal(result.overall.count,3);
  assert.equal(result.pre.score,5);assert.equal(result.post.score,10);assert.equal(result.overall.score,15);
  assert.equal(result.overall.expectedScore,15);assert.equal(result.overall.tier,'B');assert.equal(result.overall.percentile,50);
  assert.deepEqual(naturalEvaluation(input),result);assert.equal(input.seed,123);
  const late=naturalEvaluation(fixture({start:57,end:60}));assert.equal(late.pre.tier,null);assert.equal(late.overall.count,3);
});
test('natural ranking uses pass then excellence then weighted total',async()=>{
  const {naturalEvaluation,naturalTrace}=await load();
  const input=fixture();input.route[0].events=input.route[0].events.map(()=>event([0,50,0,50,50,0,0,0,0]));input.weights=[0,4,0,5,5,0,0,0,0];input.satisfied=7;input.excellent=12;
  const a=naturalEvaluation(input);assert.equal(a.overall.gains.reduce((s,n,i)=>s+n*input.weights[i],0),a.overall.score);
  assert.deepEqual(naturalTrace(input,input.seed).overall.gains,a.overall.gains);assert.ok(a.overall.percentile>=0&&a.overall.percentile<=100);
});
test('all final targets must be met; zero certificates, impossible within bounds, validation',async()=>{
  const {rigEvaluation,validateInput}=await load();
  const good=rigEvaluation(fixture({mode:'rig'}));assert.equal(good.found,true);assert.equal(good.cost,0);assert.equal(good.tier,'S');assert.equal(good.pre+good.post,good.cost);
  const bad=rigEvaluation(fixture({mode:'rig',targets:[{stat:3,current:20,target:21},{stat:1,current:0,target:1}]}));assert.equal(bad.found,false);
  assert.throws(()=>validateInput(fixture({start:0})));assert.throws(()=>validateInput(fixture({mode:'rig',targets:[]})));
});
test('failed exam advances exact RNG; a plan threshold allows failure',async()=>{
  const {rigEvaluation}=await load();const {simulateLevel,simulateExam}=await import('./core/seed-engine.js');
  const input=fixture({mode:'rig',start:44,end:45,maxExams:1,perLevel:1});input.route[0].events=[event([0,0,0,50,0,0,0,0,0])];
  for(input.seed=0;input.seed<10000;input.seed++)if(!simulateLevel(input.seed,input.route[0].events[0]).gains[3]&&simulateLevel(simulateExam(input.seed,100).next,input.route[0].events[0]).gains[3])break;
  const result=rigEvaluation(input);assert.equal(result.found,true);assert.equal(result.cost,1);assert.equal(result.path[0].exams.length,1);assert.equal(result.path[0].exams[0].maximum,simulateExam(input.seed,100).minimumProbability-1);assert.equal(result.pre,1);
});
test('early promotion includes acquisition exam; already unlocked promotion is free',async()=>{
  const {rigEvaluation}=await load();const input=fixture({mode:'rig',start:44,end:47,maxExams:1,perLevel:0});
  input.route[0].events=input.route[0].events.map(()=>event());input.route.push({profession:'先知',from:46,early:44,unlocked:false,events:input.civilian.events});
  input.targets[0].target=23;
  const result=rigEvaluation(input);assert.equal(result.found,true);assert.equal(result.cost,1);assert.equal(result.path[0].promotion.profession,'先知');assert.ok(result.path[0].promotion.minimum>=1);assert.equal(result.path[0].profession,'先知');
  input.route[1].unlocked=true;const free=rigEvaluation(input);assert.equal(free.cost,0);assert.equal(free.path[0].promotion.free,true);
});
test('civilian alternative is retained only for a real reroll',async()=>{
  const {rigEvaluation}=await load();const {simulateLevel}=await import('./core/seed-engine.js');
  const input=fixture({mode:'rig',start:44,end:45,maxExams:0,perLevel:0,allowCivilian:true});
  input.route[0].events=[event()];input.civilian.events=[event([30,0,0,30,30,0,0,0,0],2)];
  for(input.seed=0;input.seed<10000;input.seed++){const r=simulateLevel(input.seed,input.civilian.events[0]);if(r.rounds>1&&r.gains[3])break;}
  const result=rigEvaluation(input);assert.equal(result.found,true);assert.equal(result.path[0].civilian,true);assert.equal(result.cost,0);
  input.civilian.events=[event([100,0,0,100,100,0,0,0,0],2)];assert.equal(rigEvaluation(input).found,false);
});
test('returning to a previously acquired route class never consumes another certificate',async()=>{
  const {rigEvaluation}=await load();const input=fixture({mode:'rig',start:44,end:48,maxExams:0,perLevel:0});
  input.route.push({...input.route[0],profession:'先知',from:45,early:45,unlocked:true});
  input.route.push({...input.route[0],from:46,early:46,unlocked:false});
  const result=rigEvaluation(input);assert.equal(result.found,true);assert.equal(result.cost,0);assert.equal(result.path[2].promotion.free,true);assert.equal(result.path[2].profession,'猎兵');
});
