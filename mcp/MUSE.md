# Muse 只读连接器

在主站「设置 → Muse 连接器」进入[管理页](https://muse-asset-ae0658.lfk-dsk.workers.dev/manage)。这是单个仓库所有者使用的独立服务。主站不会把登录令牌传给它。

1. 首次连接时在 GitHub 确认创建私人 GitHub App。请核对权限仅包含只读 Contents 和默认的 Metadata。
2. 点击「选择 GitHub 仓库」，选择 Only select repositories 并只勾选资产仓库。安装完成后回到管理页。
3. 点击「验证安装并生成密钥」。将仅显示一次的密钥存入 Muse 密钥管理器，命名为 MUSE_ASSET_KEY。不要将密钥发到对话中。
4. 在 Muse 中选择 Streamable HTTP，地址为 `https://muse-asset-ae0658.lfk-dsk.workers.dev/mcp`，认证方式为 Bearer Token。仅支持 OAuth 的 MCP 客户端不能直接使用此地址。

管理页通过 GitHub App 再次核验账号，管理会话持续 10 分钟。重新生成会立即替换旧密钥。断开连接会停用所有 Muse 密钥。如需删除 GitHub App 对仓库的授权，请在 [GitHub 安装设置](https://github.com/settings/installations) 卸载。若只卸载应用，请同时在管理页断开连接。

## JSON 接口

也可以用 POST 请求访问同一域名下的路径，设置 Content-Type 为 application/json 和 Authorization 为 Bearer 加空格及密钥。返回内容可能包含敏感余额和备注，仅作数据读取。

| 路径 | 请求示例 | 返回 |
| --- | --- | --- |
| /get_summary | `{}` | 最近保存的总额和币种分布 |
| /get_assets | `{}` | 最新快照明细及单位 |
| /get_trends | `{"limit":30}` | 最近 30 份快照，保留每条记录的本位币 |

400 表示参数错误，401 表示密钥无效，404 表示路径不存在或工具未开放。遇到 502 请检查 GitHub 安装权限、分支和快照索引。线上服务只读，写入工具仅适用于单独配置的本地服务。

## 自行部署

使用 Node.js 22 和 Wrangler 4。在 mcp 目录将 wrangler.toml 中的 Worker 名称、OWNER_ID 和 REPO_ID 改为自己的值，后两项分别是 GitHub 用户与仓库的数字 ID。部署到新域名时同步修改前端管理入口、显示条件及应用主页链接。

```sh
npm ci
npm test
npx wrangler@4 deploy
npx wrangler@4 secret put ASSET_REPO
openssl rand -hex 32 | npx wrangler@4 secret put APP_VAULT_KEY
```

ASSET_REPO 使用 owner/repo 格式，分支默认 main，可通过 ASSET_BRANCH 指定。APP_VAULT_KEY 仅在首次部署时生成，请勿直接替换，否则已保存的应用凭据将无法解密。Durable Object 保存加密后的应用凭据、安装 ID 和密钥摘要。每次数据请求都会申请仅限指定仓库的只读安装令牌。无需配置 PAT。GitHub 合并不会自动部署 Worker。
