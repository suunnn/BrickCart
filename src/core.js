'use strict';
let shopHost = '';

const validShopHost = (host) =>
  typeof host === 'string' && /^shop[1-9]\d{0,19}\.taobao\.com$/.test(host);

function shopFromLink(input) {
  const text = input.trim();
  if (!text || /[\s\\]/.test(text)) {
    return '';
  }
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text.replace(/^\/\//, ''));
    if (url.username || url.password || url.port) {
      return '';
    }
    if (validShopHost(url.hostname)) {
      return url.hostname;
    }
    if (url.hostname === 'shop.taobao.com' && url.pathname === '/shop/view_shop.htm') {
      const ids = url.searchParams.getAll('shop_id');
      if (ids.length === 1 && /^[1-9]\d{0,19}$/.test(ids[0])) {
        return 'shop' + ids[0] + '.taobao.com';
      }
    }
  } catch {}
  return '';
}

const shopLink = (host) => (validShopHost(host) ? 'https://' + host + '/' : '');

function shopNameFromTitle(title) {
  const text = String(title || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    !text ||
    /登录|验证|安全检查|访问受限|错误|异常|页面不存在|店铺不存在|淘宝搜索|天猫|淘[！!]我喜欢|https?:|[<>\u202a-\u202e]/i.test(
      text
    )
  ) {
    return '';
  }
  const name = text
    .replace(/\s*[-－—_|｜·]\s*(?:淘宝网?店铺|淘宝网?|Taobao(?:\.com)?)\s*$/i, '')
    .replace(/^(?:店铺首页|首页|所有宝贝|全部宝贝|全部商品|店铺搜索)\s*[-－—_|｜·]\s*/, '')
    .replace(/\s*[-－—_|｜·]\s*(?:首页|店铺首页)$/, '')
    .trim();
  return name.length <= 60 &&
    !/^(?:首页|店铺首页|所有宝贝|全部宝贝|全部商品|店铺搜索|淘宝网?|淘宝店铺|淘宝网店铺|taobao(?:\.com)?|loading|请稍候)$/i.test(
      name
    )
    ? name
    : '';
}

function destinationOK(source, final) {
  if (!final) {
    return false;
  }
  const requested = new URL(source);
  const actual = new URL(final);
  if (
    requested.protocol !== 'https:' ||
    actual.protocol !== 'https:' ||
    requested.pathname !== actual.pathname
  ) {
    return false;
  }
  if (requested.origin === 'https://' + shopHost) {
    return (
      actual.origin === requested.origin &&
      requested.pathname === '/search.htm' &&
      requested.searchParams.getAll('keyword').length === 1 &&
      actual.searchParams.getAll('keyword').length === 1 &&
      requested.searchParams.get('keyword') === actual.searchParams.get('keyword')
    );
  }
  return (
    requested.hostname === 'item.taobao.com' &&
    requested.hostname === actual.hostname &&
    requested.searchParams.get('id') === actual.searchParams.get('id')
  );
}

const searchURL = (partId) =>
  shopHost ? shopLink(shopHost) + 'search.htm?keyword=' + encodeURIComponent(partId) : '';

const itemURL = (id) => 'https://item.taobao.com/item.htm?id=' + id;
const COLOR_ALIASES = {
  0: ['不分色'],
  1: ['白色', '纯白', '白'],
  3: ['黄色', '黄'],
  5: ['红色', '红'],
  6: ['绿色', '绿'],
  7: ['蓝色', '蓝'],
  11: ['黑色', '纯黑', '黑'],
  69: ['深棕褐色', '深黄褐色', 'dark tan'],
  85: ['深蓝灰', '深灰', '深灰色', '新深灰', '深蓝灰色', '深灰蓝', 'dark bluish gray'],
  86: ['浅蓝灰', '浅灰', '浅灰色', '新浅灰', '浅蓝灰色', '浅灰蓝', 'light bluish gray'],
  88: ['红棕色', '红棕', 'reddish brown'],
};
const PART_NAMES = {
  95658: 'EV3 大型电机',
  99455: 'EV3 中型电机',
  '18939c06': '60 齿整套转盘',
  '48452cx1': '56 齿整套转盘',
  '2909c02': '9.5L 硬弹簧减震器',
  2780: '2L 摩擦销',
  6558: '3L 摩擦销',
};

const colorName = (colorId) => COLOR_ALIASES[colorId]?.[0] || '待查色号 ' + colorId;

const clean = (text) => String(text).normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

function literalPart(text, partId) {
  if (!/^[a-z0-9_-]+$/i.test(partId)) {
    return false;
  }
  return new RegExp('(^|[^0-9a-z])' + partId + '(?=moc(?![0-9a-z])|[^0-9a-z]|$)', 'i').test(
    clean(text)
  );
}
const assemblies = {
  '18939c06': { parts: ['18938', '18939'], teeth: 60 },
  '48452cx1': { parts: ['48452', '48168'], teeth: 56 },
};

function assemblyInfo(partId) {
  return Object.hasOwn(assemblies, partId) ? assemblies[partId] : null;
}

function searchTerms(partId) {
  if (partId === '18939c06') {
    return [partId, '18939', '18938'];
  }
  if (partId === '48452cx1') {
    return [partId, '48452', '48168'];
  }
  return [partId];
}

function partMatch(title, partId) {
  if (literalPart(title, partId)) {
    return true;
  }
  const assembly = assemblyInfo(partId);
  return !!assembly && assembly.parts.every((id) => literalPart(title, id));
}

function teethIn(text) {
  return Array.from(
    clean(text).matchAll(/(?:^|[^0-9])(\d{1,3})\s*(?:齿|齒|tooth|teeth|t\b)/gi),
    (match) => Number(match[1])
  );
}

// 这种标题只允许打开候选详情。规格差异仍须人工核实。
function reviewableTitle(row) {
  const labels = [row.listTitle, row.title].filter(Boolean);
  const values = teethIn(labels.join(' '));
  return (
    row.p === '18939c06' &&
    /^\d{5,20}$/.test(row.id) &&
    labels.some(
      (title) =>
        assemblies[row.p].parts.every((id) => literalPart(title, id)) &&
        /大旋转台|大转盘/.test(clean(title)) &&
        /内光滑/.test(clean(title))
    ) &&
    values.includes(56) &&
    values.every((teeth) => teeth === 56 || teeth === 60)
  );
}

function hasSelectedSpecs(row) {
  return (
    /^\d{5,20}$/.test(row.id) &&
    !!row.title &&
    !!row.groups?.length &&
    row.groups.length === row.pick?.length &&
    row.groups.every(
      (group, i) =>
        row.pick[i] &&
        group.filter((option) => option.label === row.pick[i] && !option.off).length === 1
    )
  );
}

function reviewKey(row) {
  if (!hasSelectedSpecs(row)) {
    return '';
  }
  return JSON.stringify([row.p, row.c, row.id, row.listTitle, row.title, row.pick]);
}

function specVerified(row) {
  return reservesSku(row) && !!row.specReviewKey && row.specReviewKey === reviewKey(row);
}

// 差异展示、核实记录和加购条件分别计算，避免修改提示文案时改变判断结果。
function specDifference(row) {
  const assembly = assemblyInfo(row.p);
  if (!assembly) {
    return null;
  }
  const seen = teethIn([row.listTitle, row.title, ...(row.pick || [])].filter(Boolean).join(' '));
  const different = [...new Set(seen.filter((teeth) => teeth !== assembly.teeth))];
  if (!different.length) {
    return null;
  }
  return {
    field: '齿数',
    expected: assembly.teeth + ' 齿',
    listed: different.map((teeth) => teeth + ' 齿').join('、'),
  };
}

function specComparison(diff) {
  return '清单要求 ' + diff.expected + ' · 页面标注 ' + diff.listed;
}

function specReview(row) {
  const diff = specDifference(row);
  if (!diff) {
    return null;
  }
  const verified = specVerified(row);
  return { ...diff, verified, status: verified ? '规格差异已核实' : '页面标注与清单不一致' };
}

function specSummary(row) {
  const review = specReview(row);
  return review ? review.status + '（' + specComparison(review) + '）' : '';
}

function conflict(row) {
  const review = specReview(row);
  return review && !review.verified ? review.status + '（' + specComparison(review) + '）' : '';
}

function itemID(url) {
  try {
    const parsed = new URL(url);
    const id = parsed.searchParams.get('id');
    if (
      parsed.origin === 'https://item.taobao.com' &&
      parsed.pathname === '/item.htm' &&
      /^\d{5,20}$/.test(id)
    ) {
      return id;
    }
  } catch {}
  return '';
}

/**
 * 下列短字段已写入用户的旧清单。读取和保存时沿用原键名。
 * @typedef {Object} ChecklistRow
 * @property {string} p BrickLink 零件编号
 * @property {string} c BrickLink 目标色号
 * @property {number} n 需求件数
 * @property {Array<{id: string, title: string}>} items 候选商品
 * @property {string} [id] 当前选定的淘宝商品 ID
 * @property {Array<Array<{label: string, off: boolean}>>} groups 按页面顺序排列的规格组
 * @property {string[]} pick 每组已选的规格文字，下标与 groups 一致
 * @property {string} pack 每份件数，空字符串表示尚未确定
 * @property {number} [manualUnits] 手动指定的购买份数，0 表示本行不购买
 * @property {string} status 清单状态
 * @property {string} note 最近一次操作的提示
 */

/** @returns {ChecklistRow} */
function pendingPart(partId, colorId, quantity) {
  return {
    p: partId,
    c: colorId,
    n: quantity,
    items: [],
    groups: [],
    pick: [],
    pack: '',
    status: '待查',
    note: '',
  };
}

function fromXML(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || xml.length > 4000000) {
    throw Error('请使用普通的 BrickLink XML 文件');
  }
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.querySelector('parsererror') || document.documentElement.nodeName !== 'INVENTORY') {
    throw Error('文件不是有效的 BrickLink INVENTORY');
  }
  // 同编号、同色号的 XML 条目在导入时累加需求。不同色号始终分行。
  const partsByColor = new Map();
  for (const item of document.documentElement.children) {
    const get = (field) => item.querySelector(field)?.textContent.trim();
    const partId = get('ITEMID')?.toLowerCase();
    const colorId = get('COLOR');
    const quantity = get('MINQTY') ?? get('QTY');
    if (
      item.nodeName !== 'ITEM' ||
      get('ITEMTYPE') !== 'P' ||
      !partId ||
      !/^[a-z0-9_-]{1,45}$/.test(partId) ||
      !/^\d{1,5}$/.test(colorId) ||
      !/^\d{1,6}$/.test(quantity) ||
      +quantity < 1
    ) {
      throw Error('存在非零件项目或编号、色号、数量缺失。已保留原清单');
    }
    const key = partId + '/' + colorId;
    if (!partsByColor.has(key)) {
      partsByColor.set(key, pendingPart(partId, colorId, 0));
    }
    partsByColor.get(key).n += Number(quantity);
  }
  if (!partsByColor.size || partsByColor.size > 3000) {
    throw Error('需要 1–3000 条零件记录');
  }
  return [...partsByColor.values()].sort((a, b) => b.n - a.n);
}

function packHints(text) {
  const normalized = clean(text);
  if (/混装|随机|各\d|送\d|买.+送|\d[.\-~至到]\d/.test(normalized)) {
    return [];
  }
  // 「1x3套栓1个」中的 3 表示尺寸，「套栓」是零件名称。
  return [
    ...new Set(
      [
        ...normalized.matchAll(
          /(?:^|[^\d.])(\d{1,4})\s*(?:个|支|根|枚|粒|pcs?|件|套(?!栓)|只)(?![a-z])/g
        ),
      ]
        .map((match) => +match[1])
        .filter(Boolean)
    ),
  ];
}

function stripBadge(text) {
  return String(text || '')
    .trim()
    .replace(/(?:\s+(?:推荐|多人加购)|【推荐】|\[推荐\])$/u, '')
    .trim();
}

function matchesColor(text, colorId, partId) {
  if (!COLOR_ALIASES[colorId] || colorId === '0') {
    return false;
  }
  let value = clean(stripBadge(text)).replace(
    new RegExp('(^|[^a-z0-9])' + partId + '(?![a-z0-9])', 'ig'),
    '$1'
  );
  if (/混|随机|赠|送|替代/.test(value)) {
    return false;
  }
  value = value
    .replace(/\d+\s*(?:个|支|根|枚|粒|pcs?|件|套|只)\s*(?:[/每一]*[包装袋份])*/g, '')
    .replace(/颜色分类|颜色|色号|规格|型号/g, '')
    .replace(/[\s【】()\[\]·:：,，-]/g, '');
  return COLOR_ALIASES[colorId].some((alias) => clean(alias).replaceAll(' ', '') === value);
}

// 颜色必须由已选规格的文字证明。清单色号只提供目标值。
function colorCheck(row) {
  if (row.c === '0') {
    return { key: 'none', text: '清单不分色，请核对型号' };
  }
  if (!row.pick?.length || row.pick.some((x) => !x)) {
    return { key: 'pending', text: '请选择全部规格' };
  }
  const seen = new Set();
  for (const option of row.pick) {
    for (const id of Object.keys(COLOR_ALIASES)) {
      if (matchesColor(option, id, row.p)) {
        seen.add(id);
      }
    }
  }
  if ([...seen].some((id) => id !== row.c)) {
    return { key: 'conflict', text: '所选色与清单不符，目标为' + colorName(row.c) };
  }
  if (seen.has(row.c)) {
    return { key: 'match', text: '规格文字匹配 · ' + colorName(row.c) };
  }
  return { key: 'check', text: '规格未明确匹配颜色，请核对实物图是否为' + colorName(row.c) };
}

function suggest(row) {
  row.pick = row.groups.map((group) => {
    const available = group.filter((option) => !option.off);
    if (available.length === 1 && group.length === 1) {
      const label = available[0].label;
      return colorCheck({ ...row, pick: [label] }).key === 'conflict' ? '' : label;
    }
    const match = available.filter((option) => matchesColor(option.label, row.c, row.p));
    return match.length === 1 ? match[0].label : '';
  });
  row.pack = '';
  autoPack(row);
}

function autoPack(row) {
  if (!row.pick.length || row.pick.includes('')) {
    return;
  }
  const hints = packHints(row.pick.join(' '));
  if (hints.length === 1) {
    row.pack = String(hints[0]);
  }
}

function defaultUnits(row) {
  return /^[1-9]\d{0,4}$/.test(String(row.pack)) ? Math.ceil(row.n / Number(row.pack)) : 0;
}

function units(row) {
  const suggested = defaultUnits(row);
  if (!suggested || row.manualUnits == null) {
    return suggested;
  }
  return Number.isSafeInteger(row.manualUnits) && row.manualUnits >= 0 ? row.manualUnits : 0;
}

function purchaseSummary(row) {
  const total = units(row) * Number(row.pack);
  const diff = total - row.n;
  return (
    '共 ' +
    total +
    ' 件' +
    (diff > 0 ? '，多 ' + diff + ' 件' : diff < 0 ? '，需自备 ' + -diff + ' 件' : '')
  );
}

function complete(row) {
  return (
    hasSelectedSpecs(row) &&
    units(row) > 0 &&
    !conflict(row) &&
    (colorCheck(row).key !== 'conflict' || specVerified(row))
  );
}

function signature(row) {
  return JSON.stringify([row.id, row.pick.map((label) => clean(stripBadge(label)))]);
}

const reservesSku = (row) => ['已加购', '待核账', '已确认'].includes(row.status);

const otherTargetColor = (row, otherRow) => row.p === otherRow.p && row.c !== otherRow.c;

function groupBySku(list) {
  const groups = new Map();
  for (const row of list) {
    if (
      !row.id ||
      !row.pick.length ||
      row.pick.includes('') ||
      ['缺件', '自备'].includes(row.status)
    ) {
      continue;
    }
    const key = signature(row);
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(row);
  }
  return groups;
}

// 同编号不同目标色保留独立行。共用同一淘宝规格时显示提示，分别加购。
function duplicate(row, others) {
  const key = signature(row);
  return others.some(
    (otherRow) =>
      otherRow !== row &&
      reservesSku(otherRow) &&
      !otherTargetColor(row, otherRow) &&
      signature(otherRow) === key
  );
}

function sharedColorWarning(row, group) {
  const colors = group
    .filter((otherRow) => otherTargetColor(row, otherRow))
    .map(
      (otherRow) =>
        colorName(otherRow.c) +
        (['已加购', '待核账'].includes(otherRow.status) ? '（' + otherRow.status + '）' : '')
    );
  return colors.length
    ? '与' + colors.join('、') + '共用同一淘宝规格，按行分别加购，请核对实际颜色和数量。'
    : '';
}
