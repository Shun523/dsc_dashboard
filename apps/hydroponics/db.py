# このファイルの役割：
#   水耕栽培のSQLite（data/hydroponics.db）への接続・テーブル作成・保存をまとめます。
#   collect.py のほか、今後作る check_stale.py・summary.py・seed_dummy.py も、DBはここの関数で開きます。
#   テーブルの形は仕様書の第7章です。

import sqlite3

from apps.hydroponics import config

# テーブルを作るSQL（仕様書の第7章のまま）。IF NOT EXISTS なので、何度実行しても今あるデータは消えない
SCHEMA = """
CREATE TABLE IF NOT EXISTS sensor_readings (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    metric      TEXT NOT NULL,
    label       TEXT NOT NULL,
    value       REAL NOT NULL,
    unit        TEXT NOT NULL,
    measured_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_readings_metric_time
    ON sensor_readings (metric, measured_at);

CREATE TABLE IF NOT EXISTS notifications (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    kind    TEXT NOT NULL,
    message TEXT NOT NULL,
    sent_at TEXT NOT NULL
);
"""


def connect():
    """DBにつなぎ、テーブルがなければ作ってから接続を返す。使い終わったら呼び出した側で閉じる。"""
    path = config.BASE_DIR / config.HYDRO_DB_PATH
    # SQLiteはファイルは作るが、入れ物のフォルダ（data/）までは作らないので、先に作っておく
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA)
    return conn


def save_readings(conn, values, measured_at):
    """read() が返した形の値のリストに計測時刻を付けて、sensor_readings に保存する。"""
    rows = [
        (value["metric"], value["label"], value["value"], value["unit"], measured_at)
        for value in values
    ]
    # with conn: の中で保存すると、成功したら確定し、途中で失敗したらこの呼び出しの分を1件も残さずに取り消す
    with conn:
        conn.executemany(
            "INSERT INTO sensor_readings (metric, label, value, unit, measured_at)"
            " VALUES (?, ?, ?, ?, ?)",
            rows,
        )


def latest_readings(conn):
    """項目ごとに、いちばん新しい計測の行を {項目名: 行の辞書} の形で返す。値が1つもなければ空の辞書。"""
    # 項目ごとに計測時刻の新しい順に番号を振り、1番だけを取る（同じ時刻なら、あとで保存した方）
    rows = conn.execute(
        "SELECT metric, label, value, unit, measured_at FROM ("
        "  SELECT *, ROW_NUMBER() OVER (PARTITION BY metric ORDER BY measured_at DESC, id DESC) AS newest"
        "  FROM sensor_readings"
        ") WHERE newest = 1"
    ).fetchall()
    keys = ("metric", "label", "value", "unit", "measured_at")
    return {row[0]: dict(zip(keys, row)) for row in rows}


def history(conn, metric, since, hourly):
    """1つの項目の値を、古い順に [{"t": 計測時刻, "v": 値}, ...] の形で返す（詳細画面のグラフ用）。

    since は「この時刻から後」を表すISO 8601の文字列。空文字なら全期間（どの時刻の文字列も "" より後ろになるため）。
    計測時刻はすべて日本時間の同じ形で保存しているので、文字列のまま大小を比べられる。
    hourly が True なら、1時間ごとの平均にまとめる（点が多すぎるとiPadで重くなるため）。
    """
    if hourly:
        # 計測時刻の先頭13文字（例: 2026-11-02T14）が同じ行を、同じ1時間として平均する
        sql = (
            "SELECT substr(measured_at, 1, 13) || ':00:00+09:00' AS hour, AVG(value)"
            " FROM sensor_readings WHERE metric = ? AND measured_at >= ?"
            " GROUP BY hour ORDER BY hour"
        )
    else:
        sql = (
            "SELECT measured_at, value FROM sensor_readings"
            " WHERE metric = ? AND measured_at >= ? ORDER BY measured_at, id"
        )
    return [{"t": t, "v": v} for t, v in conn.execute(sql, (metric, since))]
