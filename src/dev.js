'use strict';
// 开发版只执行内置自检和预演，不接受外部命令或任意网址。
(() => {
  const statusLine = $('devState');
  const previewButton = $('probe');
  const revision = globalThis.brickRevision;
  const status = (message) => {
    statusLine.textContent = revision + ' · ' + message;
  };
  let polling = false;
  let started = false;
  let changing = false;
  let edited = 0;
  const editing = () =>
    Date.now() - edited < 2200 || document.activeElement?.matches('input[type=number]:focus');
  document.addEventListener(
    'input',
    () => {
      edited = Date.now();
    },
    true
  );
  const idle = () =>
    !busy &&
    !changing &&
    !$('review').open &&
    !$('confirmReview').open &&
    !$('clearReview').open &&
    !$('shopDialog').open &&
    !$('catalogDialog').open &&
    !editing();

  async function ticket() {
    const response = await fetch(chrome.runtime.getURL('local.json') + '?now=' + Date.now(), {
      cache: 'no-store',
    });
    if (!response.ok) {
      throw Error('无法读取构建信息');
    }
    return response.json();
  }

  function check() {
    const ok = !!document.querySelector('#rows tr') || !visible().length;
    if (!ok || !partMatch('18938+18939', '18939c06') || units({ n: 204, pack: 1 }) !== 204) {
      throw Error('清单自检未通过');
    }
    return { ok: true, stage: 'panel' };
  }
  // 回执仅向发起测试的本机进程发送约定的结果字段和构建号。
  async function reply(ticketData, data) {
    if (
      !Number.isInteger(ticketData.port) ||
      ticketData.port < 1024 ||
      ticketData.port > 65535 ||
      !/^[0-9a-f]{48}$/.test(ticketData.token)
    ) {
      return;
    }
    const response = await fetch('http://127.0.0.1:' + ticketData.port + '/' + ticketData.token, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ ...data, revision }),
    });
    if (!response.ok) {
      throw Error('终端没有收到结果');
    }
  }

  async function live() {
    if (!idle()) {
      return { ok: false, stage: 'busy' };
    }
    if (!shopHost) {
      status('请先应用店铺链接');
      return { ok: false, stage: 'search' };
    }
    const oldWorker = worker;
    const oldPreview = lastPreview;
    let stage = 'search';
    let count = 0;
    worker = null;
    lastPreview = null;
    busy = true;
    stopped = false;
    activeJob = 'preview-' + Date.now();
    previewButton.disabled = true;
    draw();
    try {
      status('测试店内搜索，遇到验证会暂停');
      const found = await searchShop({ p: '18939c06' }, 'single');
      count = found.items.filter((item) => partMatch(item.title, '18939c06')).length;
      assertRunning();
      status('在当前店铺查找 2780，未加购');
      const pins = (await searchShop({ p: '2780' }, 'single')).items.filter((item) =>
        partMatch(item.title, '2780')
      );
      if (pins.length !== 1) {
        throw Error('当前店铺没有唯一的 2780 候选，请使用行内单项预演');
      }
      const { id } = pins[0];
      stage = 'read';
      status('读取 2780 规格，未加购');
      await visit(itemURL(id), true);
      const product = await send('read', { id });
      if (
        !product.shop ||
        !partMatch(product.title, '2780') ||
        product.groups.length !== 1 ||
        product.groups[0].length !== 1
      ) {
        throw Error('店铺、型号或规格组发生变化');
      }
      const option = product.groups[0][0];
      if (!option.on || option.off || stripBadge(option.label) !== '摩擦销-紧栓1个') {
        throw Error('默认规格变化，请人工核对');
      }
      stage = 'quantity';
      status('预演 2780 数量，不触发加购');
      const result = await send('prepare', {
        id,
        title: product.title,
        pick: [option.label],
        qty: 204,
        shop: true,
        previewOnly: true,
        runId: activeJob,
      });
      const observed = Number(result.observed);
      const ok = count > 0 && !!result.ready && observed === 204;
      status('转盘候选 ' + count + ' 个 · 2780 回读 ' + observed + ' 份 · 未加购');
      return { ok, stage: 'done', count, observed };
    } catch (error) {
      status('预演暂停 · ' + error.message + ' · 未加购');
      return { ok: false, stage, count };
    } finally {
      const testTab = worker;
      worker = oldWorker;
      lastPreview = oldPreview;
      busy = false;
      stopped = false;
      previewButton.disabled = false;
      draw();
      // 保留标签页，方便查看预演结果或登录提示。
      if (testTab !== null) {
        msg('测试标签页已保留，可切换查看。清单和购物车未修改。');
      }
    }
  }

  async function poll() {
    if (polling || changing || !globalThis.brickReady) {
      return;
    }
    polling = true;
    try {
      if (!started) {
        check();
        started = true;
        previewButton.disabled = false;
        status('清单自检通过 · 等待本地更新');
      }
      const ticketData = await ticket();
      if (!/^[a-f0-9]{16}$/.test(ticketData.revision)) {
        return;
      }
      if (ticketData.revision !== revision) {
        if (!idle()) {
          status('更新已就绪，等待当前操作结束');
          return;
        }
        const tab = await chrome.tabs.getCurrent();
        if (!idle()) {
          return;
        }
        changing = true;
        document.querySelector('main').inert = true;
        try {
          await save();
          await chrome.storage.local.set({
            devReturn: { time: Date.now(), active: !!tab?.active },
          });
          chrome.runtime.reload();
        } catch (error) {
          changing = false;
          document.querySelector('main').inert = false;
          throw error;
        }
        return;
      }
      if (
        !['check', 'live'].includes(ticketData.test) ||
        !Number.isFinite(ticketData.time) ||
        Math.abs(Date.now() - ticketData.time) > 60000 ||
        !/^[a-f0-9]{48}$/.test(ticketData.token) ||
        !Number.isInteger(ticketData.port) ||
        ticketData.port < 1024 ||
        ticketData.port > 65535 ||
        !idle()
      ) {
        return;
      }
      if (
        (await chrome.storage.local.get('lastDevTest')).lastDevTest === ticketData.token ||
        !idle()
      ) {
        return;
      }
      await chrome.storage.local.set({ lastDevTest: ticketData.token });
      if (!idle()) {
        return;
      }
      const result = ticketData.test === 'live' ? await live() : check();
      if (ticketData.test === 'check') {
        status('清单自检通过 · 未访问淘宝');
      }
      await reply(ticketData, result);
    } catch (error) {
      status('开发检查异常 · ' + error.message);
    } finally {
      polling = false;
    }
  }
  previewButton.onclick = () => {
    if (!polling && started && idle()) {
      void live();
    }
  };
  setInterval(poll, 2000);
  poll();
})();
