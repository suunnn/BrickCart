const fs = require('fs');
const vm = require('vm');
const assert = require('assert/strict');

let data;
let blob;
const make = () => ({
  value: '',
  dataset: {},
  children: [],
  append(...nodes) {
    this.children.push(...nodes);
  },
  replaceChildren() {
    this.children = [];
  },
  click() {},
  showModal() {},
});
const elements = {};
const document = { createElement: make, getElementById: (id) => (elements[id] ??= make()) };
const ctx = {
  structuredClone,
  assert,
  navigator: { locks: { request() {} } },
  document,
  chrome: {
    storage: {
      local: {
        get: async () => ({ project: data }),
        set: async (v) => {
          data = v.project;
        },
      },
    },
  },
  seed: (v) => (data = v),
  Blob,
  URL: {
    createObjectURL: (b) => {
      blob = b;
      return 'test';
    },
  },
  getBlob: () => blob.text(),
  setTimeout() {},
  console,
};
vm.createContext(ctx);
vm.runInContext(
  ['core', 'page', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  ctx
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testSelectionChanges() {
  const title = '国产积木18938+18939科技零件配件56齿大旋转台（内光滑）MOC拼装';
  const old = {
    p: '18939c06',
    id: '123456789',
    title,
    listTitle: title,
    shop: true,
    c: '86',
    groups: [[{ label: '1套' }]],
    pick: ['1套'],
    pack: 1,
    n: 8,
    items: [],
    status: '已确认',
  };
  old.seller60 = JSON.stringify([old.p, old.c, old.id, old.listTitle, old.title, old.pick]);
  seed({ rows: [old], name: 'test', shopHost: 'shop100000001.taobao.com', version: '0.9.5' });
  await init();
  const r = rows[0];
  assert(specVerified(r));
  assert(!r.seller60);
  assert(complete(r));
  assert.equal(r.status, '已确认');
  assert.equal(specReview(r).status, '规格差异已核实');
  assert.equal(specComparison(specReview(r)), '清单要求 60 齿 · 页面标注 56 齿');
  const reverse = { ...r, p: '48452cx1', title: '48452+48168 60齿', listTitle: '', pick: ['1套'] };
  assert.equal(specComparison(specReview(reverse)), '清单要求 56 齿 · 页面标注 60 齿');
  assert(!specVerified(reverse));
  assert(!complete(reverse));
  assert.notEqual(reviewKey(reverse), r.specReviewKey);
  assert.equal(specSummary({ ...reverse, title: '48452+48168 56齿' }), '');
  $('add').onclick();
  assert($('order').children[0].textContent.includes(specSummary(r)));
  exportData();
  let csv = await getBlob();
  assert(csv.includes(specSummary(r)));
  assert(csv.includes('规格核实情况'));
  diagnosis(r);
  assert.equal(JSON.parse(await getBlob()).specReview.verified, true);
  const stale = { ...r, seller60: r.specReviewKey, id: '3333333' };
  delete stale.specReviewKey;
  seed({ rows: [stale], name: 'stale', shopHost: 'shop100000001.taobao.com', version: '0.9.5' });
  await init();
  assert(!specVerified(rows[0]));
  assert(!complete(rows[0]));
  console.log('PASS saved selection, stale ID, comparison values, dialog, CSV, diagnostic');
}

vm.runInContext(`(${testSelectionChanges})()`, ctx).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
