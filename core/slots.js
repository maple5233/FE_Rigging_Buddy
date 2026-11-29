/* Multi-route save slots and single-file bundle backup (version 3).
   Runtime stores each slot under its own localStorage key so per-click writes stay fast;
   export/import packs all slots and shared templates into one JSON file. */
window.RiggingSlots = (() => {
  const MAIN = 'main';
  const NAME_LIMIT = 40;
  const MAX_SLOTS = 20;

  const ROUTE_PRESETS = Object.freeze([
    Object.freeze({ key: 'kai', name: '凯伊', part3: false, route: 'kai', savior: false }),
    Object.freeze({ key: 'dietrich', name: '迪特里希', part3: false, route: 'other', savior: false }),
    Object.freeze({ key: 'theodora', name: '赛奥多拉', part3: false, route: 'other', savior: false }),
    Object.freeze({ key: 'leda', name: '蕾达', part3: false, route: 'other', savior: false }),
    Object.freeze({ key: 'savior', name: '救世主', part3: true, route: 'kai', savior: true })
  ]);

  const PRESET_BY_KEY = Object.fromEntries(ROUTE_PRESETS.map(p => [p.key, p]));

  function presetOf(key) {
    return key && PRESET_BY_KEY[key] ? PRESET_BY_KEY[key] : null;
  }

  function defaultAllOneExpectation(model) {
    return {
      type: 'score',
      weights: Object.fromEntries(model.stats.map(stat => [stat, 1])),
      satisfiedPercent: 40,
      excellentPercent: 75
    };
  }

  function blankState(presetKey = null) {
    const preset = presetOf(presetKey);
    return {
      version: 2,
      part3: preset ? preset.part3 : false,
      route: preset ? preset.route : 'kai',
      roster: [],
      selection: [],
      initialLevels: {}
    };
  }

  function isBundle(raw) {
    return Boolean(raw && typeof raw === 'object' && !Array.isArray(raw) && raw.version === 3 && Array.isArray(raw.slots));
  }

  function validSlotId(id) {
    return id === MAIN || (typeof id === 'string' && /^[a-z0-9_-]{1,32}$/i.test(id));
  }

  function mergeTemplates(...lists) {
    const map = new Map();
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const tpl of list) {
        if (tpl && typeof tpl.id === 'string' && !map.has(tpl.id)) map.set(tpl.id, tpl);
      }
    }
    return [...map.values()];
  }

  function create({ base, local, session, model, validate }) {
    const indexKey = `${base}:slots`;
    const templatesKey = `${base}:templates`;
    const activeKey = `${base}:active-slot`;
    const keyOf = id => id === MAIN ? base : `${base}:slot:${id}`;
    const draftKeyOf = id => `${keyOf(id)}:record-draft`;

    function freeName(slots, preferred = '', exceptId = null) {
      const taken = new Set(slots.filter(s => s.id !== exceptId).map(s => s.name));
      const baseName = String(preferred || '').trim().slice(0, NAME_LIMIT);
      if (baseName && !taken.has(baseName)) return baseName;
      if (baseName) {
        for (let n = 2; n < 100; n++) {
          const candidate = `${baseName} ${n}`.slice(0, NAME_LIMIT);
          if (!taken.has(candidate)) return candidate;
        }
      }
      let n = 1;
      while (taken.has(`存档${n}`)) n++;
      return `存档${n}`;
    }

    function parseIndex(text) {
      if (typeof text !== 'string') return null;
      try {
        const data = JSON.parse(text);
        if (!data || !Array.isArray(data.slots)) return null;
        const seen = new Set();
        const slots = [];
        for (const entry of data.slots) {
          if (!entry || !validSlotId(entry.id) || seen.has(entry.id)) continue;
          seen.add(entry.id);
          const preset = presetOf(entry.preset)?.key || null;
          slots.push({
            id: entry.id,
            name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim().slice(0, NAME_LIMIT) : '',
            preset,
            updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : null,
            people: Number.isSafeInteger(entry.people) && entry.people >= 0 ? entry.people : null
          });
        }
        if (!slots.length) return null;
        slots.forEach(s => { if (!s.name) s.name = freeName(slots, presetOf(s.preset)?.name || '', s.id); });
        return { slots, last: slots.some(s => s.id === data.last) ? data.last : slots[0].id };
      } catch {
        return null;
      }
    }

    function readIndex() {
      try { return parseIndex(local().getItem(indexKey)); } catch { return null; }
    }

    function hasLegacyData() {
      try {
        const text = local().getItem(base);
        if (!text) return false;
        const parsed = JSON.parse(text);
        return Boolean(parsed && Array.isArray(parsed.roster) && parsed.roster.length > 0);
      } catch {
        return false;
      }
    }

    function list(index = readIndex()) {
      if (index) return index.slots;
      return hasLegacyData() ? [{ id: MAIN, name: '存档1', preset: null, updatedAt: null, people: null }] : [];
    }

    function writeIndex(change, seedMeta) {
      const existing = readIndex();
      const current = existing || {
        slots: hasLegacyData() ? [{ id: MAIN, name: '存档1', preset: null, updatedAt: Date.now(), people: null, ...(seedMeta || {}) }] : [],
        last: hasLegacyData() ? MAIN : null
      };
      const next = change(current) || current;
      local().setItem(indexKey, JSON.stringify(next));
      return next;
    }

    function startId() {
      const slots = list();
      if (!slots.length) return null;
      let id = null;
      try { id = session().getItem(activeKey); } catch { id = null; }
      if (slots.some(s => s.id === id)) return id;
      const index = readIndex();
      return index?.last && slots.some(s => s.id === index.last) ? index.last : slots[0].id;
    }

    function remember(id) {
      try { session().setItem(activeKey, id); } catch { /* Session storage is optional. */ }
    }

    function readSharedTemplates() {
      try {
        const raw = JSON.parse(local().getItem(templatesKey) || '[]');
        return Array.isArray(raw) ? raw : [];
      } catch {
        return [];
      }
    }

    function writeSharedTemplates(templates) {
      if (!Array.isArray(templates)) return;
      try { local().setItem(templatesKey, JSON.stringify(templates)); } catch { /* Optional cache. */ }
    }

    function readSlotData(id) {
      try {
        const text = local().getItem(keyOf(id));
        if (!text) return null;
        return validate(JSON.parse(text));
      } catch {
        return null;
      }
    }

    function newId(slots, presetKey = null) {
      if (presetKey && !slots.some(s => s.id === presetKey)) return presetKey;
      let id;
      do { id = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`; } while (slots.some(s => s.id === id));
      return id;
    }

    function add({ presetKey = null, name = '', data = null, seedMeta = null } = {}) {
      const slots = list();
      if (slots.length >= MAX_SLOTS) throw Error(`最多支持 ${MAX_SLOTS} 个存档槽`);
      const preset = presetOf(presetKey);
      const id = newId(slots, preset?.key || null);
      const slotName = freeName(slots, name || preset?.name || '');
      const payload = validate(data ? model.copy(data) : blankState(preset?.key || null));
      const normalized = model.normalize(payload);
      local().setItem(keyOf(id), JSON.stringify(normalized));
      const people = normalized.roster.filter(item => !item.deleted).length;
      writeIndex(index => {
        index.slots.push({ id, name: slotName, preset: preset?.key || null, updatedAt: Date.now(), people });
        index.last = id;
        return index;
      }, seedMeta);
      remember(id);
      return { id, name: slotName, preset: preset?.key || null, data: payload };
    }

    function rename(id, name, presetKey) {
      const slots = list();
      const target = slots.find(s => s.id === id);
      if (!target) throw Error('找不到目标存档槽');
      const cleaned = String(name || '').trim().slice(0, NAME_LIMIT);
      if (!cleaned) throw Error('存档名称不能为空');
      writeIndex(index => {
        const slot = index.slots.find(s => s.id === id);
        if (slot) {
          slot.name = cleaned;
          if (presetKey !== undefined) slot.preset = presetOf(presetKey)?.key || null;
          slot.updatedAt = Date.now();
        }
        return index;
      });
    }

    function remove(id) {
      const slots = list();
      if (!slots.some(s => s.id === id)) throw Error('找不到目标存档槽');
      local().removeItem(keyOf(id));
      local().removeItem(draftKeyOf(id));
      const remaining = slots.filter(s => s.id !== id);
      if (!remaining.length) {
        local().removeItem(indexKey);
        try { session().removeItem(activeKey); } catch { /* Optional. */ }
        return null;
      }
      let nextId = null;
      writeIndex(index => {
        index.slots = remaining;
        if (index.last === id) index.last = remaining[0].id;
        nextId = index.last;
        return index;
      });
      remember(nextId);
      return nextId;
    }

    function activate(id) {
      const slots = list();
      if (!slots.some(s => s.id === id)) throw Error('找不到目标存档槽');
      remember(id);
      if (readIndex()) {
        writeIndex(index => { index.last = id; return index; });
      }
      return id;
    }

    function touch(id, stateData) {
      if (!readIndex()) return;
      const people = Array.isArray(stateData?.roster) ? stateData.roster.filter(item => !item.deleted).length : null;
      try {
        writeIndex(index => {
          const slot = index.slots.find(s => s.id === id);
          if (slot) {
            slot.updatedAt = Date.now();
            if (people !== null) slot.people = people;
          }
          return index;
        });
      } catch { /* Non-fatal index metadata update. */ }
    }

    function validateBundle(raw) {
      if (!isBundle(raw)) throw Error('多存档备份格式无效');
      if (!raw.slots.length || raw.slots.length > MAX_SLOTS) throw Error('存档槽数量无效');
      const seen = new Set();
      const slots = [];
      for (const entry of raw.slots) {
        if (!entry || typeof entry !== 'object' || !validSlotId(entry.id) || seen.has(entry.id)) {
          throw Error('存档槽标识无效或重复');
        }
        seen.add(entry.id);
        const preset = presetOf(entry.preset)?.key || null;
        const name = typeof entry.name === 'string' && entry.name.trim()
          ? entry.name.trim().slice(0, NAME_LIMIT)
          : (presetOf(preset)?.name || `存档${slots.length + 1}`);
        const data = validate(model.copy(entry.data));
        slots.push({
          id: entry.id,
          name,
          preset,
          updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : Date.now(),
          data
        });
      }
      const activeSlotId = slots.some(s => s.id === raw.activeSlotId) ? raw.activeSlotId : slots[0].id;
      const sharedTemplates = Array.isArray(raw.shared?.expectationTemplates) ? raw.shared.expectationTemplates : [];
      return { version: 3, activeSlotId, shared: { expectationTemplates: sharedTemplates }, slots };
    }

    function exportBundle(currentId, currentState) {
      const slots = list();
      const normalizedCurrent = model.normalize(currentState);
      if (!slots.length) {
        const fallbackId = currentId || MAIN;
        return {
          version: 3,
          activeSlotId: fallbackId,
          shared: { expectationTemplates: mergeTemplates(readSharedTemplates(), normalizedCurrent.expectationTemplates) },
          slots: [{ id: fallbackId, name: '存档1', preset: null, updatedAt: Date.now(), data: normalizedCurrent }]
        };
      }
      const templatesList = [readSharedTemplates(), normalizedCurrent.expectationTemplates];
      const outSlots = slots.map(slot => {
        const data = slot.id === currentId
          ? normalizedCurrent
          : model.normalize(readSlotData(slot.id) || blankState(slot.preset));
        if (data.expectationTemplates?.length) templatesList.push(data.expectationTemplates);
        return {
          id: slot.id,
          name: slot.name,
          preset: slot.preset || null,
          updatedAt: slot.updatedAt || Date.now(),
          data
        };
      });
      return {
        version: 3,
        activeSlotId: outSlots.some(s => s.id === currentId) ? currentId : outSlots[0].id,
        shared: { expectationTemplates: mergeTemplates(...templatesList) },
        slots: outSlots
      };
    }

    function importBundle(raw) {
      const bundle = validateBundle(raw);
      const previousSlots = list();
      const nextIds = new Set(bundle.slots.map(s => s.id));
      for (const old of previousSlots) {
        if (!nextIds.has(old.id)) {
          local().removeItem(keyOf(old.id));
          local().removeItem(draftKeyOf(old.id));
        }
      }
      const mergedTemplates = mergeTemplates(
        readSharedTemplates(),
        bundle.shared.expectationTemplates,
        ...bundle.slots.map(s => s.data.expectationTemplates)
      );
      if (mergedTemplates.length) writeSharedTemplates(mergedTemplates);
      const indexSlots = [];
      let activeData = null;
      for (const slot of bundle.slots) {
        const normalized = model.normalize(slot.data);
        local().setItem(keyOf(slot.id), JSON.stringify(normalized));
        indexSlots.push({
          id: slot.id,
          name: slot.name,
          preset: slot.preset || null,
          updatedAt: slot.updatedAt || Date.now(),
          people: normalized.roster.filter(item => !item.deleted).length
        });
        if (slot.id === bundle.activeSlotId) activeData = slot.data;
      }
      local().setItem(indexKey, JSON.stringify({ slots: indexSlots, last: bundle.activeSlotId }));
      remember(bundle.activeSlotId);
      return { activeId: bundle.activeSlotId, activeData, slots: indexSlots };
    }

    return {
      keyOf,
      draftKeyOf,
      list,
      startId,
      remember,
      readSharedTemplates,
      writeSharedTemplates,
      readSlotData,
      add,
      rename,
      remove,
      activate,
      touch,
      validateBundle,
      exportBundle,
      importBundle
    };
  }

  /* Advance a character's seed past all processed forecast rows (upgraded / skipped) so the
     Savior slot receives the exact seed at the character's current level. */
  function advanceCandidate(slotState, item, character, seedApi, model, actions) {
    if (!item || item.deleted || !item.seed || !Number.isInteger(item.seed.value)) return null;
    const level = model.currentLevel(item);
    if (!Number.isInteger(level) || level < 1 || level >= 99) return null;
    const savedRows = item.seed.rows || {};
    const processedIndices = Object.entries(savedRows)
      .filter(([, row]) => row && (row.status === 'upgraded' || row.status === 'skipped'))
      .map(([idx]) => Number(idx))
      .filter(Number.isInteger);
    const maxProcessed = processedIndices.length ? Math.max(...processedIndices) : -1;
    let seed = item.seed.value;
    if (maxProcessed >= 0 && seedApi?.ready?.()) {
      const rows = seedApi.queueRows(slotState, item, character, maxProcessed + 2, maxProcessed + 2);
      const nextRow = rows[maxProcessed + 1];
      if (nextRow && Number.isInteger(nextRow.seed)) {
        seed = nextRow.seed;
      } else if (rows.length) {
        const last = rows[rows.length - 1];
        const event = seedApi.internals?.eventOf?.(slotState, character, last);
        if (event && seedApi.internals?.engine?.simulateLevel) {
          seed = seedApi.internals.engine.simulateLevel(last.seed, event).next;
        }
      }
    }
    return {
      id: item.id,
      seed,
      level,
      profession: actions?.currentProfession ? actions.currentProfession(slotState, item) : (item.initialProfession || null)
    };
  }

  function collectCandidates(slotsWithData, characters, seedApi, model, actions, excludeSlotId = null) {
    const byChar = new Map();
    const charById = new Map(characters.map(c => [c.id, c]));
    for (const slot of slotsWithData) {
      if (!slot || slot.id === excludeSlotId || !slot.data?.roster) continue;
      if (slot.preset === 'savior') continue;
      for (const item of slot.data.roster) {
        const character = charById.get(item.id);
        if (!character || character.removed) continue;
        const advanced = advanceCandidate(slot.data, item, character, seedApi, model, actions);
        if (!advanced) continue;
        if (!byChar.has(item.id)) byChar.set(item.id, { character, candidates: [] });
        byChar.get(item.id).candidates.push({
          slotId: slot.id,
          slotName: slot.name,
          preset: slot.preset || null,
          ...advanced
        });
      }
    }
    return [...byChar.values()];
  }

  function buildSaviorItem(id, { seed, level, expectation = null, profession = null }, model) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0x7fffffff) throw Error('继承种子无效');
    if (!Number.isInteger(level) || level < 1 || level > 99) throw Error('继承等级无效');
    const rule = expectation ? model.copy(expectation) : defaultAllOneExpectation(model);
    return {
      id,
      initialLevel: level,
      initialProfession: profession || null,
      deleted: false,
      records: [],
      seed: { value: seed },
      expectations: [{ fromSeq: 1, rule }]
    };
  }

  return {
    MAIN,
    ROUTE_PRESETS,
    presetOf,
    defaultAllOneExpectation,
    blankState,
    isBundle,
    create,
    advanceCandidate,
    collectCandidates,
    buildSaviorItem
  };
})();
