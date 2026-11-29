/* Seed evaluation is isolated from the saved growth record and starts only on request. */
async function showSeedEvaluation(id, mode = null) {
  const item=state.roster.find(r=>r.id===id), c=char(id), S=window.RiggingSeed, A=window.RiggingActions;
  if(!item?.seed) return;
  if(!mode) {
    mode=await choiceDialog('选择种子评价方式', [
      {value:'natural',label:'放养评判法',description:'固定培养路线，与 2,000 个随机种子比较，评为 S / A / B / C / D。'},
      {value:'rig',label:'凹点评判法',description:'设定终点属性目标，规划考试、提前转职和平民重抽，评估耗证。'}
    ]);
    if(mode==='cancel') return;
  }
  try { await S.load(); } catch { notify('成长数据读取失败，请重试'); return; }
  const growthStats=S.internals.game.stats;
  const currentLevel=M.nextLevel(item)-1, first=S.queueRows(state,item,c,1,1)[0];
  if(!first || currentLevel>=99) { notify('没有可评价的后续等级'); return; }
  const jobs=window.PROFESSIONS.names.filter(job=>A.classAllowed(state,id,job,first.part3) && S.internals.jobOf(job));
  const base=jobs.find(job=>window.PROFESSIONS.base.includes(job));
  const currentRule=M.ruleAt(item,M.nextSeq(item));
  const scoreRule=currentRule?.type==='score'?currentRule:M.scorePreset('physical');
  const dialog=document.createElement('dialog'); dialog.className='app-dialog evaluation-dialog';
  dialog.setAttribute('aria-label',`${c.name} 种子评价`);
  dialog.innerHTML=`<div class="evaluation-heading"><h2>${escapeValue(c.name)} · ${mode==='natural'?'放养评判':'凹点评判'}</h2><button type="button" data-change-mode>重新选择模式</button></div><form class="evaluation-form"><input type="hidden" name="mode" value="${mode}">
    <p class="evaluation-note">按未封顶、逐级结算计算。评价不修改升级记录；当前种子从 LV ${currentLevel} 起算，不回推缺失的历史。</p>
    <div class="evaluation-fields">
    <label>种子来源<select name="source"><option value="current">当前记录的种子</option><option value="custom">手动输入起点种子</option></select></label>
    <label>种子<input name="seed" type="number" min="0" max="2147483647" value="${item.seed.value}" required readonly></label>
    <label>种子对应等级<input name="start" type="number" min="1" max="98" value="${currentLevel}" required readonly></label>
    <label>入队等级<input name="join" type="number" min="1" max="98" value="1" required></label>
    <label>终点等级<input name="end" type="number" min="2" max="99" value="${Math.max(70,currentLevel+1)}" required></label>
    <label>属性评分<select name="profile"><option value="current">${currentRule?.type==='score'?'当前人物评分':'物理默认评分'}</option><option value="physical">物理</option><option value="magic">魔法</option><option value="mixed">双刀</option><option value="shield">物理盾</option><option value="dual">双防·物</option><option value="dualMagic">双防·魔</option></select></label></div>
    <p class="evaluation-weights"></p><h3>固定培养路线</h3><p class="evaluation-note">${mode==='natural'?'从指定等级起使用对应职业、坐骑升级，按这条固定路线放养至终点。':'等级表示从该级起使用此职业升级；可在「最早」至「计划」之间提前转职。最早等级须满足实际报名条件，已解锁职业免费切换。'}</p>
    <div class="evaluation-route"></div><button type="button" data-add-stage>添加转职阶段</button>
    <div class="rig-fields" hidden><h3>终点目标白值</h3><p class="evaluation-note">勾选要凹的属性，并填当前白值及终点目标；多项目标须同时达成。</p><div class="target-grid">${STATS.map((stat,i)=>`<label><span><input type="checkbox" data-target="${i}">${stat}</span><input type="number" aria-label="${stat}当前白值" data-current="${i}" min="0" max="999" placeholder="当前"><input type="number" aria-label="${stat}目标白值" data-goal="${i}" min="0" max="999" placeholder="目标"></label>`).join('')}</div>
    <label class="evaluation-check"><input name="civilian" type="checkbox" checked>允许临时转${escapeValue(base||'平民／贵族')}触发保底重抽</label>
    <div class="evaluation-fields"><label>总耗证上限<input name="maxExams" type="number" min="0" max="200" value="40" required></label><label>每级垫考上限<input name="perLevel" type="number" min="0" max="30" value="8" required></label><label>每级保留方案数<input name="beam" type="number" min="50" max="1000" value="300" required></label></div>
    <p class="evaluation-note">垫考优先选最低阶未解锁职业，按失败条件规划；晋升计一张证。实际须满足职业报名与解锁条件，以及结果给出的考试阈值。未计考试成功时的属性保底校正。</p></div>
    <p class="evaluation-note natural-help">与相同路线、坐骑和评分规则下的 2,000 个随机种子比较：合格次数优先，其次优秀次数，再比总分。分界为前 10% / 30% / 70% / 90%。45 级前后分别评价，总体按完整区间重排。</p>
    <p class="editor-error" role="alert"></p><div class="choice-actions"><button type="button" data-close>关闭</button><button type="button" data-cancel hidden>停止</button><button type="submit" class="primary">开始评价</button></div>
    </form><section class="evaluation-result" aria-live="polite"></section>`;
  if(mode==='natural') dialog.querySelector('.rig-fields').remove();
  else dialog.querySelector('.natural-help').remove();
  const form=dialog.querySelector('form'), routes=dialog.querySelector('.evaluation-route'), output=dialog.querySelector('.evaluation-result'), error=dialog.querySelector('.editor-error');
  const field=name=>form.elements.namedItem(name);
  let worker=null, request=0;
  function rule() { return field('profile').value==='current'?scoreRule:M.scorePreset(field('profile').value); }
  function rideOptions(row, selected=null) {
    const profession=row.querySelector('[data-job]').value, kind=A.rideKind(state,profession,id,first.part3);
    row.querySelector('[data-mount]').innerHTML='<option value="">无坐骑</option>'+A.rideOptions(state,kind,id,first.part3).map(ride=>`<option value="${escapeValue(ride.id)}" ${ride.id===selected?'selected':''}>${escapeValue(ride.name)}</option>`).join('');
  }
  function addStage(profession=first.profession, from=Number(field('start').value)) {
    if(routes.children.length>=8) return;
    const row=document.createElement('div'); row.className='evaluation-stage';
    row.innerHTML=`<label>职业<select data-job>${jobs.map(job=>`<option ${job===profession?'selected':''}>${escapeValue(job)}</option>`).join('')}</select></label><label>计划 LV<input data-from type="number" min="1" max="98" value="${from}" required></label><label class="early-field">最早 LV<input data-early type="number" min="1" max="98" value="${from}" required></label><label>坐骑<select data-mount></select></label><label>友好阶段<select data-friend>${[1,2,3,4,5].map(n=>`<option ${n===5?'selected':''}>${n}</option>`).join('')}</select></label><label class="evaluation-check unlocked-field"><input data-unlocked type="checkbox" ${A.classUnlocked(item,profession)?'checked':''}>已解锁</label><button type="button" data-remove-stage aria-label="删除路线阶段">移除</button>`;
    routes.append(row); rideOptions(row, routes.children.length===1?first.ride?.id:null);
    if(routes.children.length===1) { row.querySelector('[data-from]').readOnly=true; row.querySelector('[data-unlocked]').checked=true; row.querySelector('[data-unlocked]').disabled=true; row.querySelector('[data-remove-stage]').disabled=true; }
    if(first.ride && routes.children.length===1) row.querySelector('[data-friend]').value=first.ride.level;
  }
  function stop(message='已停止，可调整参数后重新评价') {
    request++; worker?.terminate(); worker=null;
    form.querySelector('[type="submit"]').disabled=false;
    dialog.querySelector('[data-cancel]').hidden=true;
    if(message) output.textContent=message;
  }
  function update() {
    const rig=field('mode').value==='rig';
    if(rig) dialog.querySelector('.rig-fields').hidden=false;
    dialog.classList.toggle('is-rig',rig);
    const r=rule(), sp=r.satisfiedPercent??40, ep=r.excellentPercent??75, ref=M.scoreReference(r.weights,sp,ep); dialog.querySelector('.evaluation-weights').textContent=`${STATS.map(stat=>`${stat} ${r.weights[stat]||0}`).join(' · ')}；合格 ≥ ${sp}%（${ref.satisfied}） / 优秀 ≥ ${ep}%（${ref.excellent}）`;
    field('seed').readOnly=field('source').value==='current'; field('start').readOnly=field('source').value==='current';
    if(field('source').value==='current') { field('seed').value=item.seed.value; field('start').value=currentLevel; }
    const start=routes.querySelector('[data-from]'); if(start) start.value=field('start').value;
    const early=routes.querySelector('[data-early]'); if(early) early.value=field('start').value;
  }
  form.addEventListener('input',()=>{if(worker) stop('参数已变更，请重新开始评价'); else output.replaceChildren(); error.textContent='';});
  form.addEventListener('change',event=>{
    if(event.target.matches('[data-job]')) {
      const row=event.target.closest('.evaluation-stage'); rideOptions(row);
      if(row!==routes.firstElementChild) row.querySelector('[data-unlocked]').checked=A.classUnlocked(item,event.target.value);
    }
    update();
  });
  dialog.querySelector('[data-add-stage]').onclick=()=>{stop(''); output.replaceChildren(); const last=routes.lastElementChild; addStage(first.profession,Math.min(98,Number(last.querySelector('[data-from]').value)+5));};
  routes.onclick=event=>{if(event.target.closest('[data-remove-stage]')) {stop(''); event.target.closest('.evaluation-stage').remove(); output.replaceChildren();}};
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.querySelector('[data-change-mode]').onclick=()=>{dialog.close();showSeedEvaluation(id);};
  dialog.querySelector('[data-cancel]').onclick=()=>stop();
  dialog.addEventListener('close',()=>{stop('');retireDialog(dialog);},{once:true});
  function payload() {
    const start=Number(field('start').value),end=Number(field('end').value);
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end>99||end<=start) throw Error('终点等级必须大于种子对应等级，且不超过 99');
    const eventList=(profession,ride)=>Array.from({length:end-start},(_,n)=>S.internals.eventOf(state,c,{level:start+n,part3:first.part3,profession,ride}));
    const route=[...routes.children].map((row,i)=>{
      const profession=row.querySelector('[data-job]').value;
      const ride=row.querySelector('[data-mount]').value?{id:row.querySelector('[data-mount]').value,level:Number(row.querySelector('[data-friend]').value)}:null;
      return {profession,ride,from:Number(row.querySelector('[data-from]').value),early:i?Number(row.querySelector(mode==='rig'?'[data-early]':'[data-from]').value):start,unlocked:i===0||row.querySelector('[data-unlocked]').checked,events:eventList(profession,ride)};
    });
    const targets=(field('mode').value==='rig'?[...form.querySelectorAll('[data-target]:checked')]:[]).map(check=>{
      const index=Number(check.dataset.target), current=form.querySelector(`[data-current="${index}"]`),goal=form.querySelector(`[data-goal="${index}"]`);
      if(current.value===''||goal.value==='') throw Error(`请填写${STATS[index]}的当前及目标白值`);
      return {stat:growthStats.indexOf(STATS[index]),current:Number(current.value),target:Number(goal.value)};
    });
    const r=rule(), sp=r.satisfiedPercent??40, ep=r.excellentPercent??75, ref=M.scoreReference(r.weights,sp,ep);
    return {mode:field('mode').value,seed:Number(field('seed').value),start,end,join:Number(field('join').value),route,civilian:{profession:base||route[0].profession,events:eventList(base||route[0].profession,null)},weights:growthStats.map(stat=>r.weights[stat]||0),satisfied:ref.satisfied,excellent:ref.excellent,targets,allowCivilian:Boolean(base)&&Boolean(field('civilian')?.checked),beam:Number(field('beam')?.value||300),maxExams:Number(field('maxExams')?.value||0),perLevel:Number(field('perLevel')?.value||0),
      examCandidates:jobs.filter(job=>!window.PROFESSIONS.base.includes(job)&&!A.classUnlocked(item,job)&&!route.some(r=>r.profession===job)).map(profession=>({profession,tier:S.classTier(profession)})).sort((a,b)=>a.tier-b.tier)};
  }
  function renderResult(result,input) {
    const coverage=`LV ${input.start} → ${input.end} · ${first.part3?'第三部':'第一／二部'} · 起点种子 ${input.seed}`;
    const routeText=input.route.map(r=>`LV ${r.from} ${r.profession}${r.ride?' / '+(window.RIDES.byId[r.ride.id]?.name||r.ride.id)+' '+r.ride.level+'阶':''}`).join(' → ');
    const heading=`<h3>评价结果</h3><p>${escapeValue(coverage)}</p><p>${escapeValue(routeText)}</p>${input.start>input.join?`<p class="evaluation-note">缺少 LV ${input.join} → ${input.start} 的历史种子，以下只评价当前起点之后；总体也仅覆盖该区间。</p>`:''}`;
    if(result.mode==='natural') {
      output.innerHTML=heading+`<div class="evaluation-grades">${[['pre','45 级及以前'],['post','46 级及以后'],['overall','总体']].map(([key,label])=>{const r=result[key];return `<article><span>${label}</span><strong>${r.tier||'—'}</strong>${r.count?`<p>优于约 ${r.percentile.toFixed(1)}% 的样本</p><p>合格 ${r.pass}/${r.count} · 优秀 ${r.excellent}/${r.count}</p><p>总分 ${r.score.toFixed(1)} / 均值 ${r.expectedScore.toFixed(1)}</p>`:'<p>该阶段无可评价升级</p>'}</article>`;}).join('')}</div><p>共比较 ${result.samples} 个随机种子；总体按全程重新比较，不平均两段档位。</p><div class="evaluation-table"><table><thead><tr><th>属性</th><th>预计增长</th><th>样本均值</th><th>差值</th></tr></thead><tbody>${STATS.map(stat=>{const i=growthStats.indexOf(stat);return `<tr><td>${stat}</td><td>${result.overall.gains[i]}</td><td>${result.overall.expectedGains[i].toFixed(2)}</td><td>${(result.overall.gains[i]-result.overall.expectedGains[i]).toFixed(2)}</td></tr>`;}).join('')}</tbody></table></div>`;
    } else if(!result.found) output.innerHTML=heading+`<p>当前预算内未找到同时满足全部目标的完整方案。</p><p>已探索 ${result.explored.toLocaleString()} 个升级选择；可提高每级方案数、垫考或总耗证上限后重试。这不代表无解。</p>`;
    else {
      const totals=Object.entries(result.path.reduce((sum,step)=>{for(const exam of step.exams)sum[exam.profession]=(sum[exam.profession]||0)+1;if(step.promotion&&!step.promotion.free)sum[step.promotion.profession]=(sum[step.promotion.profession]||0)+1;return sum;},{})).map(([job,n])=>`${job} × ${n}`).join('、');
      output.innerHTML=heading+`<div class="evaluation-grades"><article><span>凹点便利度</span><strong>${result.tier}</strong><p>${result.cost} 张证 / ${input.end-input.start} 次升级</p></article><article><span>45 级及以前</span><strong>${result.pre}</strong><p>张证</p></article><article><span>46 级及以后</span><strong>${result.post}</strong><p>张证</p></article></div><p>预算内找到的最低耗证条件方案${result.pruned?'（已截断搜索，不保证全局最少）':''}。</p><p>${input.targets.map(t=>`${growthStats[t.stat]} ${t.current} → ${t.current+result.gains[t.stat]}（目标 ${t.target}）`).join('；')}</p><p>考试汇总：${escapeValue(totals||'无需考试')}</p><p class="evaluation-note">档位按每级耗证：S 为 0；A ≤ 0.25；B ≤ 0.5；C ≤ 1；其余 D。考试前确认可报名，垫考需失败，晋升需成功；所有成功通过率阈值与失败上限均为整数百分比。</p><div class="evaluation-table"><table><thead><tr><th>升至</th><th>升级前操作</th><th>升级职业</th><th>加点</th></tr></thead><tbody>${result.path.map(step=>{
        const operations=[];
        if(step.promotion) operations.push(step.promotion.free?`免费转${step.promotion.profession}`:`考${step.promotion.profession}成功（通过率 ≥ ${step.promotion.minimum}%）`);
        if(step.exams.length) operations.push(`考${step.exams[0].profession}失败 ${step.exams.length} 次（通过率 ≤ ${Math.min(...step.exams.map(e=>e.maximum))}%）`);
        if(step.civilian) operations.push('临时切换，触发保底重抽');
        return `<tr><td>LV ${step.level}</td><td>${escapeValue(operations.join('；')||'直接升级')}</td><td>${escapeValue(step.profession)}${step.ride?'<br>'+escapeValue(window.RIDES.byId[step.ride.id]?.name||step.ride.id):''}</td><td>${step.gains.map((n,i)=>n?growthStats[i]+' +'+n:'').filter(Boolean).join('、')||'无'}</td></tr>`;
      }).join('')}</tbody></table></div>`;
    }
  }
  form.onsubmit=async event=>{
    event.preventDefault(); stop(''); error.textContent=''; output.replaceChildren();
    let input;
    try { input=payload(); } catch(e) {error.textContent=e.message;return;}
    const token=++request;
    form.querySelector('[type="submit"]').disabled=true; dialog.querySelector('[data-cancel]').hidden=false;
    output.textContent='准备计算…';
    try {
      worker=new Worker(`core/evaluation-worker.mjs?v=${encodeURIComponent(document.querySelector('script[src*="core/seed.js"]').src.split('?v=')[1]||'local')}`,{type:'module'});
    } catch { stop(''); output.replaceChildren(); error.textContent='无法启动评价，请通过本地服务打开页面'; return; }
    worker.onmessage=({data})=>{
      if(token!==request || !dialog.open) return;
      if(data.progress) output.textContent=`评价中 ${data.progress.done} / ${data.progress.total}…`;
      if(data.result || data.error) {stop('');if(data.error) {output.replaceChildren();error.textContent=data.error;} else {renderResult(data.result,input); output.scrollIntoView({block:'start',behavior:'smooth'});}}
    };
    worker.onerror=()=>{if(token!==request)return;stop('');output.replaceChildren();error.textContent='评价失败，请检查本地服务后重试';};
    worker.postMessage(input);
  };
  if(field('civilian')) field('civilian').disabled=!base;
  addStage(); update(); document.body.append(dialog); dialog.showModal();
}
