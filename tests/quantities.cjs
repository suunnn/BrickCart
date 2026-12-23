const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const controls = {};
const store = {};
let blob;
const element = (tag) => ({
  tag,
  value: '',
  validity: { valid: true },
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
const document = {
  createElement: element,
  getElementById: (id) => (controls[id] ??= element('div')),
};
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
  Blob,
  URL: {
    createObjectURL: (b) => {
      blob = b;
      return 'test';
    },
  },
  getBlob: () => blob.text(),
  setTimeout() {},
  navigator: { locks: { request() {} } },
});
vm.runInContext(
  ['core', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  context
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testPurchaseQuantities() {
  const id = '100000000001';
  const detail = {
    title: '2780 摩擦销',
    shop: true,
    groups: [[{ label: '黑色 10个' }, { label: '蓝色 5个' }]],
  };
  assert.deepEqual(packHints('1x3套栓1个'), [1]);
  assert.deepEqual(packHints('1×3套栓'), []);
  assert.deepEqual(packHints('转盘 3套'), [3]);
  assert.deepEqual(packHints('1×3圆条 1根'), [1]);
  assert.deepEqual(packHints('黑色 10 根'), [10]);
  assert(matchesColor('黑色 10 根', '11', '87994'));
  let r = pendingPart('2780', '11', 25);
  assignProduct(r, id, detail);
  r.status = '已确认';
  r.preview = { ok: true, observed: 3 };
  store.project = {
    shopHost: 'shop100000001.taobao.com',
    version: '0.9.7',
    name: 'test',
    rows: [r],
  };
  await init();
  r = rows[0];
  const cell = (i) => $('rows').children[0].children[i].children;
  const line = () => cell(3)[0].children;
  const qty = () => cell(4)[0];
  const pack = () => line()[2];
  const edit = (input, value) => {
    input.value = value;
    input.onchange();
  };
  assert.equal(line()[0].textContent, '25');
  assert.equal(line()[0].tag, 'strong');
  assert.equal(line()[1].textContent, '/');
  assert.equal(pack().ariaLabel, '每份件数');
  assert.equal(pack().value, '10');
  assert.equal(qty().title, '拍几份');
  assert.equal(qty().value, '3');
  assert.equal(purchaseSummary(r), '共 30 件，多 5 件');
  edit(qty(), '2');
  assert.equal(r.status, '待确认');
  assert(!r.preview);
  assert.equal(r.n, 25);
  assert.equal(purchaseSummary(r), '共 20 件，需自备 5 件');
  await init();
  r = rows[0];
  assert.equal(qty().value, '2');
  for (const bad of ['-1', '1.2', '', 'NaN']) {
    edit(qty(), bad);
    assert.equal(units(r), 2);
  }
  const checks = [];
  visit = async () => {};
  send = async (task, args) => {
    if (task === 'read') {
      return detail;
    }
    assert.equal(task, 'prepare');
    assert(args.previewOnly);
    checks.push(args.qty);
    return { ready: true, observed: args.qty };
  };
  await run('one', [r]);
  assert.deepEqual(checks, [2]);
  assert.equal(r.preview.observed, 2);
  r.status = '已确认';
  $('add').onclick();
  assert.match(
    $('order').children[0].textContent,
    /需求 25 件，每份 10 件 × 2 份，共 20 件，需自备 5 件/
  );
  exportData();
  assert((await getBlob()).includes('"25","10","2"'));
  diagnosis(r);
  assert.equal(JSON.parse(await getBlob()).quantity, 2);
  await run('read', [r], id);
  assert.equal(units(r), 2);
  await run('single', [r]);
  assert.equal(units(r), 2);
  assert(r.cachedAt);
  assert(!catalog[0].manualUnits);
  edit(qty(), '0');
  assert.equal(units(r), 0);
  assert(!complete(r));
  assert.equal(qty().value, '0');
  assert($('add').disabled);
  exportData();
  assert((await getBlob()).includes('"25","10","0"'));
  cell(4)
    .find((x) => x.tag === 'button')
    .onclick();
  assert.equal(qty().value, '3');
  assert.equal(r.manualUnits, undefined);
  edit(qty(), '2');
  edit(pack(), '4');
  assert.equal(qty().value, '7');
  edit(qty(), '3');
  edit(
    cell(2).find((x) => x.tag === 'select'),
    '蓝色 5个'
  );
  assert.equal(qty().value, '5');
  assert(!complete(r));
  edit(pack(), '');
  assert(qty().disabled);
  assert.equal(qty().value, '');
  edit(pack(), '1');
  assert.equal(qty().value, '25');
  for (const status of ['已加购', '待核账', '自备', '缺件']) {
    r.status = status;
    draw();
    assert(qty().disabled && pack().disabled);
  }
  const rod = (c, label = '1×3圆条 1根', status = '已确认') => {
    const row = pendingPart('87994', c, 1);
    assignProduct(row, '123456', { title: '圆条 87994', shop: true, groups: [[{ label }]] });
    if (label === '1×3圆条 1根') {
      assert.equal(row.pack, '1');
    }
    return { ...row, status, pack: '' };
  };
  store.project = {
    shopHost: 'shop100000001.taobao.com',
    version: '0.9.7',
    name: 'rods',
    rows: [
      rod('11'),
      rod('1'),
      { ...rod('5'), pack: '2' },
      rod('7', '1根 / 2根'),
      rod('3', '混装 2根'),
      rod('86', '1×3圆条 1根', '已加购'),
      rod('85', '1×3圆条 1根', '待核账'),
      { ...rod('6'), manualUnits: 0 },
    ],
  };
  await init();
  assert.equal(rows.map((x) => x.pack).join(','), '1,1,2,,,,,');
  assert.equal(rows.map(units).join(','), '1,1,1,0,0,0,0,0');
  assert.equal(
    rows
      .filter((x) => eligible('add', x))
      .map((x) => x.c)
      .join(','),
    '11,1,5'
  );
  assert.equal(pack().value, '1');
  assert.equal(qty().value, '1');
  await save();
  await init();
  assert.equal(rows.map((x) => x.pack).join(','), '1,1,2,,,,,');
}

vm.runInContext(`(${testPurchaseQuantities})()`, context)
  .then(() =>
    console.log(
      'PASS read-only demand, manual units, reset, persisted overrides, preview, CSV, review, zero and locked rows'
    )
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
