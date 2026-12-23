const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync('src/index.html', 'utf8');
assert.match(html, /id="batchConfirm"[^>]*>批量确认<\/button>/);
assert.match(html, /<dialog id="confirmReview"[\s\S]*?id="applyConfirm"[^>]*value="confirm"/);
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
const document = { createElement: element, getElementById: (id) => (controls[id] ??= element()) };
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
async function testBatchConfirmation() {
  const ready = (p, c = '11', label = '黑色 2个') => {
    const r = pendingPart(p, c, 7);
    assignProduct(r, '991' + p, { title: '零件 ' + p, shop: true, groups: [[{ label }]] });
    return r;
  };
  const first = ready('100');
  const second = ready('101', '86', '浅灰 1个');
  const third = ready('102');
  first.manualUnits = 2;
  first.preview = { ok: true, observed: 2 };
  first.note = '之前的预演';
  const job = { mode: 'lookup', keys: ['150/11'], index: 0, hits: 0, fresh: false };
  const initial = [first, second, third, pendingPart('150', '11', 1)];
  let project = { name: '确认测试', version: '0.9.7', rows: initial, batch: { pending: job } };
  let fail = false;
  let writes = 0;
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => ({ project: structuredClone(project) }),
        set: async (data) => {
          if (fail) {
            throw Error('storage');
          }
          writes++;
          project = structuredClone(data.project);
        },
      },
    },
  };
  await init();
  const button = $('batchConfirm');
  const dialog = $('confirmReview');
  const apply = $('applyConfirm');
  const open = () => {
    assert(!button.disabled);
    button.onclick();
    assert(dialog.open);
  };
  const close = async (value) => {
    dialog.open = false;
    dialog.returnValue = value;
    await dialog.onclose();
  };
  const boxes = () => $('confirmList').children.map((label) => label.children[0]);
  const status = (value) => {
    $('status').value = value;
    $('status').onchange();
  };
  const filter = (value) => {
    $('filter').value = value;
    $('filter').oninput();
  };
  busy = true;
  draw();
  assert(button.disabled);
  button.onclick();
  assert(!dialog.open);
  busy = false;
  status('待查');
  assert(button.disabled);
  status('待确认');
  open();
  assert.equal(boxes().length, 3);
  assert.equal(apply.textContent, '确认 3 条');
  assert.match($('confirmCount').textContent, /当前筛选 3 条/);
  assert($('confirmSkip').hidden);
  assert.equal(
    $('confirmList').children[0].children[2].children[0].textContent,
    '每份 2 件 × 2 份'
  );
  for (const box of boxes()) {
    box.checked = false;
    box.onchange();
  }
  assert(apply.disabled);
  await close('cancel');
  assert.equal(writes, 0);
  open();
  await close('');
  assert.equal(writes, 0);
  open();
  fail = true;
  await close('confirm');
  fail = false;
  assert.equal(writes, 0);
  assert.deepEqual(structuredClone(rows), structuredClone(initial));
  assert.match($('msg').textContent, /保存失败/);
  assert(!busy);
  open();
  rows[0].manualUnits = 3;
  await close('confirm');
  assert.equal(writes, 0);
  assert.match($('msg').textContent, /重新核对/);
  rows[0].manualUnits = 2;
  await updateSelection([rows[0], rows[1], rows[3]], true);
  filter('102');
  assert(button.disabled);
  filter('10');
  open();
  assert.equal(boxes().length, 2);
  assert.match($('confirmCount').textContent, /当前勾选 2 条/);
  boxes()[1].checked = false;
  boxes()[1].onchange();
  assert.equal(apply.textContent, '确认 1 条');
  const before = writes;
  lastPreview = rows[0];
  await close('confirm');
  assert.equal(writes, before + 1);
  assert.equal(rows[0].status, '已确认');
  assert(!rows[0].note);
  assert.equal(units(rows[0]), 2);
  assert.equal(rows[0].preview.observed, 2);
  assert.equal(lastPreview, rows[0]);
  assert.equal(visible().length, 3);
  assert.equal(rows[1].status, '待确认');
  assert.equal(rows[2].status, '待确认');
  assert.equal(selected.size, 3);
  assert.equal(pending.mode, 'lookup');
  assert.equal(pending.index, 0);
  $('refreshFilter').onclick();
  assert.equal(visible().length, 2);
  assert.equal(scope().length, 1);
  await init();
  assert.equal(rows[0].status, '已确认');
  assert.equal(selected.size, 3);
  assert.equal(pending.mode, 'lookup');
  await updateSelection(rows, false);
  filter('');
  open();
  assert.equal(boxes().length, 2);
  await close('confirm');
  assert.equal(project.rows.filter((r) => r.status === '已确认').length, 3);
  assert.equal(rows[3].status, '待查');
  assert(button.disabled);
  assert.equal($('status').value, '待确认');
  assert.equal(visible().length, 2);
  $('refreshFilter').onclick();
  assert.equal(visible().length, 0);

  // Missing color text and a failed preview both require a deliberate choice, not exclusion.
  const pin = ready('2780', '11', '摩擦销-紧栓1个');
  const blue = ready('6558', '7', '蓝色 1个');
  const error = '直接填写 204 份未生效，页面仍为 1 份，已暂停';
  Object.assign(pin, {
    n: 204,
    id: '100000000001',
    note: error,
    preview: { ok: false, requested: 204, observed: '1', error },
  });
  assert(complete(pin));
  assert.equal(colorCheck(pin).key, 'check');
  project = {
    name: '2780',
    version: '0.9.7',
    rows: [pin, blue],
    batch: { selected: ['2780/11', '6558/7'] },
  };
  await init();
  open();
  assert.equal(boxes().length, 2);
  assert.equal(boxes()[0].checked, false);
  assert(boxes()[1].checked);
  assert.equal(apply.textContent, '确认 1 条');
  assert($('confirmSkip').hidden);
  assert.match($('confirmCount').textContent, /可确认 2 条 · 其中 1 条需手动勾选/);
  const warnings = $('confirmList').children[0].children[1].children.filter(
    (el) => el.className === 'hint'
  );
  assert.equal(warnings.length, 2);
  assert.match(warnings[0].textContent, /实物图.*黑色/);
  assert(warnings[1].textContent.includes(error));
  boxes()[0].checked = true;
  boxes()[0].onchange();
  assert.equal(apply.textContent, '确认 2 条');
  await close('cancel');
  open();
  assert(!boxes()[0].checked);
  await close('confirm');
  assert.equal(rows[0].status, '待确认');
  assert.equal(rows[1].status, '已确认');
  $('refreshFilter').onclick();
  open();
  assert.equal(boxes().length, 1);
  assert(apply.disabled);
  boxes()[0].checked = true;
  boxes()[0].onchange();
  assert(!apply.disabled);
  await close('confirm');
  assert.equal(project.rows[0].status, '已确认');
  assert.equal(project.rows[0].note, error);
  assert.equal(project.rows[0].preview.ok, false);
  assert.equal(units(rows[0]), 204);

  // Each warning alone also needs opt-in. A new warning invalidates an open review.
  project = {
    name: '单项提醒',
    version: '0.9.7',
    rows: [
      { ...ready('209'), preview: { ok: false } },
      ready('210', '11', '摩擦销 1个'),
      ready('211'),
    ],
  };
  await init();
  open();
  assert.equal(boxes().length, 3);
  assert(!boxes()[0].checked && !boxes()[1].checked && boxes()[2].checked);
  rows[2].preview = { ok: false };
  await close('confirm');
  assert.match($('msg').textContent, /重新核对/);
  assert(rows.every((r) => r.status === '待确认'));

  // All rows with a repeated signature must be skipped, including matches outside the filter.
  const same = (p, id, label = '黑色 2个') => ({ ...ready(p, '11', label), id });
  const blocked = ['已确认', '待核账', '已加购'].map((status, i) => ({
    ...ready('8' + i + '1'),
    status,
  }));
  const diff = {
    ...ready('001'),
    p: '18939c06',
    id: '910001',
    title: '18938+18939 56齿大旋转台（内光滑）',
  };
  const exceptions = [
    ...blocked.map((r, i) => same('20' + i, r.id)),
    same('203', '123456'),
    same('204', '123456', '黑色 2个 多人加购'),
    { ...ready('205'), shop: false },
    { ...ready('206'), title: '1206' },
    { ...ready('207'), manualUnits: 0 },
    { ...ready('208'), pack: '' },
    { ...ready('211'), groups: [[{ label: '蓝色 2个' }]], pick: ['蓝色 2个'] },
    diff,
  ];
  const untouched = [
    ...blocked,
    {
      ...pendingPart('215', '11', 1),
      items: [{ id: '123456', title: '215 零件' }],
      status: '待选商品',
    },
    { ...ready('212'), pick: [''], status: '待读规格' },
    { ...ready('213'), groups: [[{ label: '黑色 2个', off: true }]], status: '待读规格' },
    pendingPart('214', '11', 1),
    ...['缺件', '自备'].map((status, i) => ({ ...ready('9' + i + '0'), status })),
  ];
  project = { name: '跳过', version: '0.9.7', rows: [...exceptions, ...untouched] };
  await init();
  const prior = writes;
  open();
  assert.equal(boxes().length, 0);
  assert(apply.disabled);
  assert($('confirmSkip').open);
  const reasons = $('confirmReasons').children.map((el) => el.textContent);
  assert.equal(reasons.length, exceptions.length);
  assert.equal(reasons.filter((s) => s.includes('已绑定')).length, 3);
  assert.equal(reasons.filter((s) => s.includes('本批商品及规格重复')).length, 2);
  for (const text of ['店铺', '编号', '为 0', '每份件数', '所选色', '齿']) {
    assert(
      reasons.some((s) => s.includes(text)),
      text
    );
  }
  await close('confirm');
  assert.equal(writes, prior);
  status('');
  open();
  assert.equal($('confirmReasons').children.length, project.rows.length);
  assert.equal(
    $('confirmReasons').children.filter((el) => el.textContent.includes('待读规格')).length,
    2
  );
  await close('cancel');
  assert.deepEqual(structuredClone(rows), structuredClone(project.rows));
}

vm.runInContext(`(${testBatchConfirmation})()`, context)
  .then(() =>
    console.log(
      'PASS local batch confirmation, review exclusions, duplicate checks, filtered scope, persistence and failed save'
    )
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
