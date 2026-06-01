import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const PORT = Number(process.env.PORT || 4000);
const BASE_CURRENCY = "CNY";

const TABLES = {
  accounts: {
    file: "accounts.csv",
    prefix: "acc",
    fields: ["id", "name", "type", "currency", "institution", "note", "sort"],
  },
  instruments: {
    file: "instruments.csv",
    prefix: "ins",
    fields: [
      "id",
      "type",
      "symbol",
      "name",
      "currency",
      "market",
      "api_provider",
      "api_symbol",
      "manual_price",
      "last_price",
      "price_updated_at",
      "price_source",
      "note",
    ],
  },
  holdings: {
    file: "holdings.csv",
    prefix: "hold",
    fields: ["id", "account_id", "instrument_id", "quantity", "avg_cost", "cost_basis", "currency", "as_of", "note"],
  },
  trades: {
    file: "trades.csv",
    prefix: "trade",
    fields: ["id", "date", "instrument_id", "account_id", "side", "quantity", "price", "fee", "currency", "note"],
  },
  "bank-monthly-balances": {
    file: "bank_monthly_balances.csv",
    prefix: "bal",
    fields: ["id", "account_id", "month", "balance", "currency", "note"],
  },
  "bank-monthly-flows": {
    file: "bank_monthly_flows.csv",
    prefix: "flow",
    fields: ["id", "account_id", "month", "income", "expense", "currency", "note"],
  },
  "exchange-rates": {
    file: "exchange_rates.csv",
    prefix: "fx",
    fields: ["id", "from_currency", "to_currency", "rate", "updated_at", "source", "note"],
  },
};

function nowDate() {
  return new Date().toISOString().slice(0, 10);
}

function monthToday() {
  return new Date().toISOString().slice(0, 7);
}

function num(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((num(value) + Number.EPSILON) * factor) / factor;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"' && inQuotes && next === '"') {
      field += '"';
      i += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }

    if (char === "," && !inQuotes) {
      row.push(field);
      field = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(field);
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
      continue;
    }

    field += char;
  }

  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell !== "")) rows.push(row);
  }

  return rows;
}

function csvToObjects(text) {
  const rows = parseCsv(text);
  if (rows.length === 0) return [];
  const headers = rows[0];
  return rows.slice(1).map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ""])));
}

function escapeCsv(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function objectsToCsv(rows, fields) {
  const lines = [fields.join(",")];
  for (const row of rows) {
    lines.push(fields.map((field) => escapeCsv(row[field])).join(","));
  }
  return `${lines.join("\n")}\n`;
}

async function ensureTable(tableName) {
  const table = TABLES[tableName];
  if (!table) throw httpError(404, `Unknown table: ${tableName}`);
  await fs.mkdir(DATA_DIR, { recursive: true });
  const filePath = path.join(DATA_DIR, table.file);
  try {
    await fs.access(filePath);
  } catch {
    await fs.writeFile(filePath, objectsToCsv([], table.fields), "utf8");
  }
  return filePath;
}

async function readTable(tableName) {
  const filePath = await ensureTable(tableName);
  const table = TABLES[tableName];
  const text = await fs.readFile(filePath, "utf8");
  return csvToObjects(text).map((row) => normalizeLoadedRow(row, table.fields));
}

async function writeTable(tableName, rows) {
  const filePath = await ensureTable(tableName);
  const table = TABLES[tableName];
  const cleanRows = rows.map((row) => normalizeForWrite(row, table.fields));
  await fs.writeFile(filePath, objectsToCsv(cleanRows, table.fields), "utf8");
  return cleanRows;
}

function normalizeLoadedRow(row, fields) {
  return Object.fromEntries(fields.map((field) => [field, row[field] ?? ""]));
}

function normalizeForWrite(row, fields) {
  return Object.fromEntries(fields.map((field) => [field, row[field] ?? ""]));
}

function makeId(prefix) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    ...headers,
  });
  res.end(body);
}

function sendJson(res, status, body) {
  send(res, status, JSON.stringify(body, null, 2), { "Content-Type": "application/json; charset=utf-8" });
}

function sendText(res, status, body, contentType = "text/plain; charset=utf-8") {
  send(res, status, body, { "Content-Type": contentType });
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function readJson(req) {
  const text = await readBody(req);
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw httpError(400, "Request body must be valid JSON");
  }
}

function toMap(rows, key = "id") {
  return new Map(rows.map((row) => [row[key], row]));
}

function compareDate(a, b) {
  return String(a || "").localeCompare(String(b || ""));
}

function previousMonths(month, count) {
  const [year, monthIndex] = (month || monthToday()).split("-").map(Number);
  const start = new Date(Date.UTC(year, monthIndex - 1, 1));
  const months = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(start);
    date.setUTCMonth(date.getUTCMonth() - offset);
    months.push(date.toISOString().slice(0, 7));
  }
  return months;
}

function buildFxConverter(exchangeRates) {
  const rates = exchangeRates.map((row) => ({
    from: String(row.from_currency || "").toUpperCase(),
    to: String(row.to_currency || "").toUpperCase(),
    rate: num(row.rate, 0),
  }));

  return (amount, currency, target = BASE_CURRENCY) => {
    const from = String(currency || target).toUpperCase();
    const to = String(target || BASE_CURRENCY).toUpperCase();
    const value = num(amount, 0);
    if (from === to) return value;
    const direct = rates.find((rate) => rate.from === from && rate.to === to && rate.rate > 0);
    if (direct) return value * direct.rate;
    const inverse = rates.find((rate) => rate.from === to && rate.to === from && rate.rate > 0);
    if (inverse) return value / inverse.rate;
    return value;
  };
}

function latestMonthlyBalancesByAccount(balances, month) {
  const latest = new Map();
  for (const balance of balances) {
    if (compareDate(balance.month, month) > 0) continue;
    const current = latest.get(balance.account_id);
    if (!current || compareDate(balance.month, current.month) > 0) {
      latest.set(balance.account_id, balance);
    }
  }
  return latest;
}

function getHoldingPrice(holding, instrument) {
  const price = num(instrument?.last_price, NaN);
  if (Number.isFinite(price) && price > 0) return price;
  const manual = num(instrument?.manual_price, NaN);
  if (Number.isFinite(manual) && manual > 0) return manual;
  return num(holding.avg_cost, 0);
}

function enrichHoldings({ holdings, instruments, accounts, trades, exchangeRates, month }) {
  const instrumentMap = toMap(instruments);
  const accountMap = toMap(accounts);
  const convert = buildFxConverter(exchangeRates);

  return holdings.map((holding) => {
    const instrument = instrumentMap.get(holding.instrument_id) || {};
    const account = accountMap.get(holding.account_id) || {};
    const quantity = num(holding.quantity);
    const avgCost = num(holding.avg_cost);
    const price = getHoldingPrice(holding, instrument);
    const currency = holding.currency || instrument.currency || account.currency || BASE_CURRENCY;
    const marketValue = quantity * price;
    const costBasis = num(holding.cost_basis, quantity * avgCost);
    const pnl = marketValue - costBasis;
    const pnlRate = costBasis > 0 ? pnl / costBasis : 0;
    const firstTrade = trades
      .filter((trade) => trade.instrument_id === holding.instrument_id)
      .sort((a, b) => compareDate(a.date, b.date))[0];
    const startDate = firstTrade?.date || holding.as_of || nowDate();
    const days = Math.max(1, Math.round((Date.now() - new Date(startDate).getTime()) / 86400000));
    const annualizedReturn = costBasis > 0 && days > 0 ? (marketValue / costBasis) ** (365 / days) - 1 : 0;
    const monthSellPnl = trades
      .filter((trade) => trade.instrument_id === holding.instrument_id && trade.side === "sell" && String(trade.date).startsWith(month))
      .reduce((sum, trade) => sum + (num(trade.price) - avgCost) * num(trade.quantity) - num(trade.fee), 0);

    return {
      ...holding,
      account_name: account.name || "",
      instrument_symbol: instrument.symbol || "",
      instrument_name: instrument.name || "",
      instrument_type: instrument.type || "",
      price,
      market_value: round(marketValue, 4),
      cost_basis: round(costBasis, 4),
      pnl: round(pnl, 4),
      pnl_rate: pnlRate,
      annualized_return: annualizedReturn,
      month_realized_pnl: round(monthSellPnl, 4),
      market_value_base: round(convert(marketValue, currency), 2),
      cost_basis_base: round(convert(costBasis, currency), 2),
      pnl_base: round(convert(pnl, currency), 2),
      currency,
    };
  });
}

function summarizeByAllocation({ accounts, balances, enrichedHoldings, exchangeRates, month }) {
  const accountMap = toMap(accounts);
  const convert = buildFxConverter(exchangeRates);
  const latest = latestMonthlyBalancesByAccount(balances, month);
  const allocation = new Map();
  let bankTotal = 0;
  let providentTotal = 0;

  for (const balance of latest.values()) {
    const account = accountMap.get(balance.account_id) || {};
    const amount = convert(num(balance.balance), balance.currency || account.currency || BASE_CURRENCY);
    if (account.type === "provident_fund") {
      providentTotal += amount;
      allocation.set("公积金", (allocation.get("公积金") || 0) + amount);
    } else if (account.type === "bank") {
      bankTotal += amount;
      allocation.set("银行卡", (allocation.get("银行卡") || 0) + amount);
    }
  }

  const investmentLabels = {
    stock: "股票",
    fund: "基金",
    crypto: "加密货币",
  };

  for (const holding of enrichedHoldings) {
    const label = investmentLabels[holding.instrument_type] || "其他投资";
    allocation.set(label, (allocation.get(label) || 0) + num(holding.market_value_base));
  }

  return {
    bankTotal: round(bankTotal, 2),
    providentTotal: round(providentTotal, 2),
    allocation: [...allocation.entries()]
      .map(([label, value]) => ({ label, value: round(value, 2) }))
      .filter((item) => item.value !== 0),
  };
}

function summarizeFlows(flows, month) {
  const monthRows = flows.filter((row) => row.month === month);
  const income = monthRows.reduce((sum, row) => sum + num(row.income), 0);
  const expense = monthRows.reduce((sum, row) => sum + num(row.expense), 0);
  const net = income - expense;
  return {
    income: round(income, 2),
    expense: round(expense, 2),
    net: round(net, 2),
    savingsRate: income > 0 ? net / income : null,
  };
}

function summarizeInvestment(enrichedHoldings, trades, month) {
  const investmentValue = enrichedHoldings.reduce((sum, row) => sum + num(row.market_value_base), 0);
  const principal = enrichedHoldings.reduce((sum, row) => sum + num(row.cost_basis_base), 0);
  const cumulativePnl = investmentValue - principal;
  const cumulativeReturnRate = principal > 0 ? cumulativePnl / principal : 0;
  const monthlyRealizedPnl = enrichedHoldings.reduce((sum, row) => sum + num(row.month_realized_pnl), 0);
  const monthlyBuy = trades
    .filter((trade) => trade.side === "buy" && String(trade.date).startsWith(month))
    .reduce((sum, trade) => sum + num(trade.quantity) * num(trade.price) + num(trade.fee), 0);
  const monthlySell = trades
    .filter((trade) => trade.side === "sell" && String(trade.date).startsWith(month))
    .reduce((sum, trade) => sum + num(trade.quantity) * num(trade.price) - num(trade.fee), 0);
  const weightedAnnualized = principal > 0
    ? enrichedHoldings.reduce((sum, row) => sum + num(row.annualized_return) * num(row.cost_basis_base), 0) / principal
    : 0;

  return {
    investmentValue: round(investmentValue, 2),
    principal: round(principal, 2),
    cumulativePnl: round(cumulativePnl, 2),
    cumulativeReturnRate,
    annualizedReturn: weightedAnnualized,
    monthlyRealizedPnl: round(monthlyRealizedPnl, 2),
    monthlyBuy: round(monthlyBuy, 2),
    monthlySell: round(monthlySell, 2),
  };
}

function buildTrend({ months, accounts, balances, flows, investmentValue, exchangeRates }) {
  const accountMap = toMap(accounts);
  const convert = buildFxConverter(exchangeRates);

  return months.map((month) => {
    const latest = latestMonthlyBalancesByAccount(balances, month);
    const liquid = [...latest.values()].reduce((sum, balance) => {
      const account = accountMap.get(balance.account_id) || {};
      return sum + convert(num(balance.balance), balance.currency || account.currency || BASE_CURRENCY);
    }, 0);
    const flow = summarizeFlows(flows, month);
    return {
      month,
      total_assets: round(liquid + investmentValue, 2),
      liquid_assets: round(liquid, 2),
      income: flow.income,
      expense: flow.expense,
      net: flow.net,
      savings_rate: flow.savingsRate,
    };
  });
}

async function buildSummary(query) {
  const month = query.get("month") || monthToday();
  const [accounts, instruments, holdings, trades, balances, flows, exchangeRates] = await Promise.all([
    readTable("accounts"),
    readTable("instruments"),
    readTable("holdings"),
    readTable("trades"),
    readTable("bank-monthly-balances"),
    readTable("bank-monthly-flows"),
    readTable("exchange-rates"),
  ]);

  const enrichedHoldings = enrichHoldings({ holdings, instruments, accounts, trades, exchangeRates, month });
  const investment = summarizeInvestment(enrichedHoldings, trades, month);
  const assets = summarizeByAllocation({ accounts, balances, enrichedHoldings, exchangeRates, month });
  const flow = summarizeFlows(flows, month);
  const totalAssets = assets.bankTotal + assets.providentTotal + investment.investmentValue;
  const allocation = assets.allocation.map((item) => ({
    ...item,
    ratio: totalAssets > 0 ? item.value / totalAssets : 0,
  }));
  const trend = buildTrend({
    months: previousMonths(month, 6),
    accounts,
    balances,
    flows,
    investmentValue: investment.investmentValue,
    exchangeRates,
  });

  return {
    month,
    baseCurrency: BASE_CURRENCY,
    totals: {
      totalAssets: round(totalAssets, 2),
      bankTotal: assets.bankTotal,
      providentTotal: assets.providentTotal,
      investmentValue: investment.investmentValue,
      netSavings: flow.net,
      savingsRate: flow.savingsRate,
    },
    investment,
    flow,
    allocation,
    trend,
    holdings: enrichedHoldings,
  };
}

async function refreshQuote(instrument) {
  const provider = String(instrument.api_provider || "manual").toLowerCase();
  const currency = String(instrument.currency || BASE_CURRENCY).toLowerCase();
  const symbol = instrument.api_symbol || instrument.symbol;

  if (provider === "manual" || !symbol) {
    const price = num(instrument.manual_price || instrument.last_price, 0);
    return { price, source: "manual", at: nowDate(), raw: null };
  }

  if (provider === "stooq") {
    const url = `https://stooq.com/q/l/?s=${encodeURIComponent(symbol)}&f=sd2t2ohlcv&h&e=csv`;
    const response = await fetch(url, { headers: { "User-Agent": "asset-dashboard/0.1" } });
    if (!response.ok) throw new Error(`Stooq request failed: ${response.status}`);
    const rows = csvToObjects(await response.text());
    const quote = rows[0];
    const close = num(quote?.Close, NaN);
    if (!Number.isFinite(close) || String(quote?.Date).includes("N/D")) {
      throw new Error(`Stooq has no quote for ${symbol}`);
    }
    return { price: close, source: "stooq", at: quote.Date || nowDate(), raw: quote };
  }

  if (provider === "coingecko") {
    const id = String(symbol).toLowerCase();
    const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=${encodeURIComponent(currency)}&include_24hr_change=true`;
    const response = await fetch(url, { headers: { "User-Agent": "asset-dashboard/0.1" } });
    if (!response.ok) throw new Error(`CoinGecko request failed: ${response.status}`);
    const data = await response.json();
    const price = num(data?.[id]?.[currency], NaN);
    if (!Number.isFinite(price)) throw new Error(`CoinGecko has no quote for ${id}/${currency}`);
    return { price, source: "coingecko", at: nowDate(), raw: data[id] };
  }

  throw new Error(`Unsupported quote provider: ${provider}`);
}

async function refreshQuotes(ids = []) {
  const instruments = await readTable("instruments");
  const selected = ids.length > 0 ? instruments.filter((instrument) => ids.includes(instrument.id)) : instruments;
  const results = [];

  for (const instrument of selected) {
    try {
      const quote = await refreshQuote(instrument);
      instrument.last_price = String(quote.price);
      instrument.price_updated_at = quote.at;
      instrument.price_source = quote.source;
      results.push({ id: instrument.id, ok: true, ...quote });
    } catch (error) {
      results.push({ id: instrument.id, ok: false, error: error.message });
    }
  }

  await writeTable("instruments", instruments);
  return results;
}

async function handleTableRequest(req, res, tableName, id) {
  const table = TABLES[tableName];
  if (!table) throw httpError(404, `Unknown API resource: ${tableName}`);

  if (req.method === "GET") {
    const rows = await readTable(tableName);
    sendJson(res, 200, rows);
    return;
  }

  if (req.method === "POST") {
    const payload = await readJson(req);
    const rows = await readTable(tableName);
    const record = normalizeForWrite({ ...payload, id: payload.id || makeId(table.prefix) }, table.fields);
    rows.push(record);
    await writeTable(tableName, rows);
    sendJson(res, 201, record);
    return;
  }

  if (req.method === "PUT" && id) {
    const payload = await readJson(req);
    const rows = await readTable(tableName);
    const index = rows.findIndex((row) => row.id === id);
    if (index === -1) throw httpError(404, `${tableName} record not found: ${id}`);
    rows[index] = normalizeForWrite({ ...rows[index], ...payload, id }, table.fields);
    await writeTable(tableName, rows);
    sendJson(res, 200, rows[index]);
    return;
  }

  if (req.method === "DELETE" && id) {
    const rows = await readTable(tableName);
    const nextRows = rows.filter((row) => row.id !== id);
    if (nextRows.length === rows.length) throw httpError(404, `${tableName} record not found: ${id}`);
    await writeTable(tableName, nextRows);
    sendJson(res, 200, { ok: true, id });
    return;
  }

  throw httpError(405, "Method not allowed");
}

async function handleExport(res) {
  const data = {};
  for (const tableName of Object.keys(TABLES)) {
    data[tableName] = await readTable(tableName);
  }
  sendJson(res, 200, { exportedAt: new Date().toISOString(), tables: data });
}

async function handleImport(req, res) {
  const payload = await readJson(req);
  const tables = payload.tables || payload;
  const written = [];
  for (const [tableName, rows] of Object.entries(tables)) {
    if (!TABLES[tableName] || !Array.isArray(rows)) continue;
    await writeTable(tableName, rows);
    written.push({ table: tableName, rows: rows.length });
  }
  sendJson(res, 200, { ok: true, written });
}

async function requestHandler(req, res) {
  if (req.method === "OPTIONS") {
    send(res, 204, "");
    return;
  }

  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const segments = url.pathname.split("/").filter(Boolean);

    if (segments[0] !== "api") {
      throw httpError(404, "Use /api endpoints");
    }

    if (req.method === "GET" && segments[1] === "health") {
      sendJson(res, 200, { ok: true, app: "asset-dashboard", time: new Date().toISOString() });
      return;
    }

    if (req.method === "GET" && segments[1] === "summary") {
      sendJson(res, 200, await buildSummary(url.searchParams));
      return;
    }

    if (req.method === "POST" && segments[1] === "quotes" && segments[2] === "refresh") {
      const payload = await readJson(req);
      sendJson(res, 200, { results: await refreshQuotes(payload.ids || []) });
      return;
    }

    if (req.method === "POST" && segments[1] === "instruments" && segments[3] === "refresh") {
      sendJson(res, 200, { results: await refreshQuotes([segments[2]]) });
      return;
    }

    if (req.method === "GET" && segments[1] === "export") {
      if (segments[2] === "csv" && segments[3]) {
        const tableName = segments[3];
        if (!TABLES[tableName]) throw httpError(404, `Unknown table: ${tableName}`);
        const rows = await readTable(tableName);
        const csv = objectsToCsv(rows, TABLES[tableName].fields);
        sendText(res, 200, csv, "text/csv; charset=utf-8");
        return;
      }
      await handleExport(res);
      return;
    }

    if (req.method === "POST" && segments[1] === "import") {
      await handleImport(req, res);
      return;
    }

    await handleTableRequest(req, res, segments[1], segments[2]);
  } catch (error) {
    const status = error.status || 500;
    sendJson(res, status, { error: error.message || "Internal server error" });
  }
}

http.createServer(requestHandler).listen(PORT, () => {
  console.log(`Asset dashboard API listening on http://localhost:${PORT}`);
});
