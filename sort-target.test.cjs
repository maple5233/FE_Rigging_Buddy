const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(`${__dirname}/app.js`,'utf8');
function fixture(grid){
  const rect=(x,y)=>({left:x,right:x+80,top:y,bottom:y+80,width:80,height:80});
  const cards=[[0,0],[92,0],[0,92],[92,92]].map(([x,y],n)=>({dataset:{sortId:String(n)},getBoundingClientRect:()=>rect(x,y)}));
  const original={dataset:{sortId:'source'},matches:()=>false,querySelector:()=>null,parentElement:{getBoundingClientRect:()=>({left:0,right:172})}};
  const ctx={app:{classList:{contains:()=>grid},querySelectorAll:()=>cards},movingIds:()=>['source']};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('function sortTarget('),source.indexOf('function updateSortMarker('))+'\nglobalThis.target=sortTarget;',ctx);
  return {cards,target:(x,y)=>ctx.target(x,y,original)};
}
test('avatar grid hit-testing uses both axes within a row and across wrapped rows',()=>{
  const f=fixture(true);
  assert.equal(f.target(130,40),f.cards[1]);assert.equal(f.target(130,132),f.cards[3]);assert.equal(f.target(40,132),f.cards[2]);
  assert.equal(f.target(-5,40),null);assert.equal(f.target(180,40),null);
});
test('non-grid sorting retains vertical list hit-testing',()=>{
  const f=fixture(false);assert.equal(f.target(130,40),f.cards[0]);assert.equal(f.target(130,132),f.cards[2]);
});
