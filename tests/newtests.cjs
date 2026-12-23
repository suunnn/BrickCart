const fs = require('fs');
const assert = require('assert/strict');
const vm = require('vm');

const title = '国产积木18938+18939科技零件配件56齿大旋转台（内光滑）MOC拼装';
const displayed = (pos, txt, id) => ({
  pos,
  innerText: txt,
  textContent: txt,
  childElementCount: 1,
  getClientRects: () => [1],
  href: 'https://item.taobao.com/item.htm?id=' + id,
  className: 'contentLink--demo',
  closest: (s) => (s.includes('shop-item-card') ? {} : null),
  querySelector: () => ({ getAttribute: () => txt }),
  compareDocumentPosition(other) {
    return this.pos < other.pos ? 4 : 2;
  },
});
const markers = [displayed(1, '\ue001\u200b当前搜索： 18939c06'), displayed(4, '没有更多商品')];
const anchors = [displayed(2, title, '123456789'), displayed(5, '18939c06 推荐', '456789')];
const document = {
  title: '首页-积木示例店-淘宝网',
  body: { innerText: '当前搜索: 18939c06' },
  querySelectorAll: (s) =>
    s.startsWith('span,') ? markers : s.startsWith('.shop-item-card') ? anchors : [],
};
const location = new URL('https://shop100000001.taobao.com/search.htm?keyword=18939c06');
const c = {
  document,
  URL,
  location,
  getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
  setTimeout: (fn) => queueMicrotask(fn),
  assert,
  console,
  navigator: { locks: { request() {} } },
  title,
  markers,
  anchors,
};
vm.createContext(c);
vm.runInContext(
  ['core', 'page', 'catalog', 'batch', 'app']
    .map((x) => fs.readFileSync('src/' + x + '.js', 'utf8'))
    .join('\n'),
  c
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testAssemblyMatching() {
  shopHost = 'shop100000001.taobao.com';
  let r = { p: '18939c06', n: 8, c: '86', items: [] };
  assert(partMatch(title, r.p));
  assert(partMatch('18939 / 18938', '18939c06'));
  assert(!partMatch('18939c07 / 88738', '18939c06'));
  assert(!partMatch('18938', '18939c06'));
  assert(partMatch('48452+48168', '48452cx1'));
  let called = [];
  visit = async (url) => called.push(url);
  send = (task, req) => pageTask(task, { ...req, shopHost });
  save = async () => {};
  await match(r, new Map(), '', false);
  assert.equal(called.length, 1);
  assert(r.searchInfo.marker);
  assert.equal(r.items.length, 1);
  assert.equal(r.status, '待读规格');
  assert.equal(r.id, '123456789');
  assert.equal(r.listTitle, title.normalize('NFKC'));
  assert(conflict(r).includes('56'));
  assert(!complete(r));
  assert(!eligible('read', r));
  assert.equal(conflict({ ...r, listTitle: title.replace('56齿', '60齿') }), '');
  markers.splice(0, 1);
  r = { p: '18939c06', n: 8, c: '86', items: [] };
  await match(r, new Map(), '', false);
  assert.equal(r.items.length, 1);
  assert.equal(r.manualCandidate, true);
  assert.equal(called.length, 2);
  markers.splice(0);
  anchors.splice(1);
  r = { p: '18939c06', n: 8, c: '86', items: [] };
  await match(r, new Map(), '', false);
  assert.equal(r.id, '123456789');
  assert.equal(r.status, '待读规格');
  assert.equal(called.length, 3);
}

(async () => {
  await vm.runInContext(`(${testAssemblyMatching})()`, c);
  console.log(
    'PASS 18939c06: alias, reverse, mismatched teeth, boundary missing, no automatic detail click'
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
