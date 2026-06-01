# 个人资产看板

一个前后端分离的本地 Web 应用，用于每月整理储蓄、投资收益和资产配置。

## 当前 MVP 功能

- 资产看板：总资产、现金/公积金、投资市值、累计盈亏、年化收益率、储蓄率
- 持仓管理：记录股票、基金、加密货币持仓，按最新价格计算市值和收益
- 标的信息：维护股票/基金/加密货币标的，支持刷新公开行情
- 交易记录：记录股票、基金买入和卖出
- 银行卡记录：月度余额、月度收入和支出
- 导入导出：JSON 全量备份/恢复，CSV 单表导出
- CSV 数据层：当前数据保存在 `data/*.csv`，后续可平滑迁移到 SQLite/PostgreSQL

## 免费公开行情源

- 股票：默认使用 Stooq 公开 CSV 报价接口，无需 API Key。示例符号：`aapl.us`、`msft.us`
- 加密货币：默认使用 CoinGecko `simple/price` 公开接口。示例 ID：`bitcoin`、`ethereum`
- 基金：第一版支持手动维护净值/价格，后续可以接入天天基金、东方财富等适配器

公开接口可能限流或调整格式，所以后端把行情逻辑放在独立适配层，方便替换。

## 启动

```powershell
.\start.ps1
```

启动后打开：

- 前端：http://localhost:5173
- 后端：http://localhost:4000/api/health

如果系统已经安装 Node.js，也可以分别运行：

```powershell
node backend/server.mjs
node frontend/server.mjs
```

## 数据文件

数据文件位于 `data/`：

- `accounts.csv`：银行卡、公积金等账户
- `bank_monthly_balances.csv`：银行卡/公积金月度余额
- `bank_monthly_flows.csv`：银行卡月度收入支出
- `instruments.csv`：股票、基金、加密货币标的信息
- `holdings.csv`：当前持仓
- `trades.csv`：买入/卖出交易记录
- `exchange_rates.csv`：折算到人民币的汇率

## 后续建议

1. 增加 SQLite 数据层，实现 CSV 和数据库双写/迁移。
2. 增加投资月度快照，用于更精确计算本月盈亏和资产占比变化。
3. 增加更多行情适配器，例如 A 股、港股、基金净值。
4. 增加登录、加密备份和自动备份。
