const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const { DOMParser } = require('./fixture-xml.cjs');
const files = ['core.js', 'page.js', 'catalog.js', 'batch.js', 'app.js'].map((k) =>
  fs.readFileSync('src/' + k, 'utf8')
);
const xml =
  '<INVENTORY><ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>2780</ITEMID><COLOR>11</COLOR><MINQTY>204</MINQTY></ITEM></INVENTORY>';
const el = (extra = {}) => ({
  value: '',
  append() {},
  replaceChildren() {},
  dataset: {},
  getClientRects: () => [1],
  closest: () => null,
  matches: () => false,
  querySelector: () => null,
  getAttribute: () => null,
  className: '',
  childElementCount: 0,
  contains: () => false,
  ...extra,
});
let els = {};
let document = {
  getElementById: (id) => (els[id] ??= el()),
  createElement: () => el(),
  body: { innerText: '' },
  title: '2780 摩擦销',
};
let testURL = 'https://item.taobao.com/item.htm?id=100000000001';
let location = new URL(testURL);
const zone = el();
const a = el();
const b = el();
function option(label, parent, on = false) {
  const opt = el({
    innerText: label,
    parentElement: parent,
    className: on ? 'valueItem--abc isSelected--foo' : 'valueItem--abc',
    click() {
      for (const peer of options.filter((e) => e.parentElement === parent)) {
        peer.className = 'valueItem--abc';
      }
      opt.className += ' isSelected--foo';
    },
  });
  return opt;
}
let options = [
  option('蓝色', a, true),
  option('黑色', a),
  option('5个装', b, true),
  option('10个装', b),
];
zone.querySelectorAll = () => options;
class HTMLInputElement {
  get value() {
    return this.v;
  }
  set value(t) {
    this.v = t;
  }
}
const input = Object.assign(new HTMLInputElement(), {
  getClientRects: () => [1],
  closest: () => null,
  getAttribute: () => null,
  innerText: '数量',
  className: 'count',
  focus() {
    document.activeElement = this;
  },
  select() {},
  blur() {},
  dispatchEvent() {},
  value: '1',
});
let clicks = 0;
let showSuccess = true;
let btn = el({
  innerText: '加入购物车',
  textContent: '加入购物车',
  click() {
    clicks++;
    if (showSuccess) {
      document.body.innerText = '已加入购物车';
    }
  },
});
document.querySelectorAll = (s) =>
  s.startsWith('[class*="sku"')
    ? [zone]
    : s.startsWith('input')
      ? [input]
      : s.startsWith('button')
        ? [btn]
        : [];
let save = {};
let c = {
  DOMParser,
  document,
  location,
  HTMLInputElement,
  URL,
  Event,
  chrome: {
    storage: { local: { set: async (s) => (save = structuredClone(s)), get: async () => ({}) } },
  },
  navigator: { locks: { request: () => {} } },
  getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
  setTimeout: (f) => queueMicrotask(f),
  confirm: () => true,
  xml,
  assert,
  options,
  input,
  btn,
  console,
};
vm.createContext(c);
vm.runInContext(files.join('\n'), c);
const info = JSON.parse(fs.readFileSync('tests/fixtures/pin.json', 'utf8'));
assert.equal(info.options[0].length, 1);
const wrap = el({
  className: info.classes.find((x) => x.includes('skuValueWrap--')),
  querySelectorAll: () => [option2780],
});
const option2780 = el({
  className: info.classes.find((x) => x.includes('valueItem--')),
  innerText: info.options[0][0].label,
  closest: (s) => (s.includes('skuValueWrap') ? wrap : null),
  click() {
    throw Error('Do not click an already selected option');
  },
});
document.title = '国产积木小颗粒科技零件4459配件散件1X2摩擦销紧栓2780MOC补件 已售 6000+';
document.querySelectorAll = (s) =>
  s.startsWith('[class*="General')
    ? [wrap]
    : s.startsWith('[class*="countWrapper')
      ? [input]
      : s.startsWith('button')
        ? [btn]
        : s === 'a[href]'
          ? [
              {
                href: 'https://shop100000001.taobao.com/category.htm',
                closest: () => null,
                getClientRects: () => [1],
              },
            ]
          : [];
Object.assign(c, { info, option2780 });
(async () => {
  // 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
  async function testProductReplay() {
    await init();
    assert.equal(rows.length, 0);
    assert($('export').disabled);
    assert(!$('emptyList').hidden);
    await $('file').onchange({ target: { files: [{ name: 'pin.xml', text: async () => xml }] } });
    assert.equal(rows.length, 1);
    assert.equal($('name').textContent, 'pin.xml');
    assert(!$('export').disabled);
    assert($('emptyList').hidden);
    shopHost = 'shop100000001.taobao.com';
    const r = rows[0];
    assert(!r.id);
    r.id = info.item;
    assert.equal(r.c, info.color);
    assert.equal(r.p, info.part);
    assert.equal(r.n, 204);
    const snap = await pageTask('read', { shopHost, id: r.id });
    assert(snap.shop);
    assert.equal(snap.groups.length, 1);
    const originalQuery = document.querySelectorAll;
    const seller = {
      href: 'https://shop100000001.taobao.com/',
      innerText: '积木示例店',
      getClientRects: () => [1],
      closest: () => null,
    };
    document.querySelectorAll = (s) => (s === 'a[href]' ? [seller] : originalQuery(s));
    assert((await pageTask('read', { shopHost, id: r.id, opened: true })).shop);
    seller.closest = () => ({});
    assert(!(await pageTask('read', { shopHost, id: r.id, opened: true })).shop);
    document.querySelectorAll = originalQuery;
    assert(snap.groups[0][0].on);
    assert(snap.groups[0][0].hasImage);
    assert.equal(snap.groups[0][0].off, false);
    assert(snap.controls.cartButton);
    assert(!snap.title.includes('已售'));
    assignProduct(r, r.id, snap);
    assert.equal(r.pick[0], '摩擦销-紧栓1个');
    assert.equal(r.pack, '1');
    assert.equal(units(r), 204);
    assert.equal(colorCheck(r).key, 'check');
    assert.equal(colorCheck({ ...r, pick: ['黑色 1个 推荐'] }).key, 'match');
    option2780.innerText = '黑色1个 多人加购';
    const tagged = await pageTask('read', { shopHost, id: r.id });
    assert.equal(tagged.groups[0][0].label, '黑色1个');
    assert.equal(colorCheck({ ...r, pick: ['黑色1个 多人加购'] }).key, 'match');
    assert.equal(stripBadge('黑色1个 加购'), '黑色1个 加购');
    assert.equal(stripBadge('黑色1个 多人加购 10个装'), '黑色1个 多人加购 10个装');
    assert.equal(colorCheck({ ...r, pick: ['蓝色 1个 推荐'] }).key, 'conflict');
    assert.equal(colorCheck({ ...r, pick: ['黑白混合'] }).key, 'check');
    assert.equal(colorCheck({ ...r, pick: ['黑色', '10个装'] }).key, 'match');
    visit = async () => {};
    chrome.scripting = {
      executeScript: async ({ func, args }) => [{ result: await func(...args) }],
    };
    document.title = document.title.replace('6000+', '7000+');
    option2780.innerText = '摩擦销-紧栓1个';
    await run('one', [r]);
    assert.equal(r.status, '待确认');
    assert.equal(r.preview.observed, '204');
    assert.equal(r.preview.ok, true);
    await run('add', [r]);
    assert.equal(r.status, '待确认');
    input.value = '1';
    input.blur = () => {
      input.value = '99';
    };
    await run('one', [r]);
    assert.equal(r.preview.ok, false);
    assert.equal(r.preview.observed, '99');
    input.max = '100';
    await run('one', [r]);
    assert(r.note.includes('超出页面限制'));
    assert.equal(r.controls.quantity.max, '100');
    input.max = '';
    option2780.innerText = '摩擦销-紧栓10个';
    await run('one', [r]);
    assert(r.note.includes('规格不唯一'));
  }

  await vm.runInContext(`(${testProductReplay})()`, c);
  assert.equal(clicks, 0);
  console.log(
    'PASS: synthetic fixture 2780, single-row preview, color checks, title sales/option badge changes, qty 204 vs 99 and max 100, pack change, zero cart clicks'
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
