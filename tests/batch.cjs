const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync('src/index.html', 'utf8');
assert.match(html, /<label>\s*每组联网\s*<input id="groupSize"[^>]*>\s*条\s*<\/label>/);
assert.doesNotMatch(html, /id="sample"|还原机械臂|id="exportAdded"|导出明细/);
assert.equal(html.match(/id="export"/g).length, 1);
assert(!fs.existsSync('src/arm.xml'));

// 检查筛选、刷新和导出在同一组中，允许标签之间和属性之间换行。
const toolbar = html.match(
  /<div class="buttons">\s*<select id="status">([\s\S]*?)<\/select>([\s\S]*?)<\/div>/
);
assert(toolbar, '找不到状态筛选栏');
const [, statuses, actions] = toolbar;
assert.match(statuses, /<option>待选商品<\/option>/);
const refresh = actions.match(/^\s*<button\s+id="refreshFilter"([^>]*)>\s*刷新筛选\s*<\/button>/);
assert(refresh, '刷新筛选应紧跟状态下拉框');
assert.doesNotMatch(refresh[1], /\b(?:hidden|disabled)\b/);
assert.match(actions.slice(refresh[0].length), /^\s*<button\s+id="export"[^>]*>\s*导出 CSV/);

const controls = {};
const store = {};
const pauses = [];
const visits = [];
let blob;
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
  click() {},
  showModal() {
    this.open = true;
  },
});
const document = {
  createElement: el,
  getElementById: (id) => (id === 'sample' ? null : (controls[id] ??= el())),
};
const local = {
  get: async () => structuredClone(store),
  set: async (data) => Object.assign(store, structuredClone(data)),
};
const context = vm.createContext({
  assert,
  document,
  store,
  visits,
  pauses,
  chrome: { storage: { local } },
  structuredClone,
  confirm: () => true,
  Blob,
  URL: Object.assign(class extends URL {}, {
    createObjectURL: (b) => {
      blob = b;
      return 'test';
    },
  }),
  getBlob: () => blob.text(),
  navigator: { locks: { request() {} } },
  setTimeout: (fn, ms) => {
    if (ms) {
      pauses.push(ms);
    }
    queueMicrotask(fn);
  },
});
vm.runInContext(
  ['core', 'catalog', 'batch', 'app']
    .map((k) => fs.readFileSync('src/' + k + '.js', 'utf8'))
    .join('\n'),
  context
);

// 用例在上面创建的 VM 上下文中运行，直接访问扩展脚本和模拟的浏览器接口。
async function testBatchProgress() {
  let fail = false;
  const ids = ['101', '102', '103', '104', '105'];
  const seed = () => {
    store.project = {
      name: 'test',
      shopHost: 'shop100000001.taobao.com',
      version: '0.9.7',
      rows: ids.map((p) => pendingPart(p, '11', 10)),
    };
  };
  seed();
  await init();
  assert.match($('stats').textContent, /5 条.*50 件.*已加购 0 条.*待核账 0 条/);
  assert.equal($('export').textContent, '导出 CSV（5 条）');
  $('export').onclick();
  const allRows = await getBlob();
  assert.equal(allRows.split('\r\n').length, ids.length + 1);
  assert(ids.every((id) => allRows.includes('"' + id + '"')));
  $('filter').value = '101';
  $('filter').oninput();
  assert.equal(visible().length, 1);
  assert.equal($('export').textContent, '导出 CSV（1 条）');
  $('export').onclick();
  const one = await getBlob();
  assert.equal(one.split('\r\n').length, 2);
  assert(one.includes('"101"'));
  $('filter').value = '999';
  $('filter').oninput();
  assert($('export').disabled);
  assert(!$('emptyList').hidden);
  $('export').onclick();
  assert.equal(await getBlob(), one);
  $('filter').value = '';
  draw();
  const checkRefresh = () => {
    assert(!$('refreshFilter').hidden);
    assert(!$('refreshFilter').disabled);
  };
  checkRefresh();
  const choose = async (i) => {
    const box = $('rows').children[i].children[0].children[0].children[0];
    assert.equal(box.type, 'checkbox');
    box.checked = true;
    await box.onchange();
  };
  await choose(0);
  await choose(2);
  await choose(4);
  assert.equal(selected.size, 3);
  assert($('selectAll').indeterminate);
  assert.equal($('selection').textContent, '已选 3 条');
  assert(!$('add').open && $('add').disabled);
  $('filter').value = '102';
  draw();
  assert($('lookup').disabled && $('export').disabled);
  assert.equal($('selection').textContent, '已选 0 条');
  $('filter').value = '101';
  draw();
  assert($('selectAll').checked);
  assert.equal($('selection').textContent, '已选 1 条');
  assert.equal($('summary').textContent, '已确认 0 条');
  exportData();
  const csv = await getBlob();
  assert(csv.includes('101') && !csv.includes('103'));
  pauses.length = 0;
  $('filter').value = '';
  draw();
  assert.equal($('selection').textContent, '已选 3 条');
  const setting = async (key, value) => {
    $(key).value = String(value);
    await $(key).onchange();
  };
  await setting('groupSize', 2);
  await setting('minWait', 1);
  await setting('maxWait', 2);
  await setting('minWait', 3);
  assert.equal(settings.minWait, 1);
  Math.random = () => 0.999;
  visit = async (url) => {
    visits.push(url);
    if (fail) {
      throw Error('需要登录或完成页面验证');
    }
  };
  send = async (task, req) => {
    assert.equal(task, 'list');
    return {
      items: [{ id: '990' + req.p, title: req.p + ' 零件' }],
      info: { exact: 1, keyword: req.p },
    };
  };
  await $('lookup').onclick();
  assert.equal(visits.length, 2);
  assert.equal(
    pauses.reduce((x, y) => x + y, 0),
    2000
  );
  assert.equal(store.project.batch.pending.index, 2);
  assert(!$('resumeBatch').hidden);
  assert.equal(rows[0].status, '待读规格');
  assert.equal(rows[1].status, '待查');
  assert.equal(rows[2].status, '待读规格');
  assert.equal(rows[4].status, '待查');
  await init();
  assert.equal(selected.size, 3);
  assert.equal(settings.groupSize, 2);
  assert.equal(visits.length, 2);
  $('filter').value = '101';
  await resumeBatch();
  assert.equal(visits.length, 2);
  $('filter').value = '';
  await $('resumeBatch').onclick();
  assert.equal(visits.length, 3);
  assert(visits[2].endsWith('105'));
  assert(!pending);
  assert.equal(store.project.batch.pending, null);
  await $('unselect').onclick();
  assert.equal(selected.size, 0);
  $('selectAll').checked = true;
  await $('selectAll').onchange();
  assert.equal(selected.size, 5);
  fail = true;
  await $('match').onclick();
  assert.equal(pending.index, 0);
  assert.equal(visits.length, 4);
  assert.match($('msg').textContent, /验证/);
  await $('cancelBatch').onclick();
  assert(!pending);
  seed();
  await init();
  fail = false;
  await setting('minWait', 1);
  await setting('maxWait', 1);
  const old = visits.length;
  const timeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => {
    if (ms === 250) {
      assert.match($('batchStatus').textContent, /等待/);
      $('stop').onclick();
    }
    timeout(fn, ms);
  };
  await $('lookup').onclick();
  assert.equal(visits.length, old + 1);
  assert.equal(pending.index, 1);
  assert.equal(rows[1].status, '待查');
  assert.equal(rows[1].note, '');
  globalThis.setTimeout = timeout;
  await init();
  rows[1].status = '待核账';
  await resumeBatch();
  assert.equal(visits.length, old + 4);
  assert(!visits.slice(old).some((x) => x.endsWith('102')));
  assert(!pending);
  seed();
  await init();
  for (const r of rows) {
    assignProduct(r, '990' + r.p, {
      title: r.p + ' 零件',
      shop: true,
      groups: [[{ label: '黑色 1个' }]],
    });
    r.status = '已确认';
  }
  await choose(2);
  await choose(4);
  await setting('groupSize', 1);
  $('add').onclick();
  assert.equal($('order').children.length, 1);
  assert.match($('order').children[0].textContent, /103/);
  $('review').returnValue = 'cancel';
  $('review').onclose();
  assert(!pending);
  assert.equal(visits.length, old + 4);

  // A previous "只查商品" or older "查找并读规格" may have stopped at a direct link.
  const part = '6558';
  const item = '100000000001';
  const title = '国产积木 6558';
  const calls = [];
  store.project = {
    name: 'candidates',
    shopHost: 'shop100000001.taobao.com',
    version: '0.9.7',
    rows: [pendingPart(part, '7', 94), pendingPart(part, '11', 3)],
  };
  await init();
  visit = async (url, front) => {
    assert.equal(front, false);
    calls.push(url);
  };
  send = async (task) => {
    if (task === 'list') {
      return {
        items: [{ id: item, title, manual: true, inspectable: true }],
        info: { exact: 1, keyword: part },
      };
    }
    assert.equal(task, 'read');
    return { shop: true, title, groups: [[{ label: '蓝色1个' }, { label: '黑色1个' }]] };
  };
  await $('lookup').onclick();
  assert.deepEqual(calls, [searchURL(part)]);
  assert(rows.every((r) => r.status === '待读规格' && !r.groups.length));
  store.project.rows[1].searchInfo.source = 'find';
  await init();
  assert(!$('match').disabled);
  assert(!$('readAll').disabled);
  await $('match').onclick();
  assert.deepEqual(calls, [searchURL(part), itemURL(item)]);
  assert.equal(rows[0].pick[0], '蓝色1个');
  assert.equal(units(rows[0]), 94);
  assert.equal(rows[1].pick[0], '黑色1个');
  assert.equal(units(rows[1]), 3);
  assert(rows.every((r) => r.status === '待确认'));
  assert($('match').disabled);
  assert.equal(catalog.length, 1);

  // Preserve the filtered table, not just the selected or eligible rows, across redraws.
  seed();
  store.project.rows[3].status = '自备';
  await init();
  $('status').value = '待查';
  $('status').onchange();
  await choose(0);
  await choose(2);
  await choose(3);
  await setting('groupSize', 2);
  const shown = () =>
    visible()
      .map((r) => r.p)
      .join(',');
  const states = () =>
    $('rows')
      .children.map((e) => e.dataset.s)
      .join(',');
  const snapshots = [];
  send = async (task, req) => {
    if (task === 'list') {
      snapshots.push(states());
      return {
        items: [{ id: '990' + req.p, title: '零件 ' + req.p }],
        info: { exact: 1, keyword: req.p },
      };
    }
    return { shop: true, title: '零件 ' + req.id.slice(3), groups: [[{ label: '黑色1个' }]] };
  };
  await $('match').onclick();
  assert.equal(snapshots[1], '待确认,待查,待查,待查');
  assert.equal(pending.index, 2);
  assert.equal(states(), '待确认,待查,待确认,待查');
  assert.equal($('export').textContent, '导出勾选项 CSV（1 条）');
  $('export').onclick();
  assert.match(await getBlob(), /\n"105".*"待查"/);
  assert.equal((await getBlob()).split('\r\n').length, 2);
  checkRefresh();
  assert.equal(shown(), '101,102,103,105');
  assert.equal($('selection').textContent, '已选 3 条');
  await $('resumeBatch').onclick();
  assert(!pending);
  assert.equal(states(), '待确认,待查,待确认,待确认');
  assert.equal(shown(), '101,102,103,105');
  assert.equal($('status').value, '待查');
  checkRefresh();
  assert($('match').disabled);
  assert.equal(scope().length, 3);
  $('refreshFilter').onclick();
  assert.equal(shown(), '102');
  assert.equal(selected.size, 3);
  assert.equal(scope().length, 0);
  checkRefresh();

  // The same behavior applies to a single cached result and to the two-step workflow.
  seed();
  await init();
  $('filter').value = '101';
  $('filter').oninput();
  await $('lookup').onclick();
  assert.equal(states(), '待读规格');
  $('status').value = '待读规格';
  $('status').onchange();
  checkRefresh();
  await $('readAll').onclick();
  assert.equal(states(), '待确认');
  assert.equal($('status').value, '待读规格');
  $('filter').value = '';
  $('filter').oninput();
  assert.equal(shown(), '');
  checkRefresh();
  $('status').value = '待查';
  $('status').onchange();
  assert.equal(shown(), '102,103,104,105');

  // Refresh after the first result. The rest of the batch must stay visible and run once.
  await choose(0);
  await choose(1);
  await choose(2);
  $('cacheMode').value = 'fresh';
  const searches = [];
  send = async (task, req) => {
    assert.equal(task, 'list');
    searches.push(req.p);
    if (searches.length === 2) {
      checkRefresh();
      $('refreshFilter').onclick();
      assert($('batchStatus').textContent.includes('已完成 1/3'));
      assert.equal(shown(), '103,104,105');
    }
    return {
      items: [{ id: '990' + req.p, title: '零件 ' + req.p }],
      info: { exact: 1, keyword: req.p },
    };
  };
  await $('lookup').onclick();
  assert.deepEqual(searches, ['102', '103', '104']);
  assert(!pending);
  assert.equal(states(), '待读规格,待读规格,待查');
  assert.equal(selected.size, 3);
  $('refreshFilter').onclick();
  assert.equal(shown(), '105');
  checkRefresh();

  // Older lists included unresolved product choices in the confirmation filter.
  const items = [
    { id: '123456', title: '国产积木60483小颗粒' },
    { id: '234567', title: '十字轴孔臂60483MOC' },
  ];
  const choice = {
    ...pendingPart('60483', '1', 4),
    items,
    status: '待确认',
    searchInfo: { exact: 2 },
  };
  const resolved = { ...choice, c: '7', id: items[0].id };
  const other = { ...choice, c: '11', items: [items[0], { id: '345678', title: '160483' }] };
  const locked = { ...choice, c: '86', status: '自备' };
  const next = pendingPart('32526', '86', 1);
  const keys = ['60483/1', '32526/86'];
  const job = { mode: 'find', keys, index: 1, hits: 0, fresh: true };
  store.project = {
    shopHost: 'shop100000001.taobao.com',
    version: '0.9.7',
    name: 'choices',
    rows: [choice, resolved, other, locked, next],
    batch: { selected: keys, pending: job },
  };
  await init();
  assert.equal($('batchStatus').textContent, '查找并读规格已暂停 · 1/2 · 下一条 32526/86');
  $('status').value = '待确认';
  $('status').onchange();
  assert.equal(visible().length, 0);
  assert.equal(rows[3].status, '自备');
  $('status').value = '待读规格';
  $('status').onchange();
  assert.deepEqual(
    Array.from(visible(), (r) => r.c),
    ['7']
  );
  $('status').value = '待选商品';
  $('status').onchange();
  assert.deepEqual(
    Array.from(visible(), (r) => r.c),
    ['1', '11']
  );
  assert.equal(scope().length, 1);
  exportData();
  assert((await getBlob()).includes('"待选商品"'));
  rows[0].pack = '1';
  change(rows[0]);
  assert.equal(states(), '待选商品,待选商品');
  const dropdown = $('rows').children[0].children[1].children[0];
  assert.equal(dropdown.children.length, 3);
  assert(!dropdown.value);
  const opened = [];
  visit = async (url) => opened.push(url);
  send = async (task, req) => {
    assert.equal(task, 'read');
    assert.equal(req.id, items[1].id);
    return { shop: true, title: items[1].title, groups: [[{ label: '白色1个' }]] };
  };
  dropdown.value = items[1].id;
  await dropdown.onchange();
  assert.deepEqual(opened, [itemURL(items[1].id)]);
  assert.equal(rows[0].id, items[1].id);
  assert.equal($('status').value, '待选商品');
  assert.equal(states(), '待确认,待选商品');
  assert.equal(rows[0].pick[0], '白色1个');
  assert.equal(units(rows[0]), 4);
  $('refreshFilter').onclick();
  assert.equal(scope().length, 0);
  assert.equal(selected.size, 2);
  await init();
  assert.deepEqual(
    Array.from(visible(), (r) => r.c),
    ['11']
  );
  assert.deepEqual([...selected], keys);
  assert.deepEqual(structuredClone(pending), structuredClone(job));
  $('status').value = '待确认';
  $('status').onchange();
  assert.equal(scope()[0].c, '1');

  // Older interrupted reads stored a unique direct candidate as awaiting confirmation.
  const label = '兼容国产59443小颗粒积木科技6538C零件散件配件1x2十字轴连接';
  const hit = { id: '123456789', title: label, manual: true, inspectable: true };
  const saved = {
    ...pendingPart('6538c', '11', 8),
    status: '待确认',
    id: hit.id,
    listTitle: label,
    items: [hit],
    manualCandidate: true,
    searchInfo: { source: 'find', exact: 1 },
    note: '页面跳转，请查看工作标签页，处理登录或验证',
  };
  const retryRows = [
    saved,
    { ...saved, c: '5', searchInfo: { ...saved.searchInfo, detailRejected: true } },
    { ...saved, c: '7', items: [{ ...hit, inspectable: false }] },
    { ...saved, c: '1', status: '自备' },
    {
      ...saved,
      c: '85',
      title: label,
      shop: true,
      groups: [[{ label: '深灰1个' }]],
      pick: ['深灰1个'],
    },
  ];
  for (const detail of [
    { shop: true, title: label, groups: [[{ label: '黑色1个' }]] },
    { shop: false, title: label, groups: [[{ label: '黑色1个' }]] },
    { shop: true, title: '其他零件 16538C', groups: [[{ label: '黑色1个' }]] },
    { shop: true, title: label, groups: [] },
  ]) {
    store.project = {
      shopHost: 'shop100000001.taobao.com',
      version: '0.9.7',
      name: 'interrupt',
      rows: retryRows,
    };
    $('status').value = '待读规格';
    await init();
    assert.deepEqual(
      Array.from(visible(), (r) => r.c),
      ['11', '5', '7']
    );
    assert.match(rows[0].note, /登录/);
    assert.deepEqual(
      Array.from(
        visible().filter((r) => eligible('read', r)),
        (r) => r.c
      ),
      ['11']
    );
    assert.equal(rows[3].status, '自备');
    assert($('batchConfirm').disabled);
    assert(!$('readAll').disabled && !$('match').disabled && !$('matchForeground').disabled);
    opened.length = 0;
    send = async (task, req) => {
      assert.equal(task, 'read');
      assert.equal(req.id, hit.id);
      return detail;
    };
    await $('readAll').onclick();
    assert.deepEqual(opened, [itemURL(hit.id)]);
    assert.equal(visible().length, 3);
    $('refreshFilter').onclick();
    if (!detail.groups.length) {
      assert.equal(visible().length, 3);
      assert.equal(rows[0].status, '待读规格');
      assert(pending);
    } else if (detail.shop && detail.title === label) {
      assert.equal(visible().length, 2);
      assert.equal(rows[0].status, '待确认');
      assert.equal(rows[0].pick[0], '黑色1个');
      assert.equal(units(rows[0]), 8);
    } else {
      assert(!rows[0].groups.length);
      assert(rows[0].searchInfo.detailRejected);
      await init();
      assert.equal(visible().length, 3);
      assert($('readAll').disabled && $('match').disabled && $('matchForeground').disabled);
    }
  }
  // One shared SKU, three separate order attempts. An uncertain result must never be replayed.
  const sleeve = (c, n) => {
    const r = pendingPart('32054', c, n);
    assignProduct(r, '123456789', {
      title: '32054 套栓',
      shop: true,
      groups: [[{ label: '1x3套栓1个' }]],
    });
    return { ...r, status: '已确认' };
  };
  const colors = [sleeve('11', 7), sleeve('5', 6), sleeve('86', 4)];
  store.project = {
    name: 'colors',
    shopHost: 'shop100000001.taobao.com',
    version: '0.9.7',
    rows: colors,
    batch: { selected: colors.map(rowKey) },
  };
  $('filter').value = '';
  $('status').value = '已确认';
  await init();
  assert.equal($('export').textContent, '导出勾选项 CSV（3 条）');
  assert(!$('add').disabled);
  const attempts = [];
  const prepared = [];
  visit = async (url) => assert.equal(url, itemURL(colors[0].id));
  send = async (task, args) => {
    assert(!args.previewOnly);
    assert.equal(args.pick[0], '1x3套栓1个');
    if (task === 'prepare') {
      prepared.push(args.qty);
      return { ready: true, observed: args.qty };
    }
    assert.equal(task, 'add');
    assert.equal(store.project.rows[attempts.length].status, '待核账');
    attempts.push(args.qty);
    if (args.qty === 6) {
      throw Error('未捕获成功提示');
    }
    return { added: true };
  };
  const submitReview = async () => {
    const dialog = $('review');
    assert(dialog.open);
    dialog.open = false;
    dialog.returnValue = 'ok';
    await dialog.onclose();
  };
  $('add').onclick();
  assert.equal($('order').children.length, 3);
  await submitReview();
  assert.equal(rows.map((r) => r.status).join(','), '已加购,待核账,已确认');
  assert.equal(pending.index, 1);
  assert.equal(attempts.join(','), '7,6');
  assert.equal($('export').textContent, '导出勾选项 CSV（1 条）');
  await init();
  await $('resumeBatch').onclick();
  assert.equal($('order').children.length, 1);
  assert.match($('order').children[0].textContent, /待核账.*浅蓝灰.*× 4 份/);
  await submitReview();
  await init();
  assert(!pending);
  assert.equal(prepared.join(','), '7,6,4');
  assert.equal(attempts.join(','), '7,6,4');
  assert.equal(rows.map((r) => r.status).join(','), '已加购,待核账,已加购');
  assert.equal(rows.map(rowKey).join(','), colors.map(rowKey).join(','));
  assert.equal(visible().length, 0);
  assert($('add').disabled);
  await updateSelection([rows[0], rows[2]], false);
  assert($('export').disabled);
  $('status').value = '已加购';
  $('status').onchange();
  assert($('export').disabled);
  await $('unselect').onclick();
  assert.equal($('export').textContent, '导出 CSV（2 条）');
  $('export').onclick();
  const lines = (await getBlob()).split('\r\n');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^"32054","11","黑色","7","1","7".*"已加购"/);
  assert.match(lines[2], /^"32054","86","浅蓝灰","4","1","4".*"已加购"/);
  $('filter').value = '浅蓝灰';
  $('filter').oninput();
  $('export').onclick();
  assert.equal((await getBlob()).split('\r\n').slice(1).join(), lines[2]);
  $('filter').value = '';
  $('status').value = '待核账';
  $('status').onchange();
  $('export').onclick();
  assert((await getBlob()).includes('"待核账"'));
  assert(!(await getBlob()).includes('"已加购"'));
}

vm.runInContext(`(${testBatchProgress})()`, context)
  .then(() =>
    console.log(
      'PASS checkbox scope, product choice migration, manual selection, stable filters, refresh, group pause, random delay, reload, stop, verification, per-row cart recovery and added-only CSV'
    )
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
