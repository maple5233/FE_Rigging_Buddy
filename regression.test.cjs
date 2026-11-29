const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const sandbox = { window: {}, crypto };
vm.createContext(sandbox);
for (const file of ['characters.js', 'data/professions.js', 'data/class-rules.js', 'model.js', 'core/actions.js']) {
  vm.runInContext(fs.readFileSync(`${__dirname}/${file}`, 'utf8'), sandbox, { filename: file });
}
const { RiggingModel: M, RiggingActions: A, CHARACTERS } = sandbox.window;
const plain = value => JSON.parse(JSON.stringify(value));
const characterIds = CHARACTERS.map(c => c.id);
const fresh = () => ({ version: 2, part3: true, route: 'kai', roster: [{ id: 'c004', deleted: false, initialLevel: 53, initialProfession: '烈骏神将', expectations: [], records: [] }] });

test('weighted score boundaries, zero weights, fractional weights and +2', () => {
  const rule = { type: 'score', weights: { 力量: 3, 速度: 3, 技巧: 2 }, satisfiedPercent: 40, excellentPercent: 75 };
  assert.equal(M.scoreResult(rule, ['力量']).value, 3);
  assert.equal(M.scoreResult(rule, ['力量']).label, '欠佳');
  assert.equal(M.scoreResult(rule, ['力量', '技巧']).label, '合格');
  assert.equal(M.scoreResult(rule, ['力量', '速度']).label, '优秀');
  assert.equal(M.scoreResult(rule, ['HP', '魔力', '防守', '魔防', '幸运', '魅力']).label, '欠佳');
  assert.equal(M.evaluate(rule, ['力量'], ['力量']), true);
  assert.equal(M.scoreResult(rule, ['力量', '力量']).value, 3);
  const custom = { type: 'score', weights: { 力量: 1.5, 速度: 0.9, 技巧: 0.6 }, satisfiedPercent: 50, excellentPercent: 80 };
  assert.equal(M.scoreResult(custom, ['力量']).label, '合格');
  assert.equal(M.scoreResult(custom, ['力量', '速度']).label, '优秀');
  rule.weights.力量 = 0.5;
  assert.equal(M.scoreResult(rule, ['力量'], ['力量']).value, 1);
  assert.equal(M.scoreResult(rule, ['速度'], ['力量']).value, 3);
});

test('invalid score imports fail and legacy rules retain their behavior', () => {
  const score = plain(M.scorePreset());
  for (const invalid of [{ ...score, satisfiedPercent: 0 }, { ...score, excellentPercent: score.satisfiedPercent }, { ...score, excellentPercent: 101 }, { ...score, satisfiedPercent: NaN }, { ...score, weights: { 力量: -1 } }, { ...score, weights: { 力量: Infinity } }, { ...score, weights: { 力量: 0 } }, { ...score, weights: { 未知: 1 } }]) {
    assert.throws(() => M.validRule(invalid));
  }
  assert.equal(M.validRule({ type: 'score', weights: score.weights, satisfied: 10, excellent: 16 }), true);
  assert.throws(() => M.validRule({ type: 'all', children: [score] }));
  assert.equal(M.evaluate(null, ['力量', '速度', '技巧']), false);
  assert.equal(M.evaluate(null, ['力量', '速度', '技巧', 'HP']), true);
  const legacy = { type: 'all', children: [{ type: 'stat', stat: '防守' }, { type: 'stat', stat: '魔防' }] };
  assert.equal(M.evaluate(legacy, ['防守']), false);
  assert.equal(M.evaluate(legacy, ['防守', '魔防']), true);
});

test('future rules preserve history, historical regrading preserves manual choices', () => {
  const state = fresh(), item = state.roster[0];
  for (const stats of [['HP', '魔力', '防守', '幸运'], ['力量', '技巧']]) {
    const draft = A.newRecordDraft(state, item.id);
    draft.stats = stats; A.applyDraftRating(state, draft); A.saveRecord(state, draft);
  }
  item.records[1].ratingSource = 'manual'; item.records[1].happy = false;
  const rule = {type:'score',weights:{力量:3,速度:3,技巧:2},satisfiedPercent:40,excellentPercent:75};
  A.setExpectations([item], rule, false, false);
  assert.equal(M.ruleAt(item, 1), null);
  assert.equal(M.ruleAt(item, 3).type, 'score');
  A.setExpectations([item], rule, true, false);
  assert.equal(item.records[0].happy, false);
  assert.equal(item.records[1].happy, false);
  A.setExpectations([item], rule, true, true);
  assert.equal(item.records[1].happy, true);
  const roundtrip = M.migrate(JSON.parse(JSON.stringify(state)), characterIds);
  assert.deepEqual(plain(roundtrip.roster), plain(state.roster));
});

test('each attempt preserves its class and mount through civilian/main/secondary/main changes', () => {
  const state = fresh(), item = state.roster[0], horse = { id: 'RID_黒馬', level: 5 };
  state.rideMemory = { c004: { horse } };
  const classes = ['烈骏神将', '平民', '刀剑将领', '烈骏神将'];
  for (const profession of classes) {
    const draft = A.newRecordDraft(state, item.id);
    draft.profession = profession;
    draft.ride = A.rememberedRide(state, item.id, A.rideKind(state, profession, item.id));
    draft.stats = ['力量', '速度']; A.applyDraftRating(state, draft); assert.equal(A.saveRecord(state, draft).saved, true);
  }
  assert.deepEqual(plain(item.records.map(r => r.profession)), classes);
  assert.deepEqual(plain(item.records.map(r => r.ride)), [horse, null, null, horse]);
  const imported = M.migrate(JSON.parse(JSON.stringify(state)), characterIds);
  assert.deepEqual(plain(imported.roster[0].records), plain(item.records));
});


test('user presets use the requested weights and default 40% / 75% thresholds', () => {
  const expected = { physical: [21,8.4,15.75], magic: [21,8.4,15.75], mixed: [25,10,18.75], dual: [22,8.8,16.5], dualMagic: [22,8.8,16.5], shield: [20,8,15] };
  for (const [name, values] of Object.entries(expected)) {
    const rule = M.scorePreset(name);
    M.validRule(rule);
    assert.equal(rule.satisfiedPercent, 40);
    assert.equal(rule.excellentPercent, 75);
    const ref = M.scoreReference(rule.weights, rule.satisfiedPercent, rule.excellentPercent);
    assert.deepEqual([ref.maximum,ref.satisfied,ref.excellent], values);
    assert.equal(rule.weights.魅力,0);
  }
  assert.equal(M.scorePreset('physical').weights.魔力,0);
  assert.equal(M.scorePreset('magic').weights.力量,0);
  assert.equal(M.scorePreset('mixed').weights.力量,4);
  assert.equal(M.scorePreset('mixed').weights.魔力,4);
  assert.equal(M.scorePreset('dual').weights.魔力,1);
  assert.equal(M.scorePreset('dualMagic').weights.力量,1);
});


test('legacy score thresholds migrate to default 40% / 75% while preserving custom percentage cutoffs', () => {
  const state = fresh(), item = state.roster[0];
  const rule = { type: 'score', weights: plain(M.scorePreset('physical')).weights, satisfied: 10, excellent: 16 };
  item.expectations = [{from:1,rule}];
  for (const manual of [false,true]) {
    const draft = A.newRecordDraft(state,item.id);
    draft.stats = ['力量','速度']; A.applyDraftRating(state,draft);
    A.saveRecord(state,draft);
    item.records.at(-1).happy = false;
    if (manual) item.records.at(-1).ratingSource = 'manual';
  }
  const before = JSON.stringify(state);
  const migrated = M.migrate(state,characterIds);
  assert.equal(JSON.stringify(state),before);
  assert.equal('satisfied' in migrated.roster[0].expectations[0].rule,false);
  assert.equal('excellent' in migrated.roster[0].expectations[0].rule,false);
  assert.equal(migrated.roster[0].expectations[0].rule.satisfiedPercent,40);
  assert.equal(migrated.roster[0].expectations[0].rule.excellentPercent,75);
  assert.equal(migrated.roster[0].records.length,2);
  assert.equal(migrated.roster[0].records[0].happy,true);
  assert.equal(migrated.roster[0].records[1].happy,false);
  migrated.roster[0].expectations[0].rule.satisfiedPercent = 50;
  migrated.roster[0].expectations[0].rule.excellentPercent = 80;
  const kept = M.migrate(migrated,characterIds).roster[0].expectations[0].rule;
  assert.equal(kept.satisfiedPercent,50);assert.equal(kept.excellentPercent,80);
});

test('satisfied upgrades are the first click; poor upgrades skip first; all states stay reachable', () => {
  for (const [happy, ratingPending, expected] of [
    [true, false, ['upgraded', 'skipped', 'normal']],
    [false, false, ['skipped', 'upgraded', 'normal']],
    [null, false, ['skipped', 'upgraded', 'normal']],
    [true, true, ['skipped', 'upgraded', 'normal']]
  ]) {
    const record = { status:'normal', happy, ratingPending };
    for (const next of expected) {
      assert.equal(A.nextRecordStatus(record), next);
      A.cycleRecordStatus(record);
      assert.equal(record.status, next);
    }
  }
  const item = fresh().roster[0];
  const record = {id:'status-check',seq:1,status:'skipped',happy:true,part3:false,stats:[],profession:'先知',skipUnlockedProfession:'先知'};
  item.records = [record]; item.unlockedClasses = ['先知'];
  A.cycleRecordStatus(record, item);
  assert.equal(record.status, 'normal');
  assert.equal(record.skipUnlockedProfession, undefined);
  assert.equal(A.classUnlocked(item,'先知'), false);
});

test('class sorting follows weapon families, groups identical jobs, and is stable without changing records', () => {
  const classes = ['贤士','战车兵','刀剑将领','破拳神将','弓骑士','贤士','圣天翼兵','刀剑将领','平民'];
  const items = classes.map((profession,index)=>({id:`sort-${index}`,initialProfession:profession,records:[],expectations:[]}));
  const before = JSON.stringify(items);
  const sorted = A.sortByClass({part3:true},items);
  assert.deepEqual(plain(sorted.map(item=>item.id)),['sort-2','sort-7','sort-3','sort-4','sort-1','sort-6','sort-0','sort-5','sort-8']);
  assert.equal(JSON.stringify(items), before);
  assert.equal(new Set(sorted).size,items.length);
  const groups = sandbox.window.PROFESSIONS.sortGroups;
  const names = groups.flatMap(group=>group.names);
  assert.equal(new Set(names).size,names.length);
  assert.deepEqual([...names].sort(), [...sandbox.window.PROFESSIONS.names].sort());
  const promoted = {...items[0],pendingProfession:'刃辉神将'};
  assert.equal(A.sortByClass({part3:true},[items[1],promoted])[0],promoted);
});

test('score references compute default 40% / 75% and custom percentage cutoffs from weights', () => {
  const weights = {HP:1,力量:1,魔力:3,速度:0,技巧:4,防守:10,魔防:7,幸运:3,魅力:0};
  assert.deepEqual(plain(M.scoreReference(weights)), {maximum:29,satisfied:11.6,excellent:21.75,satisfiedPercent:40,excellentPercent:75});
  assert.deepEqual(plain(M.scoreReference({力量:0.5,速度:2},50,80)), {maximum:2.5,satisfied:1.25,excellent:2,satisfiedPercent:50,excellentPercent:80});
  assert.deepEqual(plain(M.scoreReference({力量:3},50,80)), {maximum:3,satisfied:1.5,excellent:2.4,satisfiedPercent:50,excellentPercent:80});
  assert.equal(M.scoreReference({HP:NaN}), null);
  assert.equal(M.scoreReference({HP:0}), null);
});

test('restart only one character at the chosen level while keeping qualification, ride and current expectation', () => {
  const data = fresh(), item=data.roster[0], rule=plain(M.scorePreset('physical'));
  rule.weights.速度=6;
  item.records=[{id:'old',seq:3,profession:'烈骏神将',stats:['速度'],status:'normal',part3:true}];
  item.expectations=[{from:1,rule:plain(M.scorePreset('magic'))},{from:3,rule}];
  item.unlockedClasses=['烈骏神将','贤士'];item.pendingProfession='贤士';
  item.seed={value:264758906,rows:{0:{status:'skipped',skipUnlockedProfession:'贤士'}}};item.examRange={from:54,to:60};
  data.roster.push({id:'c031',initialLevel:57,initialProfession:'岚枪神将',expectations:[],records:[]});
  const other=JSON.stringify(data.roster[1]), before=JSON.stringify(data);
  assert.throws(()=>A.restartCharacter(data,item,{level:0,profession:'烈骏神将'}));assert.equal(JSON.stringify(data),before);
  A.restartCharacter(data,item,{level:58,profession:'烈骏神将',ride:{id:'RID_黒馬',level:5}});
  assert.equal(item.initialLevel,58);assert.equal(item.initialProfession,'烈骏神将');assert.equal(M.nextLevel(item),59);
  assert.deepEqual(plain(item.records),[]);assert.equal(item.seed,undefined);assert.equal(item.pendingProfession,undefined);assert.equal(item.examRange,undefined);
  assert.deepEqual(plain(item.expectations),[{from:1,rule}]);assert.equal(A.classUnlocked(item,'贤士'),true);
  assert.deepEqual(plain(data.rideMemory.c004.horse),{id:'RID_黒馬',level:5});assert.equal(JSON.stringify(data.roster[1]),other);
  assert.equal(M.migrate(plain(data),characterIds).roster[0].initialLevel,58);
});

test('current level counts only explicitly upgraded records and forecasts, without inferring normal gaps', () => {
  const item = {initialLevel:57,records:[{status:'upgraded',deleted:false},{status:'skipped',deleted:false},{status:'normal',deleted:false},{status:'upgraded',deleted:true}]};
  assert.equal(M.currentLevel(item),58);
  item.seed={value:123,rows:{0:{},1:{status:'skipped'},4:{status:'upgraded'},7:{status:'upgraded'}}};
  assert.equal(M.currentLevel(item),60);
  delete item.seed.rows[4].status;assert.equal(M.currentLevel(item),59);
  item.records[0].status='normal';assert.equal(M.currentLevel(item),58);
  item.seed.rows[7].status='skipped';assert.equal(M.currentLevel(item),57);
  assert.equal(M.currentLevel({...item,initialLevel:null}),null);
});

test('editing the current profession changes new drafts and future boundaries, preserving recorded and confirmed attempts', () => {
  const data=fresh(), item=data.roster[0];item.initialProfession='战车兵';
  item.records=[{id:'class-past',seq:1,status:'upgraded',profession:'战车兵',ride:{id:'RID_黒馬',level:5},stats:['HP','技巧'],happy:false,ratingSource:'auto',part3:true,deleted:false}];
  item.seed={value:264758906,rows:{0:{status:'upgraded'},1:{profession:'贤士',ride:null},2:{status:'skipped'},8:{profession:'先知',ride:null,stats:['魔力'],happy:false}}};
  const forecast=[{index:0,status:'upgraded',profession:'战车兵',ride:{id:'RID_黒馬',level:5},part3:true},{index:1,status:'normal',profession:'贤士',ride:null,part3:true},{index:2,status:'skipped',profession:'贤士',ride:null,part3:true},{index:3,status:'normal',profession:'贤士',ride:null,part3:true}];
  const records=JSON.stringify(item.records),original=JSON.stringify(data),level=M.currentLevel(item);
  assert.equal(A.setCurrentProfession(data,item,'圣天翼兵',null,forecast),false);assert.equal(JSON.stringify(data),original);
  assert.equal(A.setCurrentProfession(data,item,'弓骑士',{id:'RID_黒馬',level:5},forecast),true);
  assert.equal(A.currentProfession(data,item),'弓骑士');assert.equal(A.newRecordDraft(data,item.id).profession,'弓骑士');assert.equal(M.currentLevel(item),level);assert.equal(JSON.stringify(item.records),records);assert.equal(item.seed.value,264758906);
  assert.equal(item.seed.rows[0].profession,'战车兵');assert.deepEqual(plain(item.seed.rows[0].ride),{id:'RID_黒馬',level:5});assert.equal(item.seed.rows[2].profession,'贤士');assert.equal(item.seed.rows[2].ride,null);
  assert.equal(item.seed.rows[1].profession,'弓骑士');assert.equal(item.seed.rows[3].profession,'弓骑士');assert.deepEqual(plain(item.seed.rows[1].ride),{id:'RID_黒馬',level:5});assert.equal(item.seed.rows[8].profession,undefined);assert.deepEqual(plain(item.seed.rows[8].stats),['魔力']);assert.equal(item.seed.rows[8].happy,false);
  assert.equal(M.migrate(plain(data),characterIds).roster[0].pendingProfession,'弓骑士');
});

test('DLC is opt-in across class eligibility and persists without altering existing DLC records', () => {
  const data=fresh(), item=data.roster[0];
  item.initialProfession='系尔';
  for(const job of ['欺诈师','系尔','巴伊波·卡哈','觉者']) assert.equal(A.classAllowed(data,'unknown',job),false);
  assert.equal(A.classAllowed(data,'unknown','战车兵'),true);
  assert.equal(A.currentProfession(data,item),'系尔');
  const original=JSON.stringify(item);
  data.dlc=true;
  for(const job of ['欺诈师','系尔','巴伊波·卡哈','觉者']) assert.equal(A.classAllowed(data,'unknown',job),true);
  assert.equal(A.classAllowed(data,'unknown','欺诈师',false),false);
  assert.equal(M.migrate(plain(data),characterIds).dlc,true);
  data.dlc=false;assert.equal(JSON.stringify(item),original);
  assert.throws(()=>M.migrate({...plain(data),dlc:'yes'},characterIds));
});

test('weighted score percentages round against the sum of weights without changing the grade or raw score', () => {
  const rule=M.scorePreset('physical');
  const full=M.scoreResult(rule,['HP','力量','速度','技巧','防守','魔防','幸运']);
  assert.equal(full.value,21);assert.equal(full.percentage,100);assert.equal(full.grade,'excellent');
  assert.equal(M.scoreResult(rule,['速度','技巧']).percentage,48);
  assert.equal(M.scoreResult(rule,['力量','速度','技巧','幸运']).percentage,86);
  assert.equal(M.scoreResult(rule,[]).percentage,0);
  assert.equal(M.scoreResult(rule,['速度'],['速度']).percentage,48);
  assert.equal(M.scoreResult(rule,M.stats,M.stats).percentage,200);
  const custom={type:'score',weights:{力量:0.5,速度:1,魅力:0}};
  assert.equal(M.scoreResult(custom,['力量']).percentage,33);
  assert.equal(M.scoreResult(custom,['力量']).grade,'poor');
  assert.equal(M.scoreResult(custom,['速度']).percentage,67);
  assert.equal(M.scoreResult(custom,['速度']).grade,'satisfied');
  assert.equal(M.scoreResult(custom,['力量','速度']).grade,'excellent');
});

test('known historical random seeds round-trip; invalid seed metadata is rejected', () => {
  const data=fresh();data.roster[0].records=[{id:'historical-random-seed',seq:1,profession:'贤士',ride:null,stats:['HP'],happy:false,ratingSource:'auto',part3:true,status:'upgraded',randomSeed:619890455,deleted:false}];
  assert.equal(M.migrate(plain(data),characterIds).roster[0].records[0].randomSeed,619890455);
  for(const invalid of [-1,4294967296,1.5,'123',null]){
    const bad=plain(data);bad.roster[0].records[0].randomSeed=invalid;assert.throws(()=>M.migrate(bad,characterIds));
  }
});

test('rewind clears progress from the selected attempt onward without deleting observations, seeds or expectations',()=>{
  const data=fresh(),item=data.roster[0];item.initialLevel=57;
  item.records=[{id:'past',seq:1,status:'upgraded',profession:'贤士',stats:['HP'],happy:false},{id:'target',seq:2,status:'upgraded',profession:'贤士',stats:['魔力'],happy:false},{id:'later',seq:3,status:'skipped',profession:'贤士',stats:['技巧'],happy:false}];
  item.unlockedClasses=['先知','贤士'];
  item.seed={value:123,rows:{0:{status:'upgraded',profession:'先知'},1:{status:'skipped',skipUnlockedProfession:'贤士',stats:['速度']},2:{status:'upgraded',handDrawnMark:true}}};
  const first=JSON.stringify(item.records[0]),rule=JSON.stringify(item.expectations),seed=item.seed.value;
  assert.equal(A.rewindProgress(item,1,false),true);assert.equal(JSON.stringify(item.records[0]),first);assert.equal(item.records[1].status,'normal');assert.equal(item.records[2].status,'normal');assert.equal(M.currentLevel(item),58);
  assert.equal(item.seed.value,seed);assert.equal(JSON.stringify(item.expectations),rule);assert.deepEqual(plain(item.seed.rows[1].stats),['速度']);assert.equal(item.seed.rows[2].handDrawnMark,true);assert.equal(item.seed.rows[0].profession,'先知');assert.ok(Object.values(item.seed.rows).every(r=>!r.status));assert.equal(A.classUnlocked(item,'贤士'),false);assert.equal(A.classUnlocked(item,'先知'),true);
});
test('forecast rewind preserves all earlier attempts and rejects invalid targets without mutation',()=>{
  const item=fresh().roster[0];item.seed={value:123,rows:{0:{status:'upgraded'},1:{status:'skipped'},2:{status:'upgraded'},3:{status:'upgraded'},5:{stats:['速度']}}};
  const prefix=JSON.stringify(item.seed.rows[0]),level=M.currentLevel(item);
  assert.equal(A.rewindProgress(item,2,true),true);assert.equal(JSON.stringify(item.seed.rows[0]),prefix);assert.equal(item.seed.rows[1].status,'skipped');assert.equal(item.seed.rows[2].status,undefined);assert.equal(item.seed.rows[3].status,undefined);assert.equal(M.currentLevel(item),level-2);
  const after=JSON.stringify(item);for(const [index,queued] of [[-1,true],[3,true],[4,true],[0,false],[1.5,true]])assert.equal(A.rewindProgress(item,index,queued),false);assert.equal(JSON.stringify(item),after);
});
test('fully cancelling the same upgraded attempts is independent of cancellation order',()=>{
  const make=()=>({initialLevel:57,records:[{status:'upgraded',happy:true},{status:'upgraded',happy:true},{status:'upgraded',happy:true}]});
  const a=make(),b=make();
  for(const index of [1,2]){A.cycleRecordStatus(a.records[index],a);A.cycleRecordStatus(a.records[index],a);}
  for(const index of [2,1]){A.cycleRecordStatus(b.records[index],b);A.cycleRecordStatus(b.records[index],b);}
  assert.equal(M.currentLevel(a),58);assert.deepEqual(plain(a),plain(b));
});

test('current-level correction shifts only the initial level, preserving progress, seed, records and expectations',()=>{
  const item=fresh().roster[0];item.initialLevel=57;item.records=[{status:'upgraded'},{status:'skipped'},{status:'normal'},{status:'upgraded',deleted:true}];
  item.seed={value:123,rows:{0:{status:'upgraded'},1:{status:'skipped'},2:{status:'upgraded'}}};
  const before=plain(item);assert.equal(M.currentLevel(item),60);A.setCurrentLevel(item,62);assert.equal(item.initialLevel,59);assert.equal(M.currentLevel(item),62);
  const check=plain(item);check.initialLevel=before.initialLevel;assert.deepEqual(check,before);
  const stable=JSON.stringify(item);for(const invalid of [0,100,1.5,NaN,'62',3])assert.throws(()=>A.setCurrentLevel(item,invalid));assert.equal(JSON.stringify(item),stable);
});
test('an unknown initial level can be calibrated without clearing the existing seed',()=>{
  const item=fresh().roster[0];item.initialLevel=null;item.seed={value:123,rows:{0:{status:'upgraded'},1:{status:'skipped'}}};
  A.setCurrentLevel(item,60);assert.equal(item.initialLevel,59);assert.equal(M.currentLevel(item),60);assert.equal(item.seed.value,123);
});

test('only the first pending card can be marked upgraded or skipped; already processed cards remain toggleable',()=>{
  const item=fresh().roster[0];
  item.records=[{id:'r0',seq:1,status:'upgraded',deleted:false},{id:'r1',seq:2,status:'normal',deleted:false},{id:'r2',seq:3,status:'normal',deleted:false}];
  item.seed={value:123,rows:{0:{},1:{status:'skipped'}}};
  assert.equal(A.canProcessAttempt(item,false,item.records[0]),true);
  assert.equal(A.canProcessAttempt(item,false,item.records[1]),true);
  assert.equal(A.canProcessAttempt(item,false,item.records[2]),false);
  assert.equal(A.canProcessAttempt(item,true,0),false);
  assert.equal(A.canProcessAttempt(item,true,1),true);
  item.records[1].status='skipped';item.records[2].status='upgraded';
  assert.equal(A.canProcessAttempt(item,true,0),true);
  assert.equal(A.canProcessAttempt(item,true,2),false);
  item.seed.rows[0].status='upgraded';
  assert.equal(A.canProcessAttempt(item,true,2),true);
  assert.equal(A.canProcessAttempt(item,true,3),false);
});

test('recent professions keep stable order for saved lists, allow deletion without re-backfilling, and fall back to history when unset',()=>{
  const data=fresh(), item=data.roster[0];
  item.initialProfession='战车兵';
  item.pendingProfession='弓骑士';
  item.seed={value:123,rows:{0:{profession:'刀剑将领'},1:{profession:'贤士'},2:{profession:'弓骑士'}}};
  assert.deepEqual(plain(A.recentProfessions(data,item,3)),['弓骑士','贤士','刀剑将领']);
  assert.deepEqual(plain(A.recentProfessions(data,item,3,['烈骏神将','弓骑士','圣天翼兵','先知'])),['烈骏神将','弓骑士','先知']);
  assert.deepEqual(plain(A.recentProfessions(data,item,3,['弓骑士'])),['弓骑士']);
  assert.deepEqual(plain(A.reorderRecentProfessions(['弓骑士','贤士','刀剑将领'],'刀剑将领','弓骑士')),['刀剑将领','弓骑士','贤士']);
  assert.deepEqual(plain(A.reorderRecentProfessions(['弓骑士','贤士','刀剑将领'],'弓骑士','刀剑将领')),['贤士','刀剑将领','弓骑士']);
});
