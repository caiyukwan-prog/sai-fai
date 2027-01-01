(function () {
  const CFG = window.SAIFAI_CONFIG || {};
  const DATA_URL = CFG.dataUrl || "";
  const HK = "Asia/Hong_Kong";
  const THEME_KEY = "saifai-theme";

  const app = document.getElementById("app");
  const state = {
    view: "boot",
    error: "",
    entries: [],
    data: null,
    fetchedAt: null,
    periodKind: "month", // month | week | lastWeek | all
    monthKey: "",
    flow: "overview", // overview | expense | income
    listType: "全部", // 全部 | 支出 | 收入
    filterCat: "全部",
    search: "",
    selectedDay: "",
    expandedId: "",
    pickerOpen: false,
    theme: "dark",
  };

  function pad(n) { return String(n).padStart(2, "0"); }

  function hkParts(date) {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: HK, year: "numeric", month: "2-digit", day: "2-digit",
      weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
    });
    return Object.fromEntries(
      fmt.formatToParts(date || new Date()).filter((p) => p.type !== "literal").map((p) => [p.type, p.value])
    );
  }

  function hkYmd(date) {
    const p = hkParts(date || new Date());
    return p.year + "-" + p.month + "-" + p.day;
  }

  function parseYmd(ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d, 4, 0, 0));
  }

  function addDays(ymd, days) {
    const dt = parseYmd(ymd);
    dt.setUTCDate(dt.getUTCDate() + days);
    return hkYmd(dt);
  }

  function startOfWeekMonday(ymd) {
    const map = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
    const probe = new Date(ymd + "T12:00:00+08:00");
    const hkWd = new Intl.DateTimeFormat("en-US", { timeZone: HK, weekday: "short" }).format(probe);
    return addDays(ymd, -map[hkWd]);
  }

  function monthStart(ym) { return ym + "-01"; }

  function monthEnd(ym) {
    const [y, m] = ym.split("-").map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return ym + "-" + pad(last);
  }

  function shiftMonth(ym, delta) {
    let y = Number(ym.slice(0, 4));
    let m = Number(ym.slice(5, 7)) + delta;
    while (m < 1) { m += 12; y -= 1; }
    while (m > 12) { m -= 12; y += 1; }
    return y + "-" + pad(m);
  }

  function monthLabel(ym) {
    return Number(ym.slice(0, 4)) + "年" + Number(ym.slice(5, 7)) + "月";
  }

  function weekdayLong(ymd) {
    const probe = new Date(ymd + "T12:00:00+08:00");
    return new Intl.DateTimeFormat("zh-HK", { timeZone: HK, weekday: "long" }).format(probe);
  }

  function dayHeading(ymd, today) {
    const md = Number(ymd.slice(5, 7)) + "月" + Number(ymd.slice(8, 10)) + "日";
    const wd = weekdayLong(ymd);
    if (ymd === today) return "今日 · " + md + " " + wd;
    if (ymd === addDays(today, -1)) return "昨日 · " + md + " " + wd;
    return md + " " + wd;
  }

  function money(n) {
    const v = Number(n) || 0;
    const frac = Math.abs(v % 1) > 0.001;
    return v.toLocaleString("en-HK", {
      minimumFractionDigits: frac ? 2 : 0,
      maximumFractionDigits: 2,
    });
  }

  function signedMoney(n, withHk) {
    const v = Number(n) || 0;
    const sign = v > 0 ? "+" : v < 0 ? "−" : "";
    return sign + (withHk ? "HK$" : "$") + money(Math.abs(v));
  }

  function heroMoney(flow, sums) {
    if (flow === "expense") return { prefix: "−HK$", value: sums.expense, cls: "" };
    if (flow === "income") return { prefix: "+HK$", value: sums.income, cls: sums.income ? "pos" : "" };
    if (sums.net > 0) return { prefix: "+HK$", value: sums.net, cls: "pos" };
    if (sums.net < 0) return { prefix: "−HK$", value: Math.abs(sums.net), cls: "neg" };
    return { prefix: "HK$", value: 0, cls: "" };
  }

  function displayCategory(cat) {
    if (!cat || cat === "其他") return "其他（助教出糧）";
    return cat;
  }

  function entryAmount(e) {
    const hkd = e.amount_hkd;
    if (hkd !== null && hkd !== undefined && hkd !== "") return Number(hkd) || 0;
    return Number(e.amount) || 0;
  }

  function entryTitle(e) {
    return e.merchant || e.description || displayCategory(e.category) || (e.type === "收入" ? "收入" : "消費");
  }

  function fmtHK(d) {
    return new Intl.DateTimeFormat("zh-HK", {
      timeZone: HK, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(d);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isUsable(e) {
    if (!e || !e.date) return false;
    if (e.status != null && e.status !== "" && e.status !== "正常") return false;
    if (e.account && e.account !== "日常") return false;
    return e.type === "支出" || e.type === "收入";
  }

  function usableEntries() {
    return state.entries.filter(isUsable);
  }

  function todayYmd() { return hkYmd(); }

  function currentMonthKey() { return todayYmd().slice(0, 7); }

  function availableMonths(entries) {
    const set = new Set(entries.map((e) => String(e.date).slice(0, 7)));
    set.add(currentMonthKey());
    return [...set].filter(Boolean).sort();
  }

  function periodRange() {
    const today = todayYmd();
    if (state.periodKind === "all") {
      const dates = usableEntries().map((e) => e.date).sort();
      return {
        from: dates[0] || today,
        to: dates[dates.length - 1] || today,
        label: "全部紀錄",
        short: "全部",
      };
    }
    if (state.periodKind === "week") {
      const from = startOfWeekMonday(today);
      return { from, to: today, label: "今個星期", short: "今個星期" };
    }
    if (state.periodKind === "lastWeek") {
      const thisFrom = startOfWeekMonday(today);
      const from = addDays(thisFrom, -7);
      const to = addDays(thisFrom, -1);
      return { from, to, label: "上星期", short: "上星期" };
    }
    const ym = state.monthKey || currentMonthKey();
    const from = monthStart(ym);
    const end = monthEnd(ym);
    const to = ym === currentMonthKey() && end > today ? today : end;
    return { from, to: end, displayTo: to, label: monthLabel(ym), short: monthLabel(ym), monthKey: ym };
  }

  function inRange(e, from, to) {
    return e.date >= from && e.date <= to;
  }

  function sumType(entries, type) {
    let t = 0;
    for (const e of entries) if (e.type === type) t += entryAmount(e);
    return t;
  }

  function summarize(entries) {
    const expense = sumType(entries, "支出");
    const income = sumType(entries, "收入");
    return {
      expense,
      income,
      net: income - expense,
      count: entries.length,
      expenseCount: entries.filter((e) => e.type === "支出").length,
      incomeCount: entries.filter((e) => e.type === "收入").length,
    };
  }

  function flowEntries(entries) {
    if (state.flow === "expense") return entries.filter((e) => e.type === "支出");
    if (state.flow === "income") return entries.filter((e) => e.type === "收入");
    return entries;
  }

  function categoryRows(entries) {
    const map = new Map();
    for (const e of entries) {
      const key = displayCategory(e.category || "其他");
      const row = map.get(key) || { category: key, total: 0, count: 0, type: e.type };
      row.total += entryAmount(e);
      row.count += 1;
      if (row.type !== e.type) row.type = "mixed";
      map.set(key, row);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }

  function daysBetween(from, to) {
    const out = [];
    let cur = from;
    while (cur <= to) {
      out.push(cur);
      cur = addDays(cur, 1);
      if (out.length > 400) break;
    }
    return out;
  }

  function dailySeries(entries, from, to) {
    const map = new Map();
    for (const d of daysBetween(from, to)) map.set(d, { date: d, expense: 0, income: 0 });
    for (const e of entries) {
      const row = map.get(e.date);
      if (!row) continue;
      if (e.type === "收入") row.income += entryAmount(e);
      else row.expense += entryAmount(e);
    }
    return [...map.values()];
  }

  function monthlySeries(all) {
    const months = availableMonths(all).filter((ym) => ym <= currentMonthKey() || all.some((e) => String(e.date).startsWith(ym)));
    return months.map((ym) => {
      const rows = all.filter((e) => String(e.date).startsWith(ym));
      const s = summarize(rows);
      return { monthKey: ym, label: Number(ym.slice(5, 7)) + "月", expense: s.expense, income: s.income, count: s.count };
    });
  }

  function matchesSearch(e, q) {
    if (!q) return true;
    const needle = q.trim().toLowerCase();
    if (!needle) return true;
    const cat = displayCategory(e.category || "其他");
    const amt = String(entryAmount(e));
    const amtFmt = money(entryAmount(e));
    const hay = [e.merchant, e.description, e.category, cat, e.id, e.type, amt, amtFmt, "hk$" + amtFmt, "$" + amtFmt]
      .map((x) => String(x || "").toLowerCase())
      .join(" ");
    return hay.indexOf(needle) >= 0;
  }

  function listEntries(periodEntries) {
    let rows = periodEntries.slice();
    if (state.selectedDay) rows = rows.filter((e) => e.date === state.selectedDay);
    if (state.listType === "支出" || state.listType === "收入") rows = rows.filter((e) => e.type === state.listType);
    if (state.filterCat !== "全部") rows = rows.filter((e) => displayCategory(e.category || "其他") === state.filterCat);
    if (state.search) rows = rows.filter((e) => matchesSearch(e, state.search));
    rows.sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id)));
    return rows;
  }

  function incomeEmptyNote(feedHasIncome, periodIncomeCount) {
    if (periodIncomeCount > 0) return "";
    if (!feedHasIncome) return "資料源暫未同步收入記錄";
    return "呢段時間未有收入";
  }

  function applyTheme(theme) {
    state.theme = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", state.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", state.theme === "light" ? "#f4f7fb" : "#07111f");
    try { localStorage.setItem(THEME_KEY, state.theme); } catch (err) {}
  }

  function withBust(url) {
    return url + (url.indexOf("?") >= 0 ? "&" : "?") + "t=" + Date.now();
  }

  function loadJsonp(url) {
    return new Promise((resolve, reject) => {
      const cb = "washfeiCb" + Date.now() + Math.floor(Math.random() * 1000);
      const script = document.createElement("script");
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("讀取逾時，請再試一次。"));
      }, 20000);
      function cleanup() {
        clearTimeout(timer);
        try { delete window[cb]; } catch (err) { window[cb] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      window[cb] = (data) => {
        cleanup();
        resolve(data);
      };
      script.onerror = () => {
        cleanup();
        reject(new Error("讀唔到最新日常紀錄。"));
      };
      script.src = withBust(url) + "&callback=" + encodeURIComponent(cb);
      document.head.appendChild(script);
    });
  }

  async function fetchFeed(url) {
    try {
      const ctrl = new AbortController();
      const killer = setTimeout(() => ctrl.abort(), 12000);
      let res;
      try {
        res = await fetch(withBust(url), { cache: "no-store", redirect: "follow", signal: ctrl.signal });
      } finally {
        clearTimeout(killer);
      }
      if (!res.ok) throw new Error("讀唔到最新日常紀錄（" + res.status + "）。");
      return await res.json();
    } catch (err) {
      return await loadJsonp(url);
    }
  }

  async function loadData() {
    state.view = "loading";
    state.error = "";
    render();
    try {
      if (!DATA_URL) throw new Error("未設定資料來源。");
      const data = await fetchFeed(DATA_URL);
      if (!data || data.ok === false || !Array.isArray(data.entries)) throw new Error("最新資料格式唔啱。");
      state.entries = data.entries;
      state.data = data;
      state.fetchedAt = new Date();
      if (!state.monthKey) state.monthKey = currentMonthKey();
      state.view = "ready";
    } catch (err) {
      state.view = "error";
      state.error = err.message || "讀取失敗";
    }
    render();
  }

  function setPeriod(kind, monthKey) {
    state.periodKind = kind;
    if (monthKey) state.monthKey = monthKey;
    state.selectedDay = "";
    state.expandedId = "";
    state.pickerOpen = false;
    render();
  }

  function setFlow(flow) {
    state.flow = flow;
    state.listType = flow === "expense" ? "支出" : flow === "income" ? "收入" : "全部";
    state.filterCat = "全部";
    render();
  }

  function renderLoading() {
    app.innerHTML = `
      <div class="state">
        <div class="state-card">
          <div class="spinner"></div>
          <h2>載入緊</h2>
          <p>而家讀緊最新嘅日常收支。</p>
        </div>
      </div>`;
  }

  function renderError() {
    app.innerHTML = `
      <div class="state">
        <div class="state-card">
          <h2>暫時睇唔到</h2>
          <p>${escapeHtml(state.error || "未知錯誤")}</p>
          <button class="primary" id="retryBtn">再試一次</button>
        </div>
      </div>`;
    document.getElementById("retryBtn").onclick = () => loadData();
  }

  function kpiFor(kind) {
    const today = todayYmd();
    const all = usableEntries();
    let from, to;
    if (kind === "week") {
      from = startOfWeekMonday(today);
      to = today;
    } else if (kind === "lastWeek") {
      const thisFrom = startOfWeekMonday(today);
      from = addDays(thisFrom, -7);
      to = addDays(thisFrom, -1);
    } else {
      const prev = shiftMonth(currentMonthKey(), -1);
      from = monthStart(prev);
      to = monthEnd(prev);
    }
    return summarize(all.filter((e) => inRange(e, from, to)));
  }

  function renderTxList(periodEntries) {
    const today = todayYmd();
    const rows = listEntries(periodEntries);
    const groups = [];
    for (const e of rows) {
      if (!groups.length || groups[groups.length - 1].date !== e.date) {
        groups.push({ date: e.date, items: [e], expense: 0, income: 0 });
      } else {
        groups[groups.length - 1].items.push(e);
      }
      const g = groups[groups.length - 1];
      if (e.type === "收入") g.income += entryAmount(e);
      else g.expense += entryAmount(e);
    }

    if (!groups.length) {
      let msg = "呢段時間未有符合嘅紀錄";
      if (state.listType === "收入" || state.flow === "income") {
        msg = incomeEmptyNote(usableEntries().some((e) => e.type === "收入"), 0) || msg;
        if (periodEntries.some((e) => e.type === "收入") && (state.search || state.filterCat !== "全部" || state.selectedDay)) {
          msg = "呢段時間未有符合嘅收入紀錄";
        } else if (!periodEntries.some((e) => e.type === "收入")) {
          msg = incomeEmptyNote(usableEntries().some((e) => e.type === "收入"), 0);
        }
      } else if (state.listType === "支出" && !periodEntries.some((e) => e.type === "支出")) {
        msg = "呢段時間未有支出";
      }
      return `<p class="empty">${escapeHtml(msg)}</p>`;
    }

    return groups.map((g) => {
      const bits = [];
      if (g.expense) bits.push("−$" + money(g.expense));
      if (g.income) bits.push("+$" + money(g.income));
      return `
        <div class="day-head"><span>${escapeHtml(dayHeading(g.date, today))}</span><span>${bits.join(" · ") || "$0"}</span></div>
        ${g.items.map((e) => {
          const income = e.type === "收入";
          const open = state.expandedId === e.id;
          const cat = displayCategory(e.category || "其他");
          const sub = [cat, e.description && e.merchant ? e.description : ""].filter(Boolean).join(" · ");
          return `
            <div class="tx">
              <button class="tx-row" data-id="${escapeHtml(e.id)}" aria-expanded="${open ? "true" : "false"}">
                <div class="tx-ico ${income ? "income" : "expense"}">${income ? "收" : "支"}</div>
                <div class="tx-main">
                  <div class="tx-title">${escapeHtml(entryTitle(e))}</div>
                  <div class="tx-sub">${escapeHtml(sub)}</div>
                </div>
                <div class="tx-amt ${income ? "income" : "expense"}">${income ? "+" : "−"}$${money(entryAmount(e))}</div>
              </button>
              ${open ? `
                <div class="tx-detail">
                  <div><span>日期</span><strong>${escapeHtml(e.date)} · ${escapeHtml(weekdayLong(e.date))}</strong></div>
                  <div><span>類型</span><strong>${escapeHtml(e.type)}</strong></div>
                  <div><span>分類</span><strong>${escapeHtml(cat)}</strong></div>
                  <div><span>商戶</span><strong>${escapeHtml(e.merchant || "—")}</strong></div>
                  <div><span>說明</span><strong>${escapeHtml(e.description || "—")}</strong></div>
                  <div><span>金額</span><strong>${income ? "+" : "−"}HK$${money(entryAmount(e))}</strong></div>
                  <div><span>編號</span><strong>${escapeHtml(e.id || "—")}</strong></div>
                </div>` : ""}
            </div>`;
        }).join("")}`;
    }).join("");
  }

  function renderReady() {
    const today = todayYmd();
    const all = usableEntries();
    const feedHasIncome = all.some((e) => e.type === "收入");
    const range = periodRange();
    const periodEntries = all.filter((e) => inRange(e, range.from, range.to));
    const sums = summarize(periodEntries);
    const focused = flowEntries(periodEntries);
    const months = availableMonths(all);
    const prevMonth = shiftMonth(currentMonthKey(), -1);
    const currentEmpty = state.periodKind === "month" && state.monthKey === currentMonthKey()
      && !all.some((e) => String(e.date).startsWith(currentMonthKey()));
    const prevHasData = all.some((e) => String(e.date).startsWith(prevMonth));

    const chartFrom = state.periodKind === "all" ? range.from : range.from;
    const chartTo = state.periodKind === "month"
      ? (range.monthKey === currentMonthKey() ? today : range.to)
      : range.to;
    const daily = state.periodKind === "all" ? [] : dailySeries(periodEntries, chartFrom, chartTo);
    const trend = monthlySeries(all);
    const maxDay = Math.max(1, ...daily.map((d) => Math.max(d.expense, d.income)));
    const maxTrend = Math.max(1, ...trend.map((d) => Math.max(d.expense, d.income)));

    const showIncomeCats = state.flow === "income" || (state.flow === "overview" && state.listType === "收入");
    const showBothCats = state.flow === "overview" && state.listType === "全部" && sums.incomeCount > 0;
    const expenseCats = categoryRows(periodEntries.filter((e) => e.type === "支出"));
    const incomeCats = categoryRows(periodEntries.filter((e) => e.type === "收入"));
    const cats = showIncomeCats ? incomeCats : expenseCats;
    const catKind = showIncomeCats ? "income" : "expense";
    const catTotal = cats.reduce((s, r) => s + r.total, 0) || 1;
    const maxCat = Math.max(1, ...cats.map((x) => x.total));
    const incomeCatTotal = incomeCats.reduce((s, r) => s + r.total, 0) || 1;
    const maxIncomeCat = Math.max(1, ...incomeCats.map((x) => x.total));

    const chipCats = ["全部"].concat([...new Set(
      (state.listType === "全部" ? periodEntries : periodEntries.filter((e) => e.type === state.listType))
        .map((e) => displayCategory(e.category || "其他"))
    )]);

    const selectedDaily = daily.find((d) => d.date === state.selectedDay);
    const weekK = kpiFor("week");
    const lastWeekK = kpiFor("lastWeek");
    const lastMonthK = kpiFor("lastMonth");

    const meta = state.data || {};
    const genDate = meta.generated_at ? new Date(meta.generated_at) : null;
    const genLabel = genDate && !isNaN(genDate) ? fmtHK(genDate) : "未知";
    const genDay = genDate && !isNaN(genDate) ? hkYmd(genDate) : "";
    const staleDays = genDay && genDay < today ? Math.round((parseYmd(today) - parseYmd(genDay)) / 86400000) : 0;

    const monthIdx = months.indexOf(state.monthKey);
    const canPrev = state.periodKind === "month" ? monthIdx > 0 : true;
    const canNext = state.periodKind === "month" ? monthIdx >= 0 && monthIdx < months.length - 1 : state.periodKind !== "month";

    const heroBits = heroMoney(state.flow, sums);
    const heroLabel = state.flow === "expense" ? "支出" : state.flow === "income" ? "收入" : "結餘";
    const dailyHasValue = daily.some((d) => d.expense || d.income);
    const peakScore = (d) => state.flow === "income" ? d.income : state.flow === "expense" ? d.expense : (d.expense + d.income);
    const peakDay = daily.reduce((best, d) => (!best || peakScore(d) > peakScore(best) ? d : best), null);
    const heroCount = state.flow === "expense" ? sums.expenseCount : state.flow === "income" ? sums.incomeCount : sums.count;
    const incomeNote = incomeEmptyNote(feedHasIncome, sums.incomeCount);

    const periodCaption = state.periodKind === "month"
      ? range.from.slice(5).replace("-", "/") + " – " + range.to.slice(5).replace("-", "/")
      : range.from.slice(5).replace("-", "/") + " – " + range.to.slice(5).replace("-", "/");

    app.innerHTML = `
      <div class="topbar">
        <div class="brand">
          <div class="logo">$</div>
          <div>
            <h1>${escapeHtml(CFG.appName || "洗費")}</h1>
            <p>資料更新於 ${escapeHtml(genLabel)}（香港時間）</p>
          </div>
        </div>
        <div class="top-actions">
          <button class="icon-btn" id="themeBtn" title="轉換外觀" aria-label="轉換外觀">${state.theme === "dark" ? "☀" : "☾"}</button>
          <button class="icon-btn" id="refreshBtn" title="更新" aria-label="更新">↻</button>
        </div>
      </div>

      ${staleDays > 0 ? `<p class="stale-note">呢份資料係 ${escapeHtml(genDay)} 嘅，之後可能有新紀錄未包括。</p>` : ""}

      <div class="period-nav">
        <button class="nav-btn" id="prevPeriod" aria-label="上一段時間" ${canPrev ? "" : "disabled"}>‹</button>
        <button class="period-label" id="openPicker" aria-haspopup="dialog">
          <strong>${escapeHtml(range.label)}</strong>
          <span>${escapeHtml(periodCaption)}</span>
        </button>
        <button class="nav-btn" id="nextPeriod" aria-label="下一段時間" ${canNext ? "" : "disabled"}>›</button>
      </div>

      <div class="pills" id="periodPills">
        <button class="pill ${state.periodKind === "month" && state.monthKey === currentMonthKey() ? "active" : ""}" data-period="month" data-month="${currentMonthKey()}">今個月</button>
        <button class="pill ${state.periodKind === "month" && state.monthKey === prevMonth ? "active" : ""}" data-period="month" data-month="${prevMonth}">上個月</button>
        <button class="pill ${state.periodKind === "week" ? "active" : ""}" data-period="week">今個星期</button>
        <button class="pill ${state.periodKind === "lastWeek" ? "active" : ""}" data-period="lastWeek">上星期</button>
        <button class="pill ${state.periodKind === "all" ? "active" : ""}" data-period="all">全部</button>
      </div>

      ${currentEmpty && prevHasData ? `
        <button class="jump-banner" id="jumpPrevMonth">
          <div>
            <strong>今個月未有紀錄</strong>
            <span>可以即刻睇返之前嘅收支</span>
          </div>
          <em>睇返上個月（${escapeHtml(monthLabel(prevMonth))}）</em>
        </button>` : ""}

      <div class="layout">
        <div class="col-main">
          <section class="hero">
            <div class="kicker"><span>${escapeHtml(range.label)} · ${heroLabel}</span><span>${heroCount} 筆</span></div>
            <div class="amount ${heroBits.cls}"><span class="currency">${heroBits.prefix}</span>${money(heroBits.value)}</div>
            <div class="flow-pair">
              <div class="flow-mini expense"><div class="k">支出</div><div class="v">−HK$${money(sums.expense)}</div></div>
              <div class="flow-mini income"><div class="k">收入</div><div class="v">+HK$${money(sums.income)}</div></div>
            </div>
            ${incomeNote ? `<p class="hero-note">${escapeHtml(incomeNote)}</p>` : ""}
            <div class="seg" id="flowSeg">
              <button data-flow="overview" class="${state.flow === "overview" ? "active" : ""}">總覽</button>
              <button data-flow="expense" class="${state.flow === "expense" ? "active" : ""}">支出</button>
              <button data-flow="income" class="${state.flow === "income" ? "active" : ""}">收入</button>
            </div>
            <div class="meta">
              <span>${escapeHtml(periodCaption)}</span>
              <span>淨收支 ${signedMoney(sums.net, true)}</span>
            </div>
          </section>

          <div class="grid3">
            <button class="stat ${state.periodKind === "week" ? "active" : ""}" data-period="week">
              <div class="k">今個星期</div>
              <div class="v">$${money(weekK.expense)}</div>
              <div class="s ${weekK.income ? "income" : ""}">${weekK.income ? "+" + money(weekK.income) : "支出"}</div>
            </button>
            <button class="stat ${state.periodKind === "lastWeek" ? "active" : ""}" data-period="lastWeek">
              <div class="k">上星期</div>
              <div class="v">$${money(lastWeekK.expense)}</div>
              <div class="s ${lastWeekK.income ? "income" : ""}">${lastWeekK.income ? "+" + money(lastWeekK.income) : "支出"}</div>
            </button>
            <button class="stat ${state.periodKind === "month" && state.monthKey === prevMonth ? "active" : ""}" data-period="month" data-month="${prevMonth}">
              <div class="k">上個月</div>
              <div class="v">$${money(lastMonthK.expense)}</div>
              <div class="s ${lastMonthK.income ? "income" : ""}">${lastMonthK.income ? "+" + money(lastMonthK.income) : "支出"}</div>
            </button>
          </div>

          <section class="card">
            <h2>
              <span>${state.periodKind === "all" ? "每月走勢" : "每日收支"}</span>
              <span class="hint">${state.periodKind === "all" ? "撳月份切換" : dailyHasValue ? "撳柱睇當日" : "未有數據"}</span>
            </h2>
            ${state.periodKind === "all" ? `
              <div class="trend" id="trendChart">
                ${trend.map((m) => {
                  const eh = Math.max(3, Math.round((m.expense / maxTrend) * 100));
                  const ih = Math.max(m.income ? 3 : 2, Math.round((m.income / maxTrend) * 100));
                  const active = state.periodKind === "month" && state.monthKey === m.monthKey;
                  return `<button class="trend-col ${active ? "active" : ""}" data-month="${m.monthKey}" title="${monthLabel(m.monthKey)}">
                    <div class="trend-pair">
                      <div class="trend-bar exp" style="height:${eh}%"></div>
                      <div class="trend-bar inc" style="height:${ih}%"></div>
                    </div>
                    <div class="m">${escapeHtml(m.label)}</div>
                  </button>`;
                }).join("")}
              </div>
            ` : `
              <div class="chart-readout" id="chartReadout">
                ${selectedDaily
                  ? `<strong>${escapeHtml(dayHeading(selectedDaily.date, today))}</strong><span>支出 HK$${money(selectedDaily.expense)} · 收入 +HK$${money(selectedDaily.income)}</span>`
                  : dailyHasValue && peakDay
                    ? `<strong>最高一日 · ${escapeHtml(dayHeading(peakDay.date, today))}</strong><span>支出 HK$${money(peakDay.expense)} · 收入 +HK$${money(peakDay.income)}</span>`
                    : "呢段時間未有每日收支。"}
              </div>
              ${dailyHasValue ? `<div class="bars" id="dailyChart">
                ${daily.map((d) => {
                  const eh = d.expense ? Math.max(6, Math.round((d.expense / maxDay) * 100)) : 0;
                  const ih = d.income ? Math.max(6, Math.round((d.income / maxDay) * 100)) : 0;
                  const showInc = state.flow !== "expense";
                  const showExp = state.flow !== "income";
                  const dayNum = Number(d.date.slice(8, 10));
                  const lastDay = Number(daily[daily.length - 1].date.slice(8, 10));
                  const label = daily.length > 10 ? (dayNum === 1 || dayNum === lastDay || dayNum % 5 === 0 || d.date === today ? String(dayNum) : "") : String(dayNum);
                  return `<button class="bar-col ${d.date === today ? "today" : ""} ${state.selectedDay === d.date ? "selected" : ""}" data-day="${d.date}" title="${d.date}">
                    <div class="bar-stack">
                      ${showExp ? `<div class="bar exp" style="height:${eh}%;${eh ? "" : "opacity:0"}"></div>` : ""}
                      ${showInc ? `<div class="bar inc" style="height:${ih}%;${ih ? "" : "opacity:0"}"></div>` : ""}
                    </div>
                    <div class="d">${label}</div>
                  </button>`;
                }).join("")}
              </div>` : `<p class="empty">未有柱狀圖可以睇，轉去有紀錄嘅月份就得。</p>`}
            `}
            <div class="legend"><span class="exp"><i></i>支出</span><span class="inc"><i></i>收入</span></div>
          </section>

          ${state.periodKind !== "all" ? `
          <section class="card">
            <h2><span>每月比較</span><span class="hint">撳月份切換</span></h2>
            <div class="trend" id="trendChart">
              ${trend.map((m) => {
                const eh = Math.max(3, Math.round((m.expense / maxTrend) * 100));
                const ih = Math.max(m.income ? 3 : 2, Math.round((m.income / maxTrend) * 100));
                const active = state.periodKind === "month" && state.monthKey === m.monthKey;
                return `<button class="trend-col ${active ? "active" : ""}" data-month="${m.monthKey}">
                  <div class="trend-pair">
                    <div class="trend-bar exp" style="height:${eh}%"></div>
                    <div class="trend-bar inc" style="height:${ih}%"></div>
                  </div>
                  <div class="m">${escapeHtml(m.label)}</div>
                </button>`;
              }).join("")}
            </div>
            <div class="legend"><span class="exp"><i></i>支出</span><span class="inc"><i></i>收入</span></div>
          </section>` : ""}

          <section class="card">
            <h2>
              <span>分類</span>
              <span class="hint">${showBothCats ? "支出" : catKind === "income" ? "收入" : "支出"} · 撳一下篩選</span>
            </h2>
            <div id="catList">
              ${cats.length ? cats.map((row) => {
                const pct = Math.round((row.total / catTotal) * 100);
                return `<button class="cat-row ${state.filterCat === row.category ? "active" : ""}" data-cat="${escapeHtml(row.category)}">
                  <div class="cat-top">
                    <div class="cat-name">${escapeHtml(row.category)}</div>
                    <div class="cat-amt ${catKind}">${catKind === "income" ? "+" : ""}$${money(row.total)}</div>
                  </div>
                  <div class="cat-bar-track"><div class="cat-bar-fill ${catKind}" style="width:${Math.max(4, (row.total / maxCat) * 100)}%"></div></div>
                  <div class="cat-meta">${pct}% · ${row.count} 筆</div>
                </button>`;
              }).join("") : `<p class="empty">${state.flow === "income" || state.listType === "收入" ? escapeHtml(incomeNote || "呢段時間未有收入") : "呢段時間未有支出"}</p>`}
            </div>
          </section>
          ${showBothCats ? `
          <section class="card">
            <h2>
              <span>收入分類</span>
              <span class="hint">撳一下篩選</span>
            </h2>
            <div id="incomeCatList">
              ${incomeCats.map((row) => {
                const pct = Math.round((row.total / incomeCatTotal) * 100);
                return `<button class="cat-row ${state.filterCat === row.category ? "active" : ""}" data-cat="${escapeHtml(row.category)}">
                  <div class="cat-top">
                    <div class="cat-name">${escapeHtml(row.category)}</div>
                    <div class="cat-amt income">+$${money(row.total)}</div>
                  </div>
                  <div class="cat-bar-track"><div class="cat-bar-fill income" style="width:${Math.max(4, (row.total / maxIncomeCat) * 100)}%"></div></div>
                  <div class="cat-meta">${pct}% · ${row.count} 筆</div>
                </button>`;
              }).join("")}
            </div>
          </section>` : ""}
        </div>

        <div class="col-side">
          <section class="card">
            <h2><span>歷史紀錄</span><span class="hint">${listEntries(periodEntries).length} 筆</span></h2>
            <input class="search" id="searchBox" type="search" enterkeyhint="search" placeholder="搜尋商戶、說明、分類或金額" value="${escapeHtml(state.search)}" />
            <div class="type-seg" id="typeSeg">
              <button class="chip ${state.listType === "全部" ? "active" : ""}" data-type="全部">全部</button>
              <button class="chip ${state.listType === "支出" ? "active" : ""}" data-type="支出">支出</button>
              <button class="chip ${state.listType === "收入" ? "active" : ""}" data-type="收入">收入</button>
            </div>
            <div class="chips" id="chips">
              ${chipCats.map((ch) => `<button class="chip ${state.filterCat === ch ? "active" : ""}" data-cat="${escapeHtml(ch)}">${escapeHtml(ch)}</button>`).join("")}
            </div>
            ${state.selectedDay || state.filterCat !== "全部" || state.search ? `
              <div class="filter-note">
                <span>${state.selectedDay ? escapeHtml(dayHeading(state.selectedDay, today)) + " · " : ""}${state.filterCat !== "全部" ? escapeHtml(state.filterCat) : "已篩選"}</span>
                <button id="clearFilters">清除</button>
              </div>` : ""}
            <div id="txList">${renderTxList(periodEntries)}</div>
          </section>
        </div>
      </div>

      <p class="footer-note">日常賬收支 · 打開就會讀最新紀錄</p>

      ${state.pickerOpen ? `
        <div class="sheet-backdrop" id="pickerBackdrop">
          <div class="sheet" role="dialog" aria-label="揀月份">
            <h3>揀月份</h3>
            <button class="month-opt ${state.periodKind === "all" ? "active" : ""}" data-period="all">
              <div><strong>全部</strong><div class="sub">${all.length} 筆歷史紀錄</div></div>
              <span>${signedMoney(summarize(all).net, false)}</span>
            </button>
            ${months.slice().reverse().map((ym) => {
              const s = summarize(all.filter((e) => String(e.date).startsWith(ym)));
              const active = state.periodKind === "month" && state.monthKey === ym;
              return `<button class="month-opt ${active ? "active" : ""}" data-period="month" data-month="${ym}">
                <div><strong>${escapeHtml(monthLabel(ym))}</strong><div class="sub">${s.count} 筆 · 支出 $${money(s.expense)}</div></div>
                <span>${s.income ? "+" + money(s.income) : "$0"}</span>
              </button>`;
            }).join("")}
          </div>
        </div>` : ""}
    `;

    bindReady(periodEntries, months);
  }

  function bindReady(periodEntries, months) {
    const refreshBtn = document.getElementById("refreshBtn");
    if (refreshBtn) refreshBtn.onclick = () => loadData();
    const themeBtn = document.getElementById("themeBtn");
    if (themeBtn) themeBtn.onclick = () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
      render();
    };

    const openPicker = document.getElementById("openPicker");
    if (openPicker) openPicker.onclick = () => { state.pickerOpen = true; render(); };
    const backdrop = document.getElementById("pickerBackdrop");
    if (backdrop) {
      backdrop.onclick = (ev) => {
        if (ev.target === backdrop) { state.pickerOpen = false; render(); return; }
        const btn = ev.target.closest("[data-period]");
        if (!btn) return;
        setPeriod(btn.getAttribute("data-period"), btn.getAttribute("data-month") || state.monthKey);
      };
    }

    const prevBtn = document.getElementById("prevPeriod");
    const nextBtn = document.getElementById("nextPeriod");
    if (prevBtn) prevBtn.onclick = () => {
      if (state.periodKind !== "month") {
        setPeriod("month", shiftMonth(currentMonthKey(), -1));
        return;
      }
      const idx = months.indexOf(state.monthKey);
      if (idx > 0) setPeriod("month", months[idx - 1]);
    };
    if (nextBtn) nextBtn.onclick = () => {
      if (state.periodKind !== "month") {
        setPeriod("month", currentMonthKey());
        return;
      }
      const idx = months.indexOf(state.monthKey);
      if (idx >= 0 && idx < months.length - 1) setPeriod("month", months[idx + 1]);
    };

    const jump = document.getElementById("jumpPrevMonth");
    if (jump) jump.onclick = () => setPeriod("month", shiftMonth(currentMonthKey(), -1));

    document.querySelectorAll("[data-period]").forEach((el) => {
      if (el.closest("#pickerBackdrop")) return;
      el.addEventListener("click", () => {
        setPeriod(el.getAttribute("data-period"), el.getAttribute("data-month") || state.monthKey);
      });
    });

    const flowSeg = document.getElementById("flowSeg");
    if (flowSeg) flowSeg.onclick = (ev) => {
      const btn = ev.target.closest("button[data-flow]");
      if (!btn) return;
      setFlow(btn.getAttribute("data-flow"));
    };

    const dailyChart = document.getElementById("dailyChart");
    if (dailyChart) dailyChart.onclick = (ev) => {
      const btn = ev.target.closest("[data-day]");
      if (!btn) return;
      const day = btn.getAttribute("data-day");
      state.selectedDay = state.selectedDay === day ? "" : day;
      state.expandedId = "";
      render();
    };

    document.querySelectorAll("#trendChart [data-month]").forEach((btn) => {
      btn.onclick = () => setPeriod("month", btn.getAttribute("data-month"));
    });

    function bindCatFilter(root) {
      if (!root) return;
      root.onclick = (ev) => {
        const btn = ev.target.closest("[data-cat]");
        if (!btn) return;
        const cat = btn.getAttribute("data-cat");
        state.filterCat = state.filterCat === cat ? "全部" : cat;
        render();
        const list = document.getElementById("txList");
        if (list) list.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    }
    bindCatFilter(document.getElementById("catList"));
    bindCatFilter(document.getElementById("incomeCatList"));

    const typeSeg = document.getElementById("typeSeg");
    if (typeSeg) typeSeg.onclick = (ev) => {
      const btn = ev.target.closest("[data-type]");
      if (!btn) return;
      state.listType = btn.getAttribute("data-type");
      state.filterCat = "全部";
      render();
    };

    const chips = document.getElementById("chips");
    if (chips) chips.onclick = (ev) => {
      const btn = ev.target.closest("[data-cat]");
      if (!btn) return;
      state.filterCat = btn.getAttribute("data-cat");
      render();
    };

    const searchBox = document.getElementById("searchBox");
    if (searchBox) {
      searchBox.addEventListener("input", () => {
        state.search = searchBox.value;
        const list = document.getElementById("txList");
        if (list) list.innerHTML = renderTxList(periodEntries);
        bindTxRows();
        const hint = document.querySelector(".col-side .card h2 .hint");
        if (hint) hint.textContent = listEntries(periodEntries).length + " 筆";
      });
    }

    const clearFilters = document.getElementById("clearFilters");
    if (clearFilters) clearFilters.onclick = () => {
      state.selectedDay = "";
      state.filterCat = "全部";
      state.search = "";
      render();
    };

    bindTxRows();
  }

  function bindTxRows() {
    document.querySelectorAll(".tx-row").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-id");
        state.expandedId = state.expandedId === id ? "" : id;
        const list = document.getElementById("txList");
        const range = periodRange();
        const periodEntries = usableEntries().filter((e) => inRange(e, range.from, range.to));
        if (list) {
          list.innerHTML = renderTxList(periodEntries);
          bindTxRows();
        }
      };
    });
  }

  function render() {
    if (state.view === "loading" || state.view === "boot") return renderLoading();
    if (state.view === "error") return renderError();
    return renderReady();
  }

  try {
    const saved = localStorage.getItem(THEME_KEY);
    applyTheme(saved === "light" ? "light" : "dark");
  } catch (err) {
    applyTheme("dark");
  }

  if (!state.monthKey) state.monthKey = currentMonthKey();
  loadData();
})();
