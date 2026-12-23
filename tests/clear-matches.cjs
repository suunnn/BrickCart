const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const controls = {};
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
const document = { getElementById: (id) => (controls[id] ??= element()), createElement: element };
const context = vm.createContext({
  document,
  assert,
  structuredClone,
  navigator: { locks: { request() {} } },
});
vm.runInContext(
  ['core', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  context
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testClearMatches() {
  const matched = {
    ...pendingPart('2780', '11', 213),
    status: '已确认',
    id: '100000000001',
    title: '摩擦销 2780',
    items: [{ id: '100000000001', title: '2780' }],
    listTitle: '2780',
    groups: [[{ label: '黑色 1个' }]],
    pick: ['黑色 1个'],
    pack: '1',
    manualCandidate: true,
    shop: true,
    searchInfo: { exact: 1 },
    specReviewKey: 'old',
    controls: {},
    preview: { ok: true, observed: 213 },
    note: '旧记录',
  };
  const locked = ['已加购', '待核账', '自备', '缺件'].map((status) => ({ ...matched, status }));
  const candidate = {
    ...pendingPart('2780', '5', 4),
    items: [{ id: '123456', title: '2780' }],
    status: '待选商品',
  };
  const initial = [
    matched,
    candidate,
    ...locked,
    { ...matched, p: '6558', title: '另一个零件', listTitle: '6558' },
    pendingPart('2780', '7', 5),
  ];
  let stored = { name: '测试', rows: initial, version: '0.9.7' };
  let writes = 0;
  let fail = false;
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => ({ project: structuredClone(stored) }),
        set: async ({ project }) => {
          if (fail) {
            throw Error('storage');
          }
          writes++;
          stored = structuredClone(project);
        },
      },
    },
  };
  await init();
  const button = $('clearMatches');
  const dialog = $('clearReview');
  async function close(value) {
    dialog.open = false;
    dialog.returnValue = value;
    await dialog.onclose();
  }
  $('filter').value = '2780';
  $('filter').oninput();
  assert(!button.disabled);
  lastPreview = rows[0];
  busy = true;
  draw();
  assert(button.disabled);
  button.onclick();
  assert(!dialog.open);
  busy = false;
  draw();
  button.onclick();
  assert(dialog.open);
  assert.match($('clearCount').textContent, /共 7 条，将清空 2 条，其中已确认 1 条/);
  await close('cancel');
  assert.equal(writes, 0);
  assert.deepEqual(structuredClone(rows), structuredClone(initial));
  fail = true;
  button.onclick();
  await close('clear');
  assert.equal(writes, 0);
  assert.equal(lastPreview, rows[0]);
  assert(!busy);
  assert.deepEqual(structuredClone(rows), structuredClone(initial));
  fail = false;
  button.onclick();
  await close('clear');
  assert.equal(writes, 1);
  assert.equal(lastPreview, null);
  assert(button.disabled);
  assert.deepEqual(
    stored.rows,
    structuredClone([
      pendingPart('2780', '11', 213),
      pendingPart('2780', '5', 4),
      ...initial.slice(2),
    ])
  );
  await init();
  assert.deepEqual(structuredClone(rows), stored.rows);
  $('filter').value = '';
  $('status').value = '已加购';
  $('status').onchange();
  assert(button.disabled);
  $('status').value = '已确认';
  $('status').onchange();
  assert(!button.disabled);
  button.onclick();
  await close('clear');
  assert.equal(visible().length, 0);
  assert.equal(rows[6].status, '待查');
  assert(button.disabled);
  assert.deepEqual(structuredClone(rows.slice(2, 6)), structuredClone(locked));
  // Exercise the actual row handler with a different color selected for batch actions.
  const original = { ...matched, manualUnits: 3, cachedAt: 123 };
  const protectedRows = locked.map((r, i) => ({ ...r, p: String(3000 + i) }));
  stored = {
    name: '单行',
    shopHost: 'shop111.taobao.com',
    version: '0.9.7',
    rows: [original, candidate, ...protectedRows, pendingPart('2780', '7', 5)],
    batch: { selected: ['2780/5'] },
    shopDrafts: { 'shop222.taobao.com': [matched] },
  };
  $('status').value = '';
  await init();
  const unlink = (i) =>
    $('rows').children[i].children[1].children.find((n) => n.textContent === '解除匹配');
  assert(unlink(0) && unlink(1));
  for (let i = 2; i < rows.length; i++) {
    assert(!unlink(i));
  }
  busy = true;
  draw();
  assert(unlink(0).disabled);
  busy = false;
  pending = { mode: 'read', keys: ['2780/11'], index: 0 };
  draw();
  assert(unlink(0).disabled);
  pending = null;
  draw();
  lastPreview = rows[0];
  const baseline = structuredClone(stored);
  unlink(0).onclick();
  assert(dialog.open);
  assert.equal($('confirmClear').textContent, '确认解除');
  assert.match($('clearCount').textContent, /2780.*黑色 11.*已确认/);
  await close('cancel');
  assert.deepEqual(structuredClone(stored), baseline);
  fail = true;
  unlink(0).onclick();
  await close('clear');
  fail = false;
  assert.deepEqual(structuredClone(stored), baseline);
  assert.equal(lastPreview, rows[0]);
  assert.equal(rows[0].manualUnits, 3);
  assert.match($('msg').textContent, /保存失败/);
  $('status').value = '已确认';
  $('status').onchange();
  keepBatchView();
  unlink(0).onclick();
  await close('clear');
  assert.equal(visible().length, 0);
  assert.equal(lastPreview, null);
  assert.deepEqual(stored.rows[0], structuredClone(pendingPart('2780', '11', 213)));
  assert.deepEqual(stored.rows.slice(1), baseline.rows.slice(1));
  assert.deepEqual(stored.shopDrafts, baseline.shopDrafts);
  assert.equal(stored.batch.selected.join(','), '2780/5');
  $('status').value = '待查';
  $('status').onchange();
  await init();
  assert.equal(visible()[0].c, '11');
  assert(!unlink(0));
  $('status').value = '待选商品';
  $('status').onchange();
  button.onclick();
  assert.equal($('confirmClear').textContent, '确认清空');
  await close('cancel');
  unlink(0).onclick();
  await close('clear');
  assert.deepEqual(stored.rows[1], structuredClone(pendingPart('2780', '5', 4)));
}

vm.runInContext(`(${testClearMatches})()`, context)
  .then(() =>
    console.log(
      'PASS clear filtered matches, confirmation, protected rows, persistence and failed saves'
    )
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
