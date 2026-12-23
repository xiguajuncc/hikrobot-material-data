# 中文选型 V2.4 构建

在源码根目录使用 Node.js 24，无需安装 npm 包。运行 `node --test 'tests/*.test.cjs'` 可验证构建和现有逻辑。测试使用临时 P-256 密钥，产物写到系统临时目录。

## 本地运行

保留 `node build.js [中文输出路径] [英文输出路径]`，相对路径以项目目录为准，请先创建输出目录。默认文件为 `Hikrobot_选型工具_V2.4.html` 和 `Hikrobot_Selection_Tool_V2.2.html`。英文继续使用 Overseas CSV。

- 完全不设置下表环境变量时，从本地硬件配单表 V2.3 CSV 生成 R0 开发版，更新地址和公钥为空。
- 正式构建设置前三项，运行原命令。部分配置、空必填值、验签或数据校验失败会退出，旧输出文件可能仍在，请仅使用本次成功生成的产物。

| 环境变量 | 用途 |
| --- | --- |
| MATERIAL_PACKAGE | 本地签名 JSON 或 latest.json.gz 的文件路径。按 gzip 文件头识别。 |
| MATERIAL_PUBLIC_KEY | 通过可信渠道独立核对的 P-256 公钥，SPKI DER 标准 Base64 单行。 |
| MATERIAL_ENDPOINT | 分发给客户端的 HTTPS 地址，禁止用户名、密码、查询参数和片段。通用地址应直接返回签名 JSON，允许客户端跨域读取。 |
| MATERIAL_READ_HEADER | 默认关闭。仅精确的 `https://主机/selector-updates/v1` 可配置授权分发的 64 位小写十六进制只读值，客户端通过 X-Selector-Read 发送。该专用路径缺值时客户端不联网。 |

**分发限制** 中文 HTML 及其导出副本含完整物料和更新配置，持有人可以提取只读值。仅在全部下载者均获授权时启用，禁止放入 GitHub 令牌、管理密钥或签名私钥。不要记录、提交或公开上传产物和只读值。泄漏时撤销旧值并重新构建。

外层 JSON 的 payload 是字符串，signature 为 Base64 编码的 64 字节 r‖s。按原始 payload 的 UTF-8 字节进行 ECDSA/SHA-256 验签，随后校验 github 渠道、schema 1、正安全整数 release、字符串二维 rows 和对应的 cam 索引。相机索引按分类、型号、版本取首条，遵循服务端 catalog.build。缺少签名字段 updatedAt 时填入构建 UTC 时间。版本号由物料库单调递增，构建器无法独立判断旧签名包是否遭到重放。

## 私有 GitHub Actions

1. 在私有选型仓库保护 main 并要求审查工作流和构建脚本。创建环境 `material-build`，部署分支仅允许 main，确保仅授权人员拥有仓库读取及产物下载权。不要把跨库凭据放到普通仓库变量或 PR 可访问的密钥中。
2. 在该环境设置变量 MATERIAL_REPOSITORY（owner/repo）、MATERIAL_PUBLIC_KEY、MATERIAL_ENDPOINT。环境密钥 MATERIAL_REPO_TOKEN 使用仅选中私有物料库、Contents 只读的细粒度令牌。专用接口按需另设环境密钥 MATERIAL_READ_HEADER。工作流只在下载步骤提供跨库令牌，从物料库 main 读取 latest.json.gz 到 runner 临时目录。
3. PR 仅检查和运行测试。私有库 main 推送、在 main 手动运行、默认分支 main 收到 `repository_dispatch` 事件 `material-updated` 或每 6 小时 UTC 第 17 分钟触发正式流程。外部发送方自行管理触发权限，工作流忽略事件载荷，不接受事件指定的下载地址、公钥或代码引用。
4. 定时任务下载验签后，若已存在同一 R 号和源码 SHA 的未过期 main 产物则跳过正式构建。端点或只读值轮换后手动重建。HTML 仅存为私有 Actions artifact，保留 30 天。无 Pages、Release、推送或服务器写入步骤。
