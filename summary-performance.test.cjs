const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function fixture() {
  const roster=['a','b'].map(id=>({id,initialLevel:1,records:[],seed:{}}));
  const calculated=[],synced=[];
  const journals=new Map(roster.map(item=>[item.id,{id:item.id,querySelectorAll:selector=>selector.includes('.happy')?[]:[{}]}]));
  const top={id:'top'};
  const desired={querySelector(selector){return selector==='.summary-top'?top:{id:'next'};}};
  const context={
    state:{roster},visibleRoster:()=>roster,storyRoster:()=>roster,
    app:{querySelector(selector){return selector==='.summary-top'?top:selector.includes('data-sort-id=')?journals.get(selector.match(/"(.*?)"/)[1]):null;}},
    document:{createElement:()=>({content:desired}),documentElement:{classList:{contains:()=>false}}},
    M:{live:item=>item.records,displayLevels:()=>[],seedChain:()=>[],currentLevel:()=>1,nextSeq:()=>1,ruleAt:()=>null,scoreResult:()=>null},
    window:{RiggingActions:{currentProfession:()=>null},RiggingSeed:{queueRows:()=>[{index:0,status:'normal',stats:[],plus2:[],displayLevel:2,examMinimum:50}],eligible:()=>true,hasCorrection:()=>false,hasRecommendedChoice(state,item){calculated.push(item.id);return false;}}},
    UI_MEDIA:{mobileShell:{matches:true}},desktopRecords:{matches:false},
    editingCharacters:new Set(),expandedJournals:new Set(),shownProcessedJournals:new Set(),forecastLengths:new Map(),
    char:id=>({id,name:id}),compactRecords:()=>true,levelLabel:()=>'',escapeValue:x=>x,
    syncElement:(current,next)=>synced.push(current.id),syncChildren:()=>synced.push('all'),
    setMetrics:values=>{context.metrics=values;},refreshRowSelection:()=>{},refreshRecordRails:()=>{},
  };
  for(const name of ['part3Switch','routeSwitch','recommendFilter','dlcSwitch','selectionToolbar','pencilIcon','portrait','seedStatusMarkup','dragGrip','expectationLink','currentProfessionStrip','mobileCardHead','mobileCardSide','scoreBadge','recordStats','queueExamMarkup','rewindMarkup','processedOverlayMarkup','recordStatusActionLabel'])context[name]=()=>'';
  context.processedCardHeld=()=>false;context.hasHeldProcessedCard=()=>false;
  vm.createContext(context);
  const source=fs.readFileSync(__dirname+'/ui/summary.js','utf8');
  vm.runInContext(source.slice(source.indexOf('function renderSummary('),source.indexOf('/* The step 3 counters.')),context);
  return {context,calculated,synced};
}
test('updating one person does not recalculate or reconcile other people; board metrics remain global',()=>{
  const {context:c,calculated,synced}=fixture();
  c.renderSummary('a');
  assert.deepEqual(calculated,['a']);
  assert.deepEqual(synced,['top','a']);
  assert.deepEqual(Array.from(c.metrics),[2,2,0]);
});
test('global changes still update everyone, and a missing target falls back to a full render',()=>{
  for(const id of [undefined,'missing']){
    const {context:c,calculated,synced}=fixture();c.renderSummary(id);
    assert.deepEqual(calculated,['a','b']);assert.deepEqual(synced,['all']);
  }
});

function markerFixture() {
  let calls=0,rule={type:'score',weights:{力量:1}},result=true;
  const c={id:'c004'},item={unlockedClasses:[]},state={part3:true,route:'kai'};
  const row={seed:1,level:10,index:0,part3:true,profession:'战车兵',ride:null,stats:['力量'],plus2:[],happy:true,status:'normal'};
  const context={Map,JSON,ready:()=>true,personId:()=> 'person',model:{ruleAt:()=>rule,nextSeq:()=>1,scoreResult:(rule,stats)=>({value:stats.length})},
    recommendCap:s=>s.recommendTier??5,recommendUnlockedOnly:s=>s.recommendScope==='unlocked',
    classTier:()=>0,actions:{classUnlocked:()=>true},rowChoices:()=>{calls++;return result?[{profession:'平民',stats:['力量','速度'],plus2:[]}]:[];}};
  vm.createContext(context);
  const source=fs.readFileSync(__dirname+'/core/seed.js','utf8');
  vm.runInContext(source.slice(source.indexOf('  const recommendationMarks ='),source.indexOf('  /* 考试推荐:')),context);
  return {state,item,c,row,run:()=>context.hasRecommendedChoice(state,item,c,row),calls:()=>calls,setRule:value=>{rule=value;},setResult:value=>{result=value;}};
}
test('processed and corrected cards do no recommendation work; unchanged cards reuse true and false results',()=>{
  const f=markerFixture();
  for(const status of ['upgraded','skipped']){f.row.status=status;assert.equal(f.run(),false);}
  f.row.status='normal';f.row.corrected=true;assert.equal(f.run(),false);assert.equal(f.calls(),0);
  delete f.row.corrected;assert.equal(f.run(),true);assert.equal(f.run(),true);assert.equal(f.calls(),1);
  f.row.seed++;f.setResult(false);assert.equal(f.run(),false);assert.equal(f.run(),false);assert.equal(f.calls(),2);
  f.row.status='upgraded';assert.equal(f.run(),false);f.row.status='normal';assert.equal(f.run(),false);assert.equal(f.calls(),2);
});
test('recommendation cache follows all effective growth, grading and filter changes',()=>{
  const f=markerFixture();f.run();
  const changes=[()=>f.row.seed++,()=>f.row.level++,()=>f.row.part3=false,()=>f.row.profession='平民',
    ()=>f.row.ride={id:'horse',level:1},()=>f.row.ride.level++,()=>f.row.stats.push('速度'),
    ()=>f.row.plus2.push('力量'),()=>f.row.happy=false,()=>f.setRule({type:'score',weights:{速度:2}}),
    ()=>f.state.dlc=true,()=>f.state.route='other',()=>f.state.recommendTier=3,
    ()=>f.state.recommendScope='unlocked',()=>f.item.unlockedClasses.push('平民'),()=>f.c.id='c017'];
  changes.forEach((change,index)=>{change();f.run();f.run();assert.equal(f.calls(),index+2);});
});
test('a board with more than 600 forecast cards retains its small recommendation markers',()=>{
  const f=markerFixture();
  for(let n=0;n<1400;n++){f.row.seed=n;f.run();}
  for(let n=0;n<1400;n++){f.row.seed=n;f.run();}
  assert.equal(f.calls(),1400);
});

test('fast recommendation marker agrees with the full choices for real game conditions',async()=>{
  const sandbox={window:{}};vm.createContext(sandbox);
  for(const file of ['model.js','data/professions.js','data/class-rules.js','core/actions.js'])vm.runInContext(fs.readFileSync(__dirname+'/'+file,'utf8'),sandbox);
  const game=JSON.parse(fs.readFileSync(__dirname+'/data/seed-game.json'));
  const model=sandbox.window.RiggingModel;
  const context={window:sandbox.window,model,actions:sandbox.window.RiggingActions,game,engine:await import('./core/seed-engine.js'),
    UNCAPPED:32767,ready:()=>true,personId:()=> 'PID_ハルヴィン',
    jobs:new Map(Object.entries(game.jobs).filter(([,job])=>job.kind==='class').map(([id,job])=>[job.name,id])),
    statsOf:gains=>({stats:model.stats.filter(s=>gains[game.stats.indexOf(s)]>0),plus2:model.stats.filter(s=>gains[game.stats.indexOf(s)]>1)})};
  vm.createContext(context);
  const source=fs.readFileSync(__dirname+'/core/seed.js','utf8');
  vm.runInContext(source.slice(source.indexOf('  function computeGrowth('),source.indexOf('  /* 考试推荐:')),context);
  const c={id:'c041'},row={seed:12345,level:61,index:0,part3:true,profession:'战车兵',ride:{id:'RID_黒馬',level:5},stats:['力量','速度'],plus2:[],happy:false,status:'normal'};
  for(const rule of [null,model.scorePreset('physical'),{type:'stat',stat:'魔力'}]){
    const item={records:[],expectations:[{from:1,rule}],unlockedClasses:['战车兵']};
    for(const state of [{part3:true,route:'kai'},{part3:true,route:'kai',recommendScope:'unlocked'},{part3:true,route:'other',dlc:true,recommendTier:{part3:2}}]){
      for(const status of ['normal','skipped','upgraded']){
        row.status=status;
        assert.equal(context.hasRecommendedChoice(state,item,c,row),context.recommendedChoices(state,item,c,row).length>0);
      }
    }
  }
});
test('journal reconciliation retains runtime board position and selection',()=>{
  const attributes=new Map([['class','journal row-selected'],['style','grid-row: 6 / span 4'],['data-board-row','1']]);
  const node={isEqualNode:()=>false,matches:selector=>selector==='.journal',classList:{contains:name=>name==='row-selected',add:name=>{attributes.set('class',attributes.get('class')+' '+name);}},
    get attributes(){return [...attributes].map(([name,value])=>({name,value}));},removeAttribute:name=>attributes.delete(name),getAttribute:name=>attributes.get(name),setAttribute:(name,value)=>attributes.set(name,value)};
  const next={attributes:[{name:'class',value:'journal processed-visible'}],hasAttribute:name=>name==='class'};
  const context={syncChildren:()=>{}};vm.createContext(context);
  const source=fs.readFileSync(__dirname+'/ui/summary.js','utf8');vm.runInContext(source.slice(source.indexOf('function syncElement(')),context);
  context.syncElement(node,next);
  assert.equal(attributes.get('style'),'grid-row: 6 / span 4');assert.equal(attributes.get('data-board-row'),'1');
  assert.equal(attributes.get('class'),'journal processed-visible row-selected');
});
