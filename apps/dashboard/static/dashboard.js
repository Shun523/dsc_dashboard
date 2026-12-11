// このファイルの役割：
//   ダッシュボード画面で動く JavaScript です。
//   - 右上の時計を進める
//   - 夜間の時間帯に「夜間表示」（黒い背景に時計だけ）へ切り替える
//     （黒い画面をタップすると一時的に通常の画面に戻り、操作がないまましばらくたつと夜間表示に戻る）
//   - 各パネルのデータを API から定期的に取り直して、画面を書き換える
//   設定値（更新間隔や夜間の時間帯）は config.py にあり、index.html 経由で受け取ります。

// サーバーから受け取った設定（templates/index.html で用意している）
const CONFIG = window.DASHBOARD_CONFIG;

// ===== 時刻の扱い =====

// 設定したタイムゾーン（日本時間）での今の日時を、部品ごとに取り出す。
// 戻り値の例: { month: "10", day: "4", weekday: "日", hour: "14", minute: "32" }
function getNowParts() {
  const formatter = new Intl.DateTimeFormat("ja-JP", {
    timeZone: CONFIG.timezone,
    month: "numeric",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23", // 0〜23時で表す（"24:05" のような表示を防ぐ）
  });
  const parts = {};
  for (const part of formatter.formatToParts(new Date())) {
    parts[part.type] = part.value;
  }
  return parts;
}

// 今の時刻を "14:32" の形で返す
function getTimeText() {
  const now = getNowParts();
  return now.hour + ":" + now.minute;
}

// "14:32" のような時刻が夜間の時間帯に入っているかを調べる。
// "HH:MM" の形の文字列は、そのまま大小を比べれば時刻の前後と一致する。
function isNightTime(timeText) {
  const start = CONFIG.nightStart;
  const end = CONFIG.nightEnd;
  if (start <= end) {
    // 例: 01:00〜05:00 のように日をまたがない場合
    return start <= timeText && timeText < end;
  }
  // 例: 22:00〜07:00 のように日をまたぐ場合
  return timeText >= start || timeText < end;
}

// ===== 時計と夜間表示 =====

// 最後に画面を触った時刻（Date.now() の値）。
// 開いた直後は「ずっと前に触った」ことにして、夜間なら最初から夜間表示にする。
let lastTouchedAt = -Infinity;

// 夜間表示にするかを決める。夜間の時間帯で、しかも最後に触ってから
// 設定の秒数（CONFIG.nightWakeSeconds）以上たっているときだけ夜間表示にする。
function shouldShowNightScreen() {
  const untouchedMilliseconds = Date.now() - lastTouchedAt;
  return isNightTime(getTimeText()) && untouchedMilliseconds >= CONFIG.nightWakeSeconds * 1000;
}

function updateClock() {
  const now = getNowParts();
  const text = now.month + "/" + now.day + "(" + now.weekday + ") " + now.hour + ":" + now.minute;
  // 時計は「右上」と「夜間表示」の2か所にある
  for (const element of document.querySelectorAll(".clock")) {
    element.textContent = text;
  }
  // body に night というクラスを付けると、style.css の設定で夜間表示になる
  document.body.classList.toggle("night", shouldShowNightScreen());
}

// 画面を触ったら、その時刻を記録する。
// ただし夜間表示が出ている間は記録しない（夜間表示から戻すのは、黒い画面のタップだけにするため）。
function recordTouch() {
  if (!document.body.classList.contains("night")) {
    lastTouchedAt = Date.now();
  }
}

// 夜間表示の黒い画面をタップしたら、通常の画面に戻す。
// 指を置いた瞬間（pointerdown）ではなくタップの終わり（click）で戻すのは、
// 指を離した位置にあるカレンダーやパネルまで反応して、Notionなどが開いてしまわないようにするため。
function wakeFromNightScreen() {
  lastTouchedAt = Date.now();
  updateClock();
}

// ===== パネル =====

// パネルIDごとの「データを画面に描く関数」を入れておく場所
const panelRenderers = {};

// パネルのテンプレート（templates/panels/<パネルID>.html）から呼び出して、
// 「APIから受け取ったデータをどう画面に描くか」を登録する。
//   panelId:        パネルID（例: "hydroponics"）
//   renderFunction: function (body, data) { ... } の形の関数。
//                   body はパネルの中身の要素、data は API が返した JSON
function registerPanel(panelId, renderFunction) {
  panelRenderers[panelId] = renderFunction;
}

// 1つのパネルのデータを API から取り直して描き直す。
// 失敗しても前回の表示は残し、「最終更新 14:30」のように最後に成功した時刻を出す。
async function refreshPanel(panelElement) {
  const panelId = panelElement.dataset.panelId;
  const statusElement = panelElement.querySelector(".panel-status");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.panelFetchTimeoutSeconds * 1000);
  try {
    const renderFunction = panelRenderers[panelId];
    if (!renderFunction) {
      throw new Error("registerPanel(\"" + panelId + "\", ...) が見つかりません");
    }
    // 独立したアプリのAPIを指定できる。指定がなければ従来のパネルAPIを使う。
    const response = await fetch(panelElement.dataset.apiUrl || "/api/panels/" + panelId,
      { signal: controller.signal });
    if (!response.ok) {
      throw new Error("HTTP " + response.status);
    }
    const data = await response.json();
    renderFunction(panelElement.querySelector(".panel-body"), data);

    // 成功したら、成功した時刻を覚えておき、エラー表示を消す
    panelElement.dataset.lastSuccess = getTimeText();
    panelElement.classList.remove("is-error");
    statusElement.textContent = "";
  } catch (error) {
    console.error("パネル " + panelId + " の更新に失敗しました:", error);
    panelElement.classList.add("is-error");
    if (panelElement.dataset.lastSuccess) {
      statusElement.textContent = "最終更新 " + panelElement.dataset.lastSuccess;
    } else {
      statusElement.textContent = "データを取得できません";
    }
  } finally {
    clearTimeout(timeout);
  }
}

// すべてのパネルを取り直す。1つが失敗しても、ほかのパネルには影響しない。
function refreshAllPanels() {
  for (const panelElement of document.querySelectorAll("[data-panel-id]")) {
    refreshPanel(panelElement);
  }
}

// ===== 起動 =====

// ページの読み込みが終わったら動き始める
document.addEventListener("DOMContentLoaded", function () {
  updateClock();
  // 時計は1秒ごとに確認する（分が変わった瞬間に表示が進むように）。
  // 夜間表示に切り替えるか、一時的に戻した画面を夜間表示に戻すかも、ここで判断している。
  setInterval(updateClock, 1000);

  // タップ・指の動き・キー入力・スクロールを「画面を触った」として記録する
  for (const eventName of ["pointerdown", "pointermove", "keydown", "scroll"]) {
    document.addEventListener(eventName, recordTouch, { passive: true, capture: true });
  }
  document.querySelector(".night-screen").addEventListener("click", wakeFromNightScreen);

  refreshAllPanels();
  setInterval(refreshAllPanels, CONFIG.panelRefreshSeconds * 1000);
});
