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
    db_dir = os.path.dirname(os.path.abspath(DB_PATH))
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=15000")
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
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
            
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user',
                is_verified INTEGER NOT NULL DEFAULT 0,
                is_active INTEGER NOT NULL DEFAULT 1,
                last_ip TEXT DEFAULT '',
                last_location TEXT DEFAULT '',
                last_login_at REAL DEFAULT 0,
                created_at REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS otp_codes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL,
                purpose TEXT NOT NULL,
                code_hash TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                expires_at REAL NOT NULL,
                used INTEGER NOT NULL DEFAULT 0,
                created_at REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS visitor_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ip TEXT NOT NULL,
                country TEXT DEFAULT '',
                region TEXT DEFAULT '',
                city TEXT DEFAULT '',
                isp TEXT DEFAULT '',
                path TEXT NOT NULL,
                method TEXT DEFAULT 'GET',
                user_email TEXT DEFAULT '',
                user_agent TEXT DEFAULT '',
                created_at REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS admin_audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                actor_email TEXT DEFAULT '',
                action TEXT NOT NULL,
                target TEXT DEFAULT '',
                ip TEXT DEFAULT '',
                details TEXT DEFAULT '',
                created_at REAL NOT NULL
            );
            
            CREATE TABLE IF NOT EXISTS user_watch_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner_key TEXT NOT NULL,
                item_key TEXT NOT NULL,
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
                updated_at REAL NOT NULL,
                UNIQUE(owner_key, item_key)
            );
            CREATE TABLE IF NOT EXISTS user_bookmarks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner_key TEXT NOT NULL,
                item_key TEXT NOT NULL,
                title TEXT NOT NULL,
                poster TEXT DEFAULT '',
                media_type TEXT NOT NULL DEFAULT 'movie',
                provider_url TEXT DEFAULT '',
                scraper_value TEXT DEFAULT '',
                meta_link TEXT DEFAULT '',
                stream_url TEXT DEFAULT '',
                created_at REAL NOT NULL,
                UNIQUE(owner_key, item_key)
            );
            CREATE TABLE IF NOT EXISTS user_channel_favorites (
                owner_key TEXT NOT NULL,
                url TEXT NOT NULL,
                name TEXT NOT NULL,
                logo TEXT DEFAULT '',
                group_name TEXT DEFAULT '',
                source TEXT DEFAULT '',
                headers_json TEXT DEFAULT '{}',
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at REAL NOT NULL,
                PRIMARY KEY (owner_key, url)
            );
            CREATE TABLE IF NOT EXISTS user_custom_groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner_key TEXT NOT NULL,
                name TEXT NOT NULL,
                created_at REAL NOT NULL,
                UNIQUE(owner_key, name)
            );
            CREATE TABLE IF NOT EXISTS user_hidden_channels (
                owner_key TEXT NOT NULL,
                url TEXT NOT NULL,
                name TEXT DEFAULT '',
                created_at REAL NOT NULL,
                PRIMARY KEY (owner_key, url)
            );
            
            CREATE TABLE IF NOT EXISTS user_providers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner_key TEXT NOT NULL,
                name TEXT NOT NULL,
                url TEXT NOT NULL,
                type TEXT NOT NULL DEFAULT 'IPTV',
                is_active INTEGER NOT NULL DEFAULT 1,
                user_agent TEXT DEFAULT '',
                created_at REAL NOT NULL,
                UNIQUE(owner_key, url)
            );
            CREATE TABLE IF NOT EXISTS user_extensions (
                owner_key TEXT NOT NULL,
                value TEXT NOT NULL,
                display_name TEXT DEFAULT '',
                installed INTEGER NOT NULL DEFAULT 1,
                installed_at REAL NOT NULL,
                PRIMARY KEY (owner_key, value)
            );
            CREATE TABLE IF NOT EXISTS user_settings (
                owner_key TEXT NOT NULL,
                key TEXT NOT NULL,
                value TEXT NOT NULL,
                PRIMARY KEY (owner_key, key)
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


def get_setting(key: str, default: str = "", owner_key: str = "global") -> str:
    with get_db() as conn:
        if owner_key != "global":
            row = conn.execute("SELECT value FROM user_settings WHERE owner_key = ? AND key = ?", (owner_key, key)).fetchone()
            if row:
                return row["value"]
            return default
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else default


def set_setting(key: str, value: str, owner_key: str = "global"):
    with get_db() as conn:
        if owner_key != "global":
            conn.execute(
                "INSERT INTO user_settings (owner_key, key, value) VALUES (?, ?, ?) ON CONFLICT(owner_key, key) DO UPDATE SET value = excluded.value",
                (owner_key, key, str(value)),
            )
        else:
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, str(value)),
            )


def set_setting_if_absent(key: str, value: str, owner_key: str = "global") -> None:
    with get_db() as conn:
        if owner_key != "global":
            conn.execute(
                "INSERT OR IGNORE INTO user_settings (owner_key, key, value) VALUES (?, ?, ?)",
                (owner_key, key, str(value)),
            )
        else:
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (key, str(value)),
            )


def get_all_settings(owner_key: str = "global") -> dict[str, str]:
    defaults = {
        "dns_mode": "cloudflare",
        "custom_doh_url": "",
        "theme": "amoled",
        "tv_mode": "auto",
        "prefer_h264": "true",
        "selected_vega_provider": "",
    }
    with get_db() as conn:
        if owner_key != "global":
            rows = conn.execute("SELECT key, value FROM user_settings WHERE owner_key = ?", (owner_key,)).fetchall()
        else:
            rows = conn.execute("SELECT key, value FROM settings").fetchall()
        for r in rows:
            defaults[r["key"]] = r["value"]
    return defaults


def list_providers(provider_type: str | None = None, active_only: bool = False, owner_key: str = "global") -> list[dict]:
    query = "SELECT * FROM user_providers WHERE owner_key = ?"
    params: list = [owner_key]
    if provider_type:
        query += " AND UPPER(type) = ?"
        params.append(provider_type.upper())
    if active_only:
        query += " AND is_active = 1"
    query += " ORDER BY created_at DESC"
    with get_db() as conn:
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]


def add_provider(name: str, url: str, provider_type: str = "IPTV", user_agent: str = "", owner_key: str = "global") -> dict:
    now = time.time()
    clean_url = url.strip()
    clean_name = (name or "").strip() or clean_url
    clean_type = (provider_type or "IPTV").upper()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO user_providers (owner_key, name, url, type, is_active, user_agent, created_at)
            VALUES (?, ?, ?, ?, 1, ?, ?)
            ON CONFLICT(owner_key, url) DO UPDATE SET
                name = excluded.name,
                type = excluded.type,
                user_agent = excluded.user_agent,
                is_active = 1
            """,
            (owner_key, clean_name, clean_url, clean_type, user_agent.strip(), now),
        )
        row = conn.execute("SELECT * FROM user_providers WHERE owner_key = ? AND url = ?", (owner_key, clean_url)).fetchone()
        return dict(row)


def update_provider(provider_id: int, fields: dict, owner_key: str = "global") -> dict | None:
    allowed = {"name", "url", "type", "is_active", "user_agent"}
    updates, params = [], []
    for k, v in fields.items():
        if k in allowed:
            updates.append(f"{k} = ?")
            params.append(int(bool(v)) if k == "is_active" else v)
    if not updates:
        return None
    params.extend([provider_id, owner_key])
    with get_db() as conn:
        conn.execute(f"UPDATE user_providers SET {', '.join(updates)} WHERE id = ? AND owner_key = ?", params)
        row = conn.execute("SELECT * FROM user_providers WHERE id = ? AND owner_key = ?", (provider_id, owner_key)).fetchone()
        return dict(row) if row else None


def delete_provider(provider_id: int, owner_key: str = "global") -> bool:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM user_providers WHERE id = ? AND owner_key = ?", (provider_id, owner_key))
        return cur.rowcount > 0


def get_installed_extensions(owner_key: str = "global") -> list[str]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT value FROM user_extensions WHERE owner_key = ? AND installed = 1 ORDER BY installed_at ASC",
            (owner_key,),
        ).fetchall()
        return [r["value"] for r in rows]


def set_extension_installed(value: str, installed: bool, display_name: str = "", owner_key: str = "global"):
    now = time.time()
    with get_db() as conn:
        if installed:
            conn.execute(
                """
                INSERT INTO user_extensions (owner_key, value, display_name, installed, installed_at)
                VALUES (?, ?, ?, 1, ?)
                ON CONFLICT(owner_key, value) DO UPDATE SET installed = 1, display_name = COALESCE(NULLIF(excluded.display_name, ''), display_name)
                """,
                (owner_key, value, display_name, now),
            )
        else:
            conn.execute("DELETE FROM user_extensions WHERE owner_key = ? AND value = ?", (owner_key, value))


def list_watch_history(limit: int = 50, owner_key: str = "global") -> list[dict]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM user_watch_history WHERE owner_key = ? ORDER BY updated_at DESC LIMIT ?",
            (owner_key, limit),
        ).fetchall()
        return [dict(r) for r in rows]


def upsert_watch_history(item: dict, owner_key: str = "global") -> dict:
    now = time.time()
    item_key = item.get("item_key") or item.get("meta_link") or item.get("stream_url") or item.get("title", "unknown")
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO user_watch_history (
                owner_key, item_key, title, subtitle, poster, stream_url, media_type,
                provider_url, scraper_value, meta_link, position_sec, duration_sec, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(owner_key, item_key) DO UPDATE SET
                title = excluded.title,
                subtitle = excluded.subtitle,
                poster = COALESCE(NULLIF(excluded.poster, ''), poster),
                stream_url = excluded.stream_url,
                position_sec = excluded.position_sec,
                duration_sec = excluded.duration_sec,
                updated_at = excluded.updated_at
            """,
            (
                owner_key,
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
        row = conn.execute(
            "SELECT * FROM user_watch_history WHERE owner_key = ? AND item_key = ?",
            (owner_key, item_key),
        ).fetchone()
        return dict(row)


def clear_watch_history(item_id: int | None = None, owner_key: str = "global"):
    with get_db() as conn:
        if item_id is not None:
            conn.execute("DELETE FROM user_watch_history WHERE id = ? AND owner_key = ?", (item_id, owner_key))
        else:
            conn.execute("DELETE FROM user_watch_history WHERE owner_key = ?", (owner_key,))


def list_bookmarks(owner_key: str = "global") -> list[dict]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM user_bookmarks WHERE owner_key = ? ORDER BY created_at DESC",
            (owner_key,),
        ).fetchall()
        return [dict(r) for r in rows]


def toggle_bookmark(item: dict, owner_key: str = "global") -> dict:
    item_key = item.get("item_key") or item.get("meta_link") or item.get("stream_url") or item.get("title", "unknown")
    with get_db() as conn:
        existing = conn.execute(
            "SELECT id FROM user_bookmarks WHERE owner_key = ? AND item_key = ?",
            (owner_key, item_key),
        ).fetchone()
        if existing:
            conn.execute("DELETE FROM user_bookmarks WHERE owner_key = ? AND item_key = ?", (owner_key, item_key))
            return {"bookmarked": False, "item_key": item_key}
        conn.execute(
            """
            INSERT INTO user_bookmarks (owner_key, item_key, title, poster, media_type, provider_url, scraper_value, meta_link, stream_url, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                owner_key,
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


def list_channel_favorites(owner_key: str = "global") -> list[dict]:
    import json
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM user_channel_favorites WHERE owner_key = ? ORDER BY sort_order ASC, created_at ASC",
            (owner_key,),
        ).fetchall()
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


def toggle_channel_favorite(ch: dict, owner_key: str = "global") -> dict:
    import json
    url = (ch.get("url") or "").strip()
    if not url:
        return {"favorited": False}
    with get_db() as conn:
        existing = conn.execute(
            "SELECT url FROM user_channel_favorites WHERE owner_key = ? AND url = ?",
            (owner_key, url),
        ).fetchone()
        if existing:
            conn.execute("DELETE FROM user_channel_favorites WHERE owner_key = ? AND url = ?", (owner_key, url))
            return {"favorited": False, "url": url}
        conn.execute(
            """INSERT INTO user_channel_favorites (owner_key, url, name, logo, group_name, source, headers_json, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                owner_key,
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


def export_backup(owner_key: str = "global") -> dict:
    return {
        "version": "2.0.2",
        "exported_at": time.time(),
        "settings": get_all_settings(owner_key=owner_key),
        "providers": list_providers(owner_key=owner_key),
        "extensions": get_installed_extensions(owner_key=owner_key),
        "favorites": list_channel_favorites(owner_key=owner_key),
        "bookmarks": list_bookmarks(owner_key=owner_key),
    }


def import_backup(data: dict, owner_key: str = "global") -> dict:
    counts = {"providers": 0, "settings": 0, "favorites": 0, "bookmarks": 0}
    for k, v in (data.get("settings") or {}).items():
        set_setting(str(k), str(v), owner_key=owner_key)
        counts["settings"] += 1
    for p in data.get("providers") or []:
        if p.get("url"):
            add_provider(p.get("name", "Provider"), p["url"], p.get("type", "IPTV"), p.get("user_agent", ""), owner_key=owner_key)
            counts["providers"] += 1
    for ext in data.get("extensions") or []:
        if isinstance(ext, str) and ext.strip():
            set_extension_installed(ext.strip(), True, owner_key=owner_key)
    for fav in data.get("favorites") or []:
        if fav.get("url"):
            with get_db() as conn:
                if not conn.execute(
                    "SELECT url FROM user_channel_favorites WHERE owner_key = ? AND url = ?",
                    (owner_key, fav["url"]),
                ).fetchone():
                    toggle_channel_favorite(fav, owner_key=owner_key)
                    counts["favorites"] += 1
    return counts


def reorder_channel_favorites(ordered_urls: list[str], owner_key: str = "global"):
    with get_db() as conn:
        for idx, url in enumerate(ordered_urls):
            conn.execute(
                "UPDATE user_channel_favorites SET sort_order = ? WHERE owner_key = ? AND url = ?",
                (idx, owner_key, url),
            )


def list_custom_groups(owner_key: str = "global") -> list[dict]:
    import json
    with get_db() as conn:
        groups = conn.execute(
            "SELECT * FROM user_custom_groups WHERE owner_key = ? ORDER BY id ASC",
            (owner_key,),
        ).fetchall()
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


def create_custom_group(name: str, owner_key: str = "global") -> dict:
    clean = (name or "").strip()
    if not clean:
        raise ValueError("Group name is required")
    with get_db() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO user_custom_groups (owner_key, name, created_at) VALUES (?, ?, ?)",
            (owner_key, clean, time.time()),
        )
        row = conn.execute(
            "SELECT * FROM user_custom_groups WHERE owner_key = ? AND name = ?",
            (owner_key, clean),
        ).fetchone()
        return dict(row)


def delete_custom_group(group_id: int, owner_key: str = "global") -> bool:
    with get_db() as conn:
        owned = conn.execute(
            "SELECT id FROM user_custom_groups WHERE id = ? AND owner_key = ?",
            (group_id, owner_key),
        ).fetchone()
        if not owned:
            return False
        conn.execute("DELETE FROM custom_group_channels WHERE group_id = ?", (group_id,))
        cur = conn.execute("DELETE FROM user_custom_groups WHERE id = ? AND owner_key = ?", (group_id, owner_key))
        return cur.rowcount > 0


def set_channel_in_custom_group(group_id: int, ch: dict, member: bool = True, owner_key: str = "global") -> dict:
    import json
    url = (ch.get("url") or "").strip()
    if not url:
        return {"ok": False}
    with get_db() as conn:
        owned = conn.execute(
            "SELECT id FROM user_custom_groups WHERE id = ? AND owner_key = ?",
            (group_id, owner_key),
        ).fetchone()
        if not owned:
            return {"ok": False}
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


def list_hidden_channels(owner_key: str = "global") -> list[dict]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM user_hidden_channels WHERE owner_key = ? ORDER BY created_at DESC",
            (owner_key,),
        ).fetchall()
        return [dict(r) for r in rows]


def set_channel_hidden(url: str, hidden: bool = True, name: str = "", owner_key: str = "global") -> dict:
    clean = (url or "").strip()
    if not clean:
        return {"ok": False}
    with get_db() as conn:
        if hidden:
            conn.execute(
                "INSERT OR REPLACE INTO user_hidden_channels (owner_key, url, name, created_at) VALUES (?, ?, ?, ?)",
                (owner_key, clean, name, time.time()),
            )
        else:
            conn.execute("DELETE FROM user_hidden_channels WHERE owner_key = ? AND url = ?", (owner_key, clean))
    return {"ok": True, "url": clean, "hidden": hidden}


# ── Users, OTP, Visitor Analytics & Admin Audit Logs (v2.0.0) ────────────────

def create_user(name: str, email: str, password_hash: str, role: str = "user", is_verified: int = 0) -> dict:
    now = time.time()
    clean_email = email.strip().lower()
    with get_db() as conn:
        cur = conn.execute(
            "INSERT INTO users(name, email, password_hash, role, is_verified, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
            (name.strip(), clean_email, password_hash, role, int(is_verified), now),
        )
        row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def get_user_by_email(email: str) -> dict | None:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", ((email or "").strip().lower(),)).fetchone()
    return dict(row) if row else None


def get_user_by_id(user_id: int) -> dict | None:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


def list_users(search: str = "", limit: int = 200) -> list[dict]:
    with get_db() as conn:
        if search:
            q = f"%{search.strip().lower()}%"
            rows = conn.execute(
                "SELECT id, name, email, role, is_verified, is_active, last_ip, last_location, last_login_at, created_at "
                "FROM users WHERE lower(name) LIKE ? OR lower(email) LIKE ? ORDER BY created_at DESC LIMIT ?",
                (q, q, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, name, email, role, is_verified, is_active, last_ip, last_location, last_login_at, created_at "
                "FROM users ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
    return [dict(r) for r in rows]


def update_user_fields(user_id: int, updates: dict) -> dict | None:
    allowed = {"name", "role", "is_verified", "is_active", "last_ip", "last_location", "last_login_at", "password_hash"}
    parts, vals = [], []
    for k, v in updates.items():
        if k in allowed:
            parts.append(f"{k} = ?")
            vals.append(v)
    if not parts:
        return get_user_by_id(user_id)
    vals.append(user_id)
    with get_db() as conn:
        conn.execute(f"UPDATE users SET {', '.join(parts)} WHERE id = ?", vals)
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


def delete_user(user_id: int) -> bool:
    owner_key = f"user:{user_id}"
    with get_db() as conn:
        row = conn.execute("SELECT email FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            return False
        email = (row["email"] or "").strip().lower()
        if email:
            conn.execute("DELETE FROM otp_codes WHERE email = ?", (email,))
        for tbl in (
            "user_providers",
            "user_extensions",
            "user_settings",
            "user_watch_history",
            "user_bookmarks",
            "user_channel_favorites",
            "user_custom_groups",
            "user_hidden_channels",
        ):
            try:
                conn.execute(f"DELETE FROM {tbl} WHERE owner_key = ?", (owner_key,))
            except Exception:
                pass
        cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        return cur.rowcount > 0


def store_otp_code(email: str, purpose: str, code_hash: str, ttl_seconds: int = 600) -> None:
    now = time.time()
    clean_email = email.strip().lower()
    with get_db() as conn:
        conn.execute("UPDATE otp_codes SET used = 1 WHERE email = ? AND purpose = ? AND used = 0", (clean_email, purpose))
        conn.execute(
            "INSERT INTO otp_codes(email, purpose, code_hash, attempts, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?, 0, ?)",
            (clean_email, purpose, code_hash, now + ttl_seconds, now),
        )


def verify_otp_record(email: str, purpose: str, code_hash: str, max_attempts: int = 5) -> tuple[bool, str]:
    now = time.time()
    clean_email = email.strip().lower()
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM otp_codes WHERE email = ? AND purpose = ? AND used = 0 ORDER BY id DESC LIMIT 1",
            (clean_email, purpose),
        ).fetchone()
        if not row:
            return False, "No active OTP found. Please request a new code."
        if now > row["expires_at"]:
            conn.execute("UPDATE otp_codes SET used = 1 WHERE id = ?", (row["id"],))
            return False, "OTP has expired. Please request a new code."
        if row["attempts"] >= max_attempts:
            conn.execute("UPDATE otp_codes SET used = 1 WHERE id = ?", (row["id"],))
            return False, "Too many failed attempts. Please request a new code."
        if row["code_hash"] != code_hash:
            conn.execute("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?", (row["id"],))
            return False, "Invalid OTP code. Please try again."
        conn.execute("UPDATE otp_codes SET used = 1 WHERE id = ?", (row["id"],))
        return True, "Verified"


def add_visitor_log(ip: str, country: str, region: str, city: str, isp: str, path: str, method: str, user_email: str, user_agent: str) -> None:
    with get_db() as conn:
        conn.execute(
            "INSERT INTO visitor_logs(ip, country, region, city, isp, path, method, user_email, user_agent, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (ip, country, region, city, isp, path, method, user_email, (user_agent or "")[:240], time.time()),
        )


def list_visitor_logs(search: str = "", limit: int = 200) -> list[dict]:
    with get_db() as conn:
        if search:
            q = f"%{search.strip().lower()}%"
            rows = conn.execute(
                "SELECT * FROM visitor_logs WHERE lower(ip) LIKE ? OR lower(country) LIKE ? OR lower(city) LIKE ? "
                "OR lower(path) LIKE ? OR lower(user_email) LIKE ? ORDER BY created_at DESC LIMIT ?",
                (q, q, q, q, q, limit),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM visitor_logs ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]


def clear_visitor_logs() -> None:
    with get_db() as conn:
        conn.execute("DELETE FROM visitor_logs")


def add_audit_log(actor_email: str, action: str, target: str = "", ip: str = "", details: str = "") -> None:
    with get_db() as conn:
        conn.execute(
            "INSERT INTO admin_audit_logs(actor_email, action, target, ip, details, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            ((actor_email or "").lower(), action, target, ip, details[:300], time.time()),
        )


def list_audit_logs(limit: int = 150) -> list[dict]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]


def get_admin_overview_stats() -> dict:
    day_ago = time.time() - 86400.0
    with get_db() as conn:
        total_users = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        verified_users = conn.execute("SELECT COUNT(*) FROM users WHERE is_verified = 1").fetchone()[0]
        total_visits = conn.execute("SELECT COUNT(*) FROM visitor_logs").fetchone()[0]
        visits_24h = conn.execute("SELECT COUNT(*) FROM visitor_logs WHERE created_at >= ?", (day_ago,)).fetchone()[0]
        unique_ips = conn.execute("SELECT COUNT(DISTINCT ip) FROM visitor_logs").fetchone()[0]
        guest_visits = conn.execute("SELECT COUNT(*) FROM visitor_logs WHERE user_email = ''").fetchone()[0]
        audit_count = conn.execute("SELECT COUNT(*) FROM admin_audit_logs").fetchone()[0]
    return {
        "total_users": total_users,
        "verified_users": verified_users,
        "total_visits": total_visits,
        "visits_24h": visits_24h,
        "unique_ips": unique_ips,
        "guest_visits": guest_visits,
        "audit_count": audit_count,
    }
