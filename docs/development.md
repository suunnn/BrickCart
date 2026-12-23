# BrickCart 本地开发与验证

用任意编辑器打开包含 `package.json` 和 `dev.cjs` 的项目根目录。准备 Node.js、npm 和桌面版 Chrome 即可。建议使用 Node.js 24，最低版本见 [package.json](../package.json)。测试和构建都使用 Node.js 内置模块，无需运行 `npm install`。

只想安装插件的用户请看 [安装和升级](../README.md#安装和升级)。发布维护者请看 [发布步骤](releasing.md)。

## 第一次运行

1. 在项目根目录打开终端。如果存在 `.local-target`，先查看其中的路径，确认它是你准备更新的开发版目录。新项目默认输出到 `BrickCart/`。
2. 运行 `npm run update`。它会先跑离线测试，通过后再构建并输出构建号和绝对路径。只想跑测试时用 `npm test`。
3. 打开一个专用的 Chrome 测试配置，进入 `chrome://extensions/`，开启「开发者模式」。点击「加载已解压的扩展程序」，选择上一步输出的目录。`src/` 缺少构建时生成的文件。
4. 点击浏览器工具栏中的「积木选件 · BrickCart」。全新安装应显示空清单，底部「本地开发」里的构建号应与终端一致。可以先用下文的示例离线验证导入、筛选和导出。

开发时只改 `src/` 下的插件源码和相应测试。构建会覆盖输出目录中的同名文件。文档改动无需构建。

## 日常修改与调试

运行 `npm run watch` 后保存源码，终端会在变更稳定后重新测试并构建。按 Ctrl+C 停止监听。单次更新也可以运行 `node dev.cjs update`，它和 `npm run update` 等价。

打开的开发版清单会在空闲时检查更新。先结束当前操作、关闭对话框，再查看底部构建号。如果仍是旧版本，在 `chrome://extensions/` 找到对应扩展，点击「重新加载」，然后重新打开清单。重载可能重置筛选条件和工作页引用。

### 从哪里读代码

[清单页](../src/index.html) 按顺序加载普通 JavaScript 脚本，共享清单页的作用域。可以从以下入口开始阅读。

| 要修改的功能 | 入口与职责 |
|---|---|
| 导入、零件编号、颜色、包装和份数 | [core.js](../src/core.js) 中的 `fromXML`、`partMatch`、`colorCheck` 和 `units` |
| 淘宝搜索结果、商品规格和数量控件 | [page.js](../src/page.js) 中的 `pageTask` 按指令读取或操作工作页 |
| 本地商品库 | [catalog.js](../src/catalog.js) 中的 `catalogMatches`、`useCatalog` 和 `rememberProduct` 按店铺复用商品信息 |
| 勾选、批量确认、分组和暂停恢复 | [batch.js](../src/batch.js) 中的 `eligible`、`startBatch`、`run` 和 `resumeBatch` |
| 清单界面、店铺切换、导出和工作页通信 | [app.js](../src/app.js) 中的 `init`、`drawRow`、`applyShop`、`exportData` 和 `send` |
| 工具栏图标和打开清单 | [open.js](../src/open.js) 在扩展后台的 Service Worker 中运行 |
| 样式和功能手册 | [style.css](../src/style.css)、[manual.html](../src/manual.html) 和 [manual.css](../src/manual.css) |
| 开发版自检与重载 | [dev.js](../src/dev.js) 读取本地构建信息，配合 [dev.cjs](../dev.cjs) 工作 |

例如，排查行内「查找」时，先在清单页打开 Chrome 开发者工具，在「源代码」面板给 `drawProductCell` 绑定的点击回调和 `run` 设置断点。点击按钮后，沿 `matchRow` → `match` → `searchShop` 追踪。若命中商品库，代码可能直接返回本地结果。

- **按钮灰色或没有反应**时，先看清单页控制台、`drawToolbar` 和 `eligible`。核对店铺、任务状态、筛选范围和勾选项。
- **工作页有商品但清单没有结果**时，在 `send` 查看发送的指令和返回值，并在原淘宝工作页检查实际商品、规格和卖家。`pageTask` 由 Chrome 单独注入，所需辅助函数必须定义在它内部，参数通过 `request` 传递。
- **点击扩展图标没有打开清单**时，在 `chrome://extensions/` 的扩展卡片中检查错误，打开 Service Worker 的开发者工具查看 `open.js`。

### 代码约定

- JavaScript 使用两个空格缩进、单引号和分号。每条语句单独成行，条件和循环加花括号。约 100 列时优先按逻辑换行，保留需要完整阅读的选择器和正则表达式。
- 局部变量使用能表达业务含义的名称，如 `row`、`partId` 和 `colorId`。清单的存储字段保留 `p`、`c`、`n`，分别表示零件编号、色号和需求件数。完整说明见 `core.js` 的 `ChecklistRow`。
- 按功能拆分函数。注释重点解释兼容处理、状态变化和操作顺序。例如，加购前要先保存「待核账」，避免提交后因页面超时而重复加购。
- 修改行为时在 [tests/](../tests/) 补充相应回归用例。可先运行 `node tests/batch.cjs` 等单组测试，再跑 `npm test`。部分用例在 Node.js 的 `vm` 上下文中执行，浏览器接口由测试提供。涉及界面交互时，还要在 Chrome 中实际点击验证。

## 在 Chrome 中验收

建议用独立的测试配置。它有自己的清单、商品库和淘宝登录状态。导入 XML 会替换当前清单和各店铺的清单进度，读取与查找也会保存结果。请勿用日常清单做覆盖测试。

### 离线检查

1. 点击「导入 XML」，选择 [docs/example.xml](example.xml)。应看到 **3 条、22 件**，其中黑色 2780 需要 12 件，蓝色 2780 需要 4 件。
2. 搜索 `2780`，应显示两条不同颜色的记录。点击「导出 CSV」，核对表头下有两条数据。
3. 只勾选黑色这一行，再次导出，应只有一条数据。点击「取消勾选」并清空搜索词，恢复全部三条。

### 联网检查

在测试窗口应用要验证的淘宝店铺链接。以下操作只到预演为止。遇到登录、验证码或滑块时暂停，由本人完成验证。

1. 找到黑色 2780，点击行内「查找」。核对工作页的店铺、编号和清单候选。需要单独验证「读取」时，点击该行「读取」，核对规格、每份件数和购买份数。
2. 在规格唯一符合要求且每份 1 件时，点击「单项预演」。示例清单应在**原工作页**稳定显示 12 份，清单应显示「预演回读 12 份」。可用「查看工作页」返回原标签页。「另开商品」可能显示默认数量。
3. 如需验证组合件，另用包含 `18939c06` 的测试清单。检查候选能否对应完整组合件，按组成编号匹配时须同时包含 `18938` 和 `18939`。若齿数有差异，保留提示，交由使用者核实。

记录构建号、所点按钮、预期值和实际回显。比如「查找」失败后「贴链接」成功，应分别记录两个结果。不要为通过测试而修改行状态、点击加购或下单。

## 命令速查

| 命令 | 用途 |
|---|---|
| `npm test` | 运行离线回归，不写入插件输出目录 |
| `npm run update` | 测试并构建本地开发版 |
| `npm run watch` | 持续监听 `src/`，变更后测试并构建 |
| `npm run check` | 构建并向已打开的开发版清单请求自检回执 |
| `npm run live` | 在淘宝工作页直接运行预设搜索、读取和数量预演，会访问淘宝 |
| `npm run build` | 测试并验证正式版，输出 ZIP 和校验文件到 `dist/` |

`check` 和 `live` 通过扩展目录中的临时票据及本机 `127.0.0.1` 随机端口传递回执。每次只运行一个命令。同一目录被多个 Chrome 配置加载时，只保留一处开发版清单打开。

`live` 和底部「淘宝预演」直接调用业务逻辑，使用预设的 **204 份**，不会提交加购。工作页数量可能停留在 204。超时后先查看工作页。上述命令均无法验证行内按钮的点击事件。

## 已有开发版的迁移与回退

已配置 `.local-target` 或使用默认目录时可跳过本节。若想沿用旧安装的路径和浏览器进度，先确认原扩展名称与当前 `manifest.json` 一致，导出 CSV 留作核对，关闭清单后运行下列命令。路径应指向直接包含 `manifest.json` 的原插件目录。

```sh
node dev.cjs link "/原插件位置/BrickCart"
```

`link` 会备份待覆盖的程序文件到 `backup/`，更新原目录并记录 `.local-target`。首次关联后，在扩展管理页重新加载原扩展。需要回退时先停止监听并关闭清单，从备份恢复对应程序文件，再重新加载。保留原扩展，CSV 和程序文件备份均不能还原 Chrome 存储的进度。

## 图标

[图标生成器](../scripts/icons.cjs) 按 128 个单位的画布绘制积木、车筐和车轮。16 像素版本简化了明暗，128 像素版本四周各留 16 像素透明边距。调整图形或配色后重新执行 `node dev.cjs update`，开发目录和正式 ZIP 都从同一份定义生成 PNG。监听模式只跟踪 src，修改生成器后需重新启动监听。

## 正式版与数据兼容

开发构建保留 `dev-only` 注释标记内的代码。正式构建按 [发行文件清单](../scripts/release.cjs) 从源码取文件，移除开发片段并运行 [解压后的启动测试](../tests/release-smoke.js)。新增运行文件时同步更新发行文件清单和测试。GitHub Actions 还会用 `unzip -t` 检查 ZIP。

扩展版本来自 `src/manifest.json`。`project.version` 表示本地数据格式。兼容的版本发布无需修改它。变更存储结构时，应设计迁移并补充旧清单测试。

## 附录　可选的 AI 辅助开发

如果你使用 Codex、Claude Code 等 AI 编程工具，可以让它们协助阅读代码、编写测试或按上面的验收步骤操作专用测试浏览器。日常开发、调试和发布都可以独立完成。

### 可选的浏览器连接

需要工具实际操作扩展时，可为所用客户端配置 Chrome DevTools MCP。优先复用已有连接，确认它能列出扩展、打开 `chrome-extension://` 页面、获取快照并点击控件。只看到淘宝网页时，无法据此判断插件按钮是否正常。

下面是 Codex CLI 的配置示例。首次通过 `npx` 获取工具需要联网。先执行 `codex mcp list`，确定尚未配置，再核对构建目录。

```sh
target="$PWD/BrickCart"
if [ -f .local-target ]; then target="$(cat .local-target)"; fi
printf '请核对插件目录 %s\n' "$target"
```

确认路径正确后，在同一终端中运行以下命令。其他客户端可按各自的 MCP 配置方式使用相同的服务和启动参数。

```sh
codex mcp add brickcart-chrome -- npx -y chrome-devtools-mcp@latest \
  --categoryExtensions \
  --filesystemRoot="$target" \
  --userDataDir="$HOME/.cache/brickcart-chrome-test" \
  --no-usage-statistics
codex mcp list
```

重新打开会话，核对浏览器配置、扩展 ID、构建路径和清单底部构建号。仅在专用配置首次缺少扩展时加载构建目录。不要向工具提供账号凭据、Cookie、验证码或带跟踪参数的完整链接。

### 可复用的验收说明

> 在专用测试配置中，按开发文档的步骤实际点击行内「查找」「读取」「单项预演」。核对原工作页与清单回显，按步骤记录通过、失败或受阻。已有清单时不要覆盖。遇到登录或验证时暂停，不要加购、购买或付款。

可参考 [Chrome 扩展调试与管理](https://developer.chrome.com/docs/devtools/agents/extensions)、[Chrome DevTools MCP 配置](https://developer.chrome.com/docs/devtools/agents/get-started/configuration/) 和 [Codex 的 MCP 配置](https://learn.chatgpt.com/docs/extend/mcp)。
