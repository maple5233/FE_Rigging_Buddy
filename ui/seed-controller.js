/* Runs seed searches and shows their state. Rules live in core/seed.js. */
const seedMessages = new Map();
let seedSearches = Promise.resolve();
const seedPending = new Set();
function seedVersion() { return document.querySelector('meta[name="app-version"]')?.content || ''; }
// A hint closed by clicking its bubble stays closed until its text changes (this session only).
const dismissedSeedMessages = new Map();
function seedMessageText(item, c) {
  const text = seedMessages.get(item.id);
  if (text) return text;
  if (item.seed || !window.RiggingSeed.eligible(item, c)) return '';
  const missing = window.RiggingSeed.MIN_RECORDS - M.live(item).length;
  return missing > 0 ? `再记 ${missing} 条就能反推种子` : '';
}
function seedMessage(item, c) {
  const text = seedMessageText(item, c);
  return text && dismissedSeedMessages.get(item.id) === text ? '' : text;
}
function dismissSeedMessage(id) {
  const item = state.roster.find(r => r.id === id);
  if (item) dismissedSeedMessages.set(id, seedMessageText(item, char(id)));
  showSeedMessage(id, seedMessages.get(id) || '');
}
function seedStatusMarkup(item, c) {
  const text = seedMessage(item, c);
  return `<p class="seed-status" data-seed-status="${c.id}" aria-live="polite" ${text ? '' : 'hidden'}>${escapeValue(text)}</p>`;
}
function showSeedMessage(id, text = '') {
  if (text) seedMessages.set(id, text); else seedMessages.delete(id);
  const item = state.roster.find(r => r.id === id);
  const shown = item ? seedMessage(item, char(id)) : '';
  app.querySelectorAll(`[data-seed-status="${id}"]`).forEach(node => { node.textContent = shown; node.hidden = !shown; });
}
// The engine waits until someone can use it, and the page redraws once rows can be calculated.
function loadSeedEngine() {
  if (window.RiggingSeed.ready()) { recheckSavedSeeds(); return; }
  window.RiggingSeed.load(seedVersion()).then(() => { recheckSavedSeeds(); if (page === 'summary' || page === 'record') render(); }).catch(() => {});
}
/* Data saved before records became forecast rows still has its window marked 锚点 (now only read here). It is
   searched once per session as it is, after loading or importing; a later save then has the new shape. */
const recheckedSeeds = new Set();
function recheckSavedSeeds() {
  for (const item of state.roster) {
    const c = char(item.id);
    if (item.deleted || !item.seed || !M.live(item).some(record => record.anchor) || !window.RiggingSeed.eligible(item, c) || window.RiggingSeed.hasCorrection(item)) continue;
    const key = `${item.id}|${window.RiggingSeed.chainKey(state, item, c, null)}`;
    if (recheckedSeeds.has(key)) continue;
    recheckedSeeds.add(key);
    runSeedSearch(item.id);
  }
}
// The part that could not become forecast rows, and the levels the seed now comes from.
function partialSeedMessage(item, result) {
  const [from, to] = result.mismatch.levels.map(level => levelLabel(item, level));
  const where = result.mismatch.class ? `${from} 没有填兵种` : from === to ? `${from} 数据不匹配` : `${from}–${to} 中有数据不匹配`;
  const [first, latest] = result.levels;
  return first === undefined ? `${where}。` : `${where}，已使用 ${levelLabel(item, first)}–${levelLabel(item, latest)} 进行预测。`;
}
function runSeedSearch(id, opensRecord = false) {
  if (seedPending.has(id)) return;
  seedPending.add(id);
  loadSeedEngine();
  seedSearches = seedSearches.then(() => searchSeed(id, opensRecord)).finally(() => seedPending.delete(id));
}
async function searchSeed(id, opensRecord = false) {
  const item = state.roster.find(r => r.id === id), c = char(id);
  if (!item || item.deleted) return;
  const rework = Boolean(item.seed);
  const before = rework ? '原来的种子和队列没有变。' : '';
  showSeedMessage(id, '正在反推种子…');
  try {
    let result, applied = false;
    // Records saved during a search change the chain, so that answer is out of date.
    for (let tries = 0; tries < 3 && !applied; tries++) {
      result = await window.RiggingSeed.search(state, item, c, { onProgress: progress => showSeedMessage(id, `正在反推种子… ${Math.floor(progress.ratio * 100)}%`) });
      if (result.status !== 'found') break;
      const outcome = window.RiggingSeed.applyFound(state, item, c, result);
      applied = outcome.applied;
      if (outcome.reason === 'limit') { showSeedMessage(id, '记录已达上限，请导出备份。'); return; }
      if (outcome.reason === 'mismatch') { showSeedMessage(id, `算出的结果和记录对不上，没有改动。${before}`); return; }
    }
    if (result.status === 'found' && applied) {
      showSeedMessage(id, result.mismatch ? partialSeedMessage(item, result) : '');
      // That return aligns the newest card, which would skip past the rows that come next.
      if (recordReturnPosition?.id === id) recordReturnPosition = null;
      if (page === 'record' && activeRecord?.id === id) { activeRecord = null; clearRecordDraft(); returnToSummary(); }
      else if (page === 'summary') { rememberListPosition(); returnToSummary(); }
    }
    else if (result.status === 'short') showSeedMessage(id);
    else if (result.status === 'class') showSeedMessage(id, `${levelLabel(item, result.level)} 没有填兵种，填上才能反推。`);
    else if (result.status === 'none') showSeedMessage(id, `没有找到匹配的种子，从 ${levelLabel(item, result.level)} 开始对不上。${before}`);
    else if (result.status === 'ambiguous') showSeedMessage(id, rework ? `还有 ${result.count} 个候选种子，再修正一条通常就能确定。${before}` : `还有 ${result.count} 个候选种子，再记一条通常就能确定。`);
    else showSeedMessage(id);
    // These two need another level-up, unless the user has already moved on.
    if (opensRecord && page === 'summary' && (result.status === 'short' || result.status === 'ambiguous')) openNewRecord(id);
  } catch (error) {
    showSeedMessage(id, `反推失败：${error?.message || '未知错误'}。${before}`);
  }
}
function seedCanStart(item) {
  return !item.seed && window.RiggingSeed.eligible(item, char(item.id)) && M.live(item).length >= window.RiggingSeed.MIN_RECORDS;
}
function openQueueRow(b) {
  rememberListPosition();
  const index = Number(b.dataset.index), id = b.dataset.queue;
  const item = state.roster.find(r => r.id === id), c = char(id);
  if (!window.RiggingSeed.ready()) return true;
  if (!editingCharacters.has(id)) {
    if (!window.RiggingActions.canProcessAttempt(item, true, index)) {
      notify('请先处理第一条待处理加点');
      return true;
    }
    const status = railState(b.closest('.records'));
    status.autoUntil = performance.now() + 1000;
    status.autoPending = true;
    status.signature = '';
    window.RiggingSeed.cycleRowStatus(state, item, c, index);
    holdProcessedCard(item,true,index,item.seed.rows?.[index]?.status || 'normal');
    returnToSummary(id);
    refocusVisibleRecord(id,b);
    return true;
  }
  const draft = takeRecordDraft(id, undefined, index) || window.RiggingSeed.rowDraft(state, item, c, index);
  if (!draft) return true;
  activeRecord = draft;
  page = 'record'; render(); window.scrollTo(0, 0);
  return true;
}

async function restartCharacterRecording(id) {
  const item = state.roster.find(entry=>entry.id===id);
  if (!item) return;
  const seed = window.RiggingSeed, actions = window.RiggingActions;
  if (item.seed && !seed.ready()) {
    try { await seed.load(seedVersion()); } catch { notify('成长数据读取失败，请稍后重试'); return; }
  }
  const forecast = seed.queueRows(state,item,char(id));
  const last = forecast.filter(row=>row.status==='upgraded').at(-1);
  const current = M.currentLevel(item);
  const profession = last?.profession ?? actions.currentProfession(state,item);
  const ride = last ? last.ride : actions.storedRide(state,id,window.PROFESSIONS.mountOf[profession]);
  const rule = M.copy(M.ruleAt(item,M.nextSeq(item)+(last ? last.index+1 : 0)));
  const snapshot = JSON.stringify(item);
  const level = await new Promise(resolve=>{
    const dialog=document.createElement('dialog'); dialog.className='app-dialog restart-character-dialog';
    dialog.setAttribute('aria-label',`${char(id).name}重新记录`);
    dialog.innerHTML=`<h2>${escapeValue(char(id).name)} · 重新记录</h2><p>先备份，再清除这个人的种子、预测标记和已录加点；保留职业、坐骑、属性期望及已解锁职业。</p><form><label>游戏中的当前等级<input type="number" name="level" min="1" max="99" value="${current>=1?current:''}" required></label><p class="muted">默认计入已标记「已升级」的预测，请以游戏当前等级为准。</p><div class="choice-actions"><button type="button" data-cancel>返回</button><button type="submit" class="primary">备份并重新记录</button></div></form>`;
    let chosen=null;
    dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
    dialog.querySelector('form').onsubmit=event=>{
      event.preventDefault();
      const value=Number(dialog.querySelector('[name="level"]').value);
      if(!Number.isInteger(value)||value<1||value>99)return;
      chosen=value;dialog.close();
    };
    dialog.addEventListener('close',()=>{retireDialog(dialog);resolve(chosen);},{once:true});
    document.body.append(dialog);dialog.showModal();
  });
  if(level===null)return;
  const unchanged=()=>state.roster.find(entry=>entry.id===id)===item && JSON.stringify(item)===snapshot;
  if(!unchanged()){notify('记录已发生变化，请重新打开「重新记录」');return;}
  try {
    const response=await fetch('/api/backups',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(M.normalize(state),null,2)});
    if(!response.ok) throw Error('备份失败');
    const backup=await response.json();
    if(typeof backup.name!=='string'||!backup.name.endsWith('.json')) throw Error('备份确认无效');
  } catch { notify('项目备份未成功，已取消重新记录，原记录保留'); return; }
  if(!unchanged()){notify('记录已发生变化，已保留原记录，请重试');return;}
  clearProcessedCardHolds(item);
  actions.restartCharacter(state,item,{level,profession,ride,rule});
  seedMessages.delete(id); dismissedSeedMessages.delete(id); forecastLengths.delete(id); expandedJournals.delete(id); editingCharacters.delete(id);
  if(heldRecordDraft?.draft?.id===id) clearRecordDraft();
  activeRecord=null;page='summary';render();saveLocalState();
  notify(`${char(id).name}已从 LV ${level} 重新开始记录`);
}

const rewindingCharacters = new Set();
async function rewindCharacterProgress(control) {
  const id=control.dataset.rewind, item=state.roster.find(entry=>entry.id===id);
  if (!item || rewindingCharacters.has(id)) return;
  const index=Number(control.dataset.rewindIndex), queued=control.dataset.rewindQueue==='true';
  const target=queued ? item.seed?.rows?.[index] : item.records[index];
  if(!Number.isInteger(index)||index<0||!target||!['upgraded','skipped'].includes(target.status))return;
  rewindingCharacters.add(id);control.setAttribute('aria-disabled','true');
  try {
    const body=JSON.stringify(M.normalize(state),null,2), snapshot=JSON.stringify(item);
    const unchanged=()=>page==='summary' && state.roster.find(entry=>entry.id===id)===item && JSON.stringify(item)===snapshot;
    try {
      const response=await fetch('/api/backups',{method:'POST',headers:{'Content-Type':'application/json'},body});
      if(!response.ok)throw Error('备份失败');
      const backup=await response.json();
      if(typeof backup.name!=='string'||!backup.name.endsWith('.json'))throw Error('备份确认无效');
    } catch { notify('备份未成功，已取消回档，原记录保留');return; }
    if(!unchanged()){notify('记录已发生变化，已取消本次回档，请重试');return;}
    if(!window.RiggingActions.rewindProgress(item,index,queued))return;
    clearProcessedCardHolds(item);
    if(heldRecordDraft?.draft?.id===id)clearRecordDraft();
    seedMessages.delete(id);dismissedSeedMessages.delete(id);
    renderSummary(id);saveLocalState();
    notify(`${char(id).name}已回档，当前 LV ${M.currentLevel(item)}；后续处理标记已撤销`);
  } finally { rewindingCharacters.delete(id);control.removeAttribute('aria-disabled'); }
}

async function editCurrentLevel(id) {
  const item=state.roster.find(entry=>entry.id===id);
  if(!item)return;
  if(item.seed&&!window.RiggingSeed.ready()) {
    try { await window.RiggingSeed.load(seedVersion()); } catch {notify('成长数据读取失败，请重试');return;}
    if(state.roster.find(entry=>entry.id===id)!==item||page!=='summary')return;
  }
  const upgrades=M.currentLevel({...item,initialLevel:1})-1,current=M.currentLevel(item),snapshot=JSON.stringify(item);
  if(upgrades>=99){notify('升级标记超出等级范围，请先检查已处理记录');return;}
  const dialog=document.createElement('dialog');dialog.className='app-dialog restart-character-dialog current-level-dialog';
  dialog.setAttribute('aria-label',`校正${char(id).name}当前等级`);
  dialog.innerHTML=`<h2>${escapeValue(char(id).name)} · 校正当前等级</h2><p>校正等级对应关系；保留种子、加点和处理标记。历史等级随初始等级平移，后续预测按新等级计算。</p><form><label>游戏中的当前等级<input type="number" name="level" min="${upgrades+1}" max="99" step="1" value="${current??''}" required aria-describedby="current-level-preview"></label><p id="current-level-preview" class="muted" aria-live="polite"></p><div class="choice-actions"><button type="button" data-cancel>取消</button><button type="submit" class="primary">保存校正</button></div></form>`;
  const input=dialog.querySelector('input'),preview=dialog.querySelector('#current-level-preview'),submit=dialog.querySelector('[type="submit"]');
  const update=()=>{
    const level=input.value===''?NaN:Number(input.value),initial=level-upgrades;
    const valid=Number.isInteger(level)&&level<=99&&initial>=1;
    submit.disabled=!valid;
    preview.textContent=valid?`初始等级：${item.initialLevel??'暂无'} → ${initial}；已标记升级 ${upgrades} 次。`:`请输入 ${upgrades+1} 至 99 的整数等级。`;
  };
  input.addEventListener('input',update);dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
  dialog.querySelector('form').onsubmit=event=>{
    event.preventDefault();update();if(submit.disabled)return;
    if(state.roster.find(entry=>entry.id===id)!==item||JSON.stringify(item)!==snapshot){notify('记录已发生变化，请重新打开校正');dialog.close();return;}
    const forecast=window.RiggingSeed.queueRows(state,item,char(id));
    try {window.RiggingActions.setCurrentLevel(item,Number(input.value));} catch(error){preview.textContent=error.message;return;}
    const after=window.RiggingSeed.queueRows(state,item,char(id),forecast.length);
    // Crossing a growth threshold must not rewrite already observed outcomes.
    for(const row of forecast) {
      if(!['upgraded','skipped'].includes(row.status))continue;
      const next=after[row.index];
      if(!next||JSON.stringify([row.stats,row.plus2])===JSON.stringify([next.stats,next.plus2]))continue;
      const saved=(item.seed.rows??={})[row.index]??={};saved.stats=[...row.stats];
      if(row.plus2.length)saved.plus2=[...row.plus2];else delete saved.plus2;
    }
    clearProcessedCardHolds(item);dialog.close();renderSummary();saveLocalState();
    app.querySelector(`[data-edit-current-level="${id}"]`)?.focus({preventScroll:true});
    notify(`${char(id).name}当前等级已校正为 LV ${M.currentLevel(item)}`);
  };
  dialog.addEventListener('close',()=>retireDialog(dialog),{once:true});document.body.append(dialog);update();dialog.showModal();input.focus();input.select();
}
