# Hikrobot 选型工具

正式中文数据源为 `硬件配单表数据源_V2.3.csv`，英文构建读取 `Overseas Data_V2.0_Sheet1.csv`。中英文 HTML 由构建生成，打开下载后的 HTML 即可使用。

## 协作更新

1. 从 `main` 新建分支，编辑相应的 CSV，以 UTF-8 保存。字段和标签说明见 [选型数据源约定](docs/data-schema.md)。
2. 发起 Pull Request，请一位同事查看 CSV 差异和 Actions 结果，再合并至 `main`。数据校验错误会阻止构建。重复键、孤儿标签等警告会显示在日志中。
3. 合并后，在 **Actions → 校验数据并构建选型工具** 打开最新成功的 `main` 运行，从 **Artifacts** 下载 `selector-html`。`camera-audit` 包含全系列的核对明细、问题清单和汇总。产物保留 30 天，具备写入权限的组员可用 **Run workflow** 重新生成。

官网核对使用 `outputs/` 中随仓库维护的 CH、CS 和全系列补充参数快照。更新官网证据时，将核实后的单品页参数快照随 PR 提交。流水线按这些快照出具报告，CSV 的修订通过 PR 提交。

## 中文单文件网页

- 用浏览器直接打开中文版即可使用内置 CSV、镜头工具和 39 条弯头线缆规格。首页、导航栏和相机型号下方都能打开装配参考。相机目录、背图与 3D 模型需联网，模型和渲染引擎在打开预览时按需下载。没有对应模型的型号会显示提示。
- 打开网页时自动检查公开配单，也可从右下角齿轮选择“检查更新”。选择“稍后更新”保留当前配单。“同意更新”会重置当前选型，切换到通过校验的公开配单。若公开配单缺少备注列，切换后相关备注留空。英文版继续使用海外 CSV。
- 配单只从 `raw.githubusercontent.com/xiguajuncc/hikrobot-camera-assets` 的 main 分支读取。为减轻边缘缓存延迟，同一个 selector/latest.json 同时使用 refs/heads/main 与 main 路径复核。用方案 A 的 ECDSA P-256 公钥逐份验签，选择最高有效版本，再按签名版本读取 `rN/catalog.json.gz`，校验解压后的 SHA-256、行列和相机参数。网页无需访问令牌。页面在前台时每分钟复查。若两种写法同时命中旧缓存，提示可能延迟至缓存刷新。相机资源固定在 v2.0.0 对应的提交，只有这些资源会回退到 CDN。
- 浏览器仅保存已确认的签名清单。重开时重新验签并尝试恢复，断网可用内置数据。若要离线保留已更新配单，可从齿轮面板“导出离线 HTML”。

## 本地验证

使用 Node.js 24，在仓库根目录运行：

```sh
node scripts/validate-data.js
node --test 'tests/*.test.cjs'
node scripts/audit-camera-series.js
node build.js
```
