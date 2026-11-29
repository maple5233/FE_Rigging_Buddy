const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(`${__dirname}/app.js`,'utf8');
const restoreSource=source.slice(source.indexOf('function confirmBackupRestore()'),source.indexOf('async function showBackupList()'));
const listSource=source.slice(source.indexOf('async function showBackupList()'),source.indexOf("document.querySelector('#storage-status')"));

function dialog() {
  const listeners={},list={innerHTML:'',textContent:'',querySelectorAll:()=>[]},buttons={};
  return {open:false,returnValue:'',list,buttons,setAttribute(){},querySelector:s=>s==='.backup-list'?list:(buttons[s]||={}),addEventListener:(name,fn)=>listeners[name]=fn,showModal(){this.open=true;},close(value=''){this.returnValue=value;this.open=false;listeners.close?.();}};
}

test('restore asks on every invocation; cancel and Escape do not restore',async()=>{
  const dialogs=[];
  const ctx={document:{createElement:()=>{const d=dialog();dialogs.push(d);return d;},body:{append(){}}},retireDialog(){}};
  vm.createContext(ctx);vm.runInContext(restoreSource,ctx);
  for(const choice of ['direct','backup','cancel','']){
    const result=ctx.confirmBackupRestore(),d=dialogs.at(-1);
    assert.ok(d.open);assert.match(d.innerHTML,/直接恢复/);assert.match(d.innerHTML,/备份后恢复/);assert.doesNotMatch(d.innerHTML,/checkbox/);
    d.close(choice);assert.equal(await result,['direct','backup'].includes(choice)?choice:null);
  }
  assert.equal(dialogs.length,4);
});

async function restore(choice,{safetyOK=true}={}){
  const d=dialog(),calls=[],messages=[],state={version:2,roster:[{id:'current'}]};
  const backup=JSON.stringify({version:2,roster:[{id:'historical'}]});
  const ctx={document:{createElement:()=>d,body:{append(){}}},retireDialog(){},escapeValue:s=>s,state,M:{normalize:s=>s},validate:data=>data,
    confirmBackupRestore:async()=>choice,notify:s=>messages.push(s),File:class{constructor(parts,name){this.text=parts.join('');this.name=name;}},
    importFile:async file=>calls.push({type:'import',data:JSON.parse(file.text)}),
    fetch:async(url,options={})=>{calls.push({type:options.method||'GET',url,body:options.body});return {ok:options.method==='POST'?safetyOK:true,json:async()=>[],text:async()=>backup};}};
  vm.createContext(ctx);vm.runInContext(listSource,ctx);await ctx.showBackupList();await Promise.resolve();
  const button={dataset:{restore:'historical.json'}};
  await d.list.onclick({target:{closest:()=>button}});
  return {calls,messages,d};
}

test('direct restore creates no safety backup and imports selected history',async()=>{
  const {calls}=await restore('direct');assert.equal(calls.filter(c=>c.type==='POST').length,0);
  assert.equal(calls.at(-1).type,'import');assert.equal(calls.at(-1).data.roster[0].id,'historical');
});
test('backup then restore saves current data before importing history',async()=>{
  const {calls}=await restore('backup'),post=calls.findIndex(c=>c.type==='POST'),load=calls.findIndex(c=>c.type==='import');
  assert.ok(post>=0&&load>post);assert.equal(JSON.parse(calls[post].body).roster[0].id,'current');
});
test('cancelling does not back up or import; failed requested backup preserves current data',async()=>{
  const cancelled=await restore(null);assert.ok(cancelled.calls.every(c=>!['POST','import'].includes(c.type)));
  const failed=await restore('backup',{safetyOK:false});assert.ok(!failed.calls.some(c=>c.type==='import'));assert.match(failed.messages[0],/已取消恢复/);
});
