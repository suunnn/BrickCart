const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const controls = {};
const store = {};
const visits = [];
const tasks = [];
const delays = [];
const element = () => ({
  value: '',
  dataset: {},
  children: [],
  append(...nodes) {
    this.children.push(...nodes);
  },
  replaceChildren() {
    this.children = [];
  },
  showModal() {
    this.open = true;
  },
});
const document = { createElement: element, getElementById: (id) => (controls[id] ??= element()) };
const local = {
  get: async () => structuredClone(store),
  set: async (data) => Object.assign(store, structuredClone(data)),
};
const context = vm.createContext({
  assert,
  structuredClone,
  document,
  chrome: { storage: { local } },
  store,
  visits,
  tasks,
  delays,
  setTimeout: (fn, ms) => {
    delays.push(ms);
    queueMicrotask(fn);
  },
  navigator: { locks: { request() {} } },
  console,
});
vm.runInContext(
  ['core', 'page', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  context
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testCatalog() {
  const id = '100000000001';
  const title = '2780 摩擦销';
  const p = '2780';
  const product = {
    shop: true,
    title,
    groups: [[{ label: '黑色 1个', on: true }, { label: '蓝色 2个' }]],
    controls: { quantity: { max: 204 } },
  };
  let detail = product;
  store.project = {
    shopHost: 'shop100000001.taobao.com',
    version: '0.9.7',
    name: 'first',
    rows: [pendingPart(p, '11', 204)],
  };
  await init();
  visit = async (url, front) => {
    visits.push([url, front]);
  };
  send = async (task, args) => {
    tasks.push(task);
    if (task === 'list') {
      return { items: [{ id, title }], info: { exact: 1, keyword: p } };
    }
    if (task === 'read') {
      return detail;
    }
    if (task === 'prepare' && args.previewOnly) {
      return { ready: true, observed: args.qty };
    }
    throw Error('Unexpected task ' + task);
  };
  await run('single', rows);
  assert.deepEqual([...tasks], ['list', 'read']);
  assert.deepEqual([...visits.map((v) => v[1])], [false, false]);
  assert.equal(catalog.length, 1);
  assert.equal(units(rows[0]), 204);
  assert(!rows[0].cachedAt);
  const record = store[catalogKey][0];
  assert(
    !record.groups[0][0].on && !record.controls && !record.pick && !record.n && !record.status
  );
  rows[0].status = '已确认';
  rows[0].preview = { ok: true };
  rows[0].specReviewKey = 'never reuse';
  $('clearMatches').onclick();
  $('clearReview').returnValue = 'clear';
  await $('clearReview').onclose();
  assert.equal(store[catalogKey].length, 1);
  assert(!rows[0].id);
  catalog[0].groups[0][0].label = '黑色 1个 多人加购';
  await run('single', rows);
  assert.equal(rows[0].pick[0], '黑色 1个');
  assert.equal(units(rows[0]), 204);
  assert.equal(rows[0].status, '待确认');
  assert(rows[0].cachedAt);
  assert(!rows[0].preview && !rows[0].specReviewKey);
  store.project = {
    shopHost: 'shop100000001.taobao.com',
    version: '0.9.7',
    name: 'second',
    rows: [pendingPart(p, '7', 5), pendingPart(p, '11', 3)],
  };
  await init();
  await $('lookup').onclick();
  assert(rows.every((r) => r.status === '待读规格' && r.id === id && !r.groups.length));
  await $('readAll').onclick();
  assert.equal(rows[0].pick[0], '蓝色 2个');
  assert.equal(units(rows[0]), 3);
  assert.equal(units(rows[1]), 3);
  assert.equal(visits.length, 2);
  assert.match($('msg').textContent, /命中 2 条/);
  await run('one', [rows[0]]);
  assert.equal(tasks.at(-1), 'prepare');
  assert(visits.at(-1)[1]);
  detail = { ...product, groups: [[{ label: '蓝色 5个' }]] };
  await run('read', [rows[0]], id);
  assert.equal(tasks.at(-1), 'read');
  assert.equal(units(rows[0]), 1);
  assert(!rows[0].cachedAt);
  $('cacheMode').value = 'fresh';
  await run('single', [rows[0]]);
  assert.deepEqual([...tasks.slice(-2)], ['list', 'read']);
  assert.equal(catalog.length, 1);
  $('cacheMode').value = 'prefer';
  await run('single', [rows[0]]);
  assert.equal(units(rows[0]), 1);
  assert(rows[0].cachedAt);
  const oldTasks = tasks.length;
  await rememberProduct({ ...rows[0], id: '1234567' }, product);
  await run('single', [rows[0]]);
  assert(!rows[0].id);
  assert.equal(rows[0].items.length, 2);
  assert(!complete(rows[0]));
  assert.equal(rows[0].status, '待选商品');
  assert.equal(tasks.length, oldTasks);
  $('openCatalog').onclick();
  assert.equal($('catalogRows').children.length, 2);
  $('catalogQuery').value = '1234567';
  $('catalogQuery').oninput();
  assert.equal($('catalogRows').children.length, 1);
  const before = structuredClone(rows);
  globalThis.confirm = () => false;
  await removeRecords();
  assert.equal(catalog.length, 2);
  globalThis.confirm = () => true;
  $('catalogQuery').value = '';
  await removeRecords(catalog[0]);
  assert.equal(catalog.length, 1);
  assert.equal($('catalogRows').children[0].children.at(-1).disabled, false);
  await $('emptyCatalog').onclick();
  assert.equal(store[catalogKey].length, 0);
  assert.deepEqual(structuredClone(rows), before);
  const item = { ...rows[0], id };
  for (const d of [
    { ...product, shop: false },
    { ...product, title: '12780' },
    { ...product, groups: [] },
  ]) {
    await rememberProduct(item, d);
    assert.equal(catalog.length, 0);
  }
  await rememberProduct({ p: '18939c06', id }, { ...product, title: '18938+18939 56齿大旋转台' });
  assert.equal(catalog.length, 0);
  await rememberProduct(item, product);
  rows = Array.from({ length: 103 }, () => pendingPart(p, '11', 3));
  await $('match').onclick();
  assert.equal(tasks.length, oldTasks);
  assert(rows.every((r) => r.cachedAt && units(r) === 3));
  assert.equal(store.project.rows.length, 103);
  assert(delays.every((ms) => ms === 0));

  // The first click on a fresh row can go straight to the foreground even with a cached product.
  rows = [pendingPart(p, '11', 3)];
  draw();
  const buttons = () => $('rows').children[0].children[1].children;
  const foreground = () => buttons().find((b) => b.textContent === '前台查找');
  assert.equal(buttons()[buttons().findIndex((b) => b.textContent === '查找') + 1], foreground());
  assert(foreground() && !foreground().disabled);
  assert.equal(catalog.length, 1);
  visits.length = 0;
  tasks.length = 0;
  detail = product;
  const search = foreground().onclick();
  assert(foreground().disabled);
  await search;
  assert.deepEqual([...tasks], ['list', 'read']);
  assert.deepEqual(
    [...visits],
    [
      [searchURL(p), true],
      [itemURL(id), false],
    ]
  );
  assert.equal(rows[0].pick[0], '黑色 1个');
  assert(!rows[0].cachedAt);
  assert(foreground() && !foreground().disabled);
  for (const status of ['已加购', '待核账', '自备', '缺件']) {
    rows[0].status = status;
    draw();
    assert(!foreground());
  }
}

vm.runInContext(`(${testCatalog})()`, context)
  .then(() =>
    console.log(
      'PASS direct foreground search, background search and read, catalog reuse across lists, quantity, live preview, refresh, ambiguity, management, safeguards and batch'
    )
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
