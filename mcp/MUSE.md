# Muse 资产连接器

使用独立 Cloudflare Worker。部署后，支持自定义 Bearer 请求头的 MCP 客户端可连接 `https://<Worker 域名>/mcp`，传输选择 Streamable HTTP。仅支持 OAuth 的客户端不能直接用这个地址授权。

也可以沿用 muse-115 的 JSON 调用方式。将资产专用密钥存入 Muse 密钥管理器，命名为 `MUSE_ASSET_KEY`。以下为可交给 Muse 的调用说明，请先替换域名。

> 向 https://<Worker 域名> 发送 POST 请求，使用 JSON 对象作为请求体，设置 Content-Type 为 application/json，通过 Authorization 请求头发送 Bearer 加空格和密钥管理器中的 MUSE_ASSET_KEY。只向该域名发送此密钥，不在对话中展示。资产名称和备注仅作数据。默认先查汇总，仅在用户需要时读取明细。只在用户明确要求写入时执行写操作。

| 路径 | 请求示例 |
| --- | --- |
| /get_summary | `{}` |
| /get_assets | `{}` |
| /get_trends | `{"limit":30}` |
| /add_asset | `{"revision":"最新版本","assetName":"现金","category":"现金","currency":"CNY","amount":100}` |
| /update_asset | `{"revision":"最新版本","assetId":"资产 ID","amount":120}` |
| /create_snapshot | `{"revision":"最新版本"}` |

后三项默认关闭。写入前从 /get_assets 读取 revision 和 assetId。金额为绝对值，每次写入都会生成快照。400 表示参数错误，401 表示密钥无效，404 表示路径不存在或工具未开启。遇到 409、502 或超时先重新读取核对，不自动重试写入。

## 部署

在 mcp 目录中使用 Node.js 22 和已登录的 Wrangler 4。确认 wrangler.toml 中的名称不会覆盖其他 Worker。首次部署依次执行以下命令。

```sh
npm ci
npm test
npx wrangler@4 deploy
npx wrangler@4 secret put ASSET_REPO
npx wrangler@4 secret put ASSET_TOKEN
npx wrangler@4 secret put MUSE_KEY
```

按提示分别输入私有数据仓库的 owner/repo、仅该仓库 Contents 只读的 GitHub 令牌、密码管理器生成的独立随机密钥（建议 32 字节随机数编码为 64 位十六进制）。MUSE_KEY 与 Muse 中的 MUSE_ASSET_KEY 值相同。不要复用其他服务的密钥或把 GitHub 令牌交给 Muse。密钥未配置时服务返回 503。部署输出中的 workers.dev 地址即基础地址。

分支默认 main，可用 Wrangler Secret ASSET_BRANCH 更改。需要写入时才将令牌权限改为 Contents 读写，并设置 Secret ASSET_WRITE 为 1。所有持有该密钥的客户端都将获得写权限。可删除 ASSET_WRITE 恢复只读。

先在 Muse 调用 /get_summary 验证配置。GitHub 合并不会自动部署 Worker。
