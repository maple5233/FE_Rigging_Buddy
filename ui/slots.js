/* Save slot manager and Savior (Part 3) cross-route seed selection UI. */
function isSaviorSlot(slot = activeSlotEntry()) {
  return Boolean(slot && (slot.preset === 'savior' || slot.name === '救世主'));
}

function slotTriggerMarkup() {
  const slot = activeSlotEntry();
  const label = slot ? slot.name : '选择路线';
  const saviorBtn = isSaviorSlot(slot)
    ? `<button type="button" class="savior-pick-btn" data-action="savior-pick">跨线选种</button>`
    : '';
  return `<button type="button" class="slot-switch-btn" data-action="slots" aria-haspopup="dialog" title="切换或管理路线存档槽">${escapeValue(label)} ▾</button>${saviorBtn}`;
}

function openSlotManager() {
  const S = window.RiggingSlots;
  const dialog = document.createElement('dialog');
  dialog.className = 'app-dialog slot-dialog';
  dialog.setAttribute('aria-label', '路线存档槽管理');

  const presetButtons = S.ROUTE_PRESETS.map(p =>
    `<button type="button" class="slot-preset-btn" data-create-preset="${p.key}">${escapeValue(p.name)}</button>`
  ).join('');

  dialog.innerHTML = `
    <h2>路线存档槽</h2>
    <p class="slot-hint">所有路线存档保存在同一个备份文件中。选择「救世主」创建后将进入跨线选种流程。</p>
    <div class="slot-list" aria-live="polite"></div>
    <section class="slot-create">
      <h3>选择路线新建存档槽</h3>
      <label class="slot-name-field">自定义名称（可选）<input type="text" maxlength="40" placeholder="留空则按所选主角命名" data-new-slot-name></label>
      <div class="slot-presets">${presetButtons}</div>
    </section>
    <p class="editor-error" role="alert"></p>
    <div class="choice-actions">
      <button type="button" data-import-new-slot>导入备份文件</button>
      <button type="button" data-close>关闭</button>
    </div>`;

  const listEl = dialog.querySelector('.slot-list');
  const nameInput = dialog.querySelector('[data-new-slot-name]');
  const errorEl = dialog.querySelector('.editor-error');

  function formatTime(ts) {
    if (!Number.isFinite(ts)) return '';
    try { return new Date(ts).toLocaleString(); } catch { return ''; }
  }

  function drawList() {
    const slots = slotStore.list();
    if (!slots.length) {
      listEl.innerHTML = '<p class="slot-empty">当前还没有路线存档槽，请在下方选择一条路线开始，或直接导入备份文件。</p>';
      return;
    }
    listEl.innerHTML = slots.map(slot => {
      const active = slot.id === activeSlotId;
      const peopleText = slot.id === activeSlotId
        ? `${visibleRoster().length} 人`
        : (Number.isInteger(slot.people) ? `${slot.people} 人` : '未统计');
      const timeText = formatTime(slot.updatedAt);
      return `<article class="slot-row${active ? ' is-active' : ''}" data-slot-id="${escapeValue(slot.id)}">
        <div class="slot-meta">
          <strong>${escapeValue(slot.name)}${active ? ' <span class="slot-badge">当前</span>' : ''}</strong>
          <small>${peopleText}${timeText ? ` · ${escapeValue(timeText)}` : ''}</small>
        </div>
        <div class="slot-row-actions">
          ${active ? '' : `<button type="button" class="primary" data-switch-slot="${escapeValue(slot.id)}">切换</button>`}
          ${isSaviorSlot(slot) && active ? `<button type="button" class="primary" data-open-savior>跨线选种</button>` : ''}
          <button type="button" data-rename-slot="${escapeValue(slot.id)}">重命名</button>
          <button type="button" class="danger-text" data-delete-slot="${escapeValue(slot.id)}">删除</button>
        </div>
      </article>`;
    }).join('');
  }

  listEl.addEventListener('click', async event => {
    errorEl.textContent = '';
    const switchBtn = event.target.closest('[data-switch-slot]');
    if (switchBtn) {
      if (switchToSlot(switchBtn.dataset.switchSlot)) dialog.close();
      return;
    }
    if (event.target.closest('[data-open-savior]')) {
      dialog.close();
      openSaviorSeedPicker();
      return;
    }
    const renameBtn = event.target.closest('[data-rename-slot]');
    if (renameBtn) {
      const id = renameBtn.dataset.renameSlot;
      const target = slotStore.list().find(s => s.id === id);
      if (!target) return;
      const nextName = window.prompt('输入新的存档槽名称：', target.name);
      if (nextName === null) return;
      try {
        slotStore.rename(id, nextName);
        drawList();
        render();
      } catch (err) {
        errorEl.textContent = err.message || '重命名失败';
      }
      return;
    }
    const deleteBtn = event.target.closest('[data-delete-slot]');
    if (deleteBtn) {
      const id = deleteBtn.dataset.deleteSlot;
      const target = slotStore.list().find(s => s.id === id);
      if (!target) return;
      if (!await confirmRecordDeletion(`确定删除存档槽「${target.name}」吗？`, '删除', '该槽位内的本地记录将被移除。')) return;
      try {
        const nextId = slotStore.remove(id);
        if (nextId === null) {
          clearActiveSlotToEmpty();
        } else if (id === activeSlotId) {
          switchToSlot(nextId, { saveCurrent: false });
        }
        drawList();
        notify(`已删除存档槽「${target.name}」`);
      } catch (err) {
        errorEl.textContent = err.message || '删除失败';
      }
    }
  });

  dialog.querySelector('.slot-presets').addEventListener('click', event => {
    const btn = event.target.closest('[data-create-preset]');
    if (!btn) return;
    errorEl.textContent = '';
    const presetKey = btn.dataset.createPreset;
    const customName = nameInput.value.trim();
    try {
      const created = createSlotAndSwitch(presetKey, customName);
      dialog.close();
      if (presetKey === 'savior') {
        openSaviorSeedPicker();
      } else {
        notify(`已新建并切换到「${created.name}」`);
      }
    } catch (err) {
      errorEl.textContent = err.message || '新建存档槽失败';
    }
  });

  dialog.querySelector('[data-import-new-slot]').onclick = () => {
    dialog.close();
    chooseImportFile({ asNewSlot: true });
  };
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => retireDialog(dialog), { once: true });
  document.body.append(dialog);
  drawList();
  dialog.showModal();
}

async function openSaviorSeedPicker() {
  const S = window.RiggingSlots;
  const Seed = window.RiggingSeed;
  const A = window.RiggingActions;
  try {
    await Seed.load(seedVersion());
  } catch {
    notify('成长数据读取失败，请重试');
    return;
  }

  saveLocalState(true);
  const allSlots = slotStore.list().map(slot => ({
    ...slot,
    data: slot.id === activeSlotId ? M.normalize(state) : (slotStore.readSlotData(slot.id) || S.blankState(slot.preset))
  }));
  const groups = S.collectCandidates(allSlots, characters, Seed, M, A, activeSlotId);

  const dialog = document.createElement('dialog');
  dialog.className = 'app-dialog savior-picker-dialog';
  dialog.setAttribute('aria-label', '救世主 · 跨线选种');

  if (!groups.length) {
    dialog.innerHTML = `
      <h2>救世主 · 跨线选种</h2>
      <p>其他路线存档槽中还没有已反推出种子的角色。请先在各路线槽记录并反推种子，或导入包含四线数据的备份文件后再来选种。</p>
      <div class="choice-actions"><button type="button" class="primary" data-close>关闭</button></div>`;
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('close', () => retireDialog(dialog), { once: true });
    document.body.append(dialog);
    dialog.showModal();
    return;
  }

  dialog.innerHTML = `
    <div class="savior-head">
      <h2>救世主 · 跨线选种</h2>
      <p class="slot-hint">先为人物设置期望权重与第三部评价职业，再对比各线种子的评级（S/A/B/C/D）；确认继承后仅保留推进后的初始种子、当前等级与所设期望。</p>
    </div>
    <div class="savior-body">
      <aside class="savior-people" aria-label="可选人物列表"></aside>
      <section class="savior-detail" aria-live="polite"></section>
    </div>
    <div class="choice-actions">
      <button type="button" data-close>完成并关闭</button>
    </div>`;

  const peopleEl = dialog.querySelector('.savior-people');
  const detailEl = dialog.querySelector('.savior-detail');
  const growthStats = Seed.internals.game.stats;
  const part3State = { ...M.normalize(state), part3: true };

  // Per-character transient config & evaluation cache during this dialog session.
  const configs = new Map();
  const evalResults = new Map(); // key: `${charId}|${slotId}` -> naturalEvaluation result
  const inheritedFrom = new Map(); // charId -> slotName
  let selectedCharId = groups[0].character.id;
  let activeWorker = null;
  let evalRunId = 0;

  function stopEval() {
    evalRunId++;
    activeWorker?.terminate();
    activeWorker = null;
  }

  function existingSaviorItem(charId) {
    return state.roster.find(item => item.id === charId && !item.deleted) || null;
  }

  function getConfig(group) {
    const id = group.character.id;
    if (configs.has(id)) return configs.get(id);
    const jobs = window.PROFESSIONS.names.filter(job => A.classAllowed(part3State, id, job, true) && Seed.internals.jobOf(job));
    const defaultJob = group.candidates.find(c => c.profession && jobs.includes(c.profession))?.profession
      || jobs.find(j => window.PROFESSIONS.base.includes(j))
      || jobs[0]
      || '';
    const maxStart = Math.max(...group.candidates.map(c => c.level));
    const cfg = {
      weights: Object.fromEntries(STATS.map(stat => [stat, 1])),
      satisfiedPercent: 40,
      excellentPercent: 75,
      profession: defaultJob,
      rideId: '',
      rideLevel: 5,
      endLevel: Math.min(99, Math.max(70, maxStart + 10))
    };
    configs.set(id, cfg);
    return cfg;
  }

  function buildExpectationRule(cfg) {
    return {
      type: 'score',
      weights: Object.fromEntries(STATS.map(stat => [stat, Number(cfg.weights[stat]) || 0])),
      satisfiedPercent: cfg.satisfiedPercent,
      excellentPercent: cfg.excellentPercent
    };
  }

  function drawPeople() {
    peopleEl.innerHTML = groups.map(group => {
      const c = group.character;
      const active = c.id === selectedCharId;
      const existing = existingSaviorItem(c.id);
      const from = inheritedFrom.get(c.id);
      const badge = from
        ? `<span class="slot-badge">已选：${escapeValue(from)}</span>`
        : (existing?.seed ? `<span class="slot-badge muted">已在档</span>` : '');
      return `<button type="button" class="savior-person-btn${active ? ' is-active' : ''}" data-pick-char="${escapeValue(c.id)}">
        <span>${escapeValue(c.name)}</span>
        <small>${group.candidates.length} 条线有种子 ${badge}</small>
      </button>`;
    }).join('');
  }

  function drawDetail(evaluating = false, statusText = '') {
    const group = groups.find(g => g.character.id === selectedCharId) || groups[0];
    const c = group.character;
    const cfg = getConfig(group);
    const jobs = window.PROFESSIONS.names.filter(job => A.classAllowed(part3State, c.id, job, true) && Seed.internals.jobOf(job));
    const rideKind = A.rideKind(part3State, cfg.profession, c.id, true);
    const rideOptions = A.rideOptions(part3State, rideKind, c.id, true);
    if (cfg.rideId && !rideOptions.some(r => r.id === cfg.rideId)) cfg.rideId = '';

    const rule = buildExpectationRule(cfg);
    const ref = M.scoreReference(rule.weights, rule.satisfiedPercent, rule.excellentPercent);

    detailEl.innerHTML = `
      <div class="savior-char-head">
        <h3>${escapeValue(c.name)}</h3>
        <span class="muted">共 ${group.candidates.length} 个候选种子</span>
      </div>
      <div class="savior-config">
        <div class="savior-presets">
          <span>期望权重：</span>
          <button type="button" data-weight-preset="all1">全属性 1 分</button>
          <button type="button" data-weight-preset="physical">物理</button>
          <button type="button" data-weight-preset="magic">魔法</button>
          <button type="button" data-weight-preset="mixed">双刀</button>
          <button type="button" data-weight-preset="shield">物理盾</button>
          <button type="button" data-weight-preset="dual">双防·物</button>
          <button type="button" data-weight-preset="dualMagic">双防·魔</button>
        </div>
        <div class="savior-weights">
          ${STATS.map(stat => `<label><span>${stat}</span><input type="number" min="0" max="100" step="0.5" data-stat-weight="${stat}" value="${cfg.weights[stat]}"></label>`).join('')}
        </div>
        <p class="slot-hint">当前阈值：合格 ≥ ${rule.satisfiedPercent}%（${ref.satisfied}） / 优秀 ≥ ${rule.excellentPercent}%（${ref.excellent}）</p>
        <div class="savior-eval-row">
          <label>第三部评价职业
            <select data-eval-job>${jobs.map(job => `<option value="${escapeValue(job)}" ${job === cfg.profession ? 'selected' : ''}>${escapeValue(job)}</option>`).join('')}</select>
          </label>
          <label>坐骑
            <select data-eval-ride ${rideOptions.length ? '' : 'disabled'}>
              <option value="">无坐骑</option>
              ${rideOptions.map(r => `<option value="${escapeValue(r.id)}" ${r.id === cfg.rideId ? 'selected' : ''}>${escapeValue(r.name)}</option>`).join('')}
            </select>
          </label>
          <label>友好阶段
            <select data-eval-friend ${cfg.rideId ? '' : 'disabled'}>
              ${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${n === cfg.rideLevel ? 'selected' : ''}>${n}</option>`).join('')}
            </select>
          </label>
          <label>评价终点 LV
            <input type="number" min="2" max="99" step="1" data-eval-end value="${cfg.endLevel}">
          </label>
          <button type="button" class="primary" data-run-compare ${evaluating ? 'disabled' : ''}>${evaluating ? '评价中…' : '评价对比各线种子'}</button>
        </div>
        ${statusText ? `<p class="slot-hint">${escapeValue(statusText)}</p>` : ''}
      </div>
      <div class="savior-candidates">
        ${group.candidates.map(cand => {
          const result = evalResults.get(`${c.id}|${cand.slotId}`);
          const gradeMarkup = result
            ? `<div class="savior-grade">
                <strong class="grade-tier grade-${result.overall.tier || 'none'}">${result.overall.tier || '—'}</strong>
                <span>总体优于 ${result.overall.percentile.toFixed(1)}% · 合格 ${result.overall.pass}/${result.overall.count} · 优秀 ${result.overall.excellent}/${result.overall.count} · 总分 ${result.overall.score.toFixed(1)}（均值 ${result.overall.expectedScore.toFixed(1)}）</span>
                <small>45 级前：${result.pre.tier || '—'} · 46 级后：${result.post.tier || '—'}</small>
              </div>`
            : `<p class="slot-hint">设置期望与评价职业后，点击「评价对比各线种子」查看 S/A/B/C/D 评级。</p>`;
          return `<article class="savior-candidate">
            <div class="savior-cand-head">
              <strong>${escapeValue(cand.slotName)}</strong>
              <span>当前 LV ${cand.level} · 起点种子 <code>${cand.seed}</code></span>
              <button type="button" class="primary" data-inherit-slot="${escapeValue(cand.slotId)}">继承此种子</button>
            </div>
            ${gradeMarkup}
          </article>`;
        }).join('')}
      </div>`;
  }

  async function runComparison(group) {
    stopEval();
    const runId = ++evalRunId;
    const c = group.character;
    const cfg = getConfig(group);
    const rule = buildExpectationRule(cfg);
    if (!Object.values(rule.weights).some(v => v > 0)) {
      drawDetail(false, '请至少为一项属性设置大于 0 的权重。');
      return;
    }
    const sp = rule.satisfiedPercent, ep = rule.excellentPercent;
    const ref = M.scoreReference(rule.weights, sp, ep);
    const weightsArr = growthStats.map(stat => rule.weights[stat] || 0);
    const jobs = window.PROFESSIONS.names.filter(job => A.classAllowed(part3State, c.id, job, true) && Seed.internals.jobOf(job));
    const base = jobs.find(job => window.PROFESSIONS.base.includes(job)) || cfg.profession;
    const ride = cfg.rideId ? { id: cfg.rideId, level: cfg.rideLevel } : null;

    drawDetail(true, `正在对比 ${c.name} 的 ${group.candidates.length} 条路线种子…`);

    for (let idx = 0; idx < group.candidates.length; idx++) {
      if (runId !== evalRunId) return;
      const cand = group.candidates[idx];
      const end = Math.min(99, Math.max(cand.level + 1, Number(cfg.endLevel) || 70));
      const events = Array.from({ length: end - cand.level }, (_, n) =>
        Seed.internals.eventOf(part3State, c, { level: cand.level + n, part3: true, profession: cfg.profession, ride })
      );
      const baseEvents = Array.from({ length: end - cand.level }, (_, n) =>
        Seed.internals.eventOf(part3State, c, { level: cand.level + n, part3: true, profession: base, ride: null })
      );
      const payload = {
        mode: 'natural',
        seed: cand.seed,
        start: cand.level,
        end,
        join: 1,
        route: [{ profession: cfg.profession, ride, from: cand.level, early: cand.level, unlocked: true, events }],
        civilian: { profession: base, events: baseEvents },
        weights: weightsArr,
        satisfied: ref.satisfied,
        excellent: ref.excellent
      };
      try {
        const result = await new Promise((resolve, reject) => {
          const worker = new Worker('core/evaluation-worker.mjs', { type: 'module' });
          activeWorker = worker;
          worker.onmessage = ({ data }) => {
            if (data.type === 'done') { worker.terminate(); activeWorker = null; resolve(data.result); }
            else if (data.type === 'error') { worker.terminate(); activeWorker = null; reject(Error(data.message)); }
          };
          worker.onerror = err => { worker.terminate(); activeWorker = null; reject(Error(err.message || '评价执行失败')); };
          worker.postMessage({ id: idx + 1, input: payload });
        });
        if (runId !== evalRunId) return;
        evalResults.set(`${c.id}|${cand.slotId}`, result);
        drawDetail(idx + 1 < group.candidates.length, `已完成 ${idx + 1}/${group.candidates.length} 条路线评价…`);
      } catch (err) {
        if (runId !== evalRunId) return;
        drawDetail(false, `评价「${cand.slotName}」失败：${err.message || '未知错误'}`);
        return;
      }
    }
    if (runId === evalRunId) drawDetail(false, `已完成 ${c.name} 全部 ${group.candidates.length} 条路线的种子评级对比。`);
  }

  function applyInheritance(group, slotId) {
    const c = group.character;
    const cand = group.candidates.find(entry => entry.slotId === slotId);
    if (!cand) return;
    const cfg = getConfig(group);
    const rule = buildExpectationRule(cfg);
    if (!Object.values(rule.weights).some(v => v > 0)) {
      drawDetail(false, '请至少为一项属性设置大于 0 的权重后再继承。');
      return;
    }
    const nextItem = S.buildSaviorItem(c.id, {
      seed: cand.seed,
      level: cand.level,
      expectation: rule,
      profession: cfg.profession || null
    }, M);
    state.part3 = true;
    const existingIndex = state.roster.findIndex(item => item.id === c.id);
    if (existingIndex >= 0) state.roster[existingIndex] = nextItem;
    else state.roster.push(nextItem);
    state.selection = state.selection.filter(id => id !== c.id);
    inheritedFrom.set(c.id, cand.slotName);
    page = 'summary';
    saveLocalState(true);
    render();
    drawPeople();
    notify(`已为 ${c.name} 继承「${cand.slotName}」种子（LV ${cand.level}，种子 ${cand.seed}）`);
  }

  peopleEl.addEventListener('click', event => {
    const btn = event.target.closest('[data-pick-char]');
    if (!btn) return;
    stopEval();
    selectedCharId = btn.dataset.pickChar;
    drawPeople();
    drawDetail();
  });

  detailEl.addEventListener('click', event => {
    const group = groups.find(g => g.character.id === selectedCharId);
    if (!group) return;
    const presetBtn = event.target.closest('[data-weight-preset]');
    if (presetBtn) {
      stopEval();
      const key = presetBtn.dataset.weightPreset;
      const cfg = getConfig(group);
      const preset = key === 'all1' ? S.defaultAllOneExpectation(M) : M.scorePreset(key);
      cfg.weights = Object.fromEntries(STATS.map(stat => [stat, preset.weights[stat] || 0]));
      cfg.satisfiedPercent = preset.satisfiedPercent ?? 40;
      cfg.excellentPercent = preset.excellentPercent ?? 75;
      group.candidates.forEach(cand => evalResults.delete(`${group.character.id}|${cand.slotId}`));
      drawDetail();
      return;
    }
    if (event.target.closest('[data-run-compare]')) {
      void runComparison(group);
      return;
    }
    const inheritBtn = event.target.closest('[data-inherit-slot]');
    if (inheritBtn) {
      applyInheritance(group, inheritBtn.dataset.inheritSlot);
    }
  });

  detailEl.addEventListener('change', event => {
    const group = groups.find(g => g.character.id === selectedCharId);
    if (!group) return;
    const cfg = getConfig(group);
    if (event.target.matches('[data-stat-weight]')) {
      cfg.weights[event.target.dataset.statWeight] = Math.max(0, Number(event.target.value) || 0);
    } else if (event.target.matches('[data-eval-job]')) {
      cfg.profession = event.target.value;
    } else if (event.target.matches('[data-eval-ride]')) {
      cfg.rideId = event.target.value;
    } else if (event.target.matches('[data-eval-friend]')) {
      cfg.rideLevel = Number(event.target.value) || 5;
    } else if (event.target.matches('[data-eval-end]')) {
      cfg.endLevel = Math.max(2, Math.min(99, Number(event.target.value) || 70));
    } else return;
    stopEval();
    group.candidates.forEach(cand => evalResults.delete(`${group.character.id}|${cand.slotId}`));
    drawDetail();
  });

  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { stopEval(); retireDialog(dialog); }, { once: true });
  document.body.append(dialog);
  drawPeople();
  drawDetail();
  dialog.showModal();
}
