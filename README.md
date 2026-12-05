# my-sample-worker

基于 Cloudflare Workers 的示例项目，包含静态页面、高德地图 REST 代理和多种 Cloudflare 数据存储示例。

## 目录

- [项目概览](#项目概览)
- [在线地址](#在线地址)
- [功能与 API](#功能与-api)
- [数据存储](#数据存储)
- [本地开发](#本地开发)
- [配置与密钥](#配置与密钥)
- [部署](#部署)
- [项目结构](#项目结构)
- [自动部署](#自动部署)

## 项目概览

静态文件由 Cloudflare Workers Assets 提供。Worker 提供基础 API、高德地图代理，以及 D1、KV 和 Durable Objects 的读写示例。R2 示例代码已提供，当前账户尚未启用 R2。

## 在线地址

- Worker：<https://wk.depsek.de5.net>
- 首页：<https://wk.depsek.de5.net/>
- 标记页面：<https://wk.depsek.de5.net/mark.html>
- 路线规划页面：<https://wk.depsek.de5.net/route.html>
- POI 搜索与详情页面：<https://wk.depsek.de5.net/poi-search.html>

## 功能与 API

### 静态页面

- `GET /`：项目首页。
- `GET /mark.html`：地图坐标标记页面。
- `GET /route.html`：地图路线规划页面。
- `GET /poi-search.html`：按城市和关键词搜索 POI，直接展示详情；也可按 POI ID 查询地图位置。
- `GET /poi.html`：旧入口跳转至统一页面，并保留 `?id=` 查询参数。
- `/assets/*`：前端 JavaScript、CSS 和图标。

### POI 搜索与详情

从首页点击“POI 搜索与详情”，通过省份、城市两级下拉框选择城市，或直接输入城市名称，再填写地点名称或类别（例如“咖啡店”）。手动填写城市名称时优先使用输入内容，无需先选择省份。省市列表由高德行政区查询服务加载，直辖市直接作为城市使用；加载失败可重试，也可直接输入城市。搜索结果直接显示地点信息，并自动按 POI ID 补充导航入口、营业时间、评分等详情；单条详情查询失败时仍显示搜索结果中的信息。

使用已有的高德 JS API `PlaceSearch.search`、`PlaceSearch.getDetails` 和 `amap_key`、`amap_secret` 配置，无需在页面填写密钥。主地点每页 20 条，最多查看前 200 条；子地点和地点提示作为补充结果展示，不占用主地点名额。普通搜索结果先显示，地点提示在后台补充；无结果、网络超时或服务错误时会显示提示。

同一页面还可输入高德 POI ID 单独查询，显示地点名称、经纬度（经度在前）、地址、类型、导航入口及地图位置。支持分享带查询参数的地址，例如：

<https://wk.depsek.de5.net/poi-search.html?id=B000A83U0P>

旧的 `/poi.html?id=...` 链接会跳转到统一页面。若详情接口未返回经纬度，仍可查看其他详情及查询结果 JSON。

### 租房与买房成本对比

从首页进入“租买成本对比”，或在部署后访问 /rent-vs-buy.html。填写房价、目前月租、存款年利率和房贷年利率；首付比例、房贷期限和比较期可修改，也可设置房价与房租变化、每年持有费用、购入及卖出费用。页面按固定利率等额本息计算月供，以存款利率折现月度支出与期末房屋净回收，展示两种选择的成本现值及差额。默认额外费用与价格变化均为 0；结果取决于用户输入的假设。

### 基础 API

#### `GET /api/hello`

返回问候信息、当前时间和请求路径。

```sh
curl https://wk.depsek.de5.net/api/hello
```

#### `GET /api/nav/config`

返回地图页面需要的高德 Web 端 API Key。需要配置 `amap_key` Worker Secret。

```sh
curl https://wk.depsek.de5.net/api/nav/config
```

#### `GET /api/db`

读取 D1 中最新的 20 条消息，按 `id` 倒序排列。

```sh
curl https://wk.depsek.de5.net/api/db
```

#### `POST /api/db`

写入一条消息。请求使用 JSON，`message` 长度为 1 到 500 个字符。

```sh
curl -X POST https://wk.depsek.de5.net/api/db \
  -H 'content-type: application/json' \
  -d '{"message":"hello from D1"}'
```

成功时返回 `201`，例如 `{"id":2,"message":"hello from D1"}`。

### 高德地图 REST 代理

`/_AMapService` 和 `/_AMapService/*` 请求会代理到 `https://restapi.amap.com`。代理要求请求来自 Worker 同源页面，并需要配置 `amap_key` 和 `amap_secret` 两个 Worker Secret。`jscode` 会由 Worker 注入上游请求。

```sh
curl 'https://wk.depsek.de5.net/_AMapService/v3/geocode/geo?address=北京市'
```

## 数据存储

### D1（已绑定）

Worker 使用 `DB` binding 访问 D1 数据库 `my-sample-worker-db`。迁移文件 `migrations/0001_demo.sql` 会创建 `demo_messages` 表。

```sh
npx wrangler d1 migrations apply my-sample-worker-db --local
npx wrangler d1 migrations apply my-sample-worker-db --remote
```

### KV（已上线）

`KV` binding 已配置在线上 Worker，namespace ID 为 `9488294829bb47a59a116c907a06eeb6`。`GET` 读取键值，`PUT` 写入文本值。

```sh
curl -sS -X PUT 'https://wk.depsek.de5.net/api/kv?key=greeting' -d 'hello from KV'
curl -sS 'https://wk.depsek.de5.net/api/kv?key=greeting'
```

本地调用示例：

```sh
curl -X PUT 'http://localhost:8787/api/kv?key=greeting' -d 'hello from KV'
curl 'http://localhost:8787/api/kv?key=greeting'
```

### Durable Objects（已上线）

`COUNTER` binding 和 `Counter` 类已部署。`GET` 读取计数器，`POST` 将计数器加一。

```sh
curl -sS 'https://wk.depsek.de5.net/api/do'
curl -sS -X POST 'https://wk.depsek.de5.net/api/do'
```

本地调用示例：

```sh
curl 'http://localhost:8787/api/do'
curl -X POST 'http://localhost:8787/api/do'
```

### R2（待启用）

当前 Cloudflare 账户尚未启用 R2，创建 bucket 时会返回错误 `10042`。先在 Cloudflare Dashboard 启用 R2，再创建 bucket，并取消 `wrangler.toml` 中 `[[r2_buckets]]` 配置的注释。

```sh
npx wrangler r2 bucket create my-sample-worker-bucket
curl -X PUT 'http://localhost:8787/api/r2?key=demo.txt' -d 'hello from R2'
curl 'http://localhost:8787/api/r2?key=demo.txt'
```

R2 binding 尚未配置时，`/api/r2` 返回 binding 配置提示。

## 本地开发

```sh
npm install
npm run dev
```

开发服务器默认运行在 <http://localhost:8787>。可通过以下命令检查基础 API 和 D1：

```sh
curl http://localhost:8787/api/hello
curl http://localhost:8787/api/db
curl -X POST http://localhost:8787/api/db \
  -H 'content-type: application/json' \
  -d '{"message":"local test"}'
```

## 配置与密钥

`wrangler.toml` 配置 Worker、静态资源、D1、KV、Durable Objects 和自定义域名。不要将高德密钥写入代码或提交到 Git，使用 Wrangler Secret 配置：

```sh
npx wrangler secret put amap_key
npx wrangler secret put amap_secret
```

## 部署

```sh
npm run deploy
```

部署后可检查：

```sh
curl https://wk.depsek.de5.net/api/hello
curl https://wk.depsek.de5.net/api/db
```

## 项目结构

```text
.
├── migrations/0001_demo.sql  # D1 建表迁移
├── public/                   # 静态页面和前端资源
├── src/index.js              # Worker 路由、存储和高德代理逻辑
├── wrangler.toml             # Worker、Assets、存储 binding 和域名配置
└── package.json              # npm 脚本和 Wrangler 依赖
```

## 自动部署

将 Git 仓库连接到 Cloudflare 的 **Workers & Pages > Settings > Builds**，后续推送可以触发自动构建和部署。
