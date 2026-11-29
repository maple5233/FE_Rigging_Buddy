/* Shared state operations. No DOM, viewport checks, notifications or navigation.
   The application supplies its tracked state; mutation order is intentional. */
window.RiggingActions = (() => {
  const model = window.RiggingModel;
  const catalog = window.PROFESSIONS;
  /* 其他线 in 第1-2部: mounted classes have no ride there, so nothing asks for one or counts one, except for
     the two people who bring their own (Person table field 0x68): 伊欧 with 罗西南 on horse classes and
     亚历珊德拉 with 布克发拉斯 on pegasus classes. They may ride it, at any friendship level, or ride none.
     A saved row uses its own part, independently of the page switch. */
  const OWN_RIDES = { c044: 'RID_ロシナン', c054: 'RID_ブーケパラス' };
  const rideKind = (state, profession, id, part3 = state.part3 === true) => {
    const kind = catalog.mountOf[profession] || null;
    if (!kind || part3 || state.route !== 'other') return kind;
    const own = window.RIDES.byId[OWN_RIDES[id]];
    return own?.kind === kind ? kind : null;
  };
  // The rides a person can pick for a kind; Part 3 mounts, like Part 3 classes, only in Part 3 (the switch's, or a record's own).
  const rideAllowed = (state, ride, kind, id, part3) => ride?.kind === kind && (part3 ||
    (!window.RIDES.part3Only.has(ride.id) && (state.route !== 'other' || ride.id === OWN_RIDES[id])));
  const rideOptions = (state, kind, id, part3 = state.part3 === true) => !kind ? [] : window.RIDES.list.filter(ride => rideAllowed(state, ride, kind, id, part3));
  // A stored ride the person cannot ride right now counts as none.
  const usableRide = (state, ride, kind, id, part3 = state.part3 === true) => ride && kind && rideAllowed(state, window.RIDES.byId[ride.id], kind, id, part3) ? ride : null;
  const classAvailable = (state, name) => state.part3 === true || !catalog.part3Only.has(name);
  /* Whether this person may take this class at all, the one rule for every picker and every suggestion:
     Part 3 classes only in Part 3; in Part 1-2 only 蕾达 (c017) can be 舞者; and the game's own limits
     (data/class-rules.js): someone who cannot change class has only their fixed class, the no-class row is
     平民 or 贵族 by their social status, and gender or person bans (no man is ever 天翼兵). */
  function classAllowed(state, id, name, part3 = state.part3 === true) {
    if (!name) return true;
    if (catalog.dlc.has(name) && state.dlc !== true) return false;
    if (!part3 && catalog.part3Only.has(name)) return false;
    if (!part3 && name === '舞者' && id !== 'c017') return false;
    const rule = window.CLASS_RULES?.[id];
    if (!rule) return true;
    if (rule.fixed) return name === rule.fixed;
    if (catalog.base.includes(name)) return name === rule.base;
    return !rule.excluded?.includes(name);
  }

  function currentProfession(state, item) {
    if (!item) return null;
    if (Object.hasOwn(item, 'pendingProfession') && classAvailable(state, item.pendingProfession)) return item.pendingProfession;
    const latest = model.live(item).findLast(record => classAvailable(state, record.profession));
    if (latest) return latest.profession || null;
    return classAvailable(state, item.initialProfession) ? item.initialProfession || null : null;
  }

  function recentProfessions(state, item, limit = 3, saved = null) {
    if (!item) return [];
    const out = [];
    const push = name => {
      if (!name || out.includes(name) || !catalog.names.includes(name) || !classAllowed(state, item.id, name)) return;
      out.push(name);
    };
    const current = currentProfession(state, item);
    if (Array.isArray(saved)) {
      for (const name of saved) push(name);
      if (current && !out.includes(current) && classAllowed(state, item.id, current)) {
        if (out.length < limit) out.push(current);
        else out[limit - 1] = current;
      }
      return out.slice(0, limit);
    }
    push(current);
    if (out.length < limit && item.seed?.rows) {
      const entries = Object.entries(item.seed.rows)
        .filter(([, row]) => row?.profession)
        .sort((a, b) => Number(b[0]) - Number(a[0]));
      for (const [, row] of entries) { push(row.profession); if (out.length >= limit) break; }
    }
    if (out.length < limit) {
      const live = model.live(item);
      for (let i = live.length - 1; i >= 0 && out.length < limit; i--) push(live[i].profession);
    }
    if (out.length < limit) push(item.initialProfession);
    if (out.length < limit && item.unlockedClasses?.length) {
      for (let i = item.unlockedClasses.length - 1; i >= 0 && out.length < limit; i--) push(item.unlockedClasses[i]);
    }
    return out.slice(0, limit);
  }

  function reorderRecentProfessions(list, fromName, toName) {
    const items = [...(list || [])];
    const from = items.indexOf(fromName), to = items.indexOf(toName);
    if (from < 0 || to < 0 || from === to) return items;
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved);
    return items;
  }

  /* The class a saved record shows. With the switch on 第1-2部, a Part 3 class shows the class before it,
     which is what a 第1-2部 level-up would have inherited; the record keeps its own class. */
  function shownClass(state, item, record) {
    if (state.part3 === true || !catalog.part3Only.has(record.profession)) return { profession: record.profession || null, ride: record.ride || null };
    const live = model.live(item), before = live.slice(0, live.indexOf(record)).findLast(r => !catalog.part3Only.has(r.profession));
    if (before) return { profession: before.profession || null, ride: before.ride || null };
    return { profession: catalog.part3Only.has(item.initialProfession) ? null : item.initialProfession || null, ride: null };
  }

  // Read inheritance without filtering: a temporarily unavailable ride must survive a part/route switch.
  function storedRide(state, id, kind, unsaved) {
    if (!kind) return null;
    if (unsaved && Object.hasOwn(unsaved, kind)) return unsaved[kind];
    const memory = state.rideMemory?.[id];
    if (memory && Object.hasOwn(memory, kind)) return memory[kind];
    const item = state.roster.find(i => i.id === id);
    const latest = item && model.live(item).findLast(r => catalog.mountOf[r.profession] === kind);
    return latest?.ride ? { ...latest.ride } : null;
  }

  const rememberedRide = (state, id, kind, unsaved, part3) => usableRide(state, storedRide(state, id, kind, unsaved), kind, id, part3);

  function rememberRides(state, id, rides) {
    if (!rides || !Object.keys(rides).length) return;
    state.rideMemory ||= {};
    state.rideMemory[id] = { ...state.rideMemory[id], ...model.copy(rides) };
  }

  /* What the seed was found from. A corrected record keeps it in seedInput, so putting the inputs
     back clears the correction and 重新反推 goes dark again. */
  const seedInput = r => ({ profession: r.profession || null, ride: r.ride || null, stats: [...r.stats].sort(), plus2: [...(r.plus2 || [])].sort() });
  function trackSeedInput(item, before, after) {
    if (!item.seed) return;
    // Corrected before this was kept: the original is unknown, so it stays corrected.
    if (before.corrected && !before.seedInput) { after.corrected = true; delete after.calculated; return; }
    const original = before.seedInput || { ...seedInput(before), ...(before.calculated ? { calculated: true } : {}) };
    const { calculated, ...inputs } = original;
    if (JSON.stringify(seedInput(after)) === JSON.stringify(inputs)) {
      delete after.corrected; delete after.seedInput;
      if (calculated) after.calculated = true;
    } else {
      after.corrected = true; after.seedInput = original; delete after.calculated;
    }
  }

  function clearForecastClassOverrides(item, from) {
    const rows = item.seed?.rows;
    if (!rows) return;
    for (const [index, row] of Object.entries(rows)) {
      if (Number(index) < from || (!Object.hasOwn(row, 'profession') && !Object.hasOwn(row, 'ride'))) continue;
      delete row.profession;
      delete row.ride;
      if (!Object.keys(row).length) delete rows[index];
    }
    if (!Object.keys(rows).length) delete item.seed.rows;
  }

  function applyRecordClass(state, item, record, choice, scope) {
    const live = model.live(item), same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const index = live.indexOf(record);
    if (index < 0) return;
    const before = { profession: record.profession ?? null, ride: record.ride ?? null };
    const replaceLaterClasses = scope === 'later' && (choice.reapplyProfession || choice.profession !== shownClass(state, item, record).profession);
    const nextClass = currentProfession(state, item), nextKind = rideKind(state, nextClass, item.id), nextRide = rememberedRide(state, item.id, nextKind);
    const parts = model.recordParts(item);
    const part3Class = catalog.part3Only.has(choice.profession);
    const part3 = parts[index] || (replaceLaterClasses && part3Class);
    const kind = rideKind(state, choice.profession, item.id, part3), ride = usableRide(state, choice.ride && { ...choice.ride }, kind, item.id, part3);
    const targets = [record];
    if (scope === 'later') {
      for (const later of live.slice(index + 1)) {
        if (!replaceLaterClasses && (!same(later.profession, before.profession) || !same(later.ride, before.ride))) break;
        targets.push(later);
      }
    }
    const reachesEnd = targets.at(-1) === live.at(-1);
    const updatedAt = new Date().toISOString();
    for (const [offset, target] of targets.entries()) {
      const targetRide = replaceLaterClasses ? usableRide(state, ride, kind, item.id, parts[index + offset] || part3Class) : ride;
      if (replaceLaterClasses && target.profession === choice.profession && same(target.ride, targetRide)) continue;
      const before = { ...target };
      target.profession = choice.profession ?? null;
      target.ride = targetRide ? { ...targetRide } : null;
      if (replaceLaterClasses && part3Class) target.part3 = true;
      target.updatedAt = updatedAt;
      // Same as editing the record: a changed input is what 重新反推 searches back from.
      trackSeedInput(item, before, target);
    }
    if (!reachesEnd) return;
    if (scope === 'later') {
      if (replaceLaterClasses) {
        delete item.pendingProfession;
        clearForecastClassOverrides(item, 0);
      } else if (item.pendingProfession === before.profession) delete item.pendingProfession;
      if (kind) rememberRides(state, item.id, { [kind]: ride });
    } else {
      // "This one only" on the newest record: what comes next keeps the class it would have had.
      if (nextClass && !Object.hasOwn(item, 'pendingProfession')) item.pendingProfession = nextClass;
      if (nextKind) rememberRides(state, item.id, { [nextKind]: nextRide });
    }
  }

  function draftRule(state, draft) {
    const item = state.roster.find(i => i.id === draft.id);
    return model.ruleAt(item, draft.editIndex === undefined ? model.nextSeq(item) + (draft.queueIndex || 0) : item.records[draft.editIndex].seq);
  }

  function newRecordDraft(state, id) {
    const item = state.roster.find(i => i.id === id);
    const profession = currentProfession(state, item);
    return { id, profession, ride: rememberedRide(state, id, rideKind(state, profession, id)), rides: {}, stats: [], happy: model.evaluate(model.ruleAt(item, model.nextSeq(item)), []), ratingSource: 'auto' };
  }

  function applyDraftRating(state, draft) {
    draft.happy = model.evaluate(draftRule(state, draft), draft.stats, draft.plus2);
    draft.ratingSource = 'auto';
  }

  function saveRecord(state, draft) {
    if (!draft || draft.happy === null) return { saved: false, reason: 'pending' };
    const item = state.roster.find(r => r.id === draft.id);
    const part3 = draft.editIndex === undefined ? state.part3 === true : model.recordParts(item)[model.live(item).indexOf(item.records[draft.editIndex])];
    const kind = rideKind(state, draft.profession, draft.id, part3), ride = usableRide(state, draft.ride && { ...draft.ride }, kind, draft.id, part3);
    const usedRides = kind ? { ...draft.rides, [kind]: ride } : draft.rides;
    if (draft.editIndex === undefined && (model.nextSeq(item) > model.limits.seq || state.roster.reduce((n, r) => n + r.records.length, 0) >= model.limits.records)) {
      return { saved: false, reason: 'limit' };
    }
    // A +2 can only belong to a stat that rose, so a stats edit also drops a stale one.
    const plus2 = (draft.plus2 ?? (draft.editIndex !== undefined ? item.records[draft.editIndex].plus2 : null) ?? []).filter(stat => draft.stats.includes(stat));
    if (draft.editIndex !== undefined) {
      // Editing earlier history does not affect the next record's ride selection.
      if (item.records[draft.editIndex] === model.live(item).at(-1)) rememberRides(state, draft.id, usedRides);
      const saved = { ...item.records[draft.editIndex], profession: draft.profession || null, stats: [...draft.stats], happy: draft.happy, ratingSource: draft.ratingSource || 'auto', ratingPending: false, updatedAt: new Date().toISOString() };
      saved.ride = ride;
      saved.part3 = saved.part3 === true || catalog.part3Only.has(saved.profession);
      if (plus2.length) saved.plus2 = plus2; else delete saved.plus2;
      // After recovery, a changed input is what 重新反推 searches back from.
      trackSeedInput(item, item.records[draft.editIndex], saved);
      item.records[draft.editIndex] = saved;
    } else {
      rememberRides(state, draft.id, usedRides);
      // Only the switch writes the label. A lock from an earlier 已升级 stays derived, so removing that mark undoes it.
      item.records.push({ id: model.uid(), seq: model.nextSeq(item), profession: draft.profession || null, ride, stats: [...draft.stats], ...(plus2.length ? { plus2 } : {}), part3: state.part3 === true || catalog.part3Only.has(draft.profession), status: 'normal', deleted: false, happy: draft.happy, ratingSource: draft.ratingSource || 'auto', createdAt: new Date().toISOString() });
    }
    if (draft.editIndex === undefined) delete item.pendingProfession;
    return { saved: true, item };
  }

  function nextRecordStatus(record) {
    const order = record.happy === true && !record.ratingPending
      ? ['normal', 'upgraded', 'skipped'] : ['normal', 'skipped', 'upgraded'];
    return order[(order.indexOf(record.status || 'normal') + 1) % order.length];
  }

  function canProcessAttempt(item, queued, target) {
    const processed = status => status === 'upgraded' || status === 'skipped';
    const live = model.live(item);
    if (!queued) {
      if (!target) return false;
      if (processed(target.status)) return true;
      const pos = live.indexOf(target);
      return pos >= 0 && live.slice(0, pos).every(r => processed(r.status));
    }
    if (!Number.isInteger(target) || target < 0) return false;
    if (processed(item.seed?.rows?.[target]?.status)) return true;
    if (!live.every(r => processed(r.status))) return false;
    for (let i = 0; i < target; i++) {
      if (!processed(item.seed?.rows?.[i]?.status)) return false;
    }
    return true;
  }

  function cycleRecordStatus(record, item) {
    const next = nextRecordStatus(record);
    if (record.status === 'skipped' && item) revertSkipUnlock(item, record);
    // An explicit upgrade retains the effective story part when an earlier mark is removed.
    if (next === 'upgraded' && item && model.recordParts(item)[model.live(item).indexOf(record)]) record.part3 = true;
    record.status = next;
  }

  function softDelete(state, objects) {
    const batch = model.uid(), at = new Date().toISOString();
    state.deletionCounter = state.roster.flatMap(i => [i, ...i.records]).reduce((max, o) => Math.max(max, Number(o.deletionOrder) || 0), Number(state.deletionCounter) || 0) + 1;
    objects.filter(o => !o.deleted).forEach(o => { o.deleted = true; o.deletedAt = at; o.deletionBatch = batch; o.deletionOrder = state.deletionCounter; });
  }

  function undoDelete(items) {
    const deleted = items.flatMap(item => [item, ...item.records]).filter(o => o.deleted);
    const latest = deleted.reduce((best, o) => !best || (o.deletionOrder || 0) > (best.deletionOrder || 0) || ((o.deletionOrder || 0) === (best.deletionOrder || 0) && (o.deletedAt || '') >= (best.deletedAt || '')) ? o : best, null);
    if (!latest) return false;
    const batch = latest.deletionBatch;
    deleted.filter(o => batch ? o.deletionBatch === batch : o === latest).forEach(o => { o.deleted = false; delete o.deletedAt; delete o.deletionBatch; });
    return true;
  }

  // Return a move plan first, so the UI can capture geometry before committing it.
  function planMove(list, ids, targetId, after = false) {
    const getId = x => typeof x === 'string' ? x : x.id;
    if (ids.includes(targetId) || !list.some(x => getId(x) === targetId)) return null;
    const moved = list.filter(x => ids.includes(getId(x))), remaining = list.filter(x => !ids.includes(getId(x)));
    const targetIndex = remaining.findIndex(x => getId(x) === targetId);
    remaining.splice(targetIndex + (after ? 1 : 0), 0, ...moved);
    if (remaining.every((item, index) => getId(item) === getId(list[index]))) return null;
    return { moved, remaining };
  }

  function setCurrentProfession(state, item, profession, ride, forecast = []) {
    if (!catalog.names.includes(profession) || !classAllowed(state,item.id,profession)) return false;
    const part3Class=catalog.part3Only.has(profession), kind=rideKind(state,profession,item.id);
    ride=usableRide(state,ride,kind,item.id);
    item.pendingProfession=profession;
    if(kind) rememberRides(state,item.id,{[kind]:ride});
    if(!item.seed) return true;
    const processed=row=>row.status==='upgraded'||row.status==='skipped';
    item.seed.rows ||= {};
    const rows=item.seed.rows;
    for(const row of Object.values(rows)) if(!processed(row)) {delete row.profession;delete row.ride;}
    // Fixed class/ride boundaries keep confirmed attempts intact while the new default flows into future rows.
    for(const row of forecast) {
      if(processed(row)) {
        Object.assign(rows[row.index] ||= {},{profession:row.profession,ride:model.copy(row.ride ?? null),part3:row.part3});
        const next=rows[row.index+1] ||= {};
        if(!processed(next)) Object.assign(next,{profession,ride:model.copy(ride)});
      } else if(part3Class && !row.part3) (rows[row.index] ||= {}).part3=true;
    }
    return true;
  }

  function setCurrentLevel(item, level) {
    if (!Number.isInteger(level) || level < 1 || level > 99) throw Error('当前等级须为 1 至 99 的整数');
    const upgrades = model.currentLevel({ ...item, initialLevel: 1 }) - 1;
    const initial = level - upgrades;
    if (initial < 1) throw Error(`已标记 ${upgrades} 次升级，当前等级至少应为 ${upgrades + 1}`);
    item.initialLevel = initial;
  }

  function rewindProgress(item, index, queued) {
    if (!Number.isInteger(index) || index < 0) return false;
    const target = queued ? item.seed?.rows?.[index] : item.records[index];
    if (!target || !['upgraded','skipped'].includes(target.status)) return false;
    const rows = Object.entries(item.seed?.rows || {}).filter(([n]) => !queued || Number(n) >= index).sort((a,b) => Number(b[0])-Number(a[0]));
    for (const [,row] of rows) { revertSkipUnlock(item,row); delete row.status; }
    if (!queued) for (const record of item.records.slice(index).reverse()) {
      revertSkipUnlock(item,record);
      record.status = 'normal';
    }
    return true;
  }

  function restartCharacter(state, item, { level, profession, ride, rule = model.ruleAt(item,model.nextSeq(item)) }) {
    if (!Number.isInteger(level) || level < 1 || level > 99) throw Error('当前等级须在 1 至 99 之间');
    const expectation = model.copy(rule);
    const kind = catalog.mountOf[profession];
    if (kind) rememberRides(state,item.id,{[kind]:ride ?? null});
    item.initialLevel = level;
    item.initialProfession = profession || null;
    item.records = [];
    item.expectations = expectation ? [{from:1,rule:expectation}] : [];
    delete item.pendingProfession;
    // Restarting observation does not undo qualifications already acquired in the game.
    delete item.seed;
    delete item.examRange;
  }

  function sortByClass(state, items) {
    const order = new Map(catalog.sortGroups.flatMap((group, family) => group.names.map((name, job) => [name, [family, job]])));
    return items.map((item, index) => ({ item, index, key:order.get(currentProfession(state,item)) || [99,99] }))
      .sort((a,b) => a.key[0]-b.key[0] || a.key[1]-b.key[1] || a.index-b.index).map(entry=>entry.item);
  }

  function setExpectations(items, rule, includeHistory, overwrite) {
    for (const item of items) {
      model.setRule(item, model.nextSeq(item), rule, includeHistory);
      if (includeHistory) for (const record of model.live(item)) {
        const result = model.evaluate(rule, record.stats, record.plus2);
        if (record.ratingSource !== 'auto' && !overwrite) continue;
        if (result === null) record.ratingPending = true;
        else { delete record.ratingPending; record.happy = result; }
        record.ratingSource = 'auto';
      }
    }
  }

  /* 考试推荐: whether the person has passed this class's exam. 平民/贵族 always count; every other class,
     the current one too, is marked by hand. The list is optional and left out when empty. */
  const classUnlocked = (item, name) => catalog.base.includes(name) || Boolean(item.unlockedClasses?.includes(name));
  function setClassUnlocked(item, name, unlocked) {
    if (catalog.base.includes(name) || classUnlocked(item, name) === unlocked) return false;
    const list = (item.unlockedClasses || []).filter(entry => entry !== name);
    if (unlocked) list.push(name);
    if (list.length) item.unlockedClasses = list; else delete item.unlockedClasses;
    if (!unlocked) {
      // A manual lock ends the old skip's ownership, even if the class is unlocked again later.
      for (const record of item.records) {
        if (record.skipUnlockedProfession === name) delete record.skipUnlockedProfession;
      }
      for (const row of Object.values(item.seed?.rows || {})) {
        if (row.skipUnlockedProfession === name) delete row.skipUnlockedProfession;
      }
    }
    return true;
  }

  function revertSkipUnlock(item, attempt) {
    const name = attempt.skipUnlockedProfession;
    if (!name) return;
    delete attempt.skipUnlockedProfession;
    setClassUnlocked(item, name, false);
  }

  /* 考试推荐's level range for a person. Only an end the user moved off the full range is kept, so the range
     follows new 已升级 marks and the level cap where the user left it alone; nothing moved, nothing stored. */
  function setExamRange(item, { from, to }, { min, max }) {
    const range = {};
    if (from !== min) range.from = from;
    if (to !== max) range.to = to;
    if (Object.keys(range).length) item.examRange = range; else delete item.examRange;
  }

  return { classAvailable, classAllowed, classUnlocked, setClassUnlocked, revertSkipUnlock, setExamRange, currentProfession, recentProfessions, reorderRecentProfessions, shownClass, rideKind, rideOptions, usableRide, storedRide, rememberedRide, rememberRides, applyRecordClass, clearForecastClassOverrides,
    draftRule, newRecordDraft, applyDraftRating, saveRecord, nextRecordStatus, canProcessAttempt, cycleRecordStatus,
    softDelete, undoDelete, planMove, setCurrentProfession, setCurrentLevel, rewindProgress, restartCharacter, sortByClass, setExpectations };
})();
