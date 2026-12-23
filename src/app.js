'use strict';

const $ = (id) => document.getElementById(id);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const msg = (text) => {
  $('msg').textContent = text;
};

let activeJob = '';
let lastPreview = null;
let searchTab = null;

/** @type {ChecklistRow[]} */
let rows = [];
let checklistName = '';
let busy = false;
let stopped = false;

// 当前淘宝工作页的标签页 ID。搜索期间还可能临时读取用户已打开的标签页。
let worker = null;
let batchView = null;
let shopDrafts = {};
let savedShops = [];
let shopRevision = 0;

const fixed = (row) => ['已加购', '待核账', '自备', '缺件'].includes(row.status);

function filteredRows(status = $('status').value, query = clean($('filter').value)) {
  return rows.filter((row) => {
    if (status && status !== row.status) {
      return false;
    }
    const fields = [
      row.p,
      row.c,
      colorName(row.c),
      row.title,
      PART_NAMES[row.p],
      row.id,
      row.listTitle,
    ];
    return clean(fields.join(' ')).includes(query);
  });
}

function visible() {
  const status = $('status').value;
  const query = clean($('filter').value);
  if (batchView && batchView.status === status && batchView.query === query) {
    return rows.filter((row) => batchView.keys.has(rowKey(row)));
  }
  batchView = null;
  return filteredRows(status, query);
}

// 批量操作会暂时保留屏幕上的行。导出始终按最新状态重新筛选。
const exportRows = () => scope(filteredRows());

function keepBatchView() {
  const status = $('status').value;
  const query = clean($('filter').value);
  // 只固定可见行的编号和色号。重绘时仍读取最新的行数据。
  if (status || query) {
    batchView = { status, query, keys: new Set(visible().map(rowKey)) };
  }
}

function refreshFilter() {
  // 任务中途刷新筛选时，保留原有队列。
  const keepRows = activity?.job && batchView;
  batchView = null;
  if (keepRows) {
    keepBatchView();
  }
  draw();
  updateProgress();
}

// 这是本地清单的数据格式版本，独立于扩展版本号。
const projectSchema = '0.9.7';

function save(nextRows = rows, host = shopHost, drafts = shopDrafts, shops) {
  const project = {
    name: checklistName,
    rows: nextRows,
    shopHost: host,
    shopDrafts: drafts,
    batch: batchState(),
    version: projectSchema,
  };
  return chrome.storage.local.set(shops ? { project, savedShops: shops } : { project });
}

// 店铺历史、按店铺保存的进度和切换逻辑

function toggleShops(open) {
  const list = $('shopList');
  list.hidden = !open || $('showShops').disabled;
  $('showShops').ariaExpanded = String(!list.hidden);
}

function shopButtons() {
  $('manageShops').disabled = busy || !!pending;
  const disabled = $('manageShops').disabled || !savedShops.length;
  $('showShops').disabled = $('clearShops').disabled = disabled;
  if (disabled) {
    toggleShops(false);
  }
}

function shopLabel({ host, name }) {
  return (name ? name + ' - ' : '') + shopLink(host);
}

function renderShops() {
  const list = $('shopList');
  list.replaceChildren();
  for (const shop of savedShops) {
    const option = entry(list, 'button', shopLabel(shop));
    option.onclick = () => {
      const input = $('shopUrl');
      input.value = shopLink(shop.host);
      input.oninput();
      input.focus();
    };
  }
  shopButtons();
}

function initShopPicker() {
  const input = $('shopUrl');
  const list = $('shopList');
  const picker = $('shopPicker');
  $('showShops').onclick = () => toggleShops(list.hidden);
  $('manageShops').onclick = openShopManager;
  $('clearShops').onclick = clearShops;
  $('shopDialog').oncancel = (event) => {
    if (busy) {
      event.preventDefault();
    }
  };
  picker.onfocusout = (event) => {
    if (!picker.contains(event.relatedTarget)) {
      toggleShops(false);
    }
  };
  picker.onkeydown = (event) => {
    if (event.isComposing) {
      return;
    }
    if (event.key === 'Escape' && !list.hidden) {
      toggleShops(false);
      input.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    if ($('showShops').disabled) {
      return;
    }
    event.preventDefault();
    toggleShops(true);
    const down = event.key === 'ArrowDown';
    const current = event.target;
    const next =
      list.contains(current) &&
      (down ? current.nextElementSibling : current.previousElementSibling);
    (next || (down ? list.firstElementChild : list.lastElementChild)).focus();
  };
  input.onclick = () => toggleShops(true);
  input.oninput = () => {
    toggleShops(false);
    $('shopHint').textContent =
      '点「应用店铺」后生效。' + (shopHost ? '当前店铺为 ' + shopHost : '');
  };
  input.onkeydown = (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      $('applyShop').click();
    }
  };
}

function updateShopCount() {
  $('shopCount').textContent = `已保存 ${savedShops.length} 家`;
  $('emptyShops').hidden = savedShops.length > 0;
}

function openShopManager() {
  if (busy || pending) {
    return;
  }
  toggleShops(false);
  $('shopFeedback').textContent = '';
  $('shopRows').replaceChildren();
  for (const shop of savedShops) {
    drawSavedShop(shop);
  }
  updateShopCount();
  $('shopDialog').showModal();
}

function drawSavedShop({ host, name }) {
  const row = entry($('shopRows'), 'div', null, 'savedShop');
  row.role = 'group';
  row.ariaLabel = host;
  const address = entry(row, 'div', null, 'shopAddress');
  entry(address, 'span', shopLink(host));
  if (host === shopHost) {
    entry(address, 'strong', '当前店铺');
  }

  const input = entry(row, 'input');
  input.ariaLabel = '店铺名称 ' + host;
  input.placeholder = '可手动填写店名，留空只显示网址';
  input.maxLength = 60;
  input.defaultValue = input.value = name || '';

  const saveName = button(row, '保存', async () => {
    const nextName = input.value.trim();
    if (nextName === input.defaultValue) {
      return;
    }
    const next = savedShops.map((shop) => {
      if (shop.host !== host) {
        return shop;
      }
      return nextName ? { host, name: nextName, manualName: true } : { host };
    });
    if (await saveShopHistory(next, nextName ? '店名已保存。' : '已清除店名，列表将显示网址。')) {
      input.defaultValue = input.value = nextName;
      saveName.disabled = true;
      input.focus();
    }
  });
  saveName.disabled = true;
  input.oninput = () => {
    saveName.disabled = input.value.trim() === input.defaultValue;
    $('shopFeedback').textContent = '';
  };
  input.onkeydown = (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      return saveName.click();
    }
  };

  const remove = button(row, '移除', async () => {
    if (!confirm(`从已保存的店铺中移除 ${shopLink(host)}？清单进度和商品库会保留。`)) {
      return;
    }
    const next = savedShops.filter((shop) => shop.host !== host);
    if (await saveShopHistory(next, '已移除店铺，当前使用的店铺不变。')) {
      // 只移除这一行，保留其他店铺尚未保存的输入。
      const neighbor = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      (neighbor?.querySelector('input') || $('closeShops')).focus();
    }
  });
  remove.className = 'removeShop';
}

// 管理店铺只写下拉列表，不能触发切店、重置工作页或保存清单。
async function saveShopHistory(next, message) {
  if (busy || pending || !$('shopDialog').open) {
    return false;
  }
  ++shopRevision;
  busy = true;
  $('shopDialog').inert = true;
  const feedback = $('shopFeedback');
  try {
    await chrome.storage.local.set({ savedShops: next });
  } catch {
    feedback.className = 'hint';
    feedback.textContent = '保存失败，原列表已保留。请检查本地存储后重试。';
    return false;
  } finally {
    busy = false;
    $('shopDialog').inert = false;
  }
  savedShops = next;
  renderShops();
  updateShopCount();
  feedback.className = '';
  feedback.textContent = message;
  return true;
}

async function clearShops() {
  if (
    !savedShops.length ||
    !confirm('清空已保存的店铺列表？当前店铺、清单进度和商品库都会保留。')
  ) {
    return;
  }
  if (await saveShopHistory([], '已清空店铺列表，当前店铺不变。')) {
    $('shopRows').replaceChildren();
    $('closeShops').focus();
  }
}

async function lookupShopName(host) {
  const url = shopLink(host);
  if (!url) {
    return '';
  }
  // 优先从已打开的店铺首页取名，避免跳转用户正在浏览的页面。
  const tabs = await chrome.tabs.query({ url: url + '*' });
  for (const tab of tabs) {
    if (!tab.url) {
      continue;
    }
    const page = new URL(tab.url);
    if (page.origin !== 'https://' + host || !/^\/(?:index\.html?)?$/.test(page.pathname)) {
      continue;
    }
    const label = shopNameFromTitle(tab.title);
    if (label) {
      return label;
    }
  }
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || new URL(response.url).origin !== 'https://' + host) {
    return '';
  }
  const bytes = await response.arrayBuffer();
  const head = new TextDecoder().decode(bytes.slice(0, 4096));
  const legacy = /charset\s*=\s*["']?(?:gbk|gb2312|gb18030)/i.test(
    response.headers.get('content-type') + ' ' + head
  );
  const html = new TextDecoder(legacy ? 'gb18030' : 'utf-8').decode(bytes);
  const title = html.match(/<title\b[^>]*>([^<]+)<\/title>/i)?.[1];
  return shopNameFromTitle(title?.replace(/&amp;/gi, '&').replace(/&nbsp;/gi, ' '));
}

async function updateShopName(host, revision) {
  try {
    const name = await lookupShopName(host);
    // 店名可能延迟返回。切换店铺、改名或移除记录后丢弃旧请求的结果。
    if (!name || revision !== shopRevision || savedShops[0]?.name === name) {
      return;
    }
    const next = [{ host, name }, ...savedShops.slice(1)];
    await chrome.storage.local.set({ savedShops: next });
    if (revision !== shopRevision) {
      return;
    }
    savedShops = next;
    // 只改文字，保留下拉框内的键盘焦点。
    $('shopList').children[0].textContent = shopLabel(next[0]);
    if ($('shopDialog').open) {
      // 正在取名的店铺总在首行，保留用户已经开始编辑的内容。
      const input = $('shopRows').querySelector('input');
      if (input.value === input.defaultValue) {
        input.value = name;
      }
      input.defaultValue = name;
      input.oninput();
    }
  } catch {
    /* 已保存店铺网址，取名失败时继续使用网址。 */
  }
}

function showAppliedShop(shops, revision) {
  savedShops = shops;
  renderShops();
  showShop();
  if (!shops[0].manualName) {
    void updateShopName(shopHost, revision);
  }
}

function showShop() {
  document.title = '积木选件 · BrickCart' + (shopHost ? ' － ' + shopHost : '');
  $('shopUrl').value = shopLink(shopHost);
  for (const id of ['activeShop', 'catalogShop', 'confirmShop', 'reviewShop']) {
    $(id).textContent = shopHost || '未选择店铺';
  }
  $('shopHint').textContent = shopHost ? '' : '粘贴淘宝店铺链接，点「应用店铺」开始。';
}

async function applyShop(input) {
  if (busy) {
    return;
  }
  const host = shopFromLink(input);
  const hint = $('shopHint');
  if (pending && host !== shopHost) {
    return msg('请先完成或结束当前任务再切换店铺。');
  }
  if (!host) {
    hint.textContent =
      '请输入普通淘宝店铺链接（如 https://shop123456789.taobao.com/），当前店铺未改变。';
    return;
  }
  const shops = [
    savedShops.find((shop) => shop.host === host) || { host },
    ...savedShops.filter((shop) => shop.host !== host),
  ];
  const revision = ++shopRevision;
  busy = true;
  try {
    draw();
    $('stop').disabled = true;
    if (host === shopHost) {
      await chrome.storage.local.set({ savedShops: shops });
      showAppliedShop(shops, revision);
      hint.textContent = '当前已使用此店铺。';
      return;
    }
    const key = catalogKeyFor(host);
    const saved = await chrome.storage.local.get(key);
    // 店铺草稿只保存未完成的匹配。已锁定的行始终沿用当前进度。
    const prior = new Map((shopDrafts[host] || []).map((row) => [rowKey(row), row]));
    const drafts = { ...shopDrafts };
    if (shopHost) {
      drafts[shopHost] = rows.filter((row) => canClear(row) || (!fixed(row) && row.note));
    }
    delete drafts[host];
    const next = !shopHost
      ? rows
      : rows.map((row) => {
          if (fixed(row)) {
            return row.id && !row.sourceShop ? { ...row, sourceShop: shopHost } : row;
          }
          return prior.get(rowKey(row)) || pendingPart(row.p, row.c, row.n);
        });
    await save(next, host, drafts, shops);
    shopHost = host;
    shopDrafts = drafts;
    rows = next;
    worker = lastPreview = batchView = null;
    catalogKey = key;
    initCatalog(saved[key]);
    showAppliedShop(shops, revision);
    msg('已切换到 ' + host + '。已保留进度，未完成的匹配按店铺保存。');
  } catch {
    hint.textContent = '切换失败，请检查本地存储。';
  } finally {
    busy = false;
    draw();
  }
}

const canClear = (row) =>
  !fixed(row) &&
  (row.id ||
    row.items.length ||
    row.title ||
    row.groups.length ||
    row.pick.length ||
    row.pack ||
    row.preview ||
    row.searchInfo);

function clearMatches(single = null) {
  if (busy || pending) {
    return;
  }
  const current = single ? [single] : scope();
  const targets = new Set(current.filter(canClear));
  if (!targets.size) {
    return;
  }
  const confirmed = current.filter((row) => targets.has(row) && row.status === '已确认').length;
  const dialog = $('clearReview');
  $('clearTitle').textContent = single ? '解除本行匹配？' : '清空当前匹配？';
  $('confirmClear').textContent = single ? '确认解除' : '确认清空';
  $('clearCount').textContent = single
    ? '仅解除 ' +
      single.p +
      ' · ' +
      colorName(single.c) +
      ' ' +
      single.c +
      '（' +
      single.status +
      '）的匹配。其他行不变。'
    : (selected.size ? '当前勾选共 ' : '当前筛选共 ') +
      current.length +
      ' 条，将清空 ' +
      targets.size +
      ' 条' +
      (confirmed ? '，其中已确认 ' + confirmed + ' 条。' : '。');
  dialog.returnValue = '';
  dialog.onclose = async () => {
    if (dialog.returnValue !== 'clear' || busy || pending) {
      return;
    }
    if (single && (!rows.includes(single) || !canClear(single))) {
      return msg('该行已变化，请重新核对。');
    }
    const next = rows.map((row) => (targets.has(row) ? pendingPart(row.p, row.c, row.n) : row));
    busy = true;
    draw();
    $('stop').disabled = true;
    try {
      await save(next);
      rows = next;
      if (targets.has(lastPreview)) {
        lastPreview = null;
      }
      if (single && batchView && !filteredRows().some((row) => rowKey(row) === rowKey(single))) {
        batchView.keys.delete(rowKey(single));
      }
      msg(
        single
          ? single.p + ' · ' + colorName(single.c) + ' 已解除匹配，状态已改为「待查」。'
          : '已清空 ' + targets.size + ' 条匹配，状态已改为「待查」。当前筛选条件已保留。'
      );
    } catch {
      msg('保存失败，已保留原有商品和规格。');
    } finally {
      busy = false;
      draw();
    }
  };
  dialog.showModal();
}

function entry(parent, tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) {
    element.textContent = text;
  }
  if (className) {
    element.className = className;
  }
  parent.append(element);
  return element;
}

function link(parent, text, href) {
  const anchor = entry(parent, 'a', text);
  anchor.href = href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
}

function button(parent, text, onClick) {
  const element = entry(parent, 'button', text);
  element.disabled = busy;
  element.onclick = onClick;
  return element;
}

function select(parent, list, value, onChange) {
  const dropdown = entry(parent, 'select');
  for (const [id, text, off] of list) {
    let option = entry(dropdown, 'option', text);
    option.value = id;
    option.disabled = !!off;
  }
  dropdown.value = value;
  dropdown.disabled = busy;
  dropdown.onchange = () => onChange(dropdown.value);
  return dropdown;
}

// 清单状态与人工确认

const matchingItems = (row) => row.items.filter((item) => partMatch(item.title, row.p));
// 行状态取决于已选商品和规格，批量读取还需要通过 canReadSpecs 检查。
function pendingStatus(row) {
  if (!row.id) {
    return row.items.length ? '待选商品' : '待查';
  }
  return hasSelectedSpecs(row) ? '待确认' : '待读规格';
}

function confirmationState(row, checked) {
  // 手动确认后仍要保留上次预演失败的原因。
  return {
    status: checked ? '已确认' : '待确认',
    specReviewKey:
      checked && (specDifference(row) || colorCheck(row).key === 'conflict') ? reviewKey(row) : '',
    note: row.preview?.ok === false ? row.preview.error || row.note || '上次预演未通过' : '',
  };
}

async function saveConfirmations(targets, checked) {
  const changes = new Map([...targets].map((row) => [row, confirmationState(row, checked)]));
  const next = rows.map((row) => (changes.has(row) ? { ...row, ...changes.get(row) } : row));
  busy = true;
  draw();
  $('stop').disabled = true;
  try {
    await save(next);
    keepBatchView();
    for (const [row, state] of changes) {
      Object.assign(row, state);
    }
    return true;
  } catch {
    msg('确认保存失败，已保留原状态。');
    return false;
  } finally {
    busy = false;
    draw();
  }
}

function change(row) {
  row.preview = null;
  row.specReviewKey = '';
  if (lastPreview === row) {
    lastPreview = null;
  }
  const next = pendingStatus(row);
  if (next !== row.status && ['待读规格', '待确认'].includes($('status').value)) {
    keepBatchView();
  }
  row.status = next;
  row.note = '';
  draw();
  save().catch((error) => msg(error.message));
}

function drawQuantities(row, packCell, quantityCell, locked) {
  const line = entry(packCell, 'div', null, 'packLine');
  entry(line, 'strong', String(row.n)).title = '需求件数';
  entry(line, 'span', '/');
  const pack = entry(line, 'input');
  pack.type = 'number';
  pack.min = 1;
  pack.max = 99999;
  pack.value = row.pack;
  pack.placeholder = '?';
  pack.ariaLabel = '每份件数';
  pack.title = '每份件数，按件卖填 1';
  pack.disabled = busy || locked;
  pack.onchange = () => {
    if (!pack.validity.valid) {
      msg('每份件数须为 1 至 99999 的整数');
      draw();
      return;
    }
    const value = pack.value ? String(Number(pack.value)) : '';
    if (value === String(row.pack)) {
      return;
    }
    row.pack = value;
    delete row.manualUnits;
    change(row);
  };
  const suggested = defaultUnits(row);
  const unitsInput = entry(quantityCell, 'input');
  unitsInput.type = 'number';
  unitsInput.title = '拍几份';
  unitsInput.min = 0;
  unitsInput.step = 1;
  unitsInput.value = suggested ? String(units(row)) : '';
  unitsInput.placeholder = '—';
  unitsInput.disabled = busy || locked || !suggested;
  unitsInput.onchange = () => {
    const value = Number(unitsInput.value);
    if (
      !unitsInput.value ||
      !unitsInput.validity.valid ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      !Number.isSafeInteger(value * Number(row.pack))
    ) {
      msg('拍几份须为非负整数，已保留原份数');
      draw();
      return;
    }
    if (value === units(row)) {
      return;
    }
    if (value === suggested) {
      delete row.manualUnits;
    } else {
      row.manualUnits = value;
    }
    change(row);
  };
  if (!suggested) {
    entry(quantityCell, 'small', '待确认每份件数');
    return;
  }
  entry(
    quantityCell,
    'small',
    units(row) ? purchaseSummary(row) : '本行不购买',
    row.manualUnits != null ? 'hint' : ''
  );
  if (!locked && row.manualUnits != null) {
    button(quantityCell, '恢复 ' + suggested + ' 份', () => {
      delete row.manualUnits;
      change(row);
    });
  }
}

// 清单渲染。每个单元格只负责创建自己的控件和绑定事件。

function drawStats(current, target, ready) {
  $('name').textContent = checklistName || '尚未导入清单';
  $('emptyList').hidden = !!current.length;
  $('emptyList').textContent = rows.length
    ? '没有符合当前筛选条件的零件。'
    : '点击上方「导入 XML」，载入你的 BrickLink 零件清单。';
  const added = rows.filter((row) => row.status === '已加购').length;
  const total = rows.reduce((sum, row) => sum + row.n, 0);
  const unchecked = rows.filter((row) => row.status === '待核账').length;
  $('stats').textContent =
    `${rows.length} 条  ·  ${total} 件  ·  已加购 ${added} 条  ·  待核账 ${unchecked} 条`;
  const confirmed = target.filter((row) => row.status === '已确认').length;
  const prefix = selected.size ? '' : `当前 ${current.length} 条　`;
  const actions = confirmed ? ` · 可预演 ${ready} 条 · 可加购 ${ready} 条` : '';
  $('summary').textContent = `${prefix}已确认 ${confirmed} 条${actions}`;
  $('openCatalog').textContent = '商品库 · ' + catalog.length;
}

function drawToolbar(target, ready) {
  for (const id of [
    'load',
    'lookup',
    'readAll',
    'match',
    'dry',
    'add',
    'filter',
    'status',
    'openCatalog',
    'cacheMode',
  ]) {
    $(id).disabled = busy;
  }
  $('stop').disabled = !busy;
  $('workTab').disabled = busy || worker === null;
  const blocked = busy || !!pending || !shopHost;
  $('openCatalog').disabled = busy || !shopHost;
  $('shopUrl').disabled = $('applyShop').disabled = busy || !!pending;
  shopButtons();
  $('shopUrl').title = pending ? '请先完成或结束当前任务再切换店铺' : '';
  $('resumeBatch').disabled = busy || !shopHost;
  $('lookup').disabled = blocked || !target.some((row) => eligible('lookup', row));
  $('readAll').disabled = blocked || !target.some((row) => eligible('read', row));
  $('matchForeground').disabled = $('match').disabled =
    blocked || !target.some((row) => eligible('find', row));
  $('clearMatches').disabled = busy || !!pending || !target.some(canClear);
  $('add').disabled = $('dry').disabled = blocked || !ready;
  const count = batchView ? exportRows().length : target.length;
  $('export').disabled = busy || !count;
  $('export').textContent =
    (selected.size ? '导出勾选项 CSV' : '导出 CSV') + '（' + count + ' 条）';
  $('export').title = selected.size
    ? '只导出符合筛选条件的勾选项。取消勾选可导出全部筛选结果。'
    : '按当前状态和搜索词导出。选择「已加购」可导出已加购清单。';
}

function drawPartCell(partCell, row) {
  drawSelection(partCell, row);
  entry(partCell, 'div', colorName(row.c) + ' · ' + row.c);
  if (PART_NAMES[row.p]) {
    entry(partCell, 'small', PART_NAMES[row.p]);
  }
  if (shopHost) {
    link(partCell, '店内搜', searchURL(row.p));
  }
}

function drawProductCell(productCell, row, locked, review) {
  if (row.items.length && !locked && shopHost) {
    select(
      productCell,
      [['', '选择店内商品'], ...row.items.map((item) => [item.id, item.title || item.id])],
      row.id || '',
      (id) => {
        if (!id) {
          return draw();
        }
        return run('read', [row], id);
      }
    );
  }
  const warning = review && !review.verified;
  if (row.id) {
    if (row.sourceShop && row.sourceShop !== shopHost) {
      entry(productCell, 'small', '原店铺 ' + row.sourceShop, 'cached');
    }
    entry(productCell, 'div', row.title || row.listTitle || '用户提供的候选链接 · 待读取');
    if (row.cachedAt) {
      entry(
        productCell,
        'small',
        '本地缓存 · ' + catalogTime(row.cachedAt) + ' · 非实时库存',
        'cached'
      );
    }
    link(productCell, '另开商品（默认数量）', itemURL(row.id));
    if (lastPreview === row && worker !== null) {
      button(productCell, '返回预演页', () => $('workTab').onclick());
    }
    if (shopHost && !locked && (!warning || reviewableTitle(row))) {
      button(productCell, '读取', () => run('read', [row], row.id)).title =
        '从淘宝重新读取当前商品规格';
    }
  }
  if (!locked && shopHost) {
    button(productCell, '查找', () => run('single', [row]));
    button(productCell, '前台查找', () => run('foreground', [row])).title =
      '跳过缓存，直接切到淘宝工作页搜索此编号';
    if (assemblyInfo(row.p)) {
      button(productCell, '搜 ' + searchTerms(row.p)[1], () => run('alias', [row]));
    }
    button(productCell, '读取已开页', () => run('opened', [row])).title =
      '读取同一窗口中编号相符的详情页，或从本店搜索页匹配商品并读取规格';
    if (row.searchInfo?.keyword) {
      entry(
        productCell,
        'small',
        '搜索 ' + row.searchInfo.keyword + ' · ' + (row.searchInfo.exact || 0) + ' 个编号匹配'
      );
    }
    button(productCell, '贴链接', () => {
      const url = prompt('请粘贴本店的 item.taobao.com 商品链接。将重新读取所有规格。');
      if (!url) {
        return;
      }
      const id = itemID(url.trim());
      if (!id) {
        return msg('请粘贴完整的淘宝电脑端商品网址');
      }
      run('read', [row], id);
    });
  }
  if (!locked && !shopHost) {
    entry(productCell, 'small', '请先选择店铺', 'hint');
  }
  if (!locked && (row.id || row.items.length)) {
    const unlink = button(productCell, '解除匹配', () => clearMatches(row));
    unlink.className = 'unmatch';
    unlink.disabled = busy || !!pending;
    unlink.title = pending ? '请先完成或结束当前任务' : '仅清除本行匹配并退回待查，保留商品库';
  }
  if (row.title || row.note || row.searchInfo) {
    button(productCell, '诊断', () => diagnosis(row));
  }
}

function drawSpecCell(specCell, row, locked, review, peers) {
  if (row.manualCandidate && !row.title && !review) {
    entry(
      specCell,
      'small',
      canReadSpecs(row)
        ? '可点「读取」或「批量读规格」。'
        : '请核对候选商品的店铺和标题，再点「读取」。',
      'hint'
    );
  }
  if (row.status === '待选商品') {
    entry(specCell, 'small', '选定商品后自动读取规格');
  } else if (!row.groups.length) {
    entry(
      specCell,
      'small',
      row.title ? '未识别规格，请在淘宝手选' : row.id ? '已找到候选商品' : '等待读取商品'
    );
  }
  row.groups.forEach((group, i) => {
    if (locked) {
      entry(specCell, 'div', row.pick[i] || '—');
      return;
    }
    const list = [
      ['', '选择规格 ' + (i + 1)],
      ...group.map((option) => [
        option.label,
        option.label + (option.off ? '（不可用）' : option.on ? '（读取时选中）' : ''),
        option.off,
      ]),
    ];
    select(specCell, list, row.pick[i], (value) => {
      row.pick[i] = value;
      row.pack = '';
      delete row.manualUnits;
      autoPack(row);
      change(row);
    });
  });
  if (review) {
    const notice = entry(
      specCell,
      'div',
      null,
      'color ' + (review.verified ? 'check' : 'conflict')
    );
    entry(notice, 'div', review.status);
    entry(notice, 'small', specComparison(review), 'comparison');
  }
  const color = colorCheck(row);
  if (row.groups.length) {
    if (row.status === '待读规格' && color.key !== 'pending') {
      entry(specCell, 'small', '请为每组选择一个可用规格', 'hint');
    }
    entry(specCell, 'small', color.text, 'color ' + color.key);
    if (row.controls?.quantity?.max) {
      entry(specCell, 'small', '页面数量上限 ' + row.controls.quantity.max + ' 份');
    }
    if (row.controls?.quantityError) {
      entry(specCell, 'small', row.controls.quantityError, 'hint');
    }
    if (row.controls?.buttonError) {
      entry(specCell, 'small', row.controls.buttonError, 'hint');
    }
  }
  if (row.title && !row.shop) {
    entry(specCell, 'small', '页面未识别店铺，请核对卖家', 'hint');
  }
  if (row.title && !partMatch(row.title, row.p)) {
    entry(specCell, 'small', '标题未精确匹配编号，请核实型号', 'hint');
  }
  if (!locked && hasSelectedSpecs(row)) {
    const shared = sharedColorWarning(row, peers);
    if (shared) {
      entry(specCell, 'small', shared, 'hint');
    }
    if (row.status === '已确认' && duplicate(row, peers)) {
      entry(
        specCell,
        'small',
        '相同淘宝规格已被其他行确认或加购，暂停自动加购。请改选规格或取消重复确认。',
        'hint'
      );
    }
  }
}

function drawManualConfirmation(progressCell, row) {
  if (shopHost && complete(row)) {
    button(progressCell, '单项预演', () => run('one', [row]));
  }
  const label = entry(progressCell, 'label');
  const box = entry(label, 'input');
  box.type = 'checkbox';
  box.checked = row.status === '已确认';
  box.disabled = busy;
  label.append('手动确认');
  label.title = '已核对商品、规格、颜色、包装及差异提示，仅更新清单';
  box.onchange = async () => {
    if (busy || fixed(row) || !hasSelectedSpecs(row)) {
      return;
    }
    if (box.checked && duplicate(row, rows)) {
      msg('相同商品及规格已绑定其他行，请查重');
      draw();
      return;
    }
    const checked = box.checked;
    if (await saveConfirmations([row], checked)) {
      msg(
        row.p +
          ' · ' +
          colorName(row.c) +
          (checked ? ' 已手动确认' : ' 已取消确认') +
          '。未操作购物车。'
      );
    }
  };
}

function drawProgressCell(progressCell, row, locked) {
  if (!locked && hasSelectedSpecs(row)) {
    drawManualConfirmation(progressCell, row);
  }
  if (row.preview?.ok) {
    const trace = row.preview.trace;
    const method = trace?.steps
      ? '（加减 ' + trace.steps + ' 次）'
      : ['insertText', 'input'].includes(trace?.method)
        ? '（直接填写）'
        : '';
    entry(
      progressCell,
      'small',
      '预演回读 ' + row.preview.observed + ' 份' + method,
      'color match'
    );
  }
  entry(progressCell, 'b', row.status);
  if (row.note) {
    entry(progressCell, 'small', row.note, 'hint');
  }
  if (locked) {
    button(progressCell, '重新处理', () => {
      if (row.sourceShop && row.sourceShop !== shopHost) {
        return msg('请先切回原店铺 ' + row.sourceShop + ' 再重新处理。');
      }
      if (confirm('已核对购物车，确认本行仍需处理？')) {
        change(row);
      }
    });
  } else {
    for (const status of ['缺件', '自备', '已加购']) {
      button(progressCell, status, () => {
        row.status = status;
        row.note = '手动标记';
        draw();
        save();
      });
    }
  }
  if (row.status === '待核账') {
    button(progressCell, '已核实加购', () => {
      row.status = '已加购';
      row.note = '手动核实';
      draw();
      save();
    });
  }
}

function drawRow(row, peers) {
  const tr = entry($('rows'), 'tr');
  tr.dataset.s = row.status;
  const [partCell, productCell, specCell, packCell, quantityCell, progressCell] = Array.from(
    { length: 6 },
    () => entry(tr, 'td')
  );
  const locked = fixed(row);
  const review = specReview(row);
  drawPartCell(partCell, row);
  drawProductCell(productCell, row, locked, review);
  drawSpecCell(specCell, row, locked, review, peers);
  drawQuantities(row, packCell, quantityCell, locked);
  drawProgressCell(progressCell, row, locked);
}

function draw() {
  const current = visible();
  const target = scope(current);
  const groups = groupBySku(rows);
  // 查重需要整张清单。筛选或勾选范围只影响本次要处理的行。
  const peers = (row) => groups.get(signature(row)) || [];
  const ready = shopHost ? target.filter((row) => eligible('add', row, peers(row))).length : 0;
  drawBatch(current, target);
  drawStats(current, target, ready);
  drawToolbar(target, ready);
  $('rows').replaceChildren();
  for (const row of current) {
    drawRow(row, peers(row));
  }
}

// 淘宝工作页导航、候选商品查找与规格读取

const assertRunning = () => {
  if (stopped) {
    throw Error('已停止');
  }
};

async function returnToPanel({ panel, tabId, url }) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab?.active && tab.windowId === panel.windowId && destinationOK(url, tab.url)) {
    await chrome.tabs.update(panel.id, { active: true }).catch(() => {});
  }
}

async function visit(url, foreground = false) {
  assertRunning();
  lastPreview = null;
  const search = url.includes('/search.htm');
  stage(search ? '加载搜索页' : '加载商品页');
  const batch = foreground && isForegroundBatch(activity?.job);
  const previous = batch && activity.frontPage;
  let panel = previous?.panel;
  if (!panel && foreground && (search || batch)) {
    panel = await chrome.tabs.getCurrent();
  }
  const current = worker === null ? null : await chrome.tabs.get(worker).catch(() => null);
  // 每组只切到前台一次。用户主动切走或跳转后，停止任务以免抢占焦点。
  if (previous) {
    if (
      !current?.active ||
      current.windowId !== panel.windowId ||
      !destinationOK(previous.url, current.url)
    ) {
      throw Error('前台工作页已切换或关闭，请回清单继续任务');
    }
  } else {
    if (batch && !panel?.active) {
      throw Error('请在清单页继续前台任务');
    }
    if (panel && !panel.active) {
      foreground = false;
    }
    if (
      !current?.url ||
      (panel && current.windowId !== panel.windowId) ||
      ![shopHost, 'item.taobao.com'].includes(new URL(current.url).hostname)
    ) {
      worker = null;
    }
  }
  assertRunning();
  let tab;
  if (worker === null) {
    const options = { url, active: foreground };
    if (batch) {
      options.windowId = panel.windowId;
    }
    tab = await chrome.tabs.create(options);
  } else {
    tab = await chrome.tabs.update(
      worker,
      foreground && !previous ? { url, active: true } : { url }
    );
  }
  worker = tab.id;
  for (let i = 0; i < 45; i++) {
    await wait(500);
    assertRunning();
    tab = await chrome.tabs.get(worker).catch(() => null);
    if (!tab) {
      worker = null;
      throw Error('工作页已关闭，请回清单重新操作');
    }
    if (tab.status !== 'complete') {
      continue;
    }
    if (!destinationOK(url, tab.url)) {
      throw Error('页面跳转，请查看工作标签页，处理登录或验证');
    }

    if (batch) {
      if (!tab.active) {
        throw Error('工作页已离开前台，请回清单继续任务');
      }
      activity.frontPage = { panel, tabId: worker, url };
      return null;
    }
    return foreground ? panel : null;
  }
  throw Error('页面等待超时，请查看工作标签页');
}

async function send(task, args, tabId = worker) {
  assertRunning();
  stage(
    { list: '等待商品列表', read: '读取规格', prepare: '核对规格与数量', add: '等待加购结果' }[task]
  );
  const request = { ...args, shopHost };
  const injections = await chrome.scripting.executeScript({
    target: { tabId },
    func: pageTask,
    args: [task, request],
  });
  const result = injections[0]?.result;
  if (!result || result.error) {
    const error = Error(result?.error || '未读到页面结果，请查看工作标签页');
    if (result?.controls) {
      error.controls = result.controls;
    }
    if (result?.info) {
      error.info = result.info;
    }
    if (result?.trace) {
      error.trace = result.trace;
    }
    if (result?.observed) {
      error.observed = result.observed;
    }
    throw error;
  }
  return result;
}

function assignProduct(row, id, detail) {
  Object.assign(row, {
    id,
    title: detail.title,
    groups: detail.groups,
    controls: detail.controls,
    preview: null,
    classes: detail.classes,
    shop: detail.shop,
    pack: '',
    pick: [],
    note: detail.groups.length ? '' : '未读到规格，请查看商品页',
  });
  suggest(row);
  row.status = pendingStatus(row);
}

// 标签页信息只用于寻找候选。写入清单前还会核对页面网址、卖家和标题。
async function openedPage(row) {
  const tabs = await chrome.tabs.query({
    currentWindow: true,
    url: [shopLink(shopHost) + 'search.htm*', 'https://item.taobao.com/item.htm*'],
  });
  const allowed = searchTerms(row.p);
  const details = new Map();
  let search;
  for (const tab of tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))) {
    if (!tab.url || tab.discarded || tab.pendingUrl) {
      continue;
    }
    const params = new URL(tab.url).searchParams;
    const id = itemID(tab.url);
    if (id) {
      if (params.getAll('id').length !== 1) {
        continue;
      }
      if ((row.id ? id === row.id : partMatch(tab.title || '', row.p)) && !details.has(id)) {
        details.set(id, { tab, id });
      }
      continue;
    }
    const keyword = params.get('keyword');
    if (
      !search &&
      params.getAll('keyword').length === 1 &&
      allowed.includes(keyword) &&
      destinationOK(searchURL(keyword), tab.url)
    ) {
      search = { tab, keyword };
    }
  }
  if (details.size > 1) {
    throw Error('多个已开商品都匹配 ' + row.p + '，请只保留目标详情页，或用「贴链接」指定商品');
  }
  if (details.size) {
    return details.values().next().value;
  }
  if (search) {
    return search;
  }
  throw Error('同一窗口没有与 ' + row.p + ' 匹配的商品详情页或本店搜索页，请核对编号和商品链接');
}

async function searchShop(row, source, foreground = false, opened = null) {
  const parts = assemblyInfo(row.p)?.parts || [];
  const terms = opened
    ? [opened.keyword]
    : source === 'alias'
      ? [searchTerms(row.p)[1]]
      : searchTerms(row.p);
  const attempts = [];
  let panel = null;
  for (const keyword of terms) {
    assertRunning();
    const url = searchURL(keyword);
    if (!opened) {
      const front = foreground && (source === 'find' || !attempts.length);
      const origin = await visit(url, front);
      if (front) {
        panel = origin;
      }
    }
    assertRunning();
    const tabId = opened ? opened.tab.id : worker;
    let found;
    try {
      searchTab = tabId;
      found = await send(
        'list',
        { p: row.p, keyword, parts, short: !!opened, runId: activeJob },
        tabId
      );
      assertRunning();
    } catch (error) {
      if (/Frame with ID \d+ was removed|No tab with id/i.test(error.message)) {
        throw Error('搜索页已关闭或重新加载。若商品已显示，请点「读取已开页」，否则请重新查找');
      }
      if (error.info) {
        attempts.push({ ...error.info });
        error.info = { ...error.info, attempts, source };
        if (!opened && !foreground && error.info.blank) {
          error.info.backgroundBlank = true;
          error.message =
            '后台搜索页未显示商品。可点「前台查找」，或点「查看工作页」，商品显示后点「读取已开页」。';
        }
      }
      throw error;
    } finally {
      searchTab = null;
    }
    attempts.push({ ...found.info });
    found.info = { ...found.info, attempts, source };
    if (opened || source === 'alias' || keyword !== row.p) {
      found.items = found.items
        .filter((item) => partMatch(item.title, row.p))
        .map((item) => ({ ...item, manual: true }));
    }
    if (
      found.items.some((item) => partMatch(item.title, row.p)) ||
      keyword === terms[terms.length - 1] ||
      (!found.info.noResults && !(found.bounded && found.info.readable))
    ) {
      if (panel) {
        await returnToPanel({ panel, tabId, url });
      }
      return found;
    }
    await wait(850);
  }
}

// 读取中断后，只有商品信息仍然可信时才能批量重试。
function canReadSpecs(row) {
  const info = row.searchInfo;
  if (!row.id || row.groups.length || info?.detailRejected || conflict(row)) {
    return false;
  }
  if (row.title) {
    return !!row.shop && partMatch(row.title, row.p);
  }
  if (!row.manualCandidate) {
    return true;
  }
  if (
    !['single', 'find', 'lookup', 'opened'].includes(info?.source) ||
    info.exact !== 1 ||
    info.noResults
  ) {
    return false;
  }
  const hits = matchingItems(row);
  return (
    hits.length === 1 && hits[0].id === row.id && hits[0].manual && hits[0].inspectable === true
  );
}

async function match(
  row,
  cache,
  selectedId,
  onlyList = false,
  source = 'batch',
  foreground = false
) {
  row.specReviewKey = '';
  row.cachedAt = null;
  const opened = source === 'opened' ? await openedPage(row) : null;
  let id = selectedId || opened?.id;
  if (opened?.id) {
    row.searchInfo = null;
    row.items = [];
  }
  if (!id) {
    if (!cache.has(row.p)) {
      cache.set(row.p, await searchShop(row, source, foreground, opened));
    }
    const found = cache.get(row.p);
    row.searchInfo = found.info;
    row.items = found.items;
    const exact = matchingItems(row);
    if (exact.length !== 1) {
      if (opened && !exact.length) {
        throw Error('已开搜索页没有匹配 ' + row.p + ' 的商品，请核对编号');
      }
      if (opened && row.id) {
        throw Error('已开搜索页有多个匹配，已保留原商品。请打开目标详情页再读取');
      }
      Object.assign(row, {
        id: '',
        title: '',
        listTitle: '',
        groups: [],
        pick: [],
        pack: '',
        note: row.items.length ? '请从下拉列表选商品' : '无正式结果，请核对编号或手选',
      });
      row.status = pendingStatus(row);
      return;
    }
    id = exact[0].id;
    if (opened && row.id && row.id !== id) {
      throw Error('搜索结果与本行商品 ID 不同，已保留原商品，请核对链接');
    }
  }
  const fromSearch = row.items.find((item) => item.id === id);
  const listTitle = fromSearch?.title || (row.id === id ? row.listTitle : '') || '';
  row.manualCandidate = !!fromSearch?.manual;
  Object.assign(row, {
    id,
    listTitle,
    title: '',
    controls: null,
    preview: null,
    shop: false,
    classes: [],
    groups: [],
    pick: [],
    pack: '',
    status: '待读规格',
    note: '',
  });
  const automatic =
    source === 'single' || source === 'find' || source === 'opened' || source === 'readAll';
  const manual = selectedId && !automatic;
  if (!canReadSpecs(row) && (!manual || (conflict(row) && !reviewableTitle(row)))) {
    row.note = conflict(row) ? '候选商品，需核对规格' : '候选商品，请先核对再点读取';
    return;
  }
  if (onlyList) {
    return;
  }
  if (!opened) {
    await save();
  }
  if (!cache.has('item:' + id)) {
    if (!opened?.id) {
      // 保留用户打开的搜索结果，即使它恰好是上次使用的工作页。
      if (opened && worker === opened.tab.id) {
        worker = null;
      }
      await visit(itemURL(id), foreground && source === 'find');
    }
    const detail = await send(
      'read',
      { id, opened: !!opened },
      opened?.id ? opened.tab.id : worker
    );
    assertRunning();
    cache.set('item:' + id, detail);
  }
  const detail = cache.get('item:' + id);
  if (!detail.shop || (automatic && !partMatch(detail.title, row.p))) {
    const reason = !detail.shop
      ? '详情页未识别到本店，请核对卖家'
      : '详情页标题与零件编号不符，请核对型号';
    if (opened) {
      throw Error(reason + '，未写入清单');
    }
    row.searchInfo = { ...row.searchInfo, detailRejected: true };
    row.note = reason;
    return detail;
  }
  if (opened && !detail.groups.length) {
    throw Error('详情页未读到规格，请等页面加载完成后再点「读取已开页」');
  }
  if (opened?.id) {
    row.items = [{ id, title: detail.title }];
  }
  assignProduct(row, id, detail);
  return detail;
}

// 导入、导出和加购前核对

async function load(xml, title) {
  const importedRows = fromXML(xml);
  if (
    rows.length &&
    !confirm('将替换当前清单及各店铺的清单进度。已加入的商品仍在淘宝购物车中。继续？')
  ) {
    return;
  }
  rows = importedRows;
  checklistName = title;
  shopDrafts = {};
  selected.clear();
  pending = null;
  batchView = null;
  $('status').value = $('filter').value = '';
  await save();
  draw();
  msg('已载入。先核对一条，再批量操作。');
}

function downloadFile(fileName, content, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function diagnosis(row) {
  const diagnostic = {
    version: chrome.runtime?.getManifest?.().version,
    part: row.p,
    reason: String(row.note || '')
      .replace(/https?:\/\/\S+/gi, '[网址]')
      .slice(0, 120),
    search: row.searchInfo || null,
    warning: conflict(row),
    specReview: specReview(row),
    status: row.status,
    unitsRequested: row.n,
    pack: row.pack,
    quantity: units(row),
    colorCheck: colorCheck(row).key,
    controls: row.controls,
    preview: row.preview,
    color: row.c,
    item: row.id,
    shopDetected: row.shop,
    options: row.groups,
    chosen: row.pick,
    classes: row.classes,
  };
  downloadFile(`选件诊断-${row.p}.json`, JSON.stringify(diagnostic, null, 2), 'application/json');
}

function exportData() {
  const list = exportRows();
  if (busy || !list.length) {
    return;
  }
  // 以公式符号开头的内容按文本写入，避免电子表格执行商品标题中的公式。
  const quote = (field) => {
    let value = String(field ?? '').replace(/[\r\n\t]/g, ' ');
    if (/^\s*[+=@-]/.test(value)) {
      value = "'" + value;
    }
    return '"' + value.replaceAll('"', '""') + '"';
  };
  const data = [
    [
      '编号',
      '色号',
      '颜色',
      '需求',
      '每份件数',
      '购买份数',
      '商品',
      '标题',
      '选择规格',
      '状态',
      '备注',
      '规格核实情况',
    ],
    ...list.map((row) => [
      row.p,
      row.c,
      colorName(row.c),
      row.n,
      row.pack,
      defaultUnits(row) ? units(row) : '',
      row.id ? itemURL(row.id) : '',
      row.title || row.listTitle,
      row.pick.join(' / '),
      row.status,
      row.note,
      specSummary(row),
    ]),
  ];
  const csv = data.map((fields) => fields.map(quote).join(',')).join('\r\n');
  const status = $('status').value || '选件';
  downloadFile(`淘宝${status}明细.csv`, '\ufeff' + csv, 'text/csv');
}

function reviewCart(targets, submit) {
  const dialog = $('review');
  $('order').replaceChildren();
  const groups = groupBySku(rows);
  for (const row of targets) {
    const color = colorCheck(row);
    const shared = sharedColorWarning(row, groups.get(signature(row)) || []);
    const warnings = [
      shared,
      specSummary(row),
      color.key === 'conflict' ? color.text : '',
      !partMatch(row.title, row.p) ? '标题未精确匹配编号' : '',
      !row.shop ? '未识别店铺' : '',
    ].filter(Boolean);
    const notice = warnings.length ? `【${warnings.join(' · ')}】 ` : '';
    const part = `${row.p} · ${colorName(row.c)}`;
    const checked = color.key === 'check' ? '（颜色经人工核对）' : '';
    const product = `${row.title}（${row.id}） ${row.pick.join(' / ')}`;
    const quantity = `需求 ${row.n} 件，每份 ${row.pack} 件 × ${units(row)} 份，${purchaseSummary(row)}`;
    entry($('order'), 'p', `${notice}${part}　${checked}${product}　${quantity}`);
  }
  dialog.returnValue = '';
  dialog.onclose = () => {
    if (dialog.returnValue === 'ok') {
      return submit();
    }
  };
  dialog.showModal();
}

// 面板启动与旧版数据迁移

function bindPanelControls() {
  $('filter').oninput = refreshFilter;
  $('status').onchange = refreshFilter;
  $('refreshFilter').onclick = refreshFilter;
  $('load').onclick = () => $('file').click();
  $('file').onchange = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      await load(await file.text(), file.name);
    } catch (error) {
      msg(error.message);
    }
  };
  $('export').onclick = exportData;
  $('clearMatches').onclick = () => clearMatches();
  $('applyShop').onclick = () => applyShop($('shopUrl').value);
  initShopPicker();
  initBatch();
  for (const [key, mode] of Object.entries({
    lookup: 'lookup',
    readAll: 'read',
    match: 'find',
    dry: 'dry',
    add: 'add',
  })) {
    $(key).onclick = () => startBatch(mode);
  }
  $('matchForeground').onclick = () => startBatch('find', true);
  $('workTab').onclick = async () => {
    if (busy || worker === null) {
      return;
    }
    try {
      const tab = await chrome.tabs.get(worker);
      await chrome.windows.update(tab.windowId, { focused: true });
      await chrome.tabs.update(worker, { active: true });
    } catch {
      worker = null;
      draw();
      msg('工作页已关闭，请重新读取或预演');
    }
  };
  $('stop').onclick = () => {
    stopped = true;
    msg('正在停止。已经发出的操作无法撤回。');
    const targetTab = searchTab ?? worker;
    if (targetTab !== null) {
      chrome.scripting
        .executeScript({
          target: { tabId: targetTab },
          func: (id) => {
            globalThis.__brickCartCancel = id;
          },
          args: [activeJob],
        })
        .catch(() => {});
    }
  };
}

async function restoreShops(state) {
  // 迁移旧清单里的店铺域名。全新安装时保持为空。
  const last = String(state?.shopHost || '').replace(/\.world\.taobao\.com$/, '.taobao.com');
  shopHost = validShopHost(last) ? last : '';
  shopDrafts = state?.shopDrafts || {};
  ++shopRevision;
  const { savedShops: history } = await chrome.storage.local.get('savedShops');
  // 仅首次升级时从旧进度补全店铺历史。空数组表示用户已主动清空。
  const previous = Array.isArray(history)
    ? history
    : [shopHost, ...Object.keys(shopDrafts)].map((host) => ({ host }));
  savedShops = previous.filter(
    (shop, i) =>
      validShopHost(shop?.host) && previous.findIndex((other) => other?.host === shop.host) === i
  );
  renderShops();
  catalogKey = catalogKeyFor(shopHost);
  initCatalog(catalogKey ? (await chrome.storage.local.get(catalogKey))[catalogKey] : []);
  showShop();
}

function migrateRow(row) {
  if (['待查', '待选商品', '待读规格', '待确认'].includes(row.status)) {
    row.status = pendingStatus(row);
  }
  // 旧版无法识别「根」。只在规格明确标注且用户没有调整份数时补全包装。
  if (
    row.status === '已确认' &&
    row.pack === '' &&
    row.manualUnits == null &&
    hasSelectedSpecs(row) &&
    row.pick.some((label) => /\d\s*根/.test(clean(label)))
  ) {
    autoPack(row);
  }
  if (row.seller60 && row.seller60 === reviewKey(row)) {
    row.specReviewKey = row.seller60;
  }
  delete row.seller60;
  if (row.note === '仅列候选，需核对齿数') {
    row.note = '候选商品，需核对规格';
  }
  if (
    row.status === '待读规格' &&
    canReadSpecs(row) &&
    ['候选商品，请先核对再点读取', '候选商品待核对'].includes(row.note)
  ) {
    row.note = '';
  }
}

async function restoreProject() {
  const { project: state } = await chrome.storage.local.get('project');
  await restoreShops(state);
  rows = state?.rows ?? [];
  checklistName = state?.name ?? '';
  restoreBatch(state?.batch);
  for (const row of rows) {
    migrateRow(row);
  }

  if (state && !['0.9.3', '0.9.4', '0.9.5', '0.9.6', projectSchema].includes(state.version)) {
    for (const row of rows) {
      if (fixed(row) || !row.groups.length) {
        continue;
      }
      row.preview = null;
      for (const group of row.groups) {
        for (const option of group) {
          option.label = stripBadge(option.label);
        }
      }
      row.pick = row.pick.map(stripBadge);
      row.status = pendingStatus(row);
      row.note = '旧版记录，请重新读取并核对颜色';
    }
    await save();
    msg('已保留旧清单。旧版已确认但未加购的行请重新核对。');
  }
}

async function init() {
  if (chrome.runtime?.getManifest) {
    $('extensionVersion').textContent = chrome.runtime.getManifest().version;
  }
  batchView = null;
  bindPanelControls();
  await restoreProject();
  draw();
}

// 只允许一个清单窗口写入进度，直到窗口关闭才释放锁。
navigator.locks.request('brickcart-one', { ifAvailable: true }, async (lock) => {
  if (!lock) {
    document.body.textContent = '已有清单窗口，请回到原窗口操作。';
    return;
  }
  try {
    await init();
    /* dev-only */
    globalThis.brickReady = true;
    /* /dev-only */
    await new Promise(() => {});
  } catch (error) {
    msg(error.message);
  }
});
