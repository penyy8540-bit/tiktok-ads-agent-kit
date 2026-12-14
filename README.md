# TikTok Ads Agent Kit · dsh-plugin-tiktok-ads

> 一个本地的 TikTok 运营控制台：**广告 API** + **店铺 API** 一个入口认证，出单/利润/售后/素材/客服全在一起。
>
> 三种接入方式：**DSH 插件**、**命令行 CLI**、**stdio MCP Server**。零运行时依赖，只要 Node.js ≥ 22。

```
广告账户 ──OAuth(PKCE)──▶ TikTok for Business MCP ──▶ 本工具 ──▶ AI / 面板 / Excel
```

---

## 联系作者

互相学习，共同富裕。

有问题或想法，扫码加飞书聊：

<img src="docs/images/contact-feishu-qr.png" width="160" alt="飞书二维码（欢迎交流）">

> 备注「TikTok 广告工具」即可。

## 直接打开面板（不开 DSH）

面板是一个本地网页，两种打开方式：

| 方式 | 地址 | 说明 |
|---|---|---|
| 双击桌面「TikTok广告监控面板」 | http://127.0.0.1:8795/ | 启动 `tools/open-panel.cmd`；已在运行则直接开页面 |
| DSH 运行时 | http://127.0.0.1:8790/ | 插件随 DSH 自动启动，关掉 DSH 就没了 |

前提：本机代理要开着（默认读 Windows 系统代理，通常是 `127.0.0.1:7890`）。代理没开时面板照样能打开，
会继续显示上次缓存的数据并标注「拉取失败」——把代理打开后点「刷新」即可恢复。

## 给同事的安装步骤（5 分钟）

需要 **Node.js ≥ 22**（[下载](https://nodejs.org/)）。不需要数据库、不需要 Docker。

```bash
git clone https://github.com/penyy8540-bit/tiktok-ads-agent-kit.git
cd tiktok-ads-agent-kit
npm run panel
```

然后浏览器打开 **http://127.0.0.1:8795/** → 左侧「认证中心」把两个 API 都授权一次即可。

> Windows 用户也可以直接双击 `tools/open-panel.cmd`，不用敲命令。

### 认证中心：一个入口管两个 API

| 卡片 | 授权方式 | 拿到什么数据 |
|---|---|---|
| **广告 API** | 点「去授权」→ TikTok for Business 登录 → 同意 | 广告组、素材、消耗、GMV Max、盯盘 |
| **店铺 API** | 填 app_key / app_secret →「保存应用」→「生成授权链接」→ 商家点同意 | 订单、售后、商品、结算、客服 |

店铺 API 的 app_key / app_secret 来自 [TikTok Shop Partner Center](https://partner.tiktokshop.com/)；
回调地址需要在那里登记为 `http://127.0.0.1:8787/callback`（面板会自动起一个本地监听接回调，授权完自动存令牌）。

### 数据存在哪

全部在本机 `%USERPROFILE%\.dsh\plugin-data\` 下（macOS/Linux 是 `~/.dsh/plugin-data/`）：

| 目录 | 内容 |
|---|---|
| `tiktok-ads/auth.json` | 广告 API 令牌（OAuth refresh token） |
| `tiktok-ads/profit.db` | 从日报表导入的 SKU 级利润数据 |
| `tiktok-shop/app.json` | 店铺应用 app_key / app_secret |
| `tiktok-shop/shop.db` | 订单、售后、商品、客服消息 |

**不会上传到任何服务器**，面板只监听 `127.0.0.1`。换电脑时把这些文件拷过去即可继续用。

## 商品信息导入（想要 SKU 就靠它）

TikTok 广告接口只给商品 ID（SPU），**SKU 编码和商品名只在卖家中心里**。所以第一次用建议先做这一步，
做完广告组下钻的「SKU」列、SKU 汇总、商品 × 广告合并才有数据。

1. 卖家中心：**商品 → 批量操作 → 编辑商品 → 选择商品 → 模板选「全部信息」→ 生成模板 → 已下载**，拿到 xlsx
2. 面板 → 左侧 **「商品信息」** → 选店铺区域 → 选文件 → **导入**
3. 回「广告组」点任意一行下钻 → 看 SKU 汇总和素材表的 SKU 列

完整图文步骤（含 4 张截图）：**[docs/PRODUCT-IMPORT.md](docs/PRODUCT-IMPORT.md)**

> 没导入也能用，只是 SKU 列会显示 `-`；上新/改 SKU 后重新导出导入一次即可。

---

## 一、概况：重点功能与它们解决的问题

| 功能 | 解决什么问题 | 一句话怎么用 |
|---|---|---|
| **模块化盯盘** | 登后台翻三层菜单才能看到数据；想知道「现在这个组/这条素材跑得怎么样」要来回点 | 点「+ 添加盯盘模块」选账户/组/素材 → 一张卡一个对象，KPI + 小时曲线，自动刷新（默认 60 秒，面板里可改成 15/30 秒） |
| **日期对比 + 累计对比** | 只知道今天消耗多少，判断不出「比昨天好还是差」；更不知道「到下午 4 点为止累计出了多少单」 | 卡片上「📅 日期对比」选昨天/前天/7 天前，双曲线叠加；鼠标悬浮显示到该小时为止的**累计订单 / 累计消耗 / 累计 ROI（均值）** |
| **广告组下钻（SKU + 素材）** | 只知道某个组烧钱，不知道是哪个 SKU、哪条素材在花；素材超 1000 条时后台翻页翻不动 | 广告组列表点任意一行 → 左边 SKU 汇总（消耗/占比/订单/ROI），右边素材表（状态/作品 ID/达人/SKU/CTR），可排序、按状态筛选、搜作品 ID |
| **数据导出** | 每天手工从后台导 Excel、格式还不统一 | 选日期区间 → 一次生成每天一个 xlsx（商品明细 / 素材明细 / SKU 销量 / 说明），网页直接下载 |
| **商品信息导入** | 广告接口只有商品 ID（SPU），看不到 SKU 编码和商品名 | 导入卖家中心导出的商品表，SKU 列/商品×广告合并立刻有数据（见上一节） |
| **实时出单** | 想知道今天卖了多少、比昨天同时段好还是差、哪单在跑 | 今日 GMV/订单/广告消耗三卡 + 分时走势 + 最新出单流水（可切历史日期），悬浮看单笔金额拆分 |
| **利润看板** | 只看 GMV 不知道赚没赚钱；成本散在 Excel 里 | 导入公司日报表 → SKU×天完整 P&L：毛利、毛利率、CIF/尾程/仓储/佣金结构、广告 ROI、风险 SKU |
| **售后管理** | 退货退款要一单一单点进去看 | 售后台账（状态/原因/退款/物流/客户备注），一键复制整单信息，支持导入卖家中心导出表补全备注 |
| **素材监控** | 不知道哪条视频在涨、涨多少 | 贴链接或按达人主页批量导入 → 卡片网格 + 24h 增量曲线 + 弹窗播放/评论翻译/分组管理 |

---

## 二、三种接入方式（挑一个）

### 方式 1：DeepSeek Harness 插件（完整能力，含面板）

```text
1) 把本仓库放进 DSH 插件目录：<DSH_HOME>/profiles/<profile>/plugins/dsh-plugin-tiktok-ads
2) profile 的 package.json dependencies 加 "dsh-plugin-tiktok-ads": "link:./plugins/dsh-plugin-tiktok-ads"
3) dsh.profile.bundles 里加入 "dsh-plugin-tiktok-ads"
```

注册 6 个工具：`tiktok_ads_status` / `connect` / `disconnect` / `tools` / `call` / `panel`。
插件会自动启动本地监控面板（默认 `http://127.0.0.1:8790`）。

### 方式 2：命令行（任何能跑命令的 AI 都能用）

```bash
git clone https://github.com/penyy8540-bit/tiktok-ads-agent-kit.git && cd tiktok-ads-agent-kit
node tools/ads-cli.mjs status            # 是否已授权
node tools/ads-cli.mjs login             # 生成授权链接并打开浏览器
node tools/ads-cli.mjs accounts          # 已授权账户 + GMV Max 店铺
node tools/ads-cli.mjs report --days 7   # 近 7 天汇总（JSON）
node tools/ads-cli.mjs creatives --days 1 --pretty
node tools/ads-cli.mjs export --start 2026-10-28 --end 2026-10-28 --out ./reports
node tools/ads-cli.mjs panel --port 8795 # 可视化面板（不依赖 DSH）
```

所有命令**默认输出 JSON**，方便模型直接解析。

### 方式 3：MCP Server（Claude Desktop / Cursor / 任意 MCP 客户端）

```json
{
  "mcpServers": {
    "tiktok-ads": {
      "command": "node",
      "args": ["D:/path/to/dsh-plugin-tiktok-ads/tools/mcp-server.mjs"],
      "env": { "TIKTOK_ADS_PROXY": "auto" }
    }
  }
}
```

暴露的工具：`tiktok_status`、`tiktok_login`、`tiktok_accounts`、`tiktok_report`、
`tiktok_campaigns`、`tiktok_creatives`、`tiktok_tools_search`、`tiktok_call`、`tiktok_export`。

> 更细的 AI 使用说明（提示词模板、字段解释）见 [docs/AI-USAGE.md](docs/AI-USAGE.md)。
> 商品表（SKU / 商品名）怎么从卖家中心导出并导入见 [docs/PRODUCT-IMPORT.md](docs/PRODUCT-IMPORT.md)。

---

## 三、快速开始（5 分钟）

```bash
# 1. 准备：Node.js 22+
node -v

# 2. 授权（会打开浏览器登录 TikTok for Business）
node tools/ads-cli.mjs login

# 3. 验证
node tools/ads-cli.mjs status
node tools/ads-cli.mjs accounts

# 4. 拉数据
node tools/ads-cli.mjs report --days 7 --pretty
```

授权令牌保存在 `~/.dsh/plugin-data/tiktok-ads/auth.json`（权限 0600，**从不打印、不写日志、不返回给模型**）。
访问令牌有效期约 24 小时，过期自动用 refresh token 续期。

### 国内网络 / 代理

默认 `proxy: auto`：先读 `HTTPS_PROXY`，读不到再读 Windows 系统代理。
也可以显式指定：

```bash
TIKTOK_ADS_PROXY=http://127.0.0.1:7890 node tools/ads-cli.mjs status
```

---

## 四、常用数据口径（重要）

| 概念 | 说明 |
|---|---|
| GMV Max 报表工具 | `gmv_max_report_get`（非普通 report） |
| 广告组维度 | `dimensions: ["campaign_id"]` |
| 商品维度 | `dimensions: ["item_group_id"]`，**必须带 `filtering.campaign_ids`** |
| 素材维度 | `dimensions: ["item_id"]`，**必须同时带 `campaign_ids` + `item_group_ids`** |
| 小时数据 | 只有账户 / 广告组级有 `stat_time_hour`，**素材级没有小时数据** |
| 作品 ID | 素材报表里的 `item_id`，TikTok 网页端无法直接打开（只能复制） |
| 时区 | 报表小时口径 = 广告账户时区，面板支持按时区换算展示 |

---

## 五、可视化面板

```bash
node tools/ads-cli.mjs panel --port 8795     # 或 node tools/panel-preview.mjs --port 8795
```

能力：

- **盯盘**：一个对象一张卡，KPI（可点选 2 个做双轴）+ 小时曲线 + 每卡独立时区 + 备注 + **整日对比**（今日 vs 昨天/指定日，双曲线 + 涨跌幅）
- **广告组**：广告组 → SKU 占比 → 素材下钻（状态筛选、排序、作品 ID 搜索、**达人昵称**）
- **SKU 销售**：按 SKU 汇总广告消耗 / 订单 / GMV / ROI / 单均，带消耗占比、订单占比，可排序搜索，点行看该 SKU 历史曲线
- **数据导出**：选日期区间导出与桌面版同格式的 xlsx，可直接在网页下载
- **商品信息**：上传卖家中心导出的商品表，合并商品 × 广告数据（SKU 编码/商品名来自这份表）→ 见上文「商品信息导入」与 [docs/PRODUCT-IMPORT.md](docs/PRODUCT-IMPORT.md)

> 面板只监听 `127.0.0.1`，仅本机可访问。

---

## 六、Excel 导出

```bash
# 单天
node tools/daily-report.mjs --date 2026-10-28 --flat --out ./reports

# 日期区间（每天一个文件）
node tools/ads-cli.mjs export --start 2026-10-20 --end 2026-10-28 --out ./reports
```

每个 xlsx 含：**商品明细 / 素材明细 / SKU 销量 / 说明** 四个 sheet。
导出需要 Python + `openpyxl`（仅导出功能需要；只跑 CLI 报表不需要 Python）。
可用 `PYTHON_PATH` 指定解释器。

---

## 七、配置

优先级：**环境变量 > 插件 config > 默认值**

| 环境变量 | 作用 | 默认 |
|---|---|---|
| `TIKTOK_ADS_DATA_DIR` | 数据目录（令牌、缓存、看板） | `~/.dsh/plugin-data/tiktok-ads` |
| `TIKTOK_ADS_MODE` | `layer`（约 40 工具）/ `flat`（约 400 工具） | `layer` |
| `TIKTOK_ADS_PROXY` | `auto` / `off` / `http://host:port` | `auto` |
| `TIKTOK_ADS_RESOURCE` | 自定义 MCP 端点 | TikTok 官方 layer 端点 |

DSH 插件方式下，这些字段写在 `cordis.patch.yml` 的 `config` 里
（`mode / expose / proxy / callbackPort / dashboardPort / monitorIntervalMinutes / rules` 等）。

---

## 八、安全与隐私

- 令牌只存本地 `auth.json`（0600），**不进入日志、不进入工具返回值、不进入面板 HTML**
- 面板只绑定 `127.0.0.1`
- 代码零第三方依赖，除用户配置的代理外只访问 TikTok 官方域名
- `.gitignore` 已排除 `node_modules/`、`__pycache__/`、`reports/`、本地授权文件

---

## 九、项目结构

```text
lib/
  core.js       与框架无关的核心（OAuth / MCP 会话 / callTool）——插件、CLI、MCP server、独立面板共用同一套
  queries.js    常用查询（账户、广告组报表、素材报表）
  index.js      DSH 插件入口（注册 6 个工具 + 启动面板）
  oauth.js      OAuth DCR + PKCE + 本地回调
  transport.js  零依赖 HTTPS / CONNECT 代理
  mcp.js        MCP Streamable HTTP 客户端
  registry.js   工具目录检索
  panel.js      面板 HTTP 服务端 + 数据 provider
  dashboard.js  面板前端（手写 SVG 图表）
  board.js      盯盘看板（模块、采样、告警）
  monitor.js    定时扫描 + 飞书推送
  products.js   卖家中心商品表导入
tools/
  ads-cli.mjs              命令行入口
  mcp-server.mjs           stdio MCP server
  panel-preview.mjs        独立运行面板
  daily-report.mjs         Excel 报表生成
  dev/                     调试脚本（CDP 截图、页面体检等，不参与发布）
  parse-product-export.py  商品表解析
test/                      35 个单元测试
```

```bash
npm test                       # 35 个测试
node tools/ads-cli.mjs status  # 冒烟检查
```

---

## 十、English quick start

**What it is** — An agent-friendly TikTok Ads toolkit: OAuth (DCR + PKCE) → official TikTok Ads MCP →
campaign / creative / SKU reports → local dashboard → Excel export. Zero runtime dependencies, Node ≥ 22.

**Three entry points**

```bash
node tools/ads-cli.mjs login                # OAuth; token stored locally at 0600
node tools/ads-cli.mjs report --days 7      # JSON output
node tools/mcp-server.mjs                   # stdio MCP server for Claude/Cursor/etc.
```

Exposed MCP tools: `tiktok_status`, `tiktok_login`, `tiktok_accounts`, `tiktok_report`,
`tiktok_campaigns`, `tiktok_creatives`, `tiktok_tools_search`, `tiktok_call`, `tiktok_export`.

**Key API quirks** (they cost hours to discover):

- Reports use `gmv_max_report_get`, not the generic `report_get`.
- `item_group_id` reports **require** `filtering.campaign_ids`.
- `item_id` (creative) reports **require both** `campaign_ids` and `item_group_ids`.
- Hourly granularity exists only for advertiser / campaign level — **not** for creatives.

**Security** — tokens never appear in logs or tool output; the dashboard binds to `127.0.0.1` only.

---

## License

MIT © see [LICENSE](LICENSE)

> 本项目与 TikTok / 字节跳动无隶属关系，仅通过官方 TikTok for Business API 访问你自己有权限的广告账户。

---

## 版本

当前 v0.41.0。完整变更见 [Releases](https://github.com/penyy8540-bit/tiktok-ads-agent-kit/releases)。

## 许可

内部使用工具，未附开源许可。使用前请确认所在团队的政策。
