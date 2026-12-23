// Chrome 会将 pageTask 单独注入淘宝标签页。所有依赖都要在函数内定义，不能引用清单页的全局变量。
async function pageTask(task, request) {
  const queryAll = (selector, base = document) => Array.from(base.querySelectorAll(selector));
  const isVisible = (element) =>
    !!(
      element &&
      element.getClientRects().length &&
      getComputedStyle(element).visibility !== 'hidden' &&
      getComputedStyle(element).display !== 'none'
    );
  const normalizeText = (text) =>
    String(text || '')
      .normalize('NFKC')
      .trim()
      .replace(/\s+/g, ' ');
  const elementText = (element) =>
    normalizeText(
      element.innerText ||
        element.getAttribute('title') ||
        element.getAttribute('aria-label') ||
        element.querySelector('img')?.alt
    );
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const shopOrigin = 'https://' + request.shopHost;

  function checkLogin() {
    if (
      /captcha (verification|interception)/i.test(document.title) ||
      /please drag the slider|please slide to verify/i.test(document.body.innerText)
    ) {
      throw Error('淘宝验证未完成，已暂停。请查看工作页，未自动重试');
    }
    if (
      /_____tmd_____|\/punish|\/login\b/.test(location.pathname) ||
      /滑动验证|安全验证|请拖动滑块|请按住滑块|请完成验证|拖动下方滑块|Please drag the slider|登录后查看|扫码登录后/.test(
        document.body.innerText.slice(0, 5000)
      )
    ) {
      throw Error('需要登录或完成页面验证');
    }
  }

  function checkPage() {
    if (task === 'list' && request.runId && globalThis.__brickCartCancel === request.runId) {
      throw Error('已停止');
    }

    checkLogin();
    const url = new URL(location.href);
    if (task === 'list') {
      if (
        url.origin !== shopOrigin ||
        url.pathname !== '/search.htm' ||
        url.searchParams.getAll('keyword').length !== 1 ||
        url.searchParams.get('keyword') !== (request.keyword || request.p)
      ) {
        throw Error('店铺或搜索条件已改变');
      }
    } else if (
      url.origin !== 'https://item.taobao.com' ||
      url.pathname !== '/item.htm' ||
      url.searchParams.getAll('id').length !== 1 ||
      url.searchParams.get('id') !== request.id
    ) {
      throw Error('商品页已改变');
    }
  }

  const normalizeKeyword = (text) =>
    normalizeText(text)
      .replace(/[\s\u200b-\u200f\ufeff\ue000-\uf8ff]/g, '')
      .toLowerCase();

  const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & 4);

  function readSearchBounds(keyword) {
    const nodes = queryAll(
      'span,div,p,h2,h3,strong,li,em,b,label,section,header,aside,a,small,summary'
    ).filter((element) => element.childElementCount <= 20 && element.textContent?.length < 220);
    const matchesKeyword = (text) => {
      const label = normalizeKeyword(text)
        .split(/当前搜索|当前搜寻|當前搜索/)
        .pop();
      return label.replace(/^[:"“‘「『【]+|["”’」』】]+$/g, '') === keyword;
    };
    const startMarker = nodes.find((element) => {
      if (
        !/当前搜索|当前搜寻|當前搜索/.test(normalizeKeyword(element.textContent)) ||
        !isVisible(element)
      ) {
        return false;
      }
      return matchesKeyword(element.textContent) || matchesKeyword(element.innerText);
    });
    const searchBoxMatches = queryAll('input:not([type="hidden"])').some(
      (element) => isVisible(element) && normalizeKeyword(element.value) === keyword
    );
    const endMarker = nodes.find(
      (element) =>
        /^(没有更多商品|没有更多了|为你推荐本店其他商品|猜你喜欢|为你推荐|本店其他商品|看了又看|店铺推荐|沒有更多商品)/.test(
          normalizeKeyword(element.textContent)
        ) &&
        isVisible(element) &&
        (!startMarker || follows(startMarker, element))
    );
    return { startMarker, searchBoxMatches, endMarker };
  }

  function productReference(element) {
    const href = element.href || element.getAttribute?.('data-href');
    let id = '';
    let direct = false;
    if (href) {
      let url;
      try {
        url = new URL(href, location.href);
      } catch {
        return null;
      }
      if (url.origin !== 'https://item.taobao.com' || url.pathname !== '/item.htm') {
        return null;
      }
      id = url.searchParams.get('id');
      direct = !!element.href;
    } else {
      id = element.getAttribute?.('data-item-id') || element.getAttribute?.('data-itemid');
    }
    if (!/^\d{5,20}$/.test(id)) {
      return null;
    }
    return { id, direct };
  }

  function cardTitle(element, card, matches) {
    const labels = [
      element.querySelector?.('[class*="title" i][title]')?.getAttribute('title'),
      element.getAttribute?.('title'),
      element.querySelector?.('[class*="title" i]')?.innerText,
      element.getAttribute?.('aria-label'),
      element.innerText,
      element.querySelector?.('img')?.alt,
      card?.querySelector?.('[class*="title" i]')?.innerText,
    ]
      .map((x) => normalizeText(x).slice(0, 190))
      .filter(Boolean);
    return labels.find(matches) || labels[0];
  }

  function scanProductCards() {
    const keyword = normalizeKeyword(request.keyword || request.p);
    const surface = normalizeText(document.body.innerText);
    const { startMarker, searchBoxMatches, endMarker } = readSearchBounds(keyword);
    const candidates = queryAll(
      '.shop-item-card a[href*="item.htm"],a[href],a[data-href],[data-item-id],[data-itemid],[data-href*="item.taobao.com/item.htm"]'
    );
    const itemsById = new Map();
    const partIds = request.parts || [];
    const containsPart = (text, id) =>
      /^[a-z0-9_-]+$/i.test(id) &&
      new RegExp('(^|[^0-9a-z])' + id + '(?=moc(?![0-9a-z])|[^0-9a-z]|$)', 'i').test(
        normalizeText(text)
      );
    const matches = (text) =>
      containsPart(text, request.p) ||
      (partIds.length === 2 && partIds.every((id) => containsPart(text, id)));
    let links = 0;
    let extras = 0;
    let readable = 0;
    for (const candidate of candidates) {
      if (!isVisible(candidate) && !isVisible(candidate.querySelector?.('img'))) {
        continue;
      }
      const product = productReference(candidate);
      if (!product) {
        continue;
      }
      const { id, direct } = product;
      if (direct) {
        links++;
      } else {
        extras++;
      }
      if (
        (startMarker && !follows(startMarker, candidate)) ||
        (endMarker && !follows(candidate, endMarker))
      ) {
        continue;
      }
      if (
        candidate.closest?.(
          '[class*="recommend" i],[class*="ranking" i],[class*="rankList" i],[class*="topList" i]'
        )
      ) {
        continue;
      }
      const card = candidate.closest?.(
        '.shop-item-card,[class*="itemCard" i],[class*="item-card" i],article'
      );
      const title = cardTitle(candidate, card, matches);
      if (!title || /查看TOP\d+商品|榜单第\d+名/i.test(title)) {
        continue;
      }
      readable++;
      const exact = matches(title);
      // 搜索结果边界不完整、链接不明确或使用了组成编号时，只保留精确匹配的候选。
      const manual =
        !(startMarker && endMarker && direct) || keyword !== normalizeKeyword(request.p);
      if (manual && !exact) {
        continue;
      }
      const previous = itemsById.get(id);
      if (
        !previous ||
        (!matches(previous.title) && exact) ||
        (matches(previous.title) === exact && previous.title.length < title.length)
      ) {
        itemsById.set(id, { id, title, ...(manual ? { manual: true } : {}) });
      }
      // 同一商品可能出现多次，替换标题时保留曾发现直接链接的记录。
      if (previous?.inspectable || (direct && exact && (card || startMarker || searchBoxMatches))) {
        itemsById.get(id).inspectable = true;
      }
    }
    const all = [...itemsById.values()].sort(
      (candidate, other) => Number(matches(other.title)) - Number(matches(candidate.title))
    );
    const noResults =
      /没有找到相关|没有搜到|未找到相关|未搜索到|暂无相关|没有相关宝贝|没有符合|抱歉.{0,15}没有找到|找不到相关/.test(
        surface
      );
    const info = {
      keyword: request.keyword || request.p,
      marker: !!startMarker,
      searchBox: searchBoxMatches,
      end: !!endMarker,
      visibleLinks: links,
      otherCards: extras,
      candidates: itemsById.size,
      readable,
      exact: all.filter((x) => matches(x.title)).length,
      visibility: document.visibilityState,
      ready: document.readyState,
      textLength: surface.length,
      frames: queryAll('iframe').filter(isVisible).length,
      noResults,
      mentionsParts: partIds.length === 2 && partIds.every((id) => surface.includes(id)),
    };
    return { items: all.slice(0, 60), bounded: !!startMarker && !!endMarker, info };
  }

  async function readSearchResults() {
    let result;
    let previousScan = '';
    let stableScans = 0;
    const limit = request.short ? 10 : 40;
    const started = Date.now();
    for (let scan = 0; scan < limit; scan++) {
      checkPage();
      result = scanProductCards();
      const info = result.info;
      info.scans = scan + 1;
      const currentScan = JSON.stringify([result.items, info.marker, info.end, info.noResults]);
      stableScans = currentScan === previousScan ? stableScans + 1 : 0;
      if (stableScans >= 2 && info.exact && (result.bounded || scan >= 4)) {
        break;
      }
      if (stableScans >= 4 && info.noResults && !info.exact) {
        break;
      }
      if (scan >= 11 && stableScans >= 4 && result.bounded && info.readable) {
        break;
      }
      // 后台标签页可能降低定时器频率。按实际耗时终止对空白页面的等待。
      if (
        info.visibility === 'hidden' &&
        info.ready === 'complete' &&
        Date.now() - started >= 15000 &&
        !info.marker &&
        !info.searchBox &&
        !info.visibleLinks &&
        !info.otherCards &&
        !info.noResults &&
        !info.mentionsParts
      ) {
        break;
      }
      previousScan = currentScan;
      if (scan < limit - 1) {
        await sleep(500);
      }
    }
    checkPage();
    const info = result.info;
    if (!info.exact && !info.noResults && (!result.bounded || !info.readable)) {
      info.blank = !info.visibleLinks && !info.otherCards && !info.mentionsParts;
      const error = info.mentionsParts
        ? '页面有组成编号，但未取到对应链接。请打开商品，复制网址后用「贴链接」'
        : !info.visibleLinks && !info.otherCards
          ? '未读到商品卡片。请查看工作页，商品显示后点「读取已开页」'
          : '没有找到匹配编号的商品链接，可改搜组成编号或使用「贴链接」';
      return { error, info };
    }
    return result;
  }

  // 商品详情页的规格、店铺与选中状态

  function isUnavailable(element) {
    return !!(
      element.disabled ||
      element.getAttribute('aria-disabled') === 'true' ||
      /(disabled|soldout|outofstock|unavailable)/i.test(element.className) ||
      /售罄|无货|缺货/.test(elementText(element))
    );
  }

  function isSelected(element) {
    return (
      element.matches(
        '[aria-checked="true"],[aria-selected="true"],[aria-pressed="true"],[data-selected="true"],[data-checked="true"]'
      ) ||
      /(?:^|[\s_-])(?:selected|active|checked|current)(?:$|[\s_-])|(?:Item|Value|is)(?:Selected|Active|Checked)(?:$|[_-])/.test(
        element.className
      )
    );
  }
  // 只去掉末尾的营销标签，保留型号、颜色和包装信息。
  const skuText = (element) =>
    elementText(element)
      .replace(/(?:\s+(?:推荐|多人加购)|【推荐】|\[推荐\])$/u, '')
      .trim();
  const productTitle = (text) =>
    normalizeText(text)
      .replace(/\s*已售\s*[\d,.]+\s*(?:万|千|亿)?\+?\s*(?:件|笔)?$/u, '')
      .trim();

  function findOptionGroups() {
    const wraps = queryAll(
      '[class*="GeneralSkuPanel"] [class*="skuValueWrap--"],[class*="skuWrapper--"] [class*="skuValueWrap--"]'
    ).filter(isVisible);
    if (wraps.length) {
      const groups = wraps.map((wrapper) =>
        queryAll('[class*="valueItem--"]', wrapper).filter(
          (element) =>
            isVisible(element) &&
            !element.closest('a[href]') &&
            element.closest('[class*="skuValueWrap--"]') === wrapper
        )
      );
      if (
        groups.some(
          (group) =>
            !group.length ||
            group.some((element) => !skuText(element) || skuText(element).length > 160)
        )
      ) {
        return [];
      }
      return groups;
    }
    const selector =
      '[class*="valueItem" i]:not([class*="text" i]):not([class*="img" i]):not([class*="inner" i]),[data-vid],[data-value],[role="radio"],li[title],li[class*="skuItem" i]';
    const zones = queryAll(
      '[class*="sku" i], [id*="sku" i], [class*="valueWrapper" i], [role="radiogroup"],.tb-prop'
    );
    let nodes = new Set();
    for (const zone of zones) {
      for (const element of queryAll(selector, zone)) {
        if (
          element.querySelector('[class*="valueItem" i]') &&
          !/valueitem/i.test(element.className)
        ) {
          continue;
        }
        if (
          !isVisible(element) ||
          element.matches('input,select,option') ||
          element.closest('a[href^="http"]')
        ) {
          continue;
        }
        if (elementText(element) && elementText(element).length <= 120) {
          nodes.add(element);
        }
      }
    }
    const groups = new Map();
    for (const element of nodes) {
      let ancestor = element.parentElement;
      let nested = false;
      while (ancestor) {
        if (nodes.has(ancestor)) {
          nested = true;
          break;
        }
        ancestor = ancestor.parentElement;
      }
      if (nested) {
        continue;
      }
      const scope =
        element.parentElement.closest(
          '[class*="skuValueWrap--"],[class*="valueWrapper" i],[class*="skuValueList" i],[role="radiogroup"],ul.tb-clearfix'
        ) || element.parentElement;
      if (!groups.has(scope)) {
        groups.set(scope, []);
      }
      groups.get(scope).push(element);
    }
    return [...groups.values()];
  }

  function snapshot() {
    const title = productTitle(
      queryAll('h1,[class*="mainTitle" i],[class*="ItemTitle" i]').find(isVisible)?.innerText ||
        document.title
    ).slice(0, 190);
    const groups = findOptionGroups().map((group) =>
      group.map((element) => ({
        label: skuText(element),
        off: isUnavailable(element),
        on: isSelected(element),
        hasImage: !!element.querySelector('img') || /hasImg--/.test(element.className),
      }))
    );
    const sellerArea = (element) =>
      !element.closest('[class*="recommend" i],[class*="ranking" i],[class*="rankList" i]');
    const shop = queryAll('a[href]').some((anchor) => {
      try {
        const link = new URL(anchor.href);
        if (
          !['http:', 'https:'].includes(link.protocol) ||
          link.port ||
          link.username ||
          link.password ||
          !sellerArea(anchor)
        ) {
          return false;
        }
        const ids = link.searchParams.getAll('shop_id');
        const shopPage =
          link.hostname === 'shop.taobao.com' &&
          link.pathname === '/shop/view_shop.htm' &&
          ids.length === 1 &&
          'shop' + ids[0] + '.taobao.com' === request.shopHost;
        return (link.hostname === request.shopHost || shopPage) && isVisible(anchor);
      } catch {
        return false;
      }
    });
    return { title, groups, shop };
  }

  function checkChosen(verifySelection = false) {
    checkPage();
    const state = snapshot();
    if (!request.title || state.title !== productTitle(request.title)) {
      throw Error('标题改变，请重新读取');
    }
    if (!state.shop) {
      throw Error('未找到当前店铺标识，请核对卖家');
    }
    if (!request.pick?.length || state.groups.length !== request.pick.length) {
      throw Error('规格分组改变，请重新核对');
    }
    if (verifySelection) {
      state.groups.forEach((group, i) => {
        const selectedOptions = group.filter((option) => option.on);
        if (
          selectedOptions.length !== 1 ||
          selectedOptions[0].label !== request.pick[i] ||
          selectedOptions[0].off ||
          group.filter((x) => x.label === request.pick[i]).length !== 1
        ) {
          throw Error('选中状态无法确认 · ' + request.pick[i]);
        }
      });
    }
  }

  // 优先定位专用的数量控件，避免误填其他数字输入框。
  function quantityControl() {
    const scoped = queryAll(
      '[class*="countWrapper--"] [class*="countValueWrapper--"] input,[class*="countWrapper--"] input'
    ).filter(isVisible);
    const candidates = scoped.length
      ? scoped
      : queryAll(
          'input[role="spinbutton"],input[aria-label*="数量"],[class*="countValue" i] input,[class*="quantity" i] input,[class*="amount" i] input,[class*="numberpicker" i] input,input.tb-text,input[class*="count" i],input[class*="quantity" i]'
        );
    const valid = (element) =>
      isVisible(element) && !isUnavailable(element) && !element.closest('form[role="search"]');
    const inputs = candidates.filter((element) => valid(element) && /^\d+$/.test(element.value));
    if (inputs.length === 1) {
      return inputs[0];
    }
    if (!inputs.length) {
      const view = queryAll(
        '[class*="countValueWrapper--"],[class*="quantity" i] [contenteditable="true"]'
      ).filter((element) => valid(element) && /^\d+$/.test(elementText(element)));
      if (view.length === 1) {
        return view[0];
      }
    }
    throw Error('未找到唯一的购买数量控件');
  }
  const readCount = (element) =>
    element instanceof HTMLInputElement ? element.value : elementText(element);

  function stepButton(element, up) {
    const box = element.closest(
      '[class*="countWrapper--"],[class*="numberpicker" i], [class*="quantityWrapper" i]'
    );
    if (!box) {
      return null;
    }
    const selector = up
      ? '[class*="addBtn--"],[aria-label="增加数量"],[aria-label="增加"]'
      : '[class*="minusBtn--"],[aria-label="减少数量"],[aria-label="减少"]';
    const buttons = queryAll(selector, box).filter(
      (button) =>
        isVisible(button) &&
        !isUnavailable(button) &&
        !button.closest('a,button[type="submit"],form button:not([type])') &&
        !/购物车|购买|支付|下单|领券/.test(elementText(button))
    );
    return buttons.length === 1 ? buttons[0] : null;
  }

  function checkLimits(control, targetCount) {
    const max = control.max || control.getAttribute('aria-valuemax');
    const min = control.min || control.getAttribute('aria-valuemin');
    if (
      !Number.isSafeInteger(targetCount) ||
      targetCount < 1 ||
      (max && targetCount > +max) ||
      (min && targetCount < +min)
    ) {
      throw Error('购买数量超出页面限制' + (max ? '，最多 ' + max + ' 份' : ''));
    }
  }

  function ensureRunning() {
    if (request.runId && globalThis.__brickCartCancel === request.runId) {
      throw Error('操作已停止');
    }
  }

  function enterQuantity(control, value) {
    const input = control instanceof HTMLInputElement;
    if (
      (input && control.readOnly) ||
      (!input && !control.isContentEditable) ||
      control.getAttribute('aria-readonly') === 'true'
    ) {
      throw Error('数量控件只读，已暂停。请在商品页手动核对');
    }
    if (document.activeElement !== control) {
      throw Error('数量输入框失去焦点，已暂停');
    }
    // 整段替换数字，避免店铺逐位处理输入时提前触发限购提示。
    if (input) {
      control.select();
    } else {
      const range = document.createRange();
      range.selectNodeContents(control);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    if (document.activeElement !== control) {
      throw Error('数量输入框失去焦点，已暂停');
    }
    const before = readCount(control);
    if (document.execCommand?.('insertText', false, value) || readCount(control) !== before) {
      trace.method = 'insertText';
      return;
    }
    if (!input || document.activeElement !== control || quantityControl() !== control) {
      throw Error('数量控件不接受文字输入，已暂停');
    }
    // 仅当浏览器未写入任何内容时，才改用输入事件通知页面。
    trace.method = 'input';
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(control, value);
    const event =
      typeof InputEvent === 'function'
        ? new InputEvent('input', {
            bubbles: true,
            composed: true,
            inputType: 'insertReplacementText',
            data: value,
          })
        : new Event('input', { bubbles: true });
    control.dispatchEvent(event);
    control.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function checkQuantityNotice(targetCount) {
    if (/不能再加了|购买数量超过限制|超出可购买数量|数量超出库存/.test(document.body.innerText)) {
      observed = readCount(quantityControl());
      throw Error(
        '淘宝提示数量受限，目标 ' +
          targetCount +
          ' 份，页面显示 ' +
          observed +
          ' 份。已暂停，请核对库存和限购数量'
      );
    }
  }

  async function fillCount(targetCount) {
    ensureRunning();
    let control = quantityControl();
    const initial = readCount(control);
    observed = initial;
    trace.initial = initial;
    checkLimits(control, targetCount);
    control.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    if (initial !== String(targetCount)) {
      // 某些页面要先点击数字才显示输入框。
      if (
        !(control instanceof HTMLInputElement) &&
        !control.isContentEditable &&
        !control.closest('button,a') &&
        control.matches('[class*="countValueWrapper--"]')
      ) {
        control.click();
        await sleep(250);
        control = quantityControl();
        checkLimits(control, targetCount);
      }
      control.focus();
      await sleep(100);
      ensureRunning();
      checkChosen(true);
      if (control !== quantityControl() || readCount(control) !== initial) {
        throw Error('数量控件或数值已改变，已暂停');
      }
      checkLimits(control, targetCount);
      enterQuantity(control, String(targetCount));
      await sleep(480);
      ensureRunning();
      checkChosen(true);
      if (document.activeElement === control) {
        control.blur();
      }
      checkQuantityNotice(targetCount);
      await sleep(780);
      ensureRunning();
      checkChosen(true);
      observed = readCount(quantityControl());
      trace.afterInput = observed;
      checkQuantityNotice(targetCount);
      if (observed === initial) {
        throw Error(
          '直接填写 ' +
            targetCount +
            ' 份未生效，页面仍为 ' +
            observed +
            ' 份。已暂停，请核对库存和限购数量'
        );
      }
    }
    for (const delay of [350, 1000]) {
      await sleep(delay);
      ensureRunning();
      checkChosen(true);
      const current = quantityControl();
      observed = readCount(current);
      trace.checks.push(observed);
      checkQuantityNotice(targetCount);
      checkLimits(current, targetCount);
      if (observed !== String(targetCount)) {
        throw Error('计划 ' + targetCount + ' 份，页面实际为 ' + observed + ' 份，已暂停');
      }
    }
  }

  function hasSuccessNotice() {
    return /成功加入购物车|已加入购物车|加入购物车成功|已成功加入购物车|添加购物车成功|加购成功|成功添加至购物车/.test(
      document.body.innerText.replace(/\s+/g, '')
    );
  }

  function cartButton() {
    const elements = queryAll('button,a,[role="button"],span,div').filter(
      (element) =>
        element.childElementCount < 6 &&
        element.textContent.length < 60 &&
        element.textContent.includes('购物车') &&
        /^(加入购物车|加购物车)$/.test(elementText(element).replace(/\s/g, '')) &&
        isVisible(element)
    );
    const buttons = [
      ...new Set(elements.map((element) => element.closest('button,a,[role="button"]') || element)),
    ].filter(
      (element) =>
        !elements.some(
          (x) =>
            x !== element &&
            element.contains(x) &&
            !(x.closest('button,a,[role="button"]') === element)
        )
    );
    if (
      buttons.length !== 1 ||
      isUnavailable(buttons[0]) ||
      elementText(buttons[0]).replace(/\s/g, '') !== '加入购物车' ||
      (buttons[0].closest('form') && buttons[0].type === 'submit')
    ) {
      throw Error('没有唯一可用的“加入购物车”按钮');
    }
    return buttons[0];
  }

  function controlInfo() {
    const info = {};
    try {
      const control = quantityControl();
      info.quantity = {
        type: control.type || control.tagName || 'text',
        min: control.min || control.getAttribute('aria-valuemin') || null,
        max: control.max || control.getAttribute('aria-valuemax') || null,
        value: readCount(control),
        readOnly: !!control.readOnly,
        plus: !!stepButton(control, true),
        minus: !!stepButton(control, false),
      };
    } catch (error) {
      info.quantityError = error.message;
    }
    try {
      cartButton();
      info.cartButton = true;
    } catch (error) {
      info.cartButton = false;
      info.buttonError = error.message;
    }
    return info;
  }

  // 预演和提交分两次注入。提交前重新核对规格、数量和当前页面。
  const trace = { method: 'unchanged', checks: [], steps: 0 };
  let sent = false;
  let observed = null;

  async function waitForOptions() {
    for (let i = 0; i < 8; i++) {
      checkPage();
      if (i >= 1 && findOptionGroups().length) {
        break;
      }
      await sleep(600);
    }
    checkPage();
  }

  function readProduct() {
    const product = snapshot();
    const classes = [
      ...new Set(
        queryAll('[class]')
          .filter(
            (element) =>
              typeof element.className === 'string' &&
              /sku|valueitem|valuewrapper|quantity|numberpicker|addcart|addtocart|countwrapper/i.test(
                element.className
              ) &&
              isVisible(element)
          )
          .map((element) => element.className.slice(0, 140))
      ),
    ].slice(0, 55);
    return { ...product, classes, controls: controlInfo() };
  }

  async function prepareProduct() {
    for (let groupIndex = 0; groupIndex < request.pick.length; groupIndex++) {
      checkChosen();
      const options = findOptionGroups()[groupIndex].filter(
        (element) => skuText(element) === request.pick[groupIndex]
      );
      if (options.length !== 1 || isUnavailable(options[0])) {
        throw Error('规格不唯一或缺货 · ' + request.pick[groupIndex]);
      }
      if (!isSelected(options[0])) {
        if (
          options[0].closest('a,button[type="submit"],form button:not([type])') ||
          /购买|加购|购物车|下单|支付/.test(skuText(options[0]))
        ) {
          throw Error('非标准选项，需手选');
        }
        options[0].click();
        await sleep(550);
      }
    }
    checkChosen(true);
    await fillCount(request.qty);
    if (!request.previewOnly) {
      cartButton();
    }
    checkChosen(true);
    return { ready: true, observed, trace, controls: controlInfo() };
  }

  async function addToCart() {
    checkChosen(true);
    ensureRunning();
    if (readCount(quantityControl()) !== String(request.qty) || hasSuccessNotice()) {
      throw Error('数量变化或旧提示未消失');
    }
    const button = cartButton();
    sent = true;
    button.click();
    for (let i = 0; i < 14; i++) {
      await sleep(250);
      checkPage();
      if (hasSuccessNotice()) {
        return { added: true };
      }
    }
    throw Error('未捕获成功提示，请核对购物车');
  }

  try {
    checkPage();
    if (task === 'list') {
      return await readSearchResults();
    }
    if (task === 'read' || task === 'prepare') {
      await waitForOptions();
      if (task === 'read') {
        return readProduct();
      }
      return await prepareProduct();
    }
    if (task === 'add') {
      return await addToCart();
    }
    throw Error('未知操作');
  } catch (error) {
    const diagnostic = { error: error.message, sent, observed, trace };
    if (
      task === 'prepare' &&
      location.hostname === 'item.taobao.com' &&
      new URL(location.href).searchParams.get('id') === request.id &&
      !/验证|登录/.test(error.message)
    ) {
      diagnostic.controls = controlInfo();
    }
    return diagnostic;
  }
}
