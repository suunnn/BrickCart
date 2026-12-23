// 仅用于仓库内已知格式的离线样例。真实扩展由 Chrome 的 DOMParser 解析 XML。
exports.DOMParser = class {
  parseFromString(xml) {
    const children = Array.from(xml.matchAll(/<ITEM>([\s\S]*?)<\/ITEM>/g), ([, item]) => {
      const fields = new Map();
      for (const [, key, textContent] of item.matchAll(/<(\w+)>([^<]*)<\/\1>/g)) {
        fields.set(key, { textContent });
      }
      return { nodeName: 'ITEM', querySelector: (key) => fields.get(key) ?? null };
    });
    return {
      querySelector: () => null,
      documentElement: { nodeName: 'INVENTORY', children },
    };
  }
};
