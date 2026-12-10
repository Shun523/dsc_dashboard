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

// グラフに出す期間（時間）。履歴APIの hours に渡す
const CHART_HOURS = 24;

// 1つの項目のグラフを、カードにして #charts の最後に足す
//   metric：DBの項目名（例: "air_temp"）、title：見出しに出す名前、unit：縦軸に出す単位
async function showChart(metric, title, unit) {
  const card = document.createElement("section");
  card.className = "hydro-card hydro-chart";
  const heading = document.createElement("h2");
  heading.textContent = title + "（" + CHART_HOURS + "時間）";
  card.appendChild(heading);
  document.getElementById("charts").appendChild(card);

  try {
    // Chart.js はCDNから読むので、ネットにつながらないときは読み込めていない
    if (!window.Chart) throw new Error("Chart.js を読み込めませんでした");
    // 項目名は、記号が混じってもURLが壊れないように encodeURIComponent を通す
    const points = await fetchJson(
      HYDRO_CONFIG.historyUrl + "?metric=" + encodeURIComponent(metric) + "&hours=" + CHART_HOURS);
    if (points.length === 0) {
      showChartMessage(card, "まだデータがありません");
      return;
    }
    const canvas = document.createElement("canvas");
    card.appendChild(canvas);
    new window.Chart(canvas, {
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
          x: { type: "time", time: { displayFormats: { hour: "H:mm", day: "M/d" }, tooltipFormat: "M/d H:mm" } },
          y: { title: { display: true, text: unit } },
        },
      },
    });
  } catch (error) {
    // グラフが出せなくても、要約などほかの表示は止めない
    console.error(title + "のグラフを表示できませんでした:", error);
    showChartMessage(card, "グラフを表示できません");
  }
}

// グラフの代わりに、カードに案内の文を出す
function showChartMessage(card, text) {
  const message = document.createElement("p");
  message.className = "hydro-chart-message";
  message.textContent = text;
  card.appendChild(message);
}

document.addEventListener("DOMContentLoaded", function () {
  refreshSummary();
  setInterval(refreshSummary, HYDRO_CONFIG.refreshSeconds * 1000);

  // グラフを足すときは、ここに1行足す（例: showChart("humidity", "湿度", "%");）
  showChart("air_temp", "気温", "℃");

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
