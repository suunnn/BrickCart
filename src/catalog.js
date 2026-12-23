'use strict';
// 沿用原有的店铺数字编号，确保升级后仍能读取商品库。
const catalogKeyFor = (host) =>
  validShopHost(host) ? 'catalog:' + host.slice(4, host.indexOf('.')) : '';
let catalogKey = catalogKeyFor(shopHost);
let catalog = [];

const catalogTime = (at) => new Date(at).toLocaleString('zh-CN', { hour12: false });

function validRecord(item) {
  return (
    item &&
    typeof item.p === 'string' &&
    /^[a-z0-9_-]{1,45}$/.test(item.p) &&
    /^\d{5,20}$/.test(item.id) &&
    item.shop === true &&
    Number.isFinite(item.at) &&
    typeof item.title === 'string' &&
    partMatch(item.title, item.p) &&
    !specDifference(item) &&
    Array.isArray(item.groups) &&
    item.groups.length &&
    item.groups.every(
      (group) =>
        Array.isArray(group) &&
        group.length &&
        group.every(
          (option) =>
            option &&
            typeof option.label === 'string' &&
            option.label.trim() &&
            typeof option.off === 'boolean'
        )
    )
  );
}

async function storeCatalog(next) {
  if (!catalogKey) {
    throw Error('请先应用淘宝店铺链接');
  }
  await chrome.storage.local.set({ [catalogKey]: next });
  catalog = next;
}

async function rememberProduct(row, detail) {
  // 库中只保存可复用的商品信息，当前选项、购买份数和确认状态属于清单。
  const item = {
    p: row.p,
    id: row.id,
    shop: detail.shop,
    title: detail.title,
    listTitle: row.listTitle,
    at: Date.now(),
    groups: detail.groups.map((group) =>
      group.map((option) => ({ label: option.label, off: !!option.off }))
    ),
  };
  const others = catalog.filter((record) => record.id !== row.id || record.p !== row.p);
  if (validRecord(item)) {
    others.unshift(item);
  } else if (others.length === catalog.length) {
    return;
  }
  await storeCatalog(others);
}

function catalogMatches(row, id) {
  if (id && (specDifference(row) || row.manualCandidate)) {
    return [];
  }
  return catalog.filter((record) => record.p === row.p && (!id || record.id === id));
}

function useCatalog(row, id, onlyList, matches) {
  if (!matches.length) {
    return false;
  }
  const item = matches[0];
  if (!id) {
    row.items = matches.map((record) => ({ id: record.id, title: record.title }));
  }
  row.specReviewKey = '';
  row.searchInfo = null;
  row.manualCandidate = false;
  row.preview = null;
  if (matches.length > 1) {
    row.status = '待选商品';
    row.note = '商品库有多个匹配，请选择商品后联网读取';
    return true;
  }
  Object.assign(row, { id: item.id, listTitle: item.listTitle || item.title, cachedAt: item.at });
  if (onlyList) {
    row.status = '待读规格';
  } else {
    // 旧商品库可能在规格末尾保留了促销标签。
    const groups = item.groups.map((group) =>
      group.map((option) => ({ ...option, label: stripBadge(option.label) }))
    );
    assignProduct(row, item.id, { ...item, groups });
  }
  return true;
}

function drawCatalog() {
  const body = $('catalogRows');
  const query = clean($('catalogQuery').value);
  const shown = catalog.filter((record) =>
    clean([record.p, record.title, record.id].join(' ')).includes(query)
  );
  body.replaceChildren();
  $('catalogCount').textContent = '显示 ' + shown.length + ' / ' + catalog.length + ' 条';
  $('emptyCatalog').disabled = !catalog.length;
  if (!shown.length) {
    entry(
      body,
      'p',
      catalog.length ? '没有匹配的商品。' : '暂无商品。成功读取本店商品规格后会自动收录。'
    );
  }
  for (const item of shown) {
    const row = entry(body, 'div', null, 'catalogRow');
    const info = entry(row, 'div');
    entry(info, 'strong', item.p + ' · ' + item.title);
    entry(info, 'small', '商品 ' + item.id + ' · ' + catalogTime(item.at));
    const details = entry(info, 'details');
    entry(details, 'summary', item.groups.length + ' 组规格');
    item.groups.forEach((group, i) =>
      entry(
        details,
        'p',
        '第 ' +
          (i + 1) +
          ' 组 · ' +
          group.map((option) => option.label + (option.off ? '（读取时不可用）' : '')).join(' / ')
      )
    );
    button(row, '移除', () => removeRecords(item));
  }
}

async function removeRecords(item) {
  if (
    busy ||
    !confirm(
      (item
        ? '从商品库移除 ' + item.p + ' · ' + item.id
        : '清空商品库全部 ' + catalog.length + ' 条记录') + '？不改变清单或购物车。'
    )
  ) {
    return;
  }
  busy = true;
  $('catalogDialog').inert = true;
  try {
    await storeCatalog(item ? catalog.filter((record) => record !== item) : []);
  } catch {
    $('catalogCount').textContent = '保存失败，原记录已保留';
    return;
  } finally {
    busy = false;
    $('catalogDialog').inert = false;
    draw();
  }
  drawCatalog();
  $('catalogCount').textContent += ' · 已更新';
}

function initCatalog(saved) {
  catalog = Array.isArray(saved) ? saved.filter(validRecord) : [];
  $('openCatalog').onclick = () => {
    $('catalogQuery').value = '';
    drawCatalog();
    $('catalogDialog').showModal();
  };
  $('catalogQuery').oninput = drawCatalog;
  $('emptyCatalog').onclick = () => removeRecords();
}
