const fs = require('fs');
const vm = require('vm');
const assert = require('assert/strict');

const diag = JSON.parse(fs.readFileSync('tests/fixtures/turntable.json', 'utf8'));
const title = '国产积木18938+18939科技零件配件56齿大旋转台（内光滑）MOC拼装';
const origin = 'https://shop100000001.taobao.com/search.htm?keyword=';
const location = new URL(origin + diag.part);
let ticks = 0;
let scenario = 'delay';
let pages = [];
let nav = [];
let clicked = 0;
const el = (pos, name, params = {}) => ({
  pos,
  innerText: name,
  textContent: name,
  childElementCount: 1,
  getClientRects() {
    return [1];
  },
  closest() {
    return null;
  },
  getAttribute() {},
  querySelector() {
    return null;
  },
  compareDocumentPosition(b) {
    return pos < b.pos ? 4 : 2;
  },
  ...params,
});
const card = el(2, title, {
  href: 'https://item.taobao.com/item.htm?id=123456789',
  click() {
    clicked++;
  },
});
const alt = el(2, title, {
  getAttribute(n) {
    return n === 'data-item-id' ? '987654321' : null;
  },
});
const other = el(2, '国产积木 18939 单片', {
  href: 'https://item.taobao.com/item.htm?id=555551111',
});
const doc = {
  visibilityState: 'visible',
  readyState: 'complete',
  title: '店铺',
  body: {
    get innerText() {
      return scenario === 'challenge'
        ? '请拖动滑块'
        : scenario === 'empty' && location.searchParams.get('keyword') === diag.part
          ? '没有找到相关宝贝'
          : '积木示例店';
    },
  },
  querySelectorAll(s) {
    if (scenario === 'blank' || (scenario === 'delay' && ticks < 17)) {
      return [];
    }
    if (scenario === 'empty' && location.searchParams.get('keyword') === diag.part) {
      return [];
    }
    if (s.startsWith('span,')) {
      return [el(1, '当前搜索：' + location.searchParams.get('keyword')), el(3, '没有更多商品')];
    }
    if (s.startsWith('.shop-item-card')) {
      return scenario === 'extra' ? [alt, other] : [card, other];
    }
    return [];
  },
};
let els = {};
const tag = () => ({ value: '', dataset: {}, append() {}, replaceChildren() {} });
doc.createElement = tag;
doc.getElementById = (id) => (els[id] ??= tag());
const chrome = {
  tabs: { query: async () => pages },
  storage: { local: { set: async () => {} } },
  scripting: {
    executeScript: async ({ target, func, args }) => {
      if (args[0] !== 'list') {
        throw Error('Only search permitted');
      }
      return [{ result: await func(...args) }];
    },
  },
};
const ctx = {
  document: doc,
  URL,
  location,
  assert,
  chrome,
  navigator: { locks: { request() {} } },
  getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
  setTimeout: (f) => {
    ticks++;
    queueMicrotask(f);
  },
  diag,
  title,
  console,
  nav,
  origin,
  setCase: (v) => {
    ticks = 0;
    scenario = v;
  },
  tabs: (v) => {
    pages = v;
  },
};
vm.createContext(ctx);
vm.runInContext(
  ['core', 'page', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  ctx
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testSearchResults() {
  shopHost = 'shop100000001.taobao.com';
  let r = {
    p: diag.part,
    n: diag.unitsRequested,
    c: diag.color,
    status: diag.status,
    items: [],
    groups: [],
    pick: [],
    id: '',
    searchInfo: diag.search,
  };
  rows = [r];
  visit = async (url, front) => {
    location.href = url;
    nav.push([url, front]);
    worker = 15;
  };
  const req = { shopHost, p: r.p, parts: assemblyInfo(r.p).parts };
  setCase('blank');
  const none = await pageTask('list', req);
  for (const key of Object.keys(diag.search)) {
    assert.equal(none.info[key], diag.search[key]);
  }
  assert(none.error.includes('读取已开页'));
  const now = Date.now;
  let elapsed = 0;
  document.visibilityState = 'hidden';
  Date.now = () => {
    elapsed += 1000;
    return elapsed;
  };
  const hidden = await pageTask('list', req);
  assert(hidden.info.blank);
  assert.equal(hidden.info.scans, 15);
  document.visibilityState = 'visible';
  Date.now = now;
  await run('single', [r]);
  assert.equal(nav.length, 1);
  assert.equal(r.status, '待查');
  assert.equal(r.searchInfo.scans, 40);
  assert.equal(nav[0][1], false);
  assert.match(r.note, /前台查找/);
  assert(r.searchInfo.backgroundBlank);
  setCase('delay');
  await run('foreground', [r]);
  assert.equal(r.id, '123456789');
  assert(r.searchInfo.scans > 17);
  assert.equal(nav.at(-1)[1], true);
  assert(reviewableTitle(r));
  assert(!complete(r));
  assert(!r.searchInfo.backgroundBlank);
  setCase('empty');
  await run('single', [r]);
  assert.equal(r.searchInfo.attempts.length, 2);
  assert.equal(r.searchInfo.keyword, '18939');
  assert.equal(r.items.length, 1);
  assert(r.manualCandidate);
  setCase('extra');
  r.status = '待读规格';
  await run('alias', [r]);
  assert.equal(r.id, '987654321');
  assert.equal(r.items.length, 1);
  assert.equal(r.searchInfo.otherCards, 1);
  assert.equal(r.status, '待读规格');
  assert(!eligible('read', r));
  tabs([
    { url: origin + '18939', id: 111 },
    { url: origin + '2780', id: 112, lastAccessed: 100 },
    { url: origin.replace('100000001', '999999') + '18939', id: 113, lastAccessed: 105 },
  ]);
  const n = nav.length;
  assert.equal((await openedPage(r)).tab.id, 111);
  await run('opened', [r]);
  assert.equal(nav.length, n);
  assert.equal(r.searchInfo.source, 'alias');
  assert.match(r.note, /已保留原商品/);
  assert.equal(r.id, '987654321');
  tabs([]);
  await run('opened', [r]);
  assert.equal(r.id, '987654321');
  assert(r.note.includes('同一窗口'));
  setCase('challenge');
  await run('single', [r]);
  assert(r.note.includes('验证'));
  assert.equal(nav.length, n + 1);
  assert(!r.searchInfo?.backgroundBlank);
  assert.equal(nav.at(-1)[1], false);
  console.log(
    'PASS diagnostic zeros, 8.5s delay, no result then alias, single-part exclusion, non-link card, matching open tab, failed rescan, verification'
  );
}

vm.runInContext(`(${testSearchResults})()`, ctx)
  .then(() => assert.equal(clicked, 0))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
