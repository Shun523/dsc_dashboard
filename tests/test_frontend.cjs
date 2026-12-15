// このファイルの役割：ブラウザの描画とタイマーの最低限の代役で、更新・欠測・復帰の動きを確認します。
// Node.jsの標準機能だけを使います。実ブラウザでの見た目の確認を置き換えるものではありません。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

class Element {
  constructor(tag = "div") {
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.classes = new Set();
    this.classList = {
      add: (value) => this.classes.add(value), remove: (value) => this.classes.delete(value),
      toggle: (value, force) => force ? this.classes.add(value) : this.classes.delete(value),
      contains: (value) => this.classes.has(value),
    };
    this.listeners = {};
    this.attributes = {};
  }
  addEventListener(event, callback) { this.listeners[event] = callback; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() { return (this.text || "") + this.children.map((child) => child.textContent).join(" "); }
  set innerHTML(value) { throw new Error("APIのデータをHTMLとして扱ってはいけません"); }
  appendChild(child) { this.children.push(child); }
  replaceChildren(child) { this.text = ""; this.children = child.tag === "fragment" ? child.children : [child]; }
}

function browser(config = {}) {
  const events = new Map();
  const timers = new Map();
  const summary = new Element();
  const status = new Element();
  const charts = new Element();
  const locations = [];
  let nextTimer = 0;
  const context = vm.createContext({
    window: {
      DASHBOARD_CONFIG: { timezone: "Asia/Tokyo", panelFetchTimeoutSeconds: 10 },
      HYDROPONICS_CONFIG: { summaryUrl: "/apps/hydroponics/api/summary",
        historyUrl: "/apps/hydroponics/api/history", refreshSeconds: 60,
        fetchTimeoutSeconds: 10, idleReturnSeconds: 0, ...config },
      location: { assign: (url) => locations.push(url) },
    },
    document: {
      createElement: (tag) => new Element(tag), createDocumentFragment: () => new Element("fragment"),
      getElementById: (id) => ({ summary, charts })[id] || status,
      addEventListener: (event, callback) => events.set(event, callback),
    },
    AbortController, console: { error() {} },
    setTimeout: (callback, delay) => { const id = ++nextTimer; timers.set(id, { callback, delay }); return id; },
    clearTimeout: (id) => timers.delete(id), setInterval() {},
  });
  function load(file) {
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"), context);
  }
  load("apps/hydroponics/static/summary.js");
  return { context, load, events, timers, summary, status, charts, locations };
}

// Chart.js の代役。new Chart(canvas, 設定) で作ったグラフを、設定と消したかどうかと一緒に記録する
function fakeChart() {
  const created = [];
  return { created, Chart: function (canvas, config) {
    Object.assign(this, { canvas, config, destroyed: false });
    this.destroy = () => { this.destroyed = true; };
    created.push(this);
  } };
}

// element の中にある、tag の要素をすべて集める（例: グラフのカードにある期間のボタン）
function findAll(element, tag) {
  return element.children.flatMap((child) => [...(child.tag === tag ? [child] : []), ...findAll(child, tag)]);
}

// 画面を開いたときの処理（DOMContentLoaded）が、fetch の結果を受け取り終わるまで待つ
function settle() {
  return new Promise((resolve) => setImmediate(resolve));
}

function sample() {
  return {
    measured_at: "2026-10-14T14:30:00+09:00", stale: false, overall: "system",
    actions: [{ text: "センサーを確認してください" }],
    items: [
      { metric: "water_temp", label: "液温", value: 20.56, unit: "℃", status: "ok" },
      { metric: "ec", label: "EC", value: 1.234, unit: "mS/cm", status: "ok" },
      { metric: "water_level", label: "水位", value: 99.9, unit: "cm", status: "stale",
        measured_at: "2026-10-14T11:20:00+09:00" },
    ],
  };
}

test("要約はECの桁を合わせ、欠測の古い値を表示しない", () => {
  const { context, summary } = browser();
  context.window.renderHydroponicsSummary(summary, sample());
  assert.match(summary.textContent, /20\.6 ℃/);
  assert.match(summary.textContent, /1\.23 mS\/cm/);
  assert.match(summary.textContent, /欠測（11:20より更新なし）/);
  assert.doesNotMatch(summary.textContent, /99\.9/);
});

test("未計測を正常として表示せず、危険な文字列もHTMLとして解釈しない", () => {
  const { context, summary } = browser();
  context.window.renderHydroponicsSummary(summary, { ...sample(), measured_at: null });
  assert.match(summary.textContent, /まだ計測データがありません/);
  assert.doesNotMatch(summary.textContent, /20\.6/);
  const data = sample();
  data.actions[0].text = '<img src=x onerror="alert(1)">';
  context.window.renderHydroponicsSummary(summary, data);
  assert.ok(summary.textContent.includes(data.actions[0].text));
});

test("生育段階は未計測でも表示し、設定の誤りはそのまま伝える", () => {
  const { context, summary } = browser();
  context.window.renderHydroponicsSummary(summary, { ...sample(), stage: { id: "growing", label: "本葉〜収穫" } });
  assert.match(summary.textContent, /生育段階：本葉〜収穫/);
  context.window.renderHydroponicsSummary(summary,
    { ...sample(), measured_at: null, stage: { id: "seedling", label: "発芽〜本葉" } });
  assert.match(summary.textContent, /生育段階：発芽〜本葉/);
  context.window.renderHydroponicsSummary(summary, { ...sample(), stage: { id: "seeding", label: null } });
  assert.match(summary.textContent, /生育段階：設定が正しくありません（HYDRO_STAGE=seeding）/);
  context.window.renderHydroponicsSummary(summary, sample());
  assert.doesNotMatch(summary.textContent, /生育段階/);
});

test("パネルは要約し、専用画面は全項目と全作業を表示する", () => {
  const { context, summary } = browser();
  const data = sample();
  data.actions = ["作業A", "作業B", "作業C"].map((text) => ({ text }));
  data.items.push({ metric: "humidity", label: "湿度", value: 50, unit: "%", status: "none" });
  data.items.push({ metric: "light", label: "照度", value: 500, unit: "lx", status: "none" });
  context.window.renderHydroponicsSummary(summary, data, { maxActions: 2, maxItems: 4 });
  assert.match(summary.textContent, /他 1件/);
  assert.doesNotMatch(summary.textContent, /作業C|照度/);
  context.window.renderHydroponicsSummary(summary, data);
  assert.match(summary.textContent, /作業C/);
  assert.match(summary.textContent, /照度/);
});

test("応答形式が壊れていたら前回の表示を残す", () => {
  const { context, summary } = browser();
  context.window.renderHydroponicsSummary(summary, sample());
  const before = summary.textContent;
  assert.throws(() => context.window.renderHydroponicsSummary(summary, { overall: "unexpected" }));
  assert.equal(summary.textContent, before);
});

test("パネルはアプリのAPIを読み、障害中も前回の表示を残し、回復でエラーを消す", async () => {
  const { context, load, summary, status } = browser();
  load("apps/dashboard/static/dashboard.js");
  const panel = new Element();
  panel.dataset = { panelId: "hydroponics", apiUrl: "/apps/hydroponics/api/summary" };
  panel.querySelector = (selector) => selector === ".panel-status" ? status : summary;
  context.registerPanel("hydroponics", (body, data) => context.window.renderHydroponicsSummary(body, data));
  const urls = [];
  context.fetch = async (url) => { urls.push(url); return { ok: true, json: async () => sample() }; };
  await context.refreshPanel(panel);
  const before = summary.textContent;
  context.fetch = async () => ({ ok: false, status: 503 });
  await context.refreshPanel(panel);
  assert.equal(summary.textContent, before);
  assert.ok(panel.classes.has("is-error"));
  assert.match(status.textContent, /最終更新/);
  assert.equal(urls[0], "/apps/hydroponics/api/summary");
  context.fetch = async () => ({ ok: true, json: async () => sample() });
  await context.refreshPanel(panel);
  assert.equal(status.textContent, "");
  assert.ok(!panel.classes.has("is-error"));
});

test("従来のパネルAPIも利用でき、応答がない場合はタイムアウトで失敗する", async () => {
  const { context, load, timers, summary, status } = browser();
  load("apps/dashboard/static/dashboard.js");
  const panel = new Element();
  panel.dataset.panelId = "message";
  panel.querySelector = (selector) => selector === ".panel-status" ? status : summary;
  context.registerPanel("message", (body, data) => { body.textContent = data.text; });
  let requested;
  context.fetch = (url, { signal }) => new Promise((resolve, reject) => {
    requested = url;
    signal.addEventListener("abort", () => reject(new Error("aborted")));
  });
  const refresh = context.refreshPanel(panel);
  [...timers.values()].find((timer) => timer.delay === 10000).callback();
  await refresh;
  assert.equal(requested, "/api/panels/message");
  assert.match(status.textContent, /データを取得できません/);
});

test("専用画面も取得失敗中に前回の計測値を残す", async () => {
  const { context, load, summary, status } = browser();
  load("apps/hydroponics/static/app.js");
  context.fetch = async () => ({ ok: true, json: async () => sample() });
  await context.refreshSummary();
  const before = summary.textContent;
  context.fetch = async () => ({ ok: false, status: 503 });
  await context.refreshSummary();
  assert.equal(summary.textContent, before);
  assert.match(status.textContent, /最終更新/);
});

test("ダッシュボードからの遷移では操作で復帰タイマーを延長し、3分後に戻る", () => {
  const { context, load, events, timers, locations } = browser({ idleReturnSeconds: 180, dashboardUrl: "/" });
  context.fetch = async () => ({ ok: true, json: async () => sample() });
  load("apps/hydroponics/static/app.js");
  events.get("DOMContentLoaded")();
  const first = [...timers].find(([, timer]) => timer.delay === 180000);
  assert.ok(first);
  events.get("pointerdown")();
  assert.ok(!timers.has(first[0]));
  [...timers.values()].find((timer) => timer.delay === 180000).callback();
  assert.deepEqual(locations, ["/"]);
});

test("直接専用画面を開いた場合は、自動復帰を設定しない", () => {
  const { context, load, events, timers, locations } = browser({ dashboardUrl: "/" });
  context.fetch = async () => ({ ok: true, json: async () => sample() });
  load("apps/hydroponics/static/app.js");
  events.get("DOMContentLoaded")();
  assert.ok(![...timers.values()].some((timer) => timer.delay === 180000));
  assert.deepEqual(locations, []);
});

test("専用画面を開くと、気温の24時間の履歴をグラフにする", async () => {
  const { context, load, events, charts } = browser();
  const { created, Chart } = fakeChart();
  context.window.Chart = Chart;
  const urls = [];
  const points = [{ t: "2026-12-15T09:00:00+09:00", v: 18.4 }, { t: "2026-12-15T09:05:00+09:00", v: 18.6 }];
  context.fetch = async (url) => {
    urls.push(url);
    return { ok: true, json: async () => url.includes("/history") ? points : sample() };
  };
  load("apps/hydroponics/static/app.js");
  events.get("DOMContentLoaded")();
  await settle();
  assert.ok(urls.includes("/apps/hydroponics/api/history?metric=air_temp&hours=24"));
  assert.match(charts.textContent, /気温/);
  const buttons = findAll(charts, "button");
  assert.deepEqual(buttons.map((b) => [b.textContent, b.attributes["aria-pressed"]]),
    [["24時間", "true"], ["1週間", "false"]]);
  assert.equal(created.length, 1);
  const { config } = created[0];
  assert.equal(config.type, "line");
  assert.equal(config.options.scales.x.type, "time");
  assert.equal(config.options.scales.x.time.unit, "hour");
  assert.deepEqual([...config.data.datasets[0].data].map((p) => [p.x, p.y]), [
    [Date.parse("2026-12-15T09:00:00+09:00"), 18.4], [Date.parse("2026-12-15T09:05:00+09:00"), 18.6],
  ]);
});

test("まだ値がない項目は、空のグラフではなく案内を出す", async () => {
  const { context, load, charts } = browser();
  const { created, Chart } = fakeChart();
  context.window.Chart = Chart;
  context.fetch = async () => ({ ok: true, json: async () => [] });
  load("apps/hydroponics/static/app.js");
  await context.showChart("water_temp", "液温", "℃");
  assert.equal(created.length, 0);
  assert.match(charts.textContent, /液温/);
  assert.match(charts.textContent, /まだデータがありません/);
});

test("「1週間」を押すと、168時間の履歴で描き直し、前のグラフは消す", async () => {
  const { context, load, charts } = browser();
  const { created, Chart } = fakeChart();
  context.window.Chart = Chart;
  const urls = [];
  context.fetch = async (url) => {
    urls.push(url);
    return { ok: true, json: async () => [{ t: "2026-12-15T09:00:00+09:00", v: url.endsWith("=168") ? 15 : 18 }] };
  };
  load("apps/hydroponics/static/app.js");
  await context.showChart("air_temp", "気温", "℃");
  const [day, week] = findAll(charts, "button");
  week.listeners.click();
  await settle();
  assert.equal(urls.at(-1), "/apps/hydroponics/api/history?metric=air_temp&hours=168");
  assert.deepEqual([day.attributes["aria-pressed"], week.attributes["aria-pressed"]], ["false", "true"]);
  assert.equal(created.length, 2);
  assert.equal(created[0].destroyed, true);
  assert.equal(created[1].destroyed, false);
  assert.equal(created[1].config.data.datasets[0].data[0].y, 15);
  assert.equal(created[1].config.options.scales.x.time.unit, "day"); // 1週間は、横軸に日付を出す
  assert.equal(findAll(charts, "canvas").length, 1);
});

test("続けて期間を押したとき、前に押した期間のデータが後から届いても、最後に押した期間で描く", async () => {
  const { context, load, charts } = browser();
  const { created, Chart } = fakeChart();
  context.window.Chart = Chart;
  load("apps/hydroponics/static/app.js");
  context.fetch = async () => ({ ok: true, json: async () => [{ t: "2026-12-15T09:00:00+09:00", v: 18 }] });
  await context.showChart("air_temp", "気温", "℃");
  // ここからは、届くのを止めておいて、好きな順に返す
  const waiting = [];
  context.fetch = (url) => new Promise((resolve) => waiting.push({ url, resolve }));
  const [day, week] = findAll(charts, "button");
  week.listeners.click();
  day.listeners.click();
  const reply = (index, value) => waiting[index].resolve({ ok: true, json: async () => [{ t: "2026-12-15T09:00:00+09:00", v: value }] });
  reply(1, 24); // 後に押した「24時間」が先に届く
  await settle();
  reply(0, 168); // 前に押した「1週間」が後から届く
  await settle();
  assert.deepEqual(waiting.map((w) => w.url.split("hours=")[1]), ["168", "24"]);
  assert.equal(created.at(-1).config.data.datasets[0].data[0].y, 24);
  assert.equal(findAll(charts, "canvas").length, 1);
  assert.equal(day.attributes["aria-pressed"], "true");
});

test("履歴を取得できないときや、Chart.jsを読み込めなかったときも、止まらずに案内を出す", async () => {
  const { context, load, charts } = browser();
  load("apps/hydroponics/static/app.js");
  // 履歴APIが失敗したとき
  context.window.Chart = fakeChart().Chart;
  context.fetch = async () => ({ ok: false, status: 503 });
  await context.showChart("air_temp", "気温", "℃");
  assert.match(charts.textContent, /グラフを表示できません/);
  // CDNに届かず Chart.js がないとき（要約の表示は summary.js だけで動くので、そちらは止まらない）
  delete context.window.Chart;
  context.fetch = async () => ({ ok: true, json: async () => [{ t: "2026-12-15T09:00:00+09:00", v: 18.4 }] });
  const before = charts.children.length;
  await context.showChart("humidity", "湿度", "%");
  assert.equal(charts.children.length, before + 1);
  assert.match(charts.children.at(-1).textContent, /グラフを表示できません/);
});

// ダッシュボードを、決めた時刻に開いたことにする（夜間 22:00〜07:00、一時復帰 5分）。
// advance(秒) で時刻を進めて時計の処理を動かし、touch() で画面を触ったことにする。
function dashboardAt(isoTime, config = {}) {
  const { context, load, events } = browser();
  Object.assign(context.window.DASHBOARD_CONFIG,
    { nightStart: "22:00", nightEnd: "07:00", nightWakeSeconds: 300, ...config });
  let now = Date.parse(isoTime);
  context.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  const body = new Element("body");
  const nightScreen = new Element();
  Object.assign(context.document, {
    body, querySelectorAll: () => [],
    querySelector: (selector) => selector === ".night-screen" ? nightScreen : null,
  });
  load("apps/dashboard/static/dashboard.js");
  events.get("DOMContentLoaded")();
  return {
    isNight: () => body.classes.has("night"),
    advance: (seconds) => { now += seconds * 1000; context.updateClock(); },
    touch: (eventName = "pointerdown") => events.get(eventName)(),
    tapNightScreen: () => nightScreen.listeners.click(),
  };
}

test("夜間表示は黒い画面のタップで通常の画面に戻り、操作がないまま5分たつと夜間表示に戻る", () => {
  const screen = dashboardAt("2026-12-11T23:00:00+09:00");
  assert.ok(screen.isNight());
  screen.tapNightScreen();
  assert.ok(!screen.isNight());
  screen.advance(299);
  assert.ok(!screen.isNight());
  screen.advance(1);
  assert.ok(screen.isNight());
});

for (const eventName of ["pointerdown", "pointermove", "keydown", "scroll"]) {
  test("夜間の一時復帰中は " + eventName + " のたびに5分を数え直す", () => {
    const screen = dashboardAt("2026-12-11T23:00:00+09:00");
    screen.tapNightScreen();
    screen.advance(240);
    screen.touch(eventName);
    screen.advance(240);
    assert.ok(!screen.isNight());
    screen.advance(60);
    assert.ok(screen.isNight());
  });
}

test("夜間表示が出ている間は、タップ以外の操作では通常の画面に戻らない", () => {
  const screen = dashboardAt("2026-12-11T23:00:00+09:00");
  for (const eventName of ["pointerdown", "pointermove", "keydown", "scroll"]) {
    screen.touch(eventName);
  }
  screen.advance(1);
  assert.ok(screen.isNight());
});

test("22:00の直前に触っていたら、最後に触ってから5分たつまで夜間表示にしない", () => {
  const screen = dashboardAt("2026-12-11T21:58:00+09:00");
  assert.ok(!screen.isNight());
  screen.touch();
  screen.advance(120); // 22:00
  assert.ok(!screen.isNight());
  screen.advance(180); // 22:03（触ってから5分）
  assert.ok(screen.isNight());
});

test("朝7:00になったら、触らなくても通常の画面に戻る", () => {
  const screen = dashboardAt("2026-12-12T06:59:00+09:00");
  assert.ok(screen.isNight());
  screen.advance(60);
  assert.ok(!screen.isNight());
});

test("昼間は、操作がないまま5分以上たっても通常の画面を保つ", () => {
  const screen = dashboardAt("2026-12-11T14:00:00+09:00");
  assert.ok(!screen.isNight());
  screen.touch();
  screen.advance(600);
  assert.ok(!screen.isNight());
});

test("操作せず22:00になったら夜間表示に切り替わる", () => {
  const screen = dashboardAt("2026-12-11T21:59:00+09:00");
  assert.ok(!screen.isNight());
  screen.advance(60);
  assert.ok(screen.isNight());
});

test("夜間に開き直したら、一時復帰の状態を引き継がず黒い画面から始まる", () => {
  const screen = dashboardAt("2026-12-11T23:00:00+09:00");
  screen.tapNightScreen();
  assert.ok(!screen.isNight());
  const reopened = dashboardAt("2026-12-11T23:00:01+09:00");
  assert.ok(reopened.isNight());
});

test("夜間表示へ戻る待ち時間を設定で変更できる", () => {
  const screen = dashboardAt("2026-12-11T23:00:00+09:00", { nightWakeSeconds: 15 });
  screen.tapNightScreen();
  screen.advance(14);
  assert.ok(!screen.isNight());
  screen.advance(1);
  assert.ok(screen.isNight());
});
