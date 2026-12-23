# 发布 BrickCart

## 1. 准备版本

- 让 `package.json` 和 `src/manifest.json` 使用相同的三段数字版本号，例如 `1.0.1`。同步更新 [CHANGELOG](../CHANGELOG.md)，发布前将「待发布」改成发布日期。
- 不要改动清单存储格式版本，除非同时提供迁移与兼容性测试。
- 变更扩展权限时，更新 README 的权限说明。检查本次变更只包含计划公开的源码、文档、测试及示例文件。不要提交个人 XML、导出记录、诊断文件、浏览器数据、开发目录、临时票据或密钥。

## 2. 本地验证

从仓库根目录运行，示例使用 macOS 或 Linux 的 shell。推荐使用 Node.js 24 和随附的 npm。打包脚本只使用 Node.js 内置模块，无需下载其他构建依赖。

```sh
npm run release -- --tag v1.0.1
```

命令只做本地验证与打包，不会写入开发目录、读取 `.local-target`、创建 Git 标签或在 GitHub 上发布。生成以下两个文件。

- `dist/BrickCart-v1.0.1.zip`，根目录包含 `manifest.json`。
- `dist/BrickCart-v1.0.1.zip.sha256`，包含 ZIP 的 SHA-256 和文件名。

在 macOS 中使用下列命令验证完整性。Linux 也可以使用 `sha256sum -c`。

```sh
(cd dist && shasum -a 256 -c BrickCart-v1.0.1.zip.sha256)
```

构建会在临时目录解压 ZIP，离线检查入口、资源、空清单和店铺管理弹窗。它还会用发行包内的脚本读取 [示例清单](example.xml)，核对筛选和勾选后的 CSV 内容。这些检查使用模拟的浏览器接口，仍需在 Chrome 中验收实际交互。

### 在独立 Chrome 配置中验收

将本次 ZIP 解压到一个新目录。在独立的 Chrome 测试配置中打开 `chrome://extensions/`，开启开发者模式，点击「加载已解压的扩展程序」，选择解压后直接包含 `manifest.json` 的目录。保留日常使用的扩展和清单。

| 实际操作 | 预期结果 |
|---|---|
| 点击扩展图标，打开「功能手册」 | 首次打开清单为空，底部版本与发布版本一致，无「本地开发」面板。手册能打开，目录可跳到「状态与流转」。 |
| 点击「导入 XML」，选择 `docs/example.xml` | 共 3 条、22 件，其中 2780 的黑色与蓝色分行显示。 |
| 搜索 `2780`，点击「导出 CSV」，只勾选黑色后再次导出 | 两份 CSV 除表头外分别有 2 条和 1 条。第二份只有黑色 2780，需求 12 件。 |
| 点击「店铺管理」 | 没有记录时显示空列表，「清空已保存店铺」禁用。如果有专用测试店铺，可应用后改名、关闭并重开，核对名称保留。 |

更新 README 界面截图时使用正式版空清单或示例清单，只截取扩展内容区域。核对没有个人店铺、账号、真实购物记录、地址栏、文件路径或调试信息。需要验证淘宝读取或预演时，按[联网检查](development.md#联网检查)操作，遇到登录或验证先暂停，避免真实加购。

## 3. 创建 GitHub Release

先检查默认分支的构建结果。决定发布时，只选以下一种方式。已发布的标签请勿重复使用。

- 手动发布。在 GitHub Actions 中选择 BrickCart，点击 Run workflow，分支选 main，输入与项目版本一致的新标签（例如 v1.0.1）。工作流会在构建通过后为本次提交创建标签。
- 推送标签。在已验证的提交上执行以下命令。

```sh
git tag -a v1.0.1 -m "BrickCart 1.0.1"
git push origin v1.0.1
```

[工作流](../.github/workflows/brickcart.yml) 对分支推送和 Pull Request 执行只读构建。新建以 v 开头的标签时，构建还会检查标签是否完全等于 `v` 加当前版本号。检查通过后，独立的发布任务下载同一次构建的产物，复核校验值，使用 GitHub 自动提供的令牌创建 Release。发布任务需要仓库内容写权限。无需配置个人访问令牌。

发布后在 Releases 中确认 ZIP 和校验文件均可下载。下载附件后可用上方命令校验。GitHub 自动生成的源码包包含开发文件，用户应下载以 BrickCart-v 开头的插件包。

## 4. Chrome 网上应用店

同一份 ZIP 可用于商店上传。请先查看[商店提交资料](chrome-web-store.md)。GitHub Release 成功不会自动提交商店审核。隐私政策位于 [privacy.md](privacy.md)，可直接链接到公开仓库中的文档。若使用 GitHub Pages，可将 main 的 /docs 设为来源，确认页面可匿名访问后再填写该网址。

## 5. 故障处理

- 测试或打包失败时不会启动发布任务。检查 Actions 中首个错误，尤其是标签、两个版本号和新增资源文件。
- 如果标签提交正确但遇到临时服务错误，在原工作流中重新运行失败的任务。构建产物保留 7 天，过期后需重新运行整个工作流。
- 已发布版本不要移动标签或替换附件。修复后提升版本号并创建新标签。
- 可在仓库的规则中限制谁能创建或修改 `v*` 标签。发布前检查工作流变更和依赖版本。

参考 [GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)、[GitHub CLI 发布命令](https://cli.github.com/manual/gh_release_create) 和 [Chrome 扩展加载说明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)。
