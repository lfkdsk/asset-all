# Muse 连接器

在主站「设置 → Muse 连接器」进入[管理页](https://muse-asset-ae0658.lfk-dsk.workers.dev/manage)。这是单个仓库所有者使用的独立服务。主站不会把登录令牌传给它。

1. 首次连接时在 GitHub 确认创建私人 GitHub App。请核对权限仅包含只读 Contents 和默认的 Metadata。
2. 点击「选择 GitHub 仓库」，选择 Only select repositories 并只勾选资产仓库。安装完成后回到管理页。
3. 点击「验证安装并生成密钥」。将仅显示一次的密钥存入 Muse 密钥管理器，命名为 MUSE_ASSET_KEY。不要将密钥发到对话中。
4. 在 Muse 中选择 Streamable HTTP，地址为 `https://muse-asset-ae0658.lfk-dsk.workers.dev/mcp`，认证方式为 Bearer Token。仅支持 OAuth 的 MCP 客户端不能直接使用此地址。

管理页通过 GitHub App 再次核验账号，管理会话持续 10 分钟。重新生成会立即替换旧密钥。断开连接会停用所有 Muse 密钥。如需删除 GitHub App 对仓库的授权，请在 [GitHub 安装设置](https://github.com/settings/installations) 卸载。若只卸载应用，请同时在管理页断开连接。

## 允许 Muse 修改资产

默认只读。进入管理页，点击「打开 GitHub App 权限」，在 Repository permissions 中将 Contents 设为 Read and write 并保存。按 GitHub 提示在安装设置中批准变更，仅选择资产仓库。再回到管理页，点击「验证权限并允许 Muse 修改资产」。原密钥继续使用，重新连接 Muse 可刷新工具列表。

所有持有当前密钥的客户端都将拥有写权限。选择「关闭写入，恢复只读」可关闭连接器写入。重新生成密钥或断开再连接也会恢复只读。如果还要撤回 GitHub App 本身的写权限，请在 GitHub 将 Contents 改回 Read-only。

每次写入先调用 get_assets 获取最新 revision。修改已有资产时还需对应的 assetId。默认新增快照。批量提交可按下文覆盖今日最新一份。update_asset 至少传 amount（绝对金额）、notes（完整备注）、children 或 totalMode 之一。省略任一字段会保留原值，传空字符串可清空备注。create_snapshot 用最新汇率重新估值。遇到超时或冲突，应先重新查询并核对结果，再决定是否重试。回主站编辑前先刷新。

## 一次更新所有账户

确认更新今日快照时，在 batch_update_assets 顶层传 `replaceToday: true`。按 UTC 日期判断，今天已有快照就只覆盖最新一份，保留原文件名和 ID，其余快照不变。今天没有则新增。返回 replaced 表示是否覆盖。不要再调用 delete_snapshot 或 create_snapshot。需要另存一份时省略此参数或传 false。

用 get_assets 读取 revision 和资产 ID，再用 batch_update_assets 一次提交所有变更。updates 更新账户或子项，additions 新增账户，deletions 删除账户或子项。三个数组可按需省略，至少提供一项变更。数组内字段与对应的单项接口一致，revision 只在最外层传一次。

```json
{
  "revision": "最新版本",
  "replaceToday": true,
  "updates": [
    { "assetId": "银行账户 ID", "amount": 5000 },
    { "assetId": "持仓子项 ID", "amount": 320, "notes": "按月结单核对" }
  ],
  "additions": [
    { "assetName": "备用金", "category": "现金", "currency": "CNY", "amount": 800 }
  ],
  "deletions": [
    { "assetId": "待删除项 ID", "confirm": "已关闭账户" }
  ]
}
```

未列出的账户和子项会保留。系统统一重新估值，整批只提交一份完整快照及索引，不要再调用 create_snapshot。结果含新版本、快照文件名、总额和 updatedIds、addedIds、deletedIds。若任一项校验失败或发生版本冲突，整批不发布。不要在同一批重复操作同一 ID，也不要同时删除账户和操作其子项。

## 删除快照

仅在用户明确要求删除某一份快照时调用 `delete_snapshot`。先用 `get_assets` 取得 revision，再用 `get_trends` 查找完整的 filename。若同一天有多份且目标不明确，先列出总额、币种和文件名让用户选择。confirm 必须逐字重复 filename。

```json
{
  "revision": "get_assets 返回的版本",
  "filename": "2026-01-01_example.json",
  "confirm": "2026-01-01_example.json"
}
```

一次提交将原文件移至 `snapshots/trash/` 并更新索引，不重估、不生成新快照、不覆盖回收站中的同名文件。返回 revision、filename、剩余数量 remaining 和最新索引记录 latest。删除最新快照后，get_assets 将读取上一份；删除唯一快照后，latest 和 snapshot 都为 null。遇到冲突先重新读取并核对目标。删除账户或子项请用 delete_asset。

## 删除资产

只有用户明确要求时才调用 delete_asset 或填写 deletions。confirm 必须逐字匹配目标 assetName。删除账户会一并移除全部子项，删除子项不会删除账户。历史快照保留。自动汇总账户须保留至少一个子项，如要保留空账户，可在同一批 updates 中将父项设为 manual 并指定余额，再用 deletions 移除最后一项。删除全部账户会保存总额为零的空快照。

## 账户子项

get_assets 的 snapshot.items 中，每个账户可有一级 children。子项与普通资产一样，包含 assetId、assetName、category、currency、amount 和 notes。父项的 totalMode 为 manual 时沿用账户金额，auto 时按汇率折算后汇总子项。组合总额始终只计父项。已填写账户总额时默认 manual。

可以直接用子项的 assetId 修改金额和备注。想一次更新多笔持仓时，调用 update_asset，传入账户的 assetId 和 children 数组。数组中的已有子项按 ID 更新，未列出的保留。新增子项省略 ID，填写名称、分类、币种和金额。一次调用只生成一份快照。请先查最新持仓，避免重复新增。

```json
{
  "revision": "最新版本",
  "assetId": "账户 ID",
  "totalMode": "auto",
  "children": [
    { "assetId": "已有子项 ID", "amount": 1500, "notes": "已核对" },
    { "assetName": "现金", "category": "现金", "currency": "USD", "amount": 200 }
  ]
}
```

自动汇总账户仅修改子项金额。使用 add_asset 新建自动汇总账户时可省略父项金额。明细不完整时，请保留 manual 模式，以免漏算账户余额。

## JSON 接口

也可以用 POST 请求访问同一域名下的路径，设置 Content-Type 为 application/json 和 Authorization 为 Bearer 加空格及密钥。返回内容可能包含敏感余额和备注，仅作数据读取。

| 路径 | 请求示例 | 返回 |
| --- | --- | --- |
| /get_summary | `{}` | 最近保存的总额和币种分布 |
| /get_assets | `{}` | 最新快照明细及单位 |
| /get_trends | `{"limit":30}` | 最近 30 份快照，保留每条记录的本位币 |

写入开启后可额外使用以下接口。

| 路径 | 请求示例 |
| --- | --- |
| /add_asset | `{"revision":"最新版本","assetName":"现金","category":"现金","currency":"CNY","amount":100}` |
| /update_asset | `{"revision":"最新版本","assetId":"资产 ID","amount":120,"notes":"已核对月结单"}` |
| /delete_snapshot | `{"revision":"最新版本","filename":"2026-01-01_example.json","confirm":"2026-01-01_example.json"}` |
| /delete_asset | `{"revision":"最新版本","assetId":"目标 ID","confirm":"原名称"}` |
| /batch_update_assets | `{"revision":"最新版本","replaceToday":true,"updates":[{"assetId":"账户 ID","amount":120},{"assetId":"子项 ID","amount":50}]}` |
| /create_snapshot | `{"revision":"最新版本"}` |

403 表示写权限已失效，409 表示版本冲突。400 表示参数错误，401 表示密钥无效，404 表示路径不存在或工具未开放。遇到 502 请检查 GitHub 安装权限、分支和快照索引。

## 自行部署

使用 Node.js 22 和 Wrangler 4。在 mcp 目录将 wrangler.toml 中的 Worker 名称、OWNER_ID 和 REPO_ID 改为自己的值，后两项分别是 GitHub 用户与仓库的数字 ID。部署到新域名时同步修改前端管理入口、显示条件及应用主页链接。

```sh
npm ci
npm test
npx wrangler@4 deploy
npx wrangler@4 secret put ASSET_REPO
openssl rand -hex 32 | npx wrangler@4 secret put APP_VAULT_KEY
```

ASSET_REPO 使用 owner/repo 格式，分支默认 main，可通过 ASSET_BRANCH 指定。APP_VAULT_KEY 仅在首次部署时生成，请勿直接替换，否则已保存的应用凭据将无法解密。Durable Object 保存加密后的应用凭据、安装 ID 和密钥摘要。读取使用只读安装令牌。保存时单独申请仅限指定仓库的写入令牌。无需配置 PAT。GitHub 合并不会自动部署 Worker。
