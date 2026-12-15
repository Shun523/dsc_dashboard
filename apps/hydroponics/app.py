# このファイルの役割：
#   水耕栽培の専用画面と、ダッシュボード向けの要約APIを提供します。
#   単体で動かすときは、ルートで `python -m apps.hydroponics.app` を実行します。

import sqlite3
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from flask import Flask, jsonify, render_template, request, url_for

from . import config, summary

app = Flask(__name__)
app.json.ensure_ascii = False


@app.route("/")
def index():
    """水耕栽培アプリの画面。ダッシュボードとは別のテンプレートを使う。"""
    # 共通の入口から開いた場合は同じサイトの / に戻れます。
    # 単体起動では、戻り先を .env に設定したときだけリンクを出します。
    dashboard_url = config.DASHBOARD_URL or ("/" if request.script_root else None)
    js_config = {
        "summaryUrl": url_for("api_summary"),
        "historyUrl": url_for("api_history"),
        "refreshSeconds": config.SUMMARY_REFRESH_SECONDS,
        "fetchTimeoutSeconds": config.FETCH_TIMEOUT_SECONDS,
        "dashboardUrl": dashboard_url,
        "idleReturnSeconds": (
            config.IDLE_RETURN_SECONDS
            if dashboard_url and request.args.get("from") == "dashboard"
            else 0
        ),
    }
    return render_template(
        "index.html", dashboard_url=dashboard_url, js_config=js_config
    )


@app.route("/api/summary")
def api_summary():
    """専用画面とダッシュボードが同じ要約データを使うための接続口。"""
    try:
        return jsonify(summary.get_summary())
    except Exception:
        app.logger.exception("水耕栽培の表示用データを取得できませんでした")
        return jsonify({"error": "水耕栽培のデータを取得できませんでした"}), 503


@app.route("/api/history")
def api_history():
    """気温の履歴を指定期間で返す。"""
    metric = request.args.get("metric", "air_temp")
    if metric != "air_temp":
        return jsonify({"error": "この画面では air_temp の履歴だけ取得できます"}), 400
    try:
        hours = int(request.args.get("hours", "24"))
    except ValueError:
        return jsonify({"error": "hours は24または168を指定してください"}), 400
    if hours not in (24, 168):
        return jsonify({"error": "hours は24または168を指定してください"}), 400

    db_path = config.BASE_DIR / "data" / "hydroponics.db"
    if not db_path.exists():
        return jsonify([])
    try:
        since = (datetime.now(ZoneInfo("Asia/Tokyo")) - timedelta(hours=hours)).isoformat(timespec="seconds")
        with sqlite3.connect(db_path) as db:
            rows = db.execute(
                "SELECT measured_at, value FROM sensor_readings "
                "WHERE metric = ? AND measured_at >= ? ORDER BY measured_at",
                (metric, since),
            ).fetchall()
        return jsonify([{"t": measured_at, "v": value} for measured_at, value in rows])
    except sqlite3.OperationalError as error:
        # DBや履歴テーブルがまだ作られていない開発環境では、空のグラフを表示する。
        if "no such table: sensor_readings" in str(error):
            return jsonify([])
        app.logger.exception("気温の履歴を取得できませんでした")
        return jsonify({"error": "気温の履歴を取得できませんでした"}), 503
    except Exception:
        app.logger.exception("気温の履歴を取得できませんでした")
        return jsonify({"error": "気温の履歴を取得できませんでした"}), 503


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=config.PORT, debug=True)
