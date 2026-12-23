const fs = require('fs');
const assert = require('assert/strict');
const vm = require('vm');

let nodes = [];
let ids = {};
let project;
function element(tag) {
  const e = {
    tag,
    dataset: {},
    value: '',
    children: [],
    append(...args) {
      this.children.push(...args);
    },
    replaceChildren() {
      this.children = [];
    },
  };
  nodes.push(e);
  return e;
}
const document = { getElementById: (id) => (ids[id] ??= element('div')), createElement: element };
const c = {
  assert,
  document,
  navigator: { locks: { request() {} } },
  chrome: {
    storage: {
      local: {
        set: async (o) => {
          project = structuredClone(o);
        },
      },
    },
  },
  console,
  URL,
  structuredClone,
  findLabel: (t) => nodes.findLast((e) => e.tag === 'label' && String(e.children[1]).includes(t)),
  hasButton: (t) => nodes.some((e) => e.tag === 'button' && e.textContent === t),
};
vm.createContext(c);
vm.runInContext(
  ['core', 'page', 'catalog', 'batch', 'app']
    .map((x) => fs.readFileSync('src/' + x + '.js', 'utf8'))
    .join('\n'),
  c
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testSpecReview() {
  shopHost = 'shop100000001.taobao.com';
  const title = '国产积木18938+18939科技零件配件56齿大旋转台（内光滑）MOC拼装';
  const id = '123456789';
  const r = {
    p: '18939c06',
    c: '86',
    id,
    n: 8,
    items: [{ id, title }],
    listTitle: title,
    groups: [],
    pick: [],
    status: '待确认',
  };
  rows = [r];
  draw();
  assert(hasButton('读取'));
  assert(!complete(r));
  visit = async () => {};
  send = async (task) => {
    assert.equal(task, 'read');
    return { title, shop: true, groups: [[{ label: '转盘1套' }]] };
  };
  await match(r, new Map(), id);
  draw();
  assert(!complete(r));
  assert(conflict(r));
  assert(!findLabel('我已核实实物规格符合清单要求'));
  const specs = () => $('rows').children[0].children[2].children;
  assert.equal(specs()[0].tag, 'select');
  assert(!specs().some((el) => el.tag === 'label'));
  assert.equal(specs()[1].children[1].textContent, '清单要求 60 齿 · 页面标注 56 齿');
  const toggle = async (checked) => {
    const box = findLabel('手动确认').children[0];
    box.checked = checked;
    await box.onchange();
  };
  assert(!eligible('add', r));
  assert(!eligible('dry', r));
  await toggle(true);
  assert(complete(r));
  assert(!conflict(r));
  assert.equal(units(r), 8);
  assert(hasButton('单项预演'));
  assert.equal(r.status, '已确认');
  assert(eligible('add', r));
  assert(eligible('dry', r));
  assert(!r.preview);
  assert.equal(specs()[1].children[1].textContent, '清单要求 60 齿 · 页面标注 56 齿');
  assert(specVerified(structuredClone(r)));
  assert(!specVerified({ ...r, id: '9999999' }));
  assert(!specVerified({ ...r, title: title + '改版' }));
  assert(!specVerified({ ...r, pick: ['其他'], groups: [[{ label: '其他' }]] }));
  assert(!specVerified({ ...r, c: '85' }));
  for (const label of ['56齿', '52齿', '48452']) {
    const changed = { ...r, pick: [label], groups: [[{ label }, { label: '60齿' }]] };
    assert(!specVerified(changed));
    assert(!complete(changed));
  }
  assert(!specVerified({ ...r, p: '48452cx1' }));
  assert(conflict({ ...r, p: '48452cx1', title: '60齿' }));
  await toggle(false);
  assert.equal(r.status, '待确认');
  assert(!r.specReviewKey);
  assert(conflict(r));
  assert(!complete(r));
  await toggle(true);
  await match(r, new Map(), id);
  assert(!specVerified(r));
  assert(!complete(r));
  assert(!reviewableTitle({ ...r, title: '其他56齿', listTitle: '其他56齿' }));
  assert(!conflict({ ...r, title: title.replace('56', '60'), listTitle: '' }));
  console.log(
    'PASS review UI, manual read, 8 units, SKU/item/title, 56 vs 60, shop, re-read, 48452cx1'
  );
}

vm.runInContext(`(${testSpecReview})()`, c).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
