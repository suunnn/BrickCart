const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const controls = {};
const store = {};
const el = () => ({
  value: '',
  dataset: {},
  children: [],
  append(...nodes) {
    this.children.push(...nodes);
  },
  replaceChildren() {
    this.children = [];
  },
});
const document = { createElement: el, getElementById: (id) => (controls[id] ??= el()) };
const local = {
  get: async () => structuredClone(store),
  set: async (data) => Object.assign(store, structuredClone(data)),
};
const context = vm.createContext({
  assert,
  URL,
  structuredClone,
  store,
  document,
  chrome: { storage: { local } },
  navigator: { locks: { request() {} } },
  setTimeout: queueMicrotask,
});
vm.runInContext(
  ['core', 'page', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  context
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testOpenedPages() {
  shopHost = 'shop100000001.taobao.com';
  const p = '2780';
  const id = '100000000001';
  const title = '国产积木 2780 摩擦销';
  const product = { title, shop: true, groups: [[{ label: '黑色1个' }, { label: '蓝色1个' }]] };
  const direct = { id: 15, url: itemURL(id) + '&skuId=555', title, lastAccessed: 10 };
  const unrelated = { id: 16, url: itemURL('55555555'), title: '12780 摩擦销', lastAccessed: 500 };
  const search = { id: 17, url: searchURL(p), lastAccessed: 30 };
  const hit = { id, title, inspectable: true };
  let tabs = [];
  let reads = [];
  let navigations = [];
  let detail = product;
  let hits = [hit];
  chrome.tabs = {
    query: async (q) => {
      assert.equal(q.currentWindow, true);
      assert(q.url.includes('https://item.taobao.com/item.htm*'));
      return tabs.slice();
    },
  };
  chrome.scripting = {
    executeScript: async ({ target, args }) => {
      const [task, req] = args;
      reads.push(task + '@' + target.tabId);
      if (task === 'list') {
        assert.equal(req.short, true);
        return [{ result: { items: hits, info: { exact: hits.length, keyword: req.keyword } } }];
      }
      assert.equal(task, 'read');
      assert.equal(req.id, id);
      assert(req.opened);
      return [{ result: detail }];
    },
  };
  visit = async (url, front) => {
    assert.equal(worker, null);
    assert.equal(front, false);
    assert.equal(url, itemURL(id));
    navigations.push(url);
    worker = 23;
  };
  const open = async (pages) => {
    tabs = pages;
    reads = [];
    navigations = [];
    await run('opened', [rows[0]]);
  };
  const reset = async () => {
    store.project = {
      name: 'test',
      shopHost: 'shop100000001.taobao.com',
      version: '0.9.7',
      rows: [pendingPart(p, '11', 204)],
    };
    await init();
    worker = null;
    detail = product;
    hits = [hit];
  };
  await reset();
  await open([
    unrelated,
    { id: 22, url: searchURL('12780') },
    { id: 18, url: search.url.replace('100000001', '999') },
  ]);
  assert(!reads.length && !navigations.length);
  assert(!rows[0].id);
  assert.match(rows[0].note, /2780/);
  await open([direct, { ...unrelated, title }]);
  assert(!reads.length);
  assert.match(rows[0].note, /多个/);
  await open([unrelated, direct, search, { ...direct, id: 25, lastAccessed: 1 }]);
  assert.deepEqual(reads, ['read@15']);
  assert(!navigations.length);
  assert.equal(worker, null);
  const r = rows[0];
  assert.equal(r.id, id);
  assert.equal(units(r), 204);
  assert.equal(r.pick[0], '黑色1个');
  assert.equal(catalog.length, 1);
  r.manualUnits = 9;
  r.status = '已确认';
  r.preview = { ok: true };
  const before = JSON.stringify({ ...r, note: '' });
  const records = JSON.stringify(catalog);
  for (const bad of [
    { shop: false },
    { title: '积木 12780' },
    { groups: [] },
    { error: '商品页已改变' },
    { error: '需要登录或完成页面验证' },
  ]) {
    detail = { ...product, ...bad };
    await open([direct]);
    assert.deepEqual(reads, ['read@15']);
    assert(r.note);
    assert.equal(JSON.stringify({ ...r, note: '' }), before);
    assert.equal(JSON.stringify(catalog), records);
  }
  await open([{ ...unrelated, title }]);
  assert(!reads.length);
  assert.equal(units(r), 9);
  hits = [{ ...hit, id: '55555555' }];
  await open([search]);
  assert.deepEqual(reads, ['list@17']);
  assert.match(r.note, /商品 ID/);
  assert.equal(JSON.stringify({ ...r, note: '' }), before);
  detail = product;
  await open([direct]);
  assert.equal(units(r), 9);
  assert.equal(r.status, '待确认');
  await reset();
  worker = search.id;
  await open([search, unrelated]);
  assert.deepEqual(reads, ['list@17', 'read@23']);
  assert.equal(navigations.length, 1);
  assert.equal(units(rows[0]), 204);
  assert(!rows[0].cachedAt);
  await reset();
  hits = [hit, { ...hit, id: '55555555' }];
  await open([search]);
  assert.deepEqual(reads, ['list@17']);
  assert(!rows[0].id);
  assert.equal(rows[0].items.length, 2);
  assert.equal(rows[0].status, '待选商品');
  assert(!navigations.length);
  await reset();
  hits = [{ ...hit, title: '12780' }];
  await open([search]);
  assert.deepEqual(reads, ['list@17']);
  assert(!rows[0].id);
  assert.match(rows[0].note, /没有匹配/);
  await reset();
  hits = [{ ...hit, inspectable: false }];
  await open([search]);
  assert.deepEqual(reads, ['list@17']);
  assert(!rows[0].groups.length);
  await reset();
  rows[0].p = '18939c06';
  await open([{ ...direct, title: '国产积木 18939 单片' }]);
  assert(!reads.length);
  detail = { ...product, title: '国产积木 18938+18939 60齿' };
  await open([{ ...direct, title: detail.title }]);
  assert.deepEqual(reads, ['read@15']);
  assert.equal(rows[0].id, id);
}

vm.runInContext(`(${testOpenedPages})()`, context)
  .then(() =>
    console.log(
      'PASS open search and detail tabs, reuse, mismatches, ambiguity, verification, prior selections and assemblies'
    )
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
