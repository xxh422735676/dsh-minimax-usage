# dsh-minimax-usage

在 DeepSeek Harness 的 Web 界面里显示 **MiniMax Token Plan** 的剩余额度，并在设置页里管理供应商、
查询地址、刷新间隔和 API 密钥。

插件会在输入框下方的 composer dock 里加一枚胶囊标签：

```
5h 94% · week 99%
```

5 小时窗口剩余低于 50% 时标签变为琥珀色，低于等于 20% 时变为红色。悬停可看到重置倒计时和最后
刷新时间。设置里的 **MiniMax 余额** 页面可编辑供应商预设、查询地址、查询间隔和已保存的 API 密钥。

> API 密钥永远不会进入浏览器。它保存在 DSH 凭据库里，页面只能知道「是否已配置」，读不到密钥本身。

## 环境要求

- DSH `>=0.2.2-rc.3 <0.3.0`（Web profile）。
- 已开通 **Token Plan** 订阅的 MiniMax 账号及其 API 密钥。
- Node.js 20 或更高版本。

## 安装

### 从 tarball 安装（推荐）

本包是一个 DSH 组合包（bundle）：它声明了 `dsh.bundle.patch`，因此安装动作会同时添加依赖，
并把该组合包追加到 profile 的 `dsh.profile.bundles` 列表。

```sh
npm pack                       # 生成 dsh-minimax-usage-<version>.tgz
dsh plugin --profile <name> add ./dsh-minimax-usage-<version>.tgz
```

tarball 内含可直接运行的文件而非源码，因此不需要任何构建授权。

### 从本地 checkout 安装

```sh
dsh plugin --profile <name> add ./path/to/dsh-minimax-usage
```

pnpm 会以 link 方式接入该 checkout，之后修改 `index.js` / `client.js` 在下次重启后即可生效。
如果 checkout 自带 `node_modules`，请保留它。

### 从 npm 安装

```sh
dsh plugin --profile <name> add dsh-minimax-usage
```

公共 registry 上裸名 `dsh-minimax-usage` 已被另一个项目占用，所以要以自己的 scope 发布（例如
`@your-scope/dsh-minimax-usage`）。改名时请同步修改包名、patch 行名和客户端模块 id。

### 验证配置层

```sh
dsh --profile <name> --dump-config   # 会看到 "# == dsh-minimax-usage" 这一层
dsh --profile <name>                 # 启动 profile
```

## 配置

所有字段都能在 **设置 → MiniMax 余额** 里修改，保存后立即生效，无需重启。相同的字段也可以写在
profile patch 中，后应用的层优先：

```yaml
- insert:
    - id: minimax-usage
      name: 'dsh-minimax-usage'
      config:
        provider: minimax-cn
        endpoint: ''
        apiKeyEnv: MINIMAX_CN_API_KEY
        intervalMs: 60000
        timeoutMs: 15000
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `provider` | `minimax-cn` | 供应商预设。`minimax-cn` → `https://api.minimaxi.com/v1/token_plan/remains`，`minimax-intl` → `https://api.minimax.io/v1/token_plan/remains`；其他名称视为自定义供应商。 |
| `endpoint` | *(空)* | 查询地址。留空时使用 `provider` 对应的预设地址。 |
| `apiKeyEnv` | `MINIMAX_CN_API_KEY` | 密钥保存与读取所用的凭据引用名。 |
| `intervalMs` | `60000` | 轮询间隔（毫秒）。Host 会限制在 `5000`–`3600000` 之间；设置页以秒为单位编辑（5–3600）。 |
| `timeoutMs` | `15000` | 上游请求超时（毫秒）。 |

插件挂载时会立即发起第一次轮询，因此打开会话后不到一秒标签就会出数，而不是等满一个间隔。

## 工作方式

- **Host 半侧**（`index.js`）：按配置的间隔轮询接口，把最新快照缓存在内存中，并通过
  `/plugins/dsh-minimax-usage/usage` 提供；设置路由 `/plugins/dsh-minimax-usage/settings`
  负责读写供应商、地址、间隔和已保存的密钥。
- **浏览器半侧**（`client.js`）：在 composer dock 渲染胶囊标签（`conversation.composer.dock`，
  id `minimax-balance`），在设置里渲染配置页（`settings.section`， id `minimax-usage`）。它只读
  Host 的快照，不直接访问 MiniMax。

两条路由都受 Host 的连接准入保护，未认证的连接会被拒绝。

## 状态

| 状态 | 胶囊标签 | 含义 |
|---|---|---|
| `pending` | 「正在读取余额」 | 第一次轮询尚未结束。 |
| `ok` | 百分比 | 最近一次轮询成功。 |
| `no-credential` | 「未配置 MiniMax 密钥」 | 凭据引用没有解析到内容。 |
| `error` | 「余额不可用」 | 最近一次轮询失败，原因显示在悬浮提示里。 |

## 已知限制

- MiniMax 的 Token Plan 报告的是**额度百分比，不是 token 数量**。接口不暴露已用 token 数，因此
  本插件无法显示 K/M 数字；单次会话的 token 用量请查看 DSH 会话日志。
- 百分比由 MiniMax 计算，账号没有使用的额度桶（例如 `video`）会一直保持 100%。

## 排查

| 现象 | 原因 | 处理 |
|---|---|---|
| 显示「未配置 MiniMax 密钥」 | `apiKeyEnv` 指向的引用里没有密钥。 | 在设置页填入密钥，或自行把密钥存到同一引用下。 |
| 显示「余额不可用」并带 HTTP 错误 | 地址不对、密钥过期，或没有 Token Plan。 | 检查供应商预设与查询地址，悬浮提示里带有上游原始信息。 |
| 一直显示「正在读取余额」 | Host 还没完成第一次轮询，或缺少密钥。 | 打开设置页确认密钥已保存，保存一次会立即触发刷新。 |
| 标签数字不更新 | 浏览器读到的是旧快照。 | 刷新页面；标签按 Host 的节奏重新读取快照。 |

## 开发

```sh
npm pack                                   # 生成可分发的 tarball
dsh plugin --profile <name> add ./dsh-minimax-usage   # 以 link 方式接入，便于迭代
dsh --profile <name> --dump-config        # 查看组合后的配置层
```

本包是纯 ESM、没有构建步骤：`index.js` 是 Host 半侧，`client.js` 是采用客户端模块系统
lazy-CJS factory 格式的浏览器半侧，`cordis.patch.yml` 是组合包层，`locale/*.json` 保存插件的
标题与描述。

## 文档

- [docs/DETAIL.md](docs/DETAIL.md) — 更详细的配置字段、状态与限制。
- [客户端模块系统](https://github.com/deepseek-ai/deepseek-harness) — 浏览器半侧的挂载方式。

## 许可证

MIT
