const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const controls = {};
const store = {};
const element = (tag) => ({
  tag,
  value: '',
  dataset: {},
  validity: { valid: true },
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
const document = {
  createElement: element,
  getElementById: (id) => (controls[id] ??= element('div')),
};
const local = {
  get: async () => structuredClone(store),
  set: async (data) => {
    if (store.fail) {
      throw Error('storage');
    }
    Object.assign(store, structuredClone(data));
  },
};
const context = vm.createContext({
  document,
  assert,
  store,
  chrome: { storage: { local } },
  navigator: { locks: { request() {} } },
});
vm.runInContext(
  ['core', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  context
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testManualConfirmation() {
  const part = (p = '60483', c = '1') => {
    const r = pendingPart(p, c, 4);
    assignProduct(r, '100000000002', {
      title: '国产积木 ' + p,
      shop: true,
      groups: [[{ label: '浅灰1个' }, { label: '白色1个' }]],
    });
    r.pick = ['浅灰1个'];
    r.pack = '1';
    return r;
  };
  const seed = async (list) => {
    store.project = {
      shopHost: 'shop100000001.taobao.com',
      version: '0.9.7',
      name: 'test',
      rows: list,
    };
    $('status').value = '';
    await init();
  };
  const cell = (i) => $('rows').children[0].children[i].children;
  const manual = () =>
    cell(5).find((node) => node.tag === 'label' && node.children[1] === '手动确认')?.children[0];
  const toggle = async (checked) => {
    const box = manual();
    assert(box && !box.disabled);
    box.checked = checked;
    await box.onchange();
  };
  const pick = (value) => {
    const select = cell(2).find((el) => el.tag === 'select');
    select.value = value;
    select.onchange();
  };
  const preview = () => cell(5).some((node) => node.textContent === '单项预演');

  await seed([part()]);
  $('status').value = '待确认';
  $('status').onchange();
  assert(!manual().checked && !preview());
  assert(!complete(rows[0]));
  assert.match(confirmationIssue(rows[0]), /所选色.*手动确认/);
  store.fail = true;
  await toggle(true);
  store.fail = false;
  assert(!manual().checked);
  assert.equal(rows[0].status, '待确认');
  assert.match($('msg').textContent, /保存失败/);
  await toggle(true);
  assert.equal(store.project.rows[0].status, '已确认');
  assert(manual().checked && preview());
  assert.equal(visible().length, 1);
  assert(cell(2).some((x) => x.textContent?.includes('所选色与清单不符')));
  assert(!$('dry').disabled && !$('add').disabled);
  assert($('batchConfirm').disabled);
  $('refreshFilter').onclick();
  assert.equal(visible().length, 0);
  $('status').value = '';
  await init();
  assert(manual().checked && complete(rows[0]));
  reviewCart(rows, () => assert.fail());
  assert.match($('order').children[0].textContent, /所选色与清单不符.*浅灰1个/);
  const calls = [];
  visit = async () => {};
  send = async (task, args) => {
    calls.push(task);
    assert.equal(task, 'prepare');
    assert(args.previewOnly);
    assert.equal(args.qty, 4);
    return { ready: true, observed: 4 };
  };
  await run('dry', rows);
  assert.equal(calls.join(','), 'prepare');
  assert(rows[0].preview.ok);
  await toggle(false);
  assert(!manual().checked && !preview());
  assert(!rows[0].specReviewKey);
  await toggle(true);
  pick('白色1个');
  assert(!manual().checked);
  assert(!rows[0].specReviewKey);
  assert(!rows[0].preview);
  assert(preview());
  pick('');
  assert(!manual());
  assert(!preview());
  assert.equal(rows[0].status, '待读规格');

  for (const special of [{ pack: '' }, { manualUnits: 0 }]) {
    await seed([{ ...part(), ...special }]);
    await toggle(true);
    assert(manual().checked);
    assert(!preview());
    assert($('dry').disabled && $('add').disabled);
    assert.match($('summary').textContent, /已确认 1 条.*可预演 0 条.*可加购 0 条/);
  }
  await seed([{ ...part(), title: '另一个型号 40123' }]);
  assert(cell(2).some((x) => x.textContent?.includes('标题未精确匹配编号')));
  await toggle(true);
  assert(complete(rows[0]));
  assert(manual().checked);
  const qty = cell(4)[0];
  qty.value = '2';
  qty.onchange();
  assert(!manual().checked);
  assert(!rows[0].specReviewKey);
  assert(!complete(rows[0]));

  const multi = part();
  multi.groups.push([{ label: '短款' }, { label: '长款' }]);
  multi.pick.push('');
  await seed([multi]);
  $('status').value = '待读规格';
  $('status').onchange();
  assert.equal(visible().length, 1);
  assert(!manual());
  assert($('batchConfirm').disabled);
  assert($('readAll').disabled && $('match').disabled && $('matchForeground').disabled);
  const style = cell(2).filter((el) => el.tag === 'select')[1];
  style.value = '短款';
  style.onchange();
  assert(manual());
  assert.equal(store.project.rows[0].status, '待确认');
  assert.equal(visible().length, 1);
  $('refreshFilter').onclick();
  assert.equal(visible().length, 0);
  $('status').value = '待确认';
  $('status').onchange();
  pick('');
  assert(!manual());
  assert.equal(store.project.rows[0].status, '待读规格');
  assert.equal(visible().length, 1);
  $('refreshFilter').onclick();
  assert.equal(visible().length, 0);
  multi.pick[1] = '短款';
  multi.groups[1][0].off = true;
  await seed([multi]);
  assert(!manual());
  assert.equal(rows[0].status, '待读规格');
  const unresolved = pendingPart('60483', '11', 4);
  assignProduct(unresolved, multi.id, { title: multi.title, shop: true, groups: multi.groups });
  assert.equal(unresolved.status, '待读规格');
  assert(!hasSelectedSpecs(unresolved));
  assert(
    useCatalog(unresolved, '', false, [
      { id: multi.id, title: multi.title, shop: true, groups: multi.groups },
    ])
  );
  assert.equal(unresolved.status, '待读规格');
  assert(!hasSelectedSpecs(unresolved));
  for (const status of ['已加购', '待核账', '自备', '缺件']) {
    await seed([{ ...part(), status }]);
    assert(!manual());
  }
  await seed([part(), { ...part('60483', '86'), status: '已确认' }]);
  await toggle(true);
  assert(manual().checked);
  assert(eligible('dry', rows[0]));
  assert(eligible('add', rows[0]));
  await seed([part(), { ...part('60484', '86'), status: '已确认' }]);
  await toggle(true);
  assert(!manual().checked);
  assert.match($('msg').textContent, /查重/);
  assert.equal(calls.length, 1);

  const sleeve = (c, n) => {
    const r = pendingPart('32054', c, n);
    assignProduct(r, '100000000003', {
      title: '国产积木32054长套栓',
      shop: true,
      groups: [[{ label: '1x3套栓1个' }]],
    });
    return r;
  };
  const colors = [sleeve('11', 7), sleeve('5', 6), sleeve('86', 4)];
  await seed(colors);
  for (const color of ['黑色', '红色', '浅蓝灰']) {
    $('filter').value = color;
    $('filter').oninput();
    assert.equal(visible().length, 1);
    assert(!manual().checked);
    await toggle(true);
    assert(manual().checked);
  }
  $('filter').value = '';
  await init();
  assert(rows.every((r) => r.status === '已确认' && eligible('dry', r) && eligible('add', r)));
  assert.equal(rows.map(units).join(','), '7,6,4');
  assert.match($('summary').textContent, /已确认 3 条.*可预演 3 条.*可加购 3 条/);
  assert(!$('dry').disabled && !$('add').disabled);
  assert(cell(2).some((x) => x.textContent?.includes('共用同一淘宝规格')));
  assert(!cell(2).some((x) => x.textContent?.includes('暂停自动加购')));
  assert.equal(signature(rows[0]), signature(rows[1]));
  $('add').onclick();
  assert.equal($('order').children.length, 3);
  for (const [i, n] of [7, 6, 4].entries()) {
    const line = $('order').children[i].textContent;
    assert.match(line, /共用同一淘宝规格/);
    assert(line.includes('× ' + n + ' 份'));
  }
  $('review').returnValue = 'cancel';
  await $('review').onclose();
  assert.equal(calls.length, 1);
  await toggle(false);
  assert.equal(rows[1].status, '已确认');
  assert.equal(rows[2].status, '已确认');

  // An already confirmed color can be outside the current filter. Both remaining colors need opt-in.
  await seed([{ ...colors[0], status: '已确认' }, colors[1], colors[2]]);
  $('status').value = '待确认';
  $('status').onchange();
  $('batchConfirm').onclick();
  const checks = $('confirmList').children.map((label) => label.children[0]);
  assert.equal(checks.length, 2);
  assert(checks.every((b) => !b.checked));
  assert($('confirmSkip').hidden);
  for (const check of checks) {
    check.checked = true;
    check.onchange();
  }
  $('confirmReview').returnValue = 'confirm';
  await $('confirmReview').onclose();
  assert(rows.every((r) => r.status === '已确认'));
  assert(!$('add').disabled);
  assert.equal(visible().length, 2);
  assert.equal(calls.length, 1);
  for (const status of ['待核账', '已加购']) {
    await seed([colors[1], { ...colors[0], status }]);
    await toggle(true);
    assert(manual().checked);
    assert(eligible('add', rows[0]));
    assert.equal(rows[1].status, status);
    assert(!eligible('add', rows[1]));
    $('add').onclick();
    assert.equal($('order').children.length, 1);
    assert($('order').children[0].textContent.includes(status));
    $('review').returnValue = 'cancel';
    await $('review').onclose();
  }
  const red = sleeve('5', 6);
  red.pick = ['红色1个'];
  red.groups = [[{ label: '红色1个' }]];
  await seed([
    { ...red, status: '已确认' },
    { ...colors[0], status: '已确认' },
  ]);
  assert(rows.every((r) => eligible('add', r)));
  assert(!$('add').disabled);
  assert(duplicate(rows[0], [{ ...rows[0] }]));
  await seed([
    { ...colors[0], status: '已确认' },
    { ...colors[1], p: '32055', status: '已确认' },
  ]);
  assert($('add').disabled);
  assert(rows.every((r) => !eligible('add', r)));
  await run('add', [rows[0]]);
  assert.equal(calls.length, 1);
  assert.match(rows[0].note, /重复规格/);
}

vm.runInContext(`(${testManualConfirmation})()`, context)
  .then(() =>
    console.log(
      'PASS inline confirmation, color conflicts, warning retention, reload, dry run, quantity, duplicates and locked rows'
    )
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
