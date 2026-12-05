import os
import sqlite3
import time
from contextlib import contextmanager

DB_PATH = os.environ.get(
    "IPTVMINE_DB_PATH",
    os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "iptvmine.db"),
)


@contextmanager
def get_db():
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS providers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                url TEXT NOT NULL UNIQUE,
                type TEXT NOT NULL DEFAULT 'IPTV',
                is_active INTEGER NOT NULL DEFAULT 1,
                user_agent TEXT DEFAULT '',
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS extensions (
                value TEXT PRIMARY KEY,
                display_name TEXT DEFAULT '',
                installed INTEGER NOT NULL DEFAULT 1,
                installed_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS watch_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                item_key TEXT NOT NULL UNIQUE,
                title TEXT NOT NULL,
                subtitle TEXT DEFAULT '',
                poster TEXT DEFAULT '',
                stream_url TEXT NOT NULL,
                media_type TEXT NOT NULL DEFAULT 'movie',
                provider_url TEXT DEFAULT '',
                scraper_value TEXT DEFAULT '',
                meta_link TEXT DEFAULT '',
                position_sec REAL NOT NULL DEFAULT 0,
                duration_sec REAL NOT NULL DEFAULT 0,
                updated_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS channel_favorites (
                url TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                logo TEXT DEFAULT '',
                group_name TEXT DEFAULT '',
                source TEXT DEFAULT '',
                headers_json TEXT DEFAULT '{}',
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS custom_groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS custom_group_channels (
                group_id INTEGER NOT NULL,
                url TEXT NOT NULL,
                name TEXT NOT NULL,
                logo TEXT DEFAULT '',
                source TEXT DEFAULT '',
                headers_json TEXT DEFAULT '{}',
                added_at REAL NOT NULL,
                PRIMARY KEY (group_id, url)
            );

            CREATE TABLE IF NOT EXISTS hidden_channels (
                url TEXT PRIMARY KEY,
                name TEXT DEFAULT '',
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS bookmarks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                item_key TEXT NOT NULL UNIQUE,
                title TEXT NOT NULL,
                poster TEXT DEFAULT '',
                media_type TEXT NOT NULL DEFAULT 'movie',
                provider_url TEXT DEFAULT '',
                scraper_value TEXT DEFAULT '',
                meta_link TEXT DEFAULT '',
                stream_url TEXT DEFAULT '',
                created_at REAL NOT NULL
            );
            """
        )
        try:
            conn.execute("ALTER TABLE channel_favorites ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0")
        except sqlite3.OperationalError:
            pass
        defaults = {
            "dns_mode": "cloudflare",
            "custom_doh_url": "",
            "theme": "amoled",
            "tv_mode": "auto",
            "selected_vega_provider": "",
            "prefer_h264": "true",
        }
        for k, v in defaults.items():
            conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, v))


def get_all_settings() -> dict:
    with get_db() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
        return {r["key"]: r["value"] for r in rows}


def get_setting(key: str, default: str = "") -> str:
    with get_db() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else default


def set_setting(key: str, value: str):
    with get_db() as conn:
        conn.execute(
            "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, str(value)),
        )


def list_providers(provider_type: str | None = None, active_only: bool = False) -> list[dict]:
    query = "SELECT * FROM providers WHERE 1=1"
    params = []
    if provider_type:
        query += " AND UPPER(type) = UPPER(?)"
        params.append(provider_type)
    if active_only:
        query += " AND is_active = 1"
    query += " ORDER BY id ASC"
    with get_db() as conn:
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]


def add_provider(name: str, url: str, provider_type: str = "IPTV", user_agent: str = "") -> dict:
    now = time.time()
    clean_url = url.strip()
    clean_name = name.strip() or clean_url
    clean_type = provider_type.strip().upper()
    if clean_type not in ("IPTV", "VEGA", "VIDEO"):
        clean_type = "IPTV"
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO providers (name, url, type, is_active, user_agent, created_at)
            VALUES (?, ?, ?, 1, ?, ?)
            ON CONFLICT(url) DO UPDATE SET
                name = excluded.name,
                type = excluded.type,
                user_agent = excluded.user_agent,
                is_active = 1
            """,
            (clean_name, clean_url, clean_type, user_agent.strip(), now),
        )
        row = conn.execute("SELECT * FROM providers WHERE url = ?", (clean_url,)).fetchone()
        return dict(row)


def update_provider(provider_id: int, fields: dict) -> dict | None:
    allowed = {"name", "url", "type", "is_active", "user_agent"}
    updates = []
    params = []
    for k, v in fields.items():
        if k in allowed:
            updates.append(f"{k} = ?")
            params.append(int(bool(v)) if k == "is_active" else v)
    if not updates:
        return None
    params.append(provider_id)
    with get_db() as conn:
        conn.execute(f"UPDATE providers SET {', '.join(updates)} WHERE id = ?", params)
        row = conn.execute("SELECT * FROM providers WHERE id = ?", (provider_id,)).fetchone()
        return dict(row) if row else None


def delete_provider(provider_id: int) -> bool:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM providers WHERE id = ?", (provider_id,))
        return cur.rowcount > 0


def get_installed_extensions() -> list[str]:
    with get_db() as conn:
        rows = conn.execute("SELECT value FROM extensions WHERE installed = 1 ORDER BY installed_at ASC").fetchall()
        return [r["value"] for r in rows]


def set_extension_installed(value: str, installed: bool, display_name: str = ""):
    now = time.time()
    with get_db() as conn:
        if installed:
            conn.execute(
                """
                INSERT INTO extensions (value, display_name, installed, installed_at)
                VALUES (?, ?, 1, ?)
                ON CONFLICT(value) DO UPDATE SET installed = 1, display_name = COALESCE(NULLIF(excluded.display_name, ''), display_name)
                """,
                (value, display_name, now),
            )
        else:
            conn.execute("DELETE FROM extensions WHERE value = ?", (value,))


def list_watch_history(limit: int = 50) -> list[dict]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM watch_history ORDER BY updated_at DESC LIMIT ?", (limit,)
        ).fetchall()
        return [dict(r) for r in rows]


def upsert_watch_history(item: dict) -> dict:
    now = time.time()
    item_key = item.get("item_key") or item.get("meta_link") or item.get("stream_url") or item.get("title", "unknown")
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO watch_history (
                item_key, title, subtitle, poster, stream_url, media_type,
                provider_url, scraper_value, meta_link, position_sec, duration_sec, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(item_key) DO UPDATE SET
                title = excluded.title,
                subtitle = excluded.subtitle,
                poster = COALESCE(NULLIF(excluded.poster, ''), poster),
                stream_url = excluded.stream_url,
                position_sec = excluded.position_sec,
                duration_sec = excluded.duration_sec,
                updated_at = excluded.updated_at
            """,
            (
                item_key,
                item.get("title", "Untitled"),
                item.get("subtitle", ""),
                item.get("poster", ""),
                item.get("stream_url", ""),
                item.get("media_type", "movie"),
                item.get("provider_url", ""),
                item.get("scraper_value", ""),
                item.get("meta_link", ""),
                float(item.get("position_sec", 0) or 0),
                float(item.get("duration_sec", 0) or 0),
                now,
            ),
        )
        row = conn.execute("SELECT * FROM watch_history WHERE item_key = ?", (item_key,)).fetchone()
        return dict(row)


def clear_watch_history(item_id: int | None = None):
    with get_db() as conn:
        if item_id is not None:
            conn.execute("DELETE FROM watch_history WHERE id = ?", (item_id,))
        else:
            conn.execute("DELETE FROM watch_history")


def list_bookmarks() -> list[dict]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM bookmarks ORDER BY created_at DESC").fetchall()
        return [dict(r) for r in rows]


def toggle_bookmark(item: dict) -> dict:
    item_key = item.get("item_key") or item.get("meta_link") or item.get("stream_url") or item.get("title", "unknown")
    with get_db() as conn:
        existing = conn.execute("SELECT id FROM bookmarks WHERE item_key = ?", (item_key,)).fetchone()
        if existing:
            conn.execute("DELETE FROM bookmarks WHERE item_key = ?", (item_key,))
            return {"bookmarked": False, "item_key": item_key}
        conn.execute(
            """
            INSERT INTO bookmarks (item_key, title, poster, media_type, provider_url, scraper_value, meta_link, stream_url, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item_key,
                item.get("title", "Untitled"),
                item.get("poster", ""),
                item.get("media_type", "movie"),
                item.get("provider_url", ""),
                item.get("scraper_value", ""),
                item.get("meta_link", ""),
                item.get("stream_url", ""),
                time.time(),
            ),
        )
        return {"bookmarked": True, "item_key": item_key}


def list_channel_favorites() -> list[dict]:
    import json
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM channel_favorites ORDER BY sort_order ASC, created_at ASC").fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["group"] = d.pop("group_name", "")
            try:
                d["headers"] = json.loads(d.pop("headers_json", "{}") or "{}")
            except Exception:
                d["headers"] = {}
            out.append(d)
        return out


def toggle_channel_favorite(ch: dict) -> dict:
    import json
    url = (ch.get("url") or "").strip()
    if not url:
        return {"favorited": False}
    with get_db() as conn:
        existing = conn.execute("SELECT url FROM channel_favorites WHERE url = ?", (url,)).fetchone()
        if existing:
            conn.execute("DELETE FROM channel_favorites WHERE url = ?", (url,))
            return {"favorited": False, "url": url}
        conn.execute(
            """INSERT INTO channel_favorites (url, name, logo, group_name, source, headers_json, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                url,
                ch.get("name", "Channel"),
                ch.get("logo", ""),
                ch.get("group", "Favorites"),
                ch.get("source", ""),
                json.dumps(ch.get("headers") or {}),
                time.time(),
            ),
        )
        return {"favorited": True, "url": url}


def export_backup() -> dict:
    return {
        "version": "1.3.0",
        "exported_at": time.time(),
        "settings": get_all_settings(),
        "providers": list_providers(),
        "extensions": get_installed_extensions(),
        "favorites": list_channel_favorites(),
        "bookmarks": list_bookmarks(),
    }


def import_backup(data: dict) -> dict:
    counts = {"providers": 0, "settings": 0, "favorites": 0, "bookmarks": 0}
    for k, v in (data.get("settings") or {}).items():
        set_setting(str(k), str(v))
        counts["settings"] += 1
    for p in data.get("providers") or []:
        if p.get("url"):
            add_provider(p.get("name", "Provider"), p["url"], p.get("type", "IPTV"), p.get("user_agent", ""))
            counts["providers"] += 1
    for ext in data.get("extensions") or []:
        if isinstance(ext, str) and ext.strip():
            set_extension_installed(ext.strip(), True)
    for fav in data.get("favorites") or []:
        if fav.get("url"):
            with get_db() as conn:
                if not conn.execute("SELECT url FROM channel_favorites WHERE url = ?", (fav["url"],)).fetchone():
                    toggle_channel_favorite(fav)
                    counts["favorites"] += 1
    return counts


def reorder_channel_favorites(ordered_urls: list[str]):
    with get_db() as conn:
        for idx, url in enumerate(ordered_urls):
            conn.execute("UPDATE channel_favorites SET sort_order = ? WHERE url = ?", (idx, url))


def list_custom_groups() -> list[dict]:
    import json
    with get_db() as conn:
        groups = conn.execute("SELECT * FROM custom_groups ORDER BY id ASC").fetchall()
        result = []
        for g in groups:
            gd = dict(g)
            chs = conn.execute(
                "SELECT * FROM custom_group_channels WHERE group_id = ? ORDER BY added_at ASC",
                (g["id"],),
            ).fetchall()
            gd["channels"] = []
            for c in chs:
                cd = dict(c)
                cd["group"] = g["name"]
                try:
                    cd["headers"] = json.loads(cd.pop("headers_json", "{}") or "{}")
                except Exception:
                    cd["headers"] = {}
                gd["channels"].append(cd)
            result.append(gd)
        return result


def create_custom_group(name: str) -> dict:
    clean = (name or "").strip()
    if not clean:
        raise ValueError("Group name is required")
    with get_db() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO custom_groups (name, created_at) VALUES (?, ?)",
            (clean, time.time()),
        )
        row = conn.execute("SELECT * FROM custom_groups WHERE name = ?", (clean,)).fetchone()
        return dict(row)


def delete_custom_group(group_id: int) -> bool:
    with get_db() as conn:
        conn.execute("DELETE FROM custom_group_channels WHERE group_id = ?", (group_id,))
        cur = conn.execute("DELETE FROM custom_groups WHERE id = ?", (group_id,))
        return cur.rowcount > 0


def set_channel_in_custom_group(group_id: int, ch: dict, member: bool = True) -> dict:
    import json
    url = (ch.get("url") or "").strip()
    if not url:
        return {"ok": False}
    with get_db() as conn:
        if member:
            conn.execute(
                """INSERT OR REPLACE INTO custom_group_channels
                   (group_id, url, name, logo, source, headers_json, added_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    group_id,
                    url,
                    ch.get("name", "Channel"),
                    ch.get("logo", ""),
                    ch.get("source", ""),
                    json.dumps(ch.get("headers") or {}),
                    time.time(),
                ),
            )
        else:
            conn.execute("DELETE FROM custom_group_channels WHERE group_id = ? AND url = ?", (group_id, url))
    return {"ok": True, "group_id": group_id, "url": url, "member": member}


def list_hidden_channels() -> list[dict]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM hidden_channels ORDER BY created_at DESC").fetchall()
        return [dict(r) for r in rows]


def set_channel_hidden(url: str, hidden: bool = True, name: str = "") -> dict:
    clean = (url or "").strip()
    if not clean:
        return {"hidden": False}
    with get_db() as conn:
        if hidden:
            conn.execute(
                "INSERT OR REPLACE INTO hidden_channels (url, name, created_at) VALUES (?, ?, ?)",
                (clean, name, time.time()),
            )
        else:
            conn.execute("DELETE FROM hidden_channels WHERE url = ?", (clean,))
    return {"hidden": hidden, "url": clean}
