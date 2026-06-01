const API = "http://localhost:4000/api";
const TABLES = [
  "accounts",
  "instruments",
  "holdings",
  "trades",
  "bank-monthly-balances",
  "bank-monthly-flows",
  "exchange-rates",
];

const state = {
  view: "dashboard",
  month: new Date().toISOString().slice(0, 7),
  cache: {},
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

$("#active-month").value = state.month;

function money(value, currency = "CNY") {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency,
    maximumFractionDigits: Math.abs(Number(value)) >= 100000 ? 0 : 2,
  }).format(Number(value || 0));
}

function number(value, digits = 2) {
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: digits }).format(Number(value || 0));
}

function percent(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "--";
  return `${(Number(value) * 100).toFixed(2)}%`;
}

function signedClass(value) {
  return Number(value) >= 0 ? "positive" : "negative";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function optionHtml(rows, labelKey = "name") {
  return rows.map((row) => `<option value="${escapeHtml(row.id)}">${escapeHtml(row[labelKey] || row.id)}</option>`).join("");
}

async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.error || `HTTP ${response.status}`);
  }
  return response.json();
}

async function loadTable(name, fresh = false) {
  if (!fresh && state.cache[name]) return state.cache[name];
  state.cache[name] = await api(`/${name}`);
  return state.cache[name];
}

async function loadMany(names, fresh = false) {
  const entries = await Promise.all(names.map(async (name) => [name, await loadTable(name, fresh)]));
  return Object.fromEntries(entries);
}

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    node.hidden = true;
  }, 2800);
}

function setTitle(title, subtitle) {
  $("#page-title").textContent = title;
  $("#page-subtitle").textContent = subtitle;
}

function setViewHtml(html) {
  $("#view").innerHTML = html;
}

function emptyState(text) {
  return `<div class="panel muted">${escapeHtml(text)}</div>`;
}

function stat(label, value, helper = "") {
  return `<article class="stat-card"><span>${label}</span><strong>${value}</strong>${helper ? `<small>${helper}</small>` : ""}</article>`;
}

function canvas(id, label) {
  return `<canvas class="chart" id="${id}" role="img" aria-label="${escapeHtml(label)}"></canvas>`;
}

function drawPie(canvasEl, items) {
  const ctx = canvasEl.getContext("2d");
  const rect = canvasEl.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  canvasEl.width = rect.width * scale;
  canvasEl.height = Math.max(260, rect.height) * scale;
  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, rect.width, rect.height);

  const data = items.filter((item) => Number(item.value) > 0);
  const total = data.reduce((sum, item) => sum + Number(item.value), 0);
  const colors = ["#216869", "#d98c3f", "#476f95", "#8a5a44", "#6f7d3c", "#9a4c6a"];
  const size = Math.min(rect.width, 260);
  const cx = size / 2;
  const cy = 130;
  const radius = 88;
  let angle = -Math.PI / 2;

  if (!total) {
    ctx.fillStyle = "#667085";
    ctx.fillText("暂无配置数据", 20, 40);
    return;
  }

  data.forEach((item, index) => {
    const slice = (Number(item.value) / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, angle, angle + slice);
    ctx.closePath();
    ctx.fillStyle = colors[index % colors.length];
    ctx.fill();
    angle += slice;
  });

  const legendX = Math.min(size + 18, rect.width - 220);
  data.forEach((item, index) => {
    const y = 36 + index * 30;
    ctx.fillStyle = colors[index % colors.length];
    ctx.fillRect(legendX, y, 12, 12);
    ctx.fillStyle = "#1d2433";
    ctx.font = "13px sans-serif";
    ctx.fillText(`${item.label} ${percent(item.ratio)}`, legendX + 20, y + 11);
  });
}

function drawLine(canvasEl, items, key, color = "#216869") {
  const ctx = canvasEl.getContext("2d");
  const rect = canvasEl.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  const width = rect.width;
  const height = Math.max(260, rect.height);
  canvasEl.width = width * scale;
  canvasEl.height = height * scale;
  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, width, height);

  const values = items.map((item) => Number(item[key] || 0));
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const pad = 36;
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;

  ctx.strokeStyle = "#dde3ea";
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i += 1) {
    const y = pad + (plotH / 3) * i;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(width - pad, y);
    ctx.stroke();
  }

  ctx.beginPath();
  values.forEach((value, index) => {
    const x = pad + (plotW / Math.max(1, values.length - 1)) * index;
    const y = pad + plotH - ((value - min) / Math.max(1, max - min)) * plotH;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();

  values.forEach((value, index) => {
    const x = pad + (plotW / Math.max(1, values.length - 1)) * index;
    const y = pad + plotH - ((value - min) / Math.max(1, max - min)) * plotH;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#667085";
    ctx.font = "12px sans-serif";
    ctx.fillText(items[index].month.slice(5), x - 8, height - 12);
  });
}

async function renderDashboard() {
  setTitle("资产看板", "按月查看资产、收益和储蓄情况");
  const summary = await api(`/summary?month=${state.month}`);
  const totals = summary.totals;
  const investment = summary.investment;

  setViewHtml(`
    <section class="stats-grid">
      ${stat("总资产", money(totals.totalAssets), `基准货币 ${summary.baseCurrency}`)}
      ${stat("投资市值", money(totals.investmentValue), `投入本金 ${money(investment.principal)}`)}
      ${stat("累计盈亏", `<span class="${signedClass(investment.cumulativePnl)}">${money(investment.cumulativePnl)}</span>`, `收益率 ${percent(investment.cumulativeReturnRate)}`)}
      ${stat("本月结余", `<span class="${signedClass(totals.netSavings)}">${money(totals.netSavings)}</span>`, `储蓄率 ${percent(totals.savingsRate)}`)}
    </section>
    <section class="dashboard-grid">
      <article class="panel">
        <div class="panel-header">
          <h2>资产配置</h2>
          <span class="muted">${state.month}</span>
        </div>
        ${canvas("allocation-chart", "资产配置饼图")}
      </article>
      <article class="panel">
        <div class="panel-header">
          <h2>资产趋势</h2>
          <span class="muted">最近 6 个月</span>
        </div>
        ${canvas("asset-trend", "资产趋势")}
      </article>
    </section>
    <section class="stats-grid">
      ${stat("银行卡余额", money(totals.bankTotal))}
      ${stat("公积金余额", money(totals.providentTotal))}
      ${stat("年化收益率", percent(investment.annualizedReturn))}
      ${stat("本月已实现收益", `<span class="${signedClass(investment.monthlyRealizedPnl)}">${money(investment.monthlyRealizedPnl)}</span>`, "按卖出价与当前平均成本估算")}
    </section>
    <section class="table-card">
      <div class="table-toolbar">
        <strong>持仓收益概览</strong>
        <span class="muted">市值和盈亏已按汇率折算为 CNY</span>
      </div>
      ${holdingsTable(summary.holdings)}
    </section>
  `);

  requestAnimationFrame(() => {
    drawPie($("#allocation-chart"), summary.allocation);
    drawLine($("#asset-trend"), summary.trend, "total_assets", "#476f95");
  });
}

function holdingsTable(rows) {
  if (!rows.length) return emptyState("暂无持仓记录");
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>标的</th><th>类型</th><th>账户</th><th>数量</th><th>现价</th>
            <th>市值</th><th>投入本金</th><th>盈亏</th><th>收益率</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td><strong>${escapeHtml(row.instrument_symbol)}</strong><br><span class="muted">${escapeHtml(row.instrument_name)}</span></td>
              <td><span class="pill">${escapeHtml(row.instrument_type)}</span></td>
              <td>${escapeHtml(row.account_name)}</td>
              <td>${number(row.quantity, 6)}</td>
              <td>${money(row.price, row.currency)}</td>
              <td>${money(row.market_value_base)}</td>
              <td>${money(row.cost_basis_base)}</td>
              <td class="${signedClass(row.pnl_base)}">${money(row.pnl_base)}</td>
              <td class="${signedClass(row.pnl_rate)}">${percent(row.pnl_rate)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function field(label, name, value = "", attrs = "") {
  return `<label>${label}<input name="${name}" value="${escapeHtml(value)}" ${attrs}></label>`;
}

function selectField(label, name, options, value = "") {
  return `<label>${label}<select name="${name}">${options.map((option) => `
    <option value="${escapeHtml(option.value)}" ${option.value === value ? "selected" : ""}>${escapeHtml(option.label)}</option>
  `).join("")}</select></label>`;
}

function actions(submitLabel = "保存") {
  return `<div class="form-actions"><button class="primary" type="submit">${submitLabel}</button><button class="ghost" type="reset">清空</button></div>`;
}

async function renderHoldings() {
  setTitle("持仓管理", "维护当前持仓，系统会按标的最新价格计算收益");
  const { accounts, instruments, holdings } = await loadMany(["accounts", "instruments", "holdings"], true);
  const summary = await api(`/summary?month=${state.month}`);
  const accountOptions = accounts.map((row) => ({ value: row.id, label: `${row.name} (${row.currency})` }));
  const instrumentOptions = instruments.map((row) => ({ value: row.id, label: `${row.symbol} ${row.name}` }));

  setViewHtml(`
    <section class="panel">
      <h2 class="form-title">新增/编辑持仓</h2>
      <form class="form-grid" id="holding-form">
        <input type="hidden" name="id">
        ${selectField("账户", "account_id", accountOptions)}
        ${selectField("标的", "instrument_id", instrumentOptions)}
        ${field("数量", "quantity", "", 'type="number" step="0.000001" required')}
        ${field("平均成本", "avg_cost", "", 'type="number" step="0.0001" required')}
        ${field("投入本金", "cost_basis", "", 'type="number" step="0.01"')}
        ${field("币种", "currency", "CNY")}
        ${field("日期", "as_of", new Date().toISOString().slice(0, 10), 'type="date"')}
        ${field("备注", "note", "")}
        ${actions()}
      </form>
    </section>
    <section class="table-card">
      <div class="table-toolbar"><strong>当前持仓</strong><span class="muted">${holdings.length} 条记录</span></div>
      ${holdingsCrudTable(summary.holdings)}
    </section>
  `);

  wireCrud("holding-form", "holdings", holdings, renderHoldings);
}

function holdingsCrudTable(rows) {
  if (!rows.length) return emptyState("暂无持仓记录");
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>标的</th><th>账户</th><th>数量</th><th>成本</th><th>现价</th><th>市值</th><th>盈亏</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td><strong>${escapeHtml(row.instrument_symbol)}</strong><br><span class="muted">${escapeHtml(row.instrument_name)}</span></td>
              <td>${escapeHtml(row.account_name)}</td>
              <td>${number(row.quantity, 6)}</td>
              <td>${money(row.cost_basis, row.currency)}</td>
              <td>${money(row.price, row.currency)}</td>
              <td>${money(row.market_value_base)}</td>
              <td class="${signedClass(row.pnl_base)}">${money(row.pnl_base)}</td>
              <td class="actions">
                <button class="secondary" data-edit="holdings" data-id="${escapeHtml(row.id)}">编辑</button>
                <button class="danger" data-delete="holdings" data-id="${escapeHtml(row.id)}">删除</button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

async function renderInstruments() {
  setTitle("标的信息", "维护价格来源、市场、币种和汇率");
  const { instruments, "exchange-rates": rates } = await loadMany(["instruments", "exchange-rates"], true);

  setViewHtml(`
    <section class="panel">
      <h2 class="form-title">新增/编辑标的</h2>
      <form class="form-grid" id="instrument-form">
        <input type="hidden" name="id">
        ${selectField("类型", "type", [
          { value: "stock", label: "股票" },
          { value: "fund", label: "基金" },
          { value: "crypto", label: "加密货币" },
        ])}
        ${field("代码", "symbol", "", "required")}
        ${field("名称", "name", "", "required")}
        ${field("币种", "currency", "CNY")}
        ${field("市场", "market", "CN")}
        ${selectField("行情源", "api_provider", [
          { value: "manual", label: "手动维护" },
          { value: "stooq", label: "Stooq 股票" },
          { value: "coingecko", label: "CoinGecko 加密货币" },
        ])}
        ${field("接口符号", "api_symbol", "")}
        ${field("手动价格", "manual_price", "", 'type="number" step="0.0001"')}
        ${field("备注", "note", "")}
        ${actions()}
      </form>
    </section>
    <section class="table-card">
      <div class="table-toolbar">
        <strong>标的列表</strong>
        <button class="secondary" id="refresh-all-quotes" type="button">刷新全部行情</button>
      </div>
      ${instrumentTable(instruments)}
    </section>
    <section class="panel">
      <h2 class="form-title">汇率设置</h2>
      <form class="form-grid" id="fx-form">
        <input type="hidden" name="id">
        ${field("源币种", "from_currency", "USD")}
        ${field("目标币种", "to_currency", "CNY")}
        ${field("汇率", "rate", "", 'type="number" step="0.0001" required')}
        ${field("更新日期", "updated_at", new Date().toISOString().slice(0, 10), 'type="date"')}
        ${field("来源", "source", "manual")}
        ${field("备注", "note", "")}
        ${actions()}
      </form>
    </section>
    <section class="table-card">
      <div class="table-toolbar"><strong>汇率列表</strong><span class="muted">用于折算到 CNY</span></div>
      ${fxTable(rates)}
    </section>
  `);

  wireCrud("instrument-form", "instruments", instruments, renderInstruments);
  wireCrud("fx-form", "exchange-rates", rates, renderInstruments);
  $("#refresh-all-quotes")?.addEventListener("click", refreshQuotes);
}

function instrumentTable(rows) {
  if (!rows.length) return emptyState("暂无标的");
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>标的</th><th>类型</th><th>市场</th><th>行情源</th><th>接口符号</th><th>最新价</th><th>更新时间</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td><strong>${escapeHtml(row.symbol)}</strong><br><span class="muted">${escapeHtml(row.name)}</span></td>
              <td><span class="pill">${escapeHtml(row.type)}</span></td>
              <td>${escapeHtml(row.market)} / ${escapeHtml(row.currency)}</td>
              <td>${escapeHtml(row.api_provider)}</td>
              <td>${escapeHtml(row.api_symbol)}</td>
              <td>${money(row.last_price || row.manual_price, row.currency)}</td>
              <td>${escapeHtml(row.price_updated_at || "--")}</td>
              <td class="actions">
                <button class="secondary" data-refresh-one="${escapeHtml(row.id)}">刷新</button>
                <button class="secondary" data-edit="instruments" data-id="${escapeHtml(row.id)}">编辑</button>
                <button class="danger" data-delete="instruments" data-id="${escapeHtml(row.id)}">删除</button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function fxTable(rows) {
  if (!rows.length) return emptyState("暂无汇率");
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>源币种</th><th>目标币种</th><th>汇率</th><th>更新日期</th><th>来源</th><th>操作</th></tr></thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${escapeHtml(row.from_currency)}</td>
              <td>${escapeHtml(row.to_currency)}</td>
              <td>${number(row.rate, 4)}</td>
              <td>${escapeHtml(row.updated_at)}</td>
              <td>${escapeHtml(row.source)}</td>
              <td class="actions">
                <button class="secondary" data-edit="exchange-rates" data-id="${escapeHtml(row.id)}">编辑</button>
                <button class="danger" data-delete="exchange-rates" data-id="${escapeHtml(row.id)}">删除</button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

async function renderTrades() {
  setTitle("交易记录", "记录股票、基金和加密货币买入卖出");
  const { accounts, instruments, trades } = await loadMany(["accounts", "instruments", "trades"], true);
  const accountMap = Object.fromEntries(accounts.map((row) => [row.id, row]));
  const instrumentMap = Object.fromEntries(instruments.map((row) => [row.id, row]));

  setViewHtml(`
    <section class="panel">
      <h2 class="form-title">新增/编辑交易</h2>
      <form class="form-grid" id="trade-form">
        <input type="hidden" name="id">
        ${field("日期", "date", new Date().toISOString().slice(0, 10), 'type="date" required')}
        ${selectField("标的", "instrument_id", instruments.map((row) => ({ value: row.id, label: `${row.symbol} ${row.name}` })))}
        ${selectField("账户", "account_id", accounts.map((row) => ({ value: row.id, label: row.name })))}
        ${selectField("方向", "side", [{ value: "buy", label: "买入" }, { value: "sell", label: "卖出" }])}
        ${field("数量", "quantity", "", 'type="number" step="0.000001" required')}
        ${field("价格", "price", "", 'type="number" step="0.0001" required')}
        ${field("手续费", "fee", "0", 'type="number" step="0.01"')}
        ${field("币种", "currency", "CNY")}
        ${field("备注", "note", "")}
        ${actions()}
      </form>
    </section>
    <section class="table-card">
      <div class="table-toolbar"><strong>交易明细</strong><span class="muted">${trades.length} 条记录</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>日期</th><th>标的</th><th>账户</th><th>方向</th><th>数量</th><th>价格</th><th>手续费</th><th>金额</th><th>操作</th></tr></thead>
          <tbody>
            ${trades.sort((a, b) => b.date.localeCompare(a.date)).map((row) => {
              const instrument = instrumentMap[row.instrument_id] || {};
              const account = accountMap[row.account_id] || {};
              const amount = Number(row.quantity || 0) * Number(row.price || 0) + Number(row.fee || 0);
              return `
                <tr>
                  <td>${escapeHtml(row.date)}</td>
                  <td><strong>${escapeHtml(instrument.symbol || row.instrument_id)}</strong><br><span class="muted">${escapeHtml(instrument.name || "")}</span></td>
                  <td>${escapeHtml(account.name || row.account_id)}</td>
                  <td><span class="pill">${row.side === "sell" ? "卖出" : "买入"}</span></td>
                  <td>${number(row.quantity, 6)}</td>
                  <td>${money(row.price, row.currency)}</td>
                  <td>${money(row.fee, row.currency)}</td>
                  <td>${money(amount, row.currency)}</td>
                  <td class="actions">
                    <button class="secondary" data-edit="trades" data-id="${escapeHtml(row.id)}">编辑</button>
                    <button class="danger" data-delete="trades" data-id="${escapeHtml(row.id)}">删除</button>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `);

  wireCrud("trade-form", "trades", trades, renderTrades);
}

async function renderBank() {
  setTitle("银行卡收支", "记录月度余额、收入和支出");
  const { accounts, "bank-monthly-balances": balances, "bank-monthly-flows": flows } = await loadMany(["accounts", "bank-monthly-balances", "bank-monthly-flows"], true);
  const accountOptions = accounts
    .filter((row) => ["bank", "provident_fund"].includes(row.type))
    .map((row) => ({ value: row.id, label: `${row.name} (${row.type})` }));
  const accountMap = Object.fromEntries(accounts.map((row) => [row.id, row]));

  setViewHtml(`
    <section class="split">
      <article class="panel">
        <h2 class="form-title">月度余额记录</h2>
        <form class="form-grid" id="balance-form">
          <input type="hidden" name="id">
          ${selectField("账户", "account_id", accountOptions)}
          ${field("月份", "month", state.month, 'type="month" required')}
          ${field("余额", "balance", "", 'type="number" step="0.01" required')}
          ${field("币种", "currency", "CNY")}
          ${field("备注", "note", "")}
          ${actions()}
        </form>
      </article>
      <article class="panel">
        <h2 class="form-title">月度收支</h2>
        <form class="form-grid" id="flow-form">
          <input type="hidden" name="id">
          ${selectField("账户", "account_id", accountOptions)}
          ${field("月份", "month", state.month, 'type="month" required')}
          ${field("收入", "income", "", 'type="number" step="0.01" required')}
          ${field("支出", "expense", "", 'type="number" step="0.01" required')}
          ${field("币种", "currency", "CNY")}
          ${field("备注", "note", "")}
          ${actions()}
        </form>
      </article>
    </section>
    <section class="table-card">
      <div class="table-toolbar"><strong>月度余额</strong><span class="muted">按月份倒序</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>月份</th><th>账户</th><th>余额</th><th>备注</th><th>操作</th></tr></thead>
          <tbody>
            ${balances.sort((a, b) => b.month.localeCompare(a.month)).map((row) => `
              <tr>
                <td>${escapeHtml(row.month)}</td>
                <td>${escapeHtml(accountMap[row.account_id]?.name || row.account_id)}</td>
                <td>${money(row.balance, row.currency)}</td>
                <td>${escapeHtml(row.note)}</td>
                <td class="actions">
                  <button class="secondary" data-edit="bank-monthly-balances" data-id="${escapeHtml(row.id)}">编辑</button>
                  <button class="danger" data-delete="bank-monthly-balances" data-id="${escapeHtml(row.id)}">删除</button>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>
    <section class="table-card">
      <div class="table-toolbar"><strong>月度收支</strong><span class="muted">收入 - 支出 = 结余</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>月份</th><th>账户</th><th>收入</th><th>支出</th><th>结余</th><th>储蓄率</th><th>操作</th></tr></thead>
          <tbody>
            ${flows.sort((a, b) => b.month.localeCompare(a.month)).map((row) => {
              const net = Number(row.income || 0) - Number(row.expense || 0);
              const rate = Number(row.income || 0) > 0 ? net / Number(row.income) : null;
              return `
                <tr>
                  <td>${escapeHtml(row.month)}</td>
                  <td>${escapeHtml(accountMap[row.account_id]?.name || row.account_id)}</td>
                  <td>${money(row.income, row.currency)}</td>
                  <td>${money(row.expense, row.currency)}</td>
                  <td class="${signedClass(net)}">${money(net, row.currency)}</td>
                  <td>${percent(rate)}</td>
                  <td class="actions">
                    <button class="secondary" data-edit="bank-monthly-flows" data-id="${escapeHtml(row.id)}">编辑</button>
                    <button class="danger" data-delete="bank-monthly-flows" data-id="${escapeHtml(row.id)}">删除</button>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `);

  wireCrud("balance-form", "bank-monthly-balances", balances, renderBank);
  wireCrud("flow-form", "bank-monthly-flows", flows, renderBank);
}

async function renderData() {
  setTitle("导入导出", "备份 JSON，或导出单表 CSV");
  setViewHtml(`
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>全量备份</h2>
          <p class="muted">导出的 JSON 包含所有 CSV 表，适合迁移和恢复。</p>
        </div>
        <button class="primary" id="export-json" type="button">导出 JSON</button>
      </div>
      <label>导入 JSON 备份
        <input id="import-json" type="file" accept="application/json,.json">
      </label>
    </section>
    <section class="panel">
      <div class="panel-header">
        <h2>CSV 导出</h2>
        <span class="muted">当前数据仍保存在 data/*.csv</span>
      </div>
      <div class="data-links">
        ${TABLES.map((name) => `<a class="ghost" href="${API}/export/csv/${name}" download="${name}.csv">${name}.csv</a>`).join("")}
      </div>
    </section>
    <section class="panel">
      <h2>数据库迁移预留</h2>
      <p class="muted">后端所有读写都经过表仓储函数，后续可以把 CSV 仓储替换成 SQLite 或 PostgreSQL，而前端 API 基本不用变。</p>
    </section>
  `);

  $("#export-json").addEventListener("click", exportJson);
  $("#import-json").addEventListener("change", importJson);
}

function collectForm(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function fillForm(form, row) {
  Object.entries(row).forEach(([key, value]) => {
    const input = form.elements[key];
    if (input) input.value = value ?? "";
  });
}

function wireCrud(formId, endpoint, rows, rerender) {
  const form = $(`#${formId}`);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = collectForm(form);
    const id = payload.id;
    delete payload.id;
    await api(id ? `/${endpoint}/${id}` : `/${endpoint}`, {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(payload),
    });
    state.cache = {};
    toast("已保存");
    await rerender();
  });

  form.addEventListener("reset", () => {
    form.elements.id.value = "";
  });

  $$(`[data-edit="${endpoint}"]`).forEach((button) => {
    button.addEventListener("click", () => {
      const row = rows.find((item) => item.id === button.dataset.id);
      if (row) {
        fillForm(form, row);
        form.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  });

  $$(`[data-delete="${endpoint}"]`).forEach((button) => {
    button.addEventListener("click", async () => {
      if (!confirm("确认删除这条记录？")) return;
      await api(`/${endpoint}/${button.dataset.id}`, { method: "DELETE" });
      state.cache = {};
      toast("已删除");
      await rerender();
    });
  });

  $$("[data-refresh-one]").forEach((button) => {
    button.addEventListener("click", async () => {
      await api(`/instruments/${button.dataset.refreshOne}/refresh`, { method: "POST", body: "{}" });
      state.cache = {};
      toast("行情已刷新");
      await renderInstruments();
    });
  });
}

async function refreshQuotes() {
  $("#refresh-quotes").disabled = true;
  try {
    const result = await api("/quotes/refresh", { method: "POST", body: "{}" });
    state.cache = {};
    const failed = result.results.filter((item) => !item.ok);
    toast(failed.length ? `部分行情刷新失败：${failed.map((item) => item.id).join(", ")}` : "行情已刷新");
    await renderCurrentView();
  } finally {
    $("#refresh-quotes").disabled = false;
  }
}

async function exportJson() {
  const backup = await api("/export");
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `asset-dashboard-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

async function importJson(event) {
  const file = event.target.files[0];
  if (!file) return;
  const text = await file.text();
  const payload = JSON.parse(text);
  await api("/import", { method: "POST", body: JSON.stringify(payload) });
  state.cache = {};
  toast("导入完成");
  await renderCurrentView();
}

async function renderCurrentView() {
  try {
    if (state.view === "dashboard") await renderDashboard();
    if (state.view === "holdings") await renderHoldings();
    if (state.view === "instruments") await renderInstruments();
    if (state.view === "trades") await renderTrades();
    if (state.view === "bank") await renderBank();
    if (state.view === "data") await renderData();
  } catch (error) {
    setViewHtml(`<div class="panel"><strong>加载失败</strong><p class="muted">${escapeHtml(error.message)}</p></div>`);
  }
}

$$(".nav-item").forEach((button) => {
  button.addEventListener("click", async () => {
    $$(".nav-item").forEach((item) => item.classList.remove("is-active"));
    button.classList.add("is-active");
    state.view = button.dataset.view;
    await renderCurrentView();
  });
});

$("#active-month").addEventListener("change", async (event) => {
  state.month = event.target.value || state.month;
  await renderCurrentView();
});

$("#refresh-quotes").addEventListener("click", refreshQuotes);

renderCurrentView();
