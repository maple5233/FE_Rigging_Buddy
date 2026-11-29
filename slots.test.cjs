const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function makeStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    keys: () => [...map.keys()]
  };
}

function loadEnv() {
  const sandbox = { window: {}, console, Date, Math, Object, Array, Set, Map, JSON, Number, String, Boolean, Error };
  sandbox.window = sandbox;
  for (const file of ['data/professions.js', 'data/class-rules.js', 'model.js', 'core/actions.js', 'core/slots.js']) {
    vm.runInContext(fs.readFileSync(`${__dirname}/${file}`, 'utf8'), vm.createContext(sandbox), { filename: file });
  }
  const M = sandbox.window.RiggingModel;
  const S = sandbox.window.RiggingSlots;
  const A = sandbox.window.RiggingActions;
  const chars = JSON.parse(fs.readFileSync(`${__dirname}/characters.js`, 'utf8').replace(/^window\.CHARACTERS\s*=\s*/, '').replace(/;\s*$/, ''));
  const charIds = chars.map(c => c.id);
  const validate = raw => M.migrate(raw, charIds);
  return { M, S, A, chars, validate };
}

test('route presets include all 4 protagonists and Savior', () => {
  const { S } = loadEnv();
  assert.deepEqual(
    [...S.ROUTE_PRESETS.map(p => p.name)],
    ['凯伊', '迪特里希', '赛奥多拉', '蕾达', '救世主']
  );
  assert.equal(S.presetOf('savior').part3, true);
  assert.equal(S.presetOf('savior').savior, true);
  assert.equal(S.presetOf('leda').part3, false);
});

test('empty storage creates no default slot until a route is chosen', () => {
  const { M, S, validate } = loadEnv();
  const local = makeStorage();
  const session = makeStorage();
  const store = S.create({ base: 'fresh:save', local: () => local, session: () => session, model: M, validate });
  assert.deepEqual([...store.list()], []);
  assert.equal(store.startId(), null);
  const leda = store.add({ presetKey: 'leda' });
  assert.equal(store.list().length, 1);
  assert.equal(store.list()[0].name, '蕾达');
  assert.equal(store.startId(), leda.id);
  const afterDelete = store.remove(leda.id);
  assert.equal(afterDelete, null);
  assert.deepEqual([...store.list()], []);
  assert.equal(store.startId(), null);
});

test('multi-slot bundle exports all slots in one v3 JSON and restores cleanly', () => {
  const { M, S, validate } = loadEnv();
  const local = makeStorage();
  const session = makeStorage();
  const store = S.create({ base: 'test:save', local: () => local, session: () => session, model: M, validate });

  const baseState = validate({ version: 2, part3: false, route: 'kai', roster: [{ id: 'c001', initialLevel: 5, records: [], seed: { value: 12345 }, expectations: [] }], selection: [], initialLevels: {} });
  local.setItem('test:save', JSON.stringify(M.normalize(baseState)));

  const leda = store.add({ presetKey: 'leda' });
  const savior = store.add({ presetKey: 'savior' });
  assert.equal(store.list().length, 3);
  assert.equal(leda.name, '蕾达');
  assert.equal(savior.name, '救世主');
  assert.equal(savior.data.part3, true);

  const bundle = store.exportBundle(savior.id, savior.data);
  assert.equal(bundle.version, 3);
  assert.equal(bundle.activeSlotId, savior.id);
  assert.equal(bundle.slots.length, 3);
  assert.equal(bundle.slots[0].data.roster[0].seed.value, 12345);

  const local2 = makeStorage();
  const session2 = makeStorage();
  const store2 = S.create({ base: 'test:save', local: () => local2, session: () => session2, model: M, validate });
  const restored = store2.importBundle(bundle);
  assert.equal(restored.activeId, savior.id);
  assert.equal(restored.slots.length, 3);
  assert.equal(store2.readSlotData('main').roster[0].seed.value, 12345);
  assert.throws(() => store2.validateBundle({ version: 3, slots: [] }), /数量无效/);
});

test('advanceCandidate advances past processed forecast rows and buildSaviorItem resets to level, seed, and all-1 expectation', async () => {
  const { M, S, A, chars, validate } = loadEnv();
  const engine = await import('./core/seed-engine.js');
  const game = JSON.parse(fs.readFileSync(`${__dirname}/data/seed-game.json`, 'utf8'));

  // Minimal seedApi wrapper using real queueRows from core/seed.js
  const sandbox = { window: { RiggingModel: M, RiggingActions: A }, console, Map, Set, Array, Object, Number, String, Boolean, JSON, Math };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(`${__dirname}/data/professions.js`, 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(`${__dirname}/data/class-rules.js`, 'utf8'), sandbox);
  const seedSource = fs.readFileSync(`${__dirname}/core/seed.js`, 'utf8');
  const firstPid = Object.keys(game.persons)[0];
  const ctx = {
    window: sandbox.window,
    model: M,
    actions: A,
    game,
    engine,
    jobs: new Map(Object.entries(game.jobs).map(([id, job]) => [job.name, id])),
    personId: () => firstPid,
    ready: () => true,
    eligible: () => true,
    UNCAPPED: 32767,
    MAX_LEVEL: 99,
    rowCount: () => 5,
    statsOf: gains => ({
      stats: M.stats.filter(s => gains[game.stats.indexOf(s)] > 0),
      plus2: M.stats.filter(s => gains[game.stats.indexOf(s)] > 1)
    })
  };
  vm.createContext(ctx);
  vm.runInContext(seedSource.slice(seedSource.indexOf('  function computeGrowth('), seedSource.indexOf('  function prune(')), ctx);

  const cai = chars.find(c => c.name === '凯伊');
  const slotState = validate({
    version: 2,
    part3: false,
    route: 'kai',
    roster: [{
      id: cai.id,
      initialLevel: 10,
      initialProfession: '士兵',
      records: [],
      seed: { value: 987654, rows: { 0: { status: 'upgraded' }, 1: { status: 'skipped' } } },
      expectations: []
    }],
    selection: [],
    initialLevels: {}
  });
  const seedApi = { ready: () => true, queueRows: ctx.queueRows, internals: { eventOf: ctx.eventOf, engine } };
  const rows = ctx.queueRows(slotState, slotState.roster[0], cai, 3, 3);
  const candidate = S.advanceCandidate(slotState, slotState.roster[0], cai, seedApi, M, A);
  assert.equal(candidate.level, 11);
  assert.equal(candidate.seed, rows[2].seed);
  assert.notEqual(candidate.seed, 987654);

  const saviorItem = S.buildSaviorItem(cai.id, { seed: candidate.seed, level: candidate.level }, M);
  assert.equal(saviorItem.initialLevel, 11);
  assert.equal(saviorItem.seed.value, candidate.seed);
  assert.deepEqual([...saviorItem.records], []);
  assert.equal(saviorItem.seed.rows, undefined);
  assert.deepEqual(
    [...Object.values(saviorItem.expectations[0].rule.weights)],
    Array(M.stats.length).fill(1)
  );
});
