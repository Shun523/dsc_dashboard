// このファイルの役割：専用画面の定期更新と、ダッシュボードから開いたときの自動復帰です。
const HYDRO_CONFIG = window.HYDROPONICS_CONFIG;
let lastSuccess = null;
let historyHours = 24;

async function refreshAirTemperature() {
  const status = document.getElementById("history-status");
  const chart = document.getElementById("air-temp-chart");
  const params = new URLSearchParams({ metric: "air_temp", hours: String(historyHours) });
  try {
    const response = await fetch(`${HYDRO_CONFIG.historyUrl}?${params}`);
    if (!response.ok) throw new Error("HTTP " + response.status);
    const points = await response.json();
    drawAirTemperatureChart(chart, points);
    status.textContent = points.length ? `${points.length}件の計測値` : "この期間の気温データはありません";
  } catch (error) {
    console.error("気温履歴の取得に失敗しました:", error);
    status.textContent = "気温データを取得できません";
  }
}

function drawAirTemperatureChart(svg, points) {
  const ns = "http://www.w3.org/2000/svg";
  const width = 720;
  const height = 280;
  const margin = { top: 16, right: 18, bottom: 42, left: 48 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  svg.replaceChildren();

  const add = (tag, attrs, parent = svg) => {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    parent.appendChild(node);
    return node;
  };
  const label = (x, y, value, anchor = "middle") => {
    const node = add("text", { x, y, "text-anchor": anchor });
    node.textContent = value;
  };

  if (!points.length) return;
  const values = points.map((point) => Number(point.v)).filter(Number.isFinite);
  if (!values.length) return;
  const low = Math.floor(Math.min(...values) - 1);
  const high = Math.ceil(Math.max(...values) + 1);
  const end = Date.now();
  const start = end - historyHours * 60 * 60 * 1000;
  const span = Math.max(end - start, 1);
  const x = (time) => margin.left + ((Date.parse(time) - start) / span) * plotWidth;
  const y = (value) => margin.top + ((high - Number(value)) / Math.max(high - low, 1)) * plotHeight;

  for (let i = 0; i <= 4; i += 1) {
    const value = low + ((high - low) * i) / 4;
    const py = y(value);
    add("line", { x1: margin.left, y1: py, x2: width - margin.right, y2: py, class: "chart-grid" });
    label(margin.left - 8, py + 4, `${value}℃`, "end");
  }
  for (let i = 0; i <= 4; i += 1) {
    const time = new Date(start + (span * i) / 4);
    const text = historyHours === 24
      ? time.toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" })
      : time.toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" });
    const px = margin.left + (plotWidth * i) / 4;
    add("line", { x1: px, y1: margin.top, x2: px, y2: height - margin.bottom, class: "chart-grid" });
    label(px, height - 14, text);
  }
  const path = points
    .filter((point) => Number.isFinite(Number(point.v)) && Number.isFinite(Date.parse(point.t)))
    .map((point, index) => `${index ? "L" : "M"}${x(point.t).toFixed(1)},${y(point.v).toFixed(1)}`)
    .join(" ");
  add("path", { d: path, class: "chart-line" });
}

async function refreshSummary() {
  const status = document.getElementById("update-status");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HYDRO_CONFIG.fetchTimeoutSeconds * 1000);
  try {
    const response = await fetch(HYDRO_CONFIG.summaryUrl, { signal: controller.signal });
    if (!response.ok) throw new Error("HTTP " + response.status);
    window.renderHydroponicsSummary(document.getElementById("summary"), await response.json());
    lastSuccess = new Date().toLocaleTimeString("ja-JP", {
      timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    status.textContent = "";
    status.classList.remove("is-error");
  } catch (error) {
    console.error("水耕栽培の更新に失敗しました:", error);
    status.textContent = lastSuccess ? "最終更新 " + lastSuccess : "データを取得できません";
    status.classList.add("is-error");
  } finally {
    clearTimeout(timeout);
  }
}

document.addEventListener("DOMContentLoaded", function () {
  refreshSummary();
  refreshAirTemperature();
  document.querySelectorAll(".history-periods button").forEach((button) => {
    button.addEventListener("click", () => {
      historyHours = Number(button.dataset.hours);
      document.querySelectorAll(".history-periods button").forEach((item) => {
        item.setAttribute("aria-pressed", String(item === button));
      });
      refreshAirTemperature();
    });
  });
  setInterval(refreshSummary, HYDRO_CONFIG.refreshSeconds * 1000);
  setInterval(refreshAirTemperature, HYDRO_CONFIG.refreshSeconds * 1000);

  // 直接アプリを開いた場合は戻さず、ダッシュボードから来た場合だけ戻します。
  if (HYDRO_CONFIG.idleReturnSeconds && HYDRO_CONFIG.dashboardUrl) {
    let returnTimer;
    function resetReturnTimer() {
      clearTimeout(returnTimer);
      returnTimer = setTimeout(() => window.location.assign(HYDRO_CONFIG.dashboardUrl),
        HYDRO_CONFIG.idleReturnSeconds * 1000);
    }
    for (const event of ["pointerdown", "pointermove", "keydown", "scroll"]) {
      document.addEventListener(event, resetReturnTimer, { passive: true, capture: true });
    }
    resetReturnTimer();
  }
});
