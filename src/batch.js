'use strict';

const rowKey = (row) => row.p + '/' + row.c;
// 勾选与暂停任务都使用「编号/色号」作为行标识，排序和筛选不会改变它。
const selected = new Set();
const taskNames = {
  lookup: '只查商品',
  read: '批量读规格',
  find: '查找并读规格',
  dry: '预演已确认项',
  add: '批量加购',
};

const isForegroundBatch = (job) => job?.mode === 'find' && job.foreground === true;

const taskName = (job) => (isForegroundBatch(job) ? '前台' : '') + taskNames[job.mode];
const defaults = { groupSize: 5, minWait: 3, maxWait: 6 };
let settings = { ...defaults };
let pending = null;
let activity = null;

const scope = (current = visible()) =>
  selected.size ? current.filter((row) => selected.has(rowKey(row))) : current;

function eligible(mode, row, peers = rows) {
  if (fixed(row)) {
    return false;
  }
  if (mode === 'lookup') {
    return row.status === '待查';
  }
  if (mode === 'find' && row.status === '待查') {
    return true;
  }
  if (mode === 'read' || mode === 'find') {
    return row.status === '待读规格' && canReadSpecs(row);
  }
  return (
    (mode === 'dry' || mode === 'add') &&
    row.status === '已确认' &&
    complete(row) &&
    !duplicate(row, peers)
  );
}

function validSettings(settings) {
  return (
    settings &&
    Object.keys(defaults).every((key) => Number.isInteger(settings[key])) &&
    settings.groupSize >= 1 &&
    settings.groupSize <= 3000 &&
    settings.minWait >= 1 &&
    settings.minWait <= settings.maxWait &&
    settings.maxWait <= 3600
  );
}

function batchState() {
  return { selected: [...selected], settings, pending };
}

function restoreBatch(data) {
  selected.clear();
  pending = null;
  settings = validSettings(data?.settings) ? { ...data.settings } : { ...defaults };
  for (const key of Object.keys(defaults)) {
    $(key).value = String(settings[key]);
  }
  const keys = new Set(rows.map(rowKey));
  for (const key of data?.selected || []) {
    if (keys.has(key)) {
      selected.add(key);
    }
  }
  const job = data?.pending;
  if (
    job &&
    Object.hasOwn(taskNames, job.mode) &&
    Array.isArray(job.keys) &&
    job.keys.every((key) => keys.has(key)) &&
    Number.isInteger(job.index) &&
    job.index >= 0 &&
    job.index < job.keys.length
  ) {
    pending = job;
  }
}

function updateSelection(list, checked) {
  if (busy) {
    return;
  }
  for (const row of list) {
    checked ? selected.add(rowKey(row)) : selected.delete(rowKey(row));
  }
  draw();
  return save().catch(() => msg('勾选保存失败'));
}

function drawSelection(cell, row) {
  const label = entry(cell, 'label', null, 'rowChoice');
  const box = entry(label, 'input');
  box.type = 'checkbox';
  box.checked = selected.has(rowKey(row));
  box.disabled = busy;
  box.ariaLabel = '选择 ' + row.p + ' · ' + colorName(row.c) + ' ' + row.c;
  box.onchange = () => updateSelection([row], box.checked);
  entry(label, 'strong', row.p);
}

function drawBatch(current, target) {
  $('batchConfirm').disabled = busy || !target.some((row) => row.status === '待确认');
  const all = $('selectAll');
  all.checked = !!current.length && selected.size > 0 && target.length === current.length;
  all.indeterminate = selected.size > 0 && target.length > 0 && !all.checked;
  all.disabled = busy || !current.length;
  $('unselect').disabled = busy || !selected.size;
  $('selection').textContent = selected.size ? '已选 ' + target.length + ' 条' : '按筛选结果处理';
  for (const key of Object.keys(defaults)) {
    $(key).disabled = busy;
  }
  $('resumeBatch').hidden = $('cancelBatch').hidden = !pending || busy;
  $('batchStatus').textContent =
    pending && !busy
      ? taskName(pending) +
        '已暂停 · ' +
        pending.index +
        '/' +
        pending.keys.length +
        ' · 下一条 ' +
        pending.keys[pending.index]
      : '';
  $('batchProgress').hidden = !pending;
  if (pending) {
    $('batchProgress').max = pending.keys.length;
    $('batchProgress').value = pending.index;
  }
}

function confirmationIssue(row) {
  if (row.status !== '待确认') {
    return '当前为「' + row.status + '」';
  }
  if (!row.id || !row.title || !row.groups.length) {
    return '请先选定商品并读取规格';
  }
  if (!row.shop) {
    return '店铺未识别，请核对后在行内手动确认';
  }
  if (!partMatch(row.title, row.p)) {
    return '标题未匹配零件编号，请核对后在行内手动确认';
  }
  const difference = conflict(row);
  if (difference) {
    return difference + '，请核对后在行内手动确认';
  }
  const color = colorCheck(row);
  if (color.key === 'conflict') {
    return color.text + '，请核对后在行内手动确认';
  }
  if (color.key === 'pending') {
    return color.text;
  }
  if (!defaultUnits(row)) {
    return '请填写每份件数';
  }
  if (!units(row)) {
    return '拍几份为 0 或数量无效';
  }
  if (!complete(row)) {
    return '请选全规格并核对选项是否可用';
  }
  return '';
}

function confirmationWarnings(row, peers) {
  const warnings = [];
  const color = colorCheck(row);
  if (color.key === 'check') {
    warnings.push(color.text);
  }
  const shared = sharedColorWarning(row, peers);
  if (shared) {
    warnings.push(shared);
  }
  if (row.preview?.ok === false) {
    warnings.push(
      '上次预演未通过' + (row.preview.error ? ' · ' + row.preview.error : '，请核对数量')
    );
  }
  return warnings;
}

// 先和已有确认记录查重，再检查这批待确认的行之间是否重复。
function confirmationPlan(current) {
  const all = groupBySku(rows);
  const plan = current.map((row) => {
    const issue = confirmationIssue(row);
    if (issue) {
      return { row, issue };
    }
    const peers = all.get(signature(row)) || [];
    if (duplicate(row, peers)) {
      return { row, issue: '相同商品及规格已绑定其他行' };
    }
    return { row, warnings: confirmationWarnings(row, peers) };
  });
  const proposed = groupBySku(plan.filter((item) => !item.issue).map((item) => item.row));
  for (const item of plan) {
    if (item.issue) {
      continue;
    }
    const { row } = item;
    if (
      proposed
        .get(signature(row))
        .some((otherRow) => otherRow !== row && !otherTargetColor(row, otherRow))
    ) {
      item.issue = '本批商品及规格重复，请单独核对';
    }
  }
  return plan;
}

const confirmationKey = (row, warnings) =>
  JSON.stringify([
    rowKey(row),
    row.id,
    row.title,
    row.pick,
    row.n,
    row.pack,
    units(row),
    row.specReviewKey,
    warnings,
  ]);

function drawConfirmationChoice(list, row, part, warnings, updateCount) {
  const label = entry(list, 'label', null, 'confirmRow');
  const box = entry(label, 'input');
  box.type = 'checkbox';
  box.checked = !warnings.length;
  box.ariaLabel = '确认 ' + part;
  box.onchange = updateCount;
  const info = entry(label, 'span');
  entry(info, 'strong', part + '　' + row.pick.join(' / '));
  entry(info, 'small', row.title + '（' + row.id + '）');
  if (specVerified(row)) {
    entry(info, 'small', specSummary(row), 'hint');
  }
  for (const warning of warnings) {
    entry(info, 'small', warning, 'hint');
  }
  const qty = entry(label, 'span');
  entry(qty, 'strong', '每份 ' + row.pack + ' 件 × ' + units(row) + ' 份');
  entry(qty, 'small', '需求 ' + row.n + ' 件，' + purchaseSummary(row));
  if (warnings.length) {
    entry(qty, 'small', '核对后手动勾选', 'hint');
  }
  return { row, box, key: confirmationKey(row, warnings) };
}

function reviewConfirmations() {
  if (busy) {
    return;
  }
  const current = scope();
  if (!current.some((row) => row.status === '待确认')) {
    return;
  }
  const dialog = $('confirmReview');
  const list = $('confirmList');
  const reasons = $('confirmReasons');
  const apply = $('applyConfirm');
  const choices = [];
  let manual = 0;
  list.replaceChildren();
  reasons.replaceChildren();
  const updateCount = () => {
    const count = choices.filter((item) => item.box.checked).length;
    apply.textContent = '确认 ' + count + ' 条';
    apply.disabled = !count;
  };
  for (const { row, issue, warnings } of confirmationPlan(current)) {
    const part = row.p + ' · ' + colorName(row.c) + ' ' + row.c;
    if (issue) {
      entry(reasons, 'p', part + '　' + issue);
      continue;
    }
    if (warnings.length) {
      manual++;
    }
    choices.push(drawConfirmationChoice(list, row, part, warnings, updateCount));
  }
  const skipped = current.length - choices.length;
  $('confirmCount').textContent =
    (selected.size ? '当前勾选 ' : '当前筛选 ') +
    current.length +
    ' 条 · 可确认 ' +
    choices.length +
    ' 条' +
    (manual ? ' · 其中 ' + manual + ' 条需手动勾选' : '');
  $('confirmSkip').hidden = !skipped;
  $('confirmSkip').open = !choices.length;
  $('confirmSkipTitle').textContent = '跳过 ' + skipped + ' 条 · 查看原因';
  updateCount();
  dialog.returnValue = '';
  dialog.onclose = async () => {
    dialog.onclose = null;
    if (dialog.returnValue !== 'confirm' || busy) {
      return;
    }
    const checked = choices.filter((item) => item.box.checked);
    if (!checked.length) {
      return;
    }
    const allowed = new Map(
      confirmationPlan(scope())
        .filter((item) => !item.issue)
        .map(({ row, warnings }) => [row, confirmationKey(row, warnings)])
    );
    if (checked.some(({ row, key }) => allowed.get(row) !== key)) {
      return msg('清单或勾选范围已改变，请重新核对后再确认。');
    }
    const targets = checked.map((item) => item.row);
    if (await saveConfirmations(targets, true)) {
      msg(
        '已确认 ' +
          targets.length +
          ' 条，跳过 ' +
          (current.length - targets.length) +
          ' 条。未操作购物车。'
      );
    }
  };
  dialog.showModal();
}

function updateProgress() {
  if (!activity) {
    return;
  }
  const now = Date.now();
  const { job, stage, since, until, finish } = activity;
  const eta = finish ? Math.max(1, Math.ceil((finish - now) / 1000)) : null;
  const label = until
    ? '等待 ' + Math.max(0, Math.ceil((until - now) / 1000)) + ' 秒'
    : (stage || '准备中') + ' ' + Math.floor((now - since) / 1000) + ' 秒';
  $('batchStatus').textContent =
    (isForegroundBatch(job) ? taskName(job) + ' · ' : '') +
    label +
    (job
      ? ' · 已完成 ' +
        job.index +
        '/' +
        job.keys.length +
        ' · 缓存 ' +
        job.hits +
        ' 条' +
        (eta == null ? '' : ' · 预计剩余约 ' + eta + ' 秒')
      : '');
  if (job) {
    $('batchProgress').value = job.index;
  }
}

function stage(text, delay = 0) {
  if (!activity) {
    return;
  }
  const now = Date.now();
  Object.assign(activity, { stage: text, since: now, until: delay ? now + delay : 0 });
  updateProgress();
}

function recordProgress(step) {
  if (!activity.job) {
    return;
  }
  const { job, started } = activity;
  const now = Date.now();
  activity.finish = now + ((now - started) / step) * (job.keys.length - job.index);
  updateProgress();
}

function startProgress(job) {
  activity = { job, started: Date.now(), since: Date.now() };
  if (globalThis.setInterval) {
    activity.timer = setInterval(updateProgress, 500);
  }
}

function stopProgress() {
  if (activity?.timer) {
    clearInterval(activity.timer);
  }
  activity = null;
}

async function waitBetweenRows() {
  const seconds =
    settings.minWait + Math.floor(Math.random() * (settings.maxWait - settings.minWait + 1));
  stage('等待', seconds * 1000);
  let remaining = seconds * 1000;
  while (remaining > 0) {
    assertRunning();
    const before = Date.now();
    const slice = Math.min(remaining, 250);
    await wait(slice);
    remaining -= Math.max(slice, Date.now() - before);
  }
  assertRunning();
}

function startBatch(mode, foreground = false) {
  if (busy || pending) {
    return;
  }
  const list = scope().filter((row) => eligible(mode, row));
  if (!list.length) {
    return msg('当前范围没有可处理的记录');
  }
  const job = {
    mode,
    keys: list.map(rowKey),
    index: 0,
    hits: 0,
    fresh: $('cacheMode').value === 'fresh',
  };
  if (mode === 'find' && foreground) {
    job.foreground = true;
  }
  return launchBatch(job, list);
}

function launchBatch(job, list) {
  if (job.mode !== 'add') {
    return run(job.mode, list, undefined, job);
  }
  // 每组加购前都要重新核对，重载后继续任务也一样。
  const group = list.slice(0, settings.groupSize);
  reviewCart(group, () => run('add', group, undefined, job));
}

async function resumeBatch() {
  if (busy || !pending) {
    return;
  }
  const job = pending;
  const byKey = new Map(rows.map((row) => [rowKey(row), row]));
  const list = job.keys
    .slice(job.index)
    .map((key) => byKey.get(key))
    .filter((row) => row && eligible(job.mode, row));
  if (!list.length) {
    pending = null;
    await save();
    draw();
    msg('剩余记录均已处理或状态已改变');
    return;
  }
  const allowed = new Set(scope());
  if (list.some((row) => !allowed.has(row))) {
    return msg('有未完成记录不在当前范围，请恢复原筛选和勾选，或结束任务后重新选择。');
  }
  // 跳过已经处理过的行，防止重试已提交或待核账的操作。
  const next = { ...job, keys: [...job.keys.slice(0, job.index), ...list.map(rowKey)] };
  return launchBatch(next, list);
}

function initBatch() {
  $('batchConfirm').onclick = reviewConfirmations;
  $('selectAll').onchange = () => updateSelection(visible(), $('selectAll').checked);
  $('unselect').onclick = () => updateSelection(rows, false);
  $('resumeBatch').onclick = resumeBatch;
  $('cancelBatch').onclick = async () => {
    if (busy || !pending || !confirm('结束剩余任务？已完成的结果会保留。')) {
      return;
    }
    pending = null;
    await save();
    draw();
    msg('已结束任务，保留已完成结果。');
  };
  for (const key of Object.keys(defaults)) {
    $(key).onchange = () => {
      const next = { ...settings, [key]: Number($(key).value) };
      if (!validSettings(next)) {
        $(key).value = String(settings[key]);
        return msg('每组联网 1–3000 条，间隔 1–3600 秒，最短等待不能超过最长等待。');
      }
      settings = next;
      return save().catch(() => msg('批量设置保存失败'));
    };
  }
}

// 行内操作和批量任务共享同一套匹配、预演和进度保存逻辑。

function taskLabel(mode, foreground) {
  return {
    lookup: '店内搜索',
    single: foreground ? '前台查找' : '查找商品',
    alias: '按组成编号查找',
    opened: '核对已开页面',
    find: foreground ? '前台匹配中' : '匹配中',
    read: '读取规格',
    dry: '预演中',
    one: '单项预演',
    add: '加购中',
  }[mode];
}

// 本轮已读取的搜索结果或商品详情可以直接复用，只有实际联网的行占用分组额度。
function planRow(row, mode, id, preferCache, cache) {
  const hasItem = ['find', 'read'].includes(mode) && row.status === '待读规格';
  const chosen = id || (hasItem ? row.id : '');
  const matches = preferCache ? catalogMatches(row, chosen) : [];
  const needsPage = !matches.length && (chosen ? !cache.has('item:' + chosen) : !cache.has(row.p));
  return { chosen, matches, needsPage };
}

async function matchRow(row, plan, context) {
  const { chosen, matches } = plan;
  const { mode, job, cache, foreground, single } = context;
  let local = false;
  if (mode !== 'opened' && row.searchInfo?.backgroundBlank) {
    row.searchInfo = null;
  }
  const prior = !chosen && row.id ? { ...row } : null;
  const adjusted =
    row.manualUnits == null ? null : { qty: row.manualUnits, sku: signature(row), pack: row.pack };
  if (mode !== 'opened') {
    delete row.manualUnits;
  }
  if (!chosen && mode !== 'opened') {
    Object.assign(row, {
      status: '待查',
      note: '',
      title: '',
      items: [],
      id: '',
      groups: [],
      pick: [],
      pack: '',
      listTitle: '',
      searchInfo: null,
      preview: null,
      controls: null,
      manualCandidate: false,
      cachedAt: null,
    });
  }
  try {
    local = useCatalog(row, chosen, mode === 'lookup', matches);
    if (!local) {
      // 读取已开页时先核对副本，失败则保留原商品和商品库。
      const draft = mode === 'opened' ? { ...row } : row;
      const source = job && mode === 'read' ? 'readAll' : mode;
      const detail = await match(draft, cache, chosen, mode === 'lookup', source, foreground);
      if (mode === 'opened') {
        if (!detail && row.id) {
          throw Error(draft.note + '，已保留原商品');
        }
        Object.assign(row, draft);
        delete row.manualUnits;
      }
      if (detail) {
        await rememberProduct(row, detail).catch(() => {
          context.storageWarning = true;
        });
      }
    }
  } catch (error) {
    if (prior && !row.id) {
      Object.assign(row, prior);
    }
    throw error;
  }
  if (prior && !row.id && !row.items.length) {
    const info = row.searchInfo;
    Object.assign(row, prior, { searchInfo: info, note: '本次未匹配，已保留之前的商品' });
  }
  if (adjusted && adjusted.sku === signature(row) && String(adjusted.pack) === String(row.pack)) {
    row.manualUnits = adjusted.qty;
  }
  if (
    !job &&
    !batchView &&
    single &&
    ['single', 'alias', 'opened', 'read'].includes(mode) &&
    $('status').value &&
    $('status').value !== row.status
  ) {
    $('status').value = '';
  }
  if (mode !== 'lookup' && row.title && !row.groups.length) {
    throw Error('未识别到规格，已暂停。请点诊断或查看商品页');
  }
  return local;
}

async function previewOrAdd(row, mode) {
  const warning = conflict(row);
  if (warning) {
    throw Error(warning);
  }
  if (!['one', 'dry', 'add'].includes(mode) || fixed(row) || !complete(row)) {
    throw Error('请先检查规格和每份件数');
  }
  if (mode !== 'one' && !eligible(mode, row)) {
    throw Error('请先确认且排除重复规格');
  }
  row.preview = null;
  const args = {
    id: row.id,
    pick: row.pick,
    title: row.title,
    shop: row.shop,
    qty: units(row),
    runId: activeJob,
    previewOnly: mode !== 'add',
  };
  await visit(itemURL(row.id), mode === 'one');
  lastPreview = row;
  const prepared = await send('prepare', args);
  if (!prepared.ready || Number(prepared.observed) !== args.qty) {
    throw Error('未能回读目标数量，已暂停');
  }
  row.controls = prepared.controls;
  row.preview = {
    ok: true,
    requested: args.qty,
    observed: prepared.observed,
    trace: prepared.trace,
  };
  if (mode === 'add') {
    assertRunning();
    // 先持久化待核账，再提交。页面超时或窗口关闭后，恢复任务时不能重复提交。
    row.status = '待核账';
    row.note = '可能已提交，先查购物车';
    await save();
    if (!(await send('add', args)).added) {
      throw Error('未确认成功，请核对购物车');
    }
    row.status = '已加购';
    row.note = '页面提示成功';
  } else {
    row.note = '预演未加购。请点「查看工作页」核对实物图';
  }
}

function recordRowError(row, mode, error) {
  if (!row) {
    return;
  }
  if (error.info && mode !== 'opened') {
    row.searchInfo = error.info;
  }
  if (['one', 'dry', 'add'].includes(mode) && !fixed(row)) {
    if (error.controls) {
      row.controls = error.controls;
    }
    row.preview = {
      ok: false,
      requested: units(row),
      observed: error.observed || null,
      trace: error.trace,
      error: error.message,
    };
  }
  row.note = error.message;
  if (row.status === '待核账') {
    row.note += '，先查购物车';
  }
}

async function reportCompletion(row, count, context) {
  const { mode, job, hits, single } = context;
  if (activity.frontPage) {
    await returnToPanel(activity.frontPage);
  }
  if (job && pending) {
    await save();
    msg(
      '本组已完成 ' + count + ' 条，剩余 ' + (job.keys.length - job.index) + ' 条。请核对后继续。'
    );
  } else if (mode === 'opened' && !row.note) {
    msg(
      row.p +
        (row.searchInfo ? ' · 已从搜索结果匹配商品并读取规格' : ' · 已从打开的详情页读取规格') +
        '，请核对颜色和包装。'
    );
  } else if (single && ['single', 'alias', 'opened'].includes(mode) && row.note) {
    msg(
      row.p +
        ' · ' +
        row.note +
        (reviewableTitle(row) && !row.title ? '。请点「读取」后核对规格。' : '')
    );
  } else {
    const total = job ? job.index : count;
    const totalHits = job ? job.hits : hits;
    const cacheSummary = totalHits ? `商品库命中 ${totalHits} 条。` : '';
    let nextStep = '请逐行核对规格和包装。';
    if (mode === 'add') {
      nextStep = '请在淘宝购物车核对实际数量。';
    } else if (['dry', 'one'].includes(mode)) {
      nextStep = '未加购。点「查看工作页」核对页面选项、颜色及数量。';
    }
    msg(`完成 ${total} 条。${cacheSummary}${nextStep}`);
  }
}

function beginRun(mode, job) {
  if (job) {
    pending = job;
    if (['lookup', 'find', 'read'].includes(mode)) {
      keepBatchView();
    }
  } else if (['待选商品', '待读规格'].includes($('status').value)) {
    // 逐条选商品、选规格时，保留当前列表方便继续处理。
    keepBatchView();
  }
  startProgress(job);
  activeJob = String(Date.now());
  busy = true;
  stopped = false;
  draw();
}

async function checkpoint(job, count, total, local) {
  if (job) {
    job.index++;
    if (local) {
      job.hits++;
    }
    if (job.index === job.keys.length) {
      pending = null;
    }
  }
  recordProgress(count);
  // 本地命中无需等待页面，每 50 条和最后一条保存进度。
  if (local && count < total && count % 50) {
    return;
  }
  await save();
  if (count < total) {
    draw();
    await wait(0);
  }
}

async function run(mode, list, id, job = null) {
  if (busy || !list.length) {
    return msg('当前筛选没有可处理的记录');
  }
  if (!shopHost) {
    return msg('请先应用店铺链接。');
  }
  const foreground = mode === 'foreground' || isForegroundBatch(job);
  if (mode === 'foreground') {
    mode = 'single';
  }
  beginRun(mode, job);

  // 商品库跨任务保存。这里的 cache 只在本轮复用同一编号的搜索结果和同一商品的详情。
  const cache = new Map();
  const context = {
    mode,
    job,
    cache,
    foreground,
    single: list.length === 1,
    hits: 0,
    storageWarning: false,
  };
  let count = 0;
  let online = 0;
  let lastRow = null;
  let processingRow = null;
  const matching = ['lookup', 'find', 'read', 'single', 'alias', 'opened'].includes(mode);
  const preferCache =
    !foreground &&
    !(job ? job.fresh : $('cacheMode').value === 'fresh') &&
    !id &&
    ['lookup', 'find', 'read', 'single'].includes(mode);
  try {
    if (job) {
      await save();
    }
    for (const row of list) {
      assertRunning();
      lastRow = row;
      const plan = planRow(row, mode, id, preferCache, cache);
      if (job && plan.needsPage) {
        if (online >= settings.groupSize) {
          break;
        }
        if (online) {
          msg('下一条 ' + row.p + ' · ' + colorName(row.c));
          await waitBetweenRows();
        }
        online++;
      }
      processingRow = row;
      stage('处理清单');
      const label = taskLabel(mode, foreground);
      msg(`${count + 1} / ${list.length}　${row.p} · ${colorName(row.c)}　${label}`);
      let local = false;
      if (matching) {
        if (fixed(row)) {
          processingRow = null;
          continue;
        }
        local = await matchRow(row, plan, context);
        if (local) {
          context.hits++;
        }
      } else {
        await previewOrAdd(row, mode);
      }
      processingRow = null;
      count++;
      await checkpoint(job, count, list.length, local);
    }
    await reportCompletion(lastRow, count, context);
  } catch (error) {
    recordRowError(processingRow, mode, error);
    msg('完成 ' + count + ' 条后暂停 · ' + error.message);
    await save().catch(() => msg('状态保存失败，请先核对购物车'));
  } finally {
    stopProgress();
    if (context.storageWarning) {
      $('msg').textContent += ' 商品库保存失败，请检查本地存储空间。';
    }
    busy = false;
    draw();
  }
}
