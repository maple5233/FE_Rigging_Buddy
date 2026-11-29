const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function setup(){
  const timers=new Map();let next=0;
  const context={UI_MEDIA:{wideRecordRow:{addEventListener(){}}},page:'record',setTimeout(fn,delay){const id=++next;timers.set(id,{fn,delay});return id;},clearTimeout(id){timers.delete(id);}};
  vm.createContext(context);vm.runInContext(fs.readFileSync(__dirname+'/ui/summary-rails.js','utf8'),context);
  return {context,timers};
}
test('a processed card stays for 10 seconds; repeat clicks renew the timeout and stale callbacks do nothing',()=>{
  const {context:c,timers}=setup(),item={id:'c004',seed:{value:1},records:[]},original=JSON.stringify(item);
  c.holdProcessedCard(item,true,2,'upgraded');assert.equal(c.processedCardHeld(item,true,2),true);
  const first=[...timers.values()][0];assert.equal(first.delay,10000);
  c.holdProcessedCard(item,true,2,'skipped');assert.equal(timers.size,1);first.fn();assert.equal(c.processedCardHeld(item,true,2),true);
  [...timers.values()][0].fn();assert.equal(c.processedCardHeld(item,true,2),false);assert.equal(JSON.stringify(item),original);
});
test('returning to normal cancels the hold, and clearing history folds cancels all holds for that person only',()=>{
  const {context:c,timers}=setup(),a={id:'a',seed:{}},b={id:'b',seed:{}};
  c.holdProcessedCard(a,false,'record','upgraded');c.holdProcessedCard(a,false,'record','normal');assert.equal(c.processedCardHeld(a,false,'record'),false);assert.equal(timers.size,0);
  c.holdProcessedCard(a,true,0,'skipped');c.holdProcessedCard(a,false,'record','upgraded');c.holdProcessedCard(b,true,0,'upgraded');c.clearProcessedCardHolds(a);
  assert.equal(c.hasHeldProcessedCard(a),false);assert.equal(c.hasHeldProcessedCard(b),true);assert.equal(timers.size,1);
});
test('imported or restarted seeds do not inherit an old card timeout',()=>{
  const {context:c}=setup(),item={id:'c004',seed:{value:1}};
  c.holdProcessedCard(item,true,0,'upgraded');assert.equal(c.processedCardHeld({...item},true,0),false);
  item.seed={value:2};assert.equal(c.processedCardHeld(item,true,0),false);assert.equal(c.hasHeldProcessedCard(item),false);
});
