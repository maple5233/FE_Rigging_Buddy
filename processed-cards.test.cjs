const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/ui/summary.js','utf8');
const app=fs.readFileSync(__dirname+'/app.js','utf8');
const rails=fs.readFileSync(__dirname+'/ui/summary-rails.js','utf8');
const context={STATS:['HP','力量','魔力','速度','技巧','防守','魔防','幸运','魅力']};
vm.createContext(context);
vm.runInContext(app.slice(app.indexOf('function recordStats('),app.indexOf('function pencilIcon(')),context);
vm.runInContext(source.slice(source.indexOf('function rewindMarkup('),source.indexOf('/* Shared summary renderer.')),context);
vm.runInContext(rails.slice(rails.indexOf('function positionProcessedBoundary('),rails.indexOf('function refocusVisibleRecord(')),context);

test('processed saved and forecast cards expose rewind without edit mode; normal cards do not',()=>{
  for(const queue of [true,false])for(const status of ['upgraded','skipped']){
    const html=context.rewindMarkup('c004',2,queue,'LV 67',status);
    assert.match(html,/tabindex="0"/);assert.match(html,/data-rewind="c004"/);
    assert.ok(html.includes(`data-rewind-queue="${queue}"`));assert.match(html,/回档到此前/);
  }
  assert.equal(context.rewindMarkup('c004',2,true,'LV 67','normal'),'');
});
test('processed overlays show two stat groups, preserve +2, and support no-stat outcomes',()=>{
  for(const status of ['upgraded','skipped']){
    const html=context.processedOverlayMarkup({status,stats:['HP','力量','速度','技巧','防守','魔防','幸运','魅力'],plus2:['速度']});
    assert.match(html,status==='upgraded'?/已升级/:/已跳过/);
    assert.equal((html.match(/class="stat-line"/g)||[]).length,2);
    assert.match(html,/速度<sup>\+2<\/sup>/);assert.match(html,/防守/);assert.match(html,/魅力/);
  }
  assert.match(context.processedOverlayMarkup({status:'skipped',stats:[]}),/本次没有属性提升/);
  assert.equal(context.processedOverlayMarkup({status:'normal',stats:['力量']}),'');
  assert.doesNotMatch(context.recordStats(['速度']),/<sup>/);
});
const mockChip=(classes,rect)=>({
  getBoundingClientRect:()=>rect,
  matches:selector=>selector.includes(':is(.upgraded,.skipped)')||selector==='.upgraded,.skipped'
    ? classes.includes('upgraded')||classes.includes('skipped')
    : selector.includes('.upgraded') ? classes.includes('upgraded') : classes.includes('skipped')
});
test('opening processed records anchors the last leading processed card, ignoring later out-of-order marks',()=>{
  for(const horizontal of [false,true]){
    const chips=[
      mockChip(['upgraded'],{top:900,left:900}),
      mockChip(['skipped'],{top:horizontal?101:451,left:horizontal?451:101}),
      mockChip([],{top:horizontal?101:600,left:horizontal?600:101}),
      mockChip(['skipped'],{top:horizontal?101:800,left:horizontal?800:101})
    ];
    const rail={scrollTop:horizontal?0:120,scrollLeft:horizontal?120:0,clientTop:1,clientLeft:1,
      getBoundingClientRect:()=>({top:100,left:100}),querySelectorAll:()=>chips};
    context.positionProcessedBoundary(rail);
    assert.equal(rail.scrollTop,horizontal?0:470);assert.equal(rail.scrollLeft,horizontal?470:0);
  }
});
test('an empty processed list or no leading processed card leaves the current scroll position intact',()=>{
  const empty={scrollTop:25,scrollLeft:40,querySelectorAll:()=>[]};
  context.positionProcessedBoundary(empty);assert.equal(empty.scrollTop,25);assert.equal(empty.scrollLeft,40);
  const laterOnly={scrollTop:25,scrollLeft:40,querySelectorAll:()=>[mockChip([],{top:100,left:100}),mockChip(['skipped'],{top:300,left:300})]};
  context.positionProcessedBoundary(laterOnly);assert.equal(laterOnly.scrollTop,25);assert.equal(laterOnly.scrollLeft,40);
});
