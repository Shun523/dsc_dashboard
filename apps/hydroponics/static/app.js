// このファイルの役割：専用画面の定期更新・項目ごとのグラフと、ダッシュボードから開いたときの自動復帰です。
const HYDRO_CONFIG = window.HYDROPONICS_CONFIG;
let lastSuccess = null;

// url からJSONを取得する。fetchTimeoutSeconds 秒たっても応答がなければ失敗にする
async function fetchJson(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HYDRO_CONFIG.fetchTimeoutSeconds * 1000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function refreshSummary() {
  const status = document.getElementById("update-status");
  try {
    window.renderHydroponicsSummary(document.getElementById("summary"), await fetchJson(HYDRO_CONFIG.summaryUrl));
    lastSuccess = new Date().toLocaleTimeString("ja-JP", {
      timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    status.textContent = "";
    status.classList.remove("is-error");
  } catch (error) {
    console.error("水耕栽培の更新に失敗しました:", error);
    status.textContent = lastSuccess ? "最終更新 " + lastSuccess : "データを取得できません";
    status.classList.add("is-error");
  }
}

// ---- グラフ（仕様書の第10章）----
// 今は見本として、気温のグラフを1つだけ出しています。
// ほかの項目のグラフを足すときは、いちばん下の showChart(...) の行をまねて1行足します。

// グラフで選べる期間。最初は先頭の期間を出す
//   label：ボタンに出す名前、hours：履歴APIの hours に渡す時間、tick：横軸の目盛りの単位（"hour" は時刻、"day" は日付）
// 期間を足すときは1行足す（例: { label: "全期間", hours: 0, tick: "day" }）。168時間を超える期間と全期間は1時間ごとの平均になる
const CHART_PERIODS = [
  { label: "24時間", hours: 24, tick: "hour", tickFormat: "H:mm" },
  { label: "1週間", hours: 168, tick: "hour", tickFormat: "M/d H:mm" },
];

// 1つの項目のグラフを、カードにして #charts の最後に足す。見出しの横のボタンで期間を切り替えられる
//   metric：DBの項目名（例: "air_temp"）、title：見出しに出す名前、unit：縦軸に出す単位
async function showChart(metric, title, unit) {
  const card = document.createElement("section");
  card.className = "hydro-card hydro-chart";
  const header = document.createElement("div");
  header.className = "hydro-card-heading";
  const heading = document.createElement("h2");
  heading.textContent = title;
  header.appendChild(heading);
  const periods = document.createElement("div");
  periods.className = "hydro-chart-periods";
  periods.setAttribute("role", "group");
  periods.setAttribute("aria-label", title + "のグラフの期間");
  header.appendChild(periods);
  card.appendChild(header);
  // グラフか案内の文を出す場所。期間を変えるたびに中身を入れ替える
  const area = document.createElement("div");
  card.appendChild(area);
  document.getElementById("charts").appendChild(card);

  const buttons = CHART_PERIODS.map((period) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = period.label;
    button.addEventListener("click", () => select(period));
    periods.appendChild(button);
    return button;
  });
  let chart = null; // 今出ているグラフ。描き直す前に消す
  let latest = 0; // 最後に選んだ回の番号。前に選んだ期間のデータが後から届いても、それでは描かない

  // 選んだ期間のボタンを押された見た目にして、その期間のグラフに描き直す
  async function select(period) {
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(CHART_PERIODS[i] === period)));
    const request = ++latest;
    try {
      // Chart.js はCDNから読むので、ネットにつながらないときは読み込めていない
      if (!window.Chart) throw new Error("Chart.js を読み込めませんでした");
      // 項目名は、記号が混じってもURLが壊れないように encodeURIComponent を通す
      const points = await fetchJson(
        HYDRO_CONFIG.historyUrl + "?metric=" + encodeURIComponent(metric) + "&hours=" + period.hours);
      if (request !== latest) return;
      clear();
      if (points.length === 0) {
        showChartMessage(area, "まだデータがありません");
        return;
      }
      chart = drawChart(area, points, title, unit, period.tick, period.tickFormat);
    } catch (error) {
      if (request !== latest) return;
      // グラフが出せなくても、要約などほかの表示は止めない
      console.error(title + "のグラフを表示できませんでした:", error);
      clear();
      showChartMessage(area, "グラフを表示できません");
    }
  }

  function clear() {
    if (chart) chart.destroy();
    chart = null;
    area.textContent = "";
  }

  await select(CHART_PERIODS[0]);
}

// area に折れ線グラフを描く。tick は横軸の目盛りの単位。期間を変えるときに消せるように、Chart.js のグラフを返す
function drawChart(area, points, title, unit, tick, tickFormat) {
  const canvas = document.createElement("canvas");
  area.appendChild(canvas);
  return new window.Chart(canvas, {
    type: "line",
    data: {
      datasets: [{
        label: title,
        // 横軸は計測時刻（ミリ秒にして渡す）、縦軸は値
        data: points.map((point) => ({ x: Date.parse(point.t), y: point.v })),
        borderColor: "#1565c0",
        borderWidth: 2,
        pointRadius: 0, // 5分ごとの点は数が多いので、点は打たずに線だけにする
      }],
    },
    options: {
      animation: false, // iPadで重くならないように、描くときの動きを止める
      plugins: { legend: { display: false } }, // 項目名は見出しにあるので、凡例は出さない
      scales: {
        // 横軸を時刻の軸にする（日付アダプターを使う）。時刻は見ている端末の時刻（日本時間）で出る
        x: {
          type: "time",
          time: { unit: tick, displayFormats: { hour: tickFormat }, tooltipFormat: "M/d H:mm" },
          ticks: { maxTicksLimit: 10, minRotation: 0, maxRotation: 0 },
        },
        y: { title: { display: true, text: unit } },
      },
    },
  });
}

// グラフの代わりに、area に案内の文を出す
function showChartMessage(area, text) {
  const message = document.createElement("p");
  message.className = "hydro-chart-message";
  message.textContent = text;
  area.appendChild(message);
}

document.addEventListener("DOMContentLoaded", function () {
  refreshSummary();
  setInterval(refreshSummary, HYDRO_CONFIG.refreshSeconds * 1000);

  // グラフを足すときは、ここに1行足す（例: showChart("humidity", "湿度", "%");）
  showChart("air_temp", "気温", "℃");
  showChart("water_temp", "液温", "℃");
  showChart("humidity", "湿度", "%");
  showChart("light", "照度", "lx");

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
