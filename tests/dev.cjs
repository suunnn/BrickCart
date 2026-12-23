const vm = require('node:vm');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const code = fs.readFileSync('src/dev.js', 'utf8');
const controls = {
  devState: {},
  probe: {},
  review: { open: false },
  confirmReview: { open: false },
  clearReview: { open: false },
  shopDialog: { open: false },
  catalogDialog: { open: false },
};
const state = {};
const jobs = [];
const sent = [];
const revision = '1234567890abcdef';
let ticket = { revision };
let poll;
let installed;
const context = {
  document: {
    addEventListener() {},
    querySelector(selector) {
      return selector === 'main' ? controls : null;
    },
  },
  $: (x) => controls[x],
  brickReady: true,
  brickRevision: revision,
  shopHost: 'shop123456789.taobao.com',
  busy: false,
  stopped: false,
  worker: 77,
  lastPreview: null,
  activeJob: '',
  visible: () => [],
  rows: [],
  draw() {},
  msg() {},
  assertRunning() {},
  save: async () => jobs.push('save'),
  chrome: {
    runtime: {
      getURL: (s) => 'chrome-extension://test/' + s,
      reload: () => jobs.push('reload'),
      onInstalled: { addListener: (fn) => (installed = fn) },
    },
    action: { onClicked: { addListener() {} } },
    tabs: {
      getCurrent: async () => ({ active: true }),
      query: async () => [],
      create: async () => jobs.push('reopen'),
    },
    storage: {
      local: {
        get: async () => state,
        set: async (v) => Object.assign(state, v),
        remove: async (k) => delete state[k],
      },
    },
  },
  partMatch: () => true,
  units: () => 204,
  searchShop: async (r) => ({ items: [{ title: r.p, id: '12345678' }] }),
  visit: async () => {},
  itemURL: () => '',
  stripBadge: (x) => x,
  send: async (task, r) => {
    jobs.push(task);
    assert.equal(r.id, '12345678');
    if (task === 'read') {
      return { shop: true, title: '2780', groups: [[{ label: '摩擦销-紧栓1个', on: true }]] };
    }
    assert.equal(task, 'prepare');
    assert(r.previewOnly);
    assert.equal(r.qty, 204);
    return { observed: '204', ready: true };
  },
  fetch: async (u, opts) => {
    if (u.startsWith('chrome-extension:')) {
      return { ok: true, json: async () => ticket };
    }
    assert(u.startsWith('http://127.0.0.1:50000/'));
    sent.push(JSON.parse(opts.body));
    return { ok: true };
  },
  setInterval(fn) {
    poll = fn;
  },
};
(async () => {
  vm.createContext(context);
  vm.runInContext(code, context);
  await new Promise((resolve) => setImmediate(resolve));
  assert(controls.devState.textContent.includes('通过'));
  ticket = { revision, test: 'check', token: 'a'.repeat(48), time: Date.now(), port: 50000 };
  await poll();
  await poll();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].stage, 'panel');
  ticket = { ...ticket, test: 'live', token: 'b'.repeat(48) };
  await poll();
  await poll();
  assert.deepEqual(jobs, ['read', 'prepare']);
  assert(sent[1].ok);
  assert.equal(sent[1].observed, 204);
  assert.equal(context.worker, 77);
  context.shopHost = '';
  controls.probe.onclick();
  assert.match(controls.devState.textContent, /请先应用店铺链接/);
  assert.equal(jobs.length, 2);
  context.shopHost = 'shop123456789.taobao.com';
  ticket = { ...ticket, token: 'c'.repeat(48), time: 1 };
  await poll();
  assert.equal(sent.length, 2);
  ticket = { revision: 'aaaaaaaaaaaaaaaa' };
  context.busy = true;
  await poll();
  assert.equal(jobs.length, 2);
  context.busy = false;
  controls.review.open = true;
  await poll();
  assert.equal(jobs.length, 2);
  controls.review.open = false;
  controls.confirmReview.open = true;
  await poll();
  assert.equal(jobs.length, 2);
  controls.confirmReview.open = false;
  controls.clearReview.open = true;
  await poll();
  assert.equal(jobs.length, 2);
  controls.clearReview.open = false;
  controls.shopDialog.open = true;
  await poll();
  assert.equal(jobs.length, 2);
  controls.shopDialog.open = false;
  controls.catalogDialog.open = true;
  await poll();
  assert.equal(jobs.length, 2);
  controls.catalogDialog.open = false;
  await poll();
  assert.deepEqual(jobs.slice(2), ['save', 'reload']);
  vm.runInContext(fs.readFileSync('src/open.js', 'utf8'), context);
  await installed({ reason: 'update' });
  assert.equal(jobs.at(-1), 'reopen');
  assert(!state.devReturn);
  console.log(
    'PASS activation, check, preview-only test, replay prevention, idle reload and reopen'
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
