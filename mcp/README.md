# Asset All MCP Server

远程接入请看 [Muse 连接器部署和调用说明](MUSE.md)，支持 JSON POST 和 Streamable HTTP MCP。

本地 stdio 服务，使用 Node.js 20+。直接连接应用设置中的 GitHub **资产数据仓库**，看不到浏览器或手机里未保存的修改。请仅连接可信客户端，工具结果包含余额和备注。

## 安装

在项目根目录运行 `npm ci --prefix mcp`。在 MCP 客户端中配置以下启动命令，将路径替换为本机绝对路径。支持 JSON 配置的客户端可参考以下示例。

```json
{
  "mcpServers": {
    "asset-all": {
      "command": "node",
      "args": ["/absolute/path/asset-all/mcp/index.js"],
      "env": {
        "ASSET_REPO": "owner/private-data-repo",
        "ASSET_BRANCH": "main"
      }
    }
  }
}
```

另通过客户端的密钥设置或继承环境变量传入 `ASSET_TOKEN`。建议使用仅授权该私有数据仓库的 GitHub fine-grained PAT，Contents 权限选 Read-only。请勿将令牌提交到仓库。分支默认 main，请与应用的数据分支保持一致。

## 工具

| 名称 | 行为 |
| --- | --- |
| get_assets | 读取最新快照、单位定义、分支版本 revision |
| get_summary | 按保存时的估值返回总额和各币种分布 |
| get_trends | 最近 limit 份快照，默认 90，按日期升序，跨本位币时保留每条记录的币种 |
| add_asset | 传入 assetName、category、currency、amount，可选 notes |
| update_asset | 按账户或子项 ID 更新金额和备注，支持[批量修改子项和切换汇总模式](MUSE.md#账户子项) |
| batch_update_assets | [批量新增、更新、删除](MUSE.md#一次更新所有账户)，一次提交一份完整快照，replaceToday=true 时覆盖 UTC 今日最新一份，若无则新增 |
| delete_snapshot | [按完整文件名将单份快照移至回收站](MUSE.md#删除快照)，不生成新快照 |
| delete_asset | 用 assetId 和原名称 confirm 移除账户或子项，保留历史快照 |
| create_snapshot | 保留持仓数量，用当前单位价格和最新汇率重新估值 |

后六个工具仅在设置 `ASSET_WRITE=1` 并重启服务后开放，令牌需要 Contents 读写权限。每次写入前先调用 get_assets，把返回的 revision 原样传给写入工具。新增和更新都会立即保存，无需另调 create_snapshot。空仓库首次新增默认以 CNY 计价，可用 ASSET_BASE 指定其他本位币。之后沿用最新快照的本位币。

除 delete_snapshot 外，每次写入都以 UTC 日期生成快照，和索引一起提交。跨币种时向 Frankfurter 请求本位币汇率，不发送持仓明细。缺失汇率或索引不一致时停止。遇到冲突或超时，请重新读取并核对结果，避免重复新增。写入后请先刷新应用再编辑，避免旧页面用过期数据保存。支持同日多份快照的前端需同步更新到本次版本。

## 测试

在本目录运行 `npm test`。测试使用本地 stdio 和模拟的 GitHub、汇率响应，无需真实令牌。
