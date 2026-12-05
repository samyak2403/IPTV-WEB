# IPTVMine Pro — Python Flask Web Edition

A full-featured web version of **IPTVMine Pro** built with **Python Flask** + **Node.js 18+ Vega Extension Runner**, designed to run smoothly on any PC, phone, or **Smart TV browser** (no heavy Android WebView scraping on the TV).

## Features Included
- **Live TV (M3U / M3U8):** Add multiple M3U playlists, category filtering, instant channel search, `#EXTVLCOPT` header support, and built-in HLS.js playback.
- **VOD Movies & Series (Vega JS Extensions):** Add Vega provider repos (with automatic `cdn.jsdelivr.net` mirror fallback), install/uninstall extensions, browse catalogs, search, view movie/series details & episodes.
- **Dead-Link Probing & Auto-Fallback:** Automatically probes every stream candidate (including single-link servers), drops HTML/429/daily-limit/expired URLs, prefers 8-bit H.264 for TV/browser compatibility, and auto-switches servers.
- **Built-in HLS & Range Stream Proxy (`/api/proxy`):** Handles CORS, custom `User-Agent`/`Referer` headers, `206 Partial Content` seeking, and `.m3u8` segment rewriting.
- **DNS over HTTPS (DoH):** Cloudflare (`1.1.1.1`), Google (`8.8.8.8`), AdGuard DNS, Custom DoH URL, or System Default with live latency testing and a 5-minute failure circuit breaker.
- **Watch History, Bookmarks & Direct Videos:** Persisted in local SQLite (`iptvmine.db`).
- **Mobile + Desktop + Smart TV 10ft UI:** AMOLED Black / Dark / Light themes, TV Mode toggle, and keyboard/TV-remote D-pad navigation (`ArrowLeft`/`ArrowRight` ±10s seek, `Space` play/pause, `Esc`/`Back` close).

## Quick Start

### Prerequisites
- **Python 3.10+**
- **Node.js 18+** (only required if you use Vega JavaScript movie extensions; zero `npm install` needed)

### Run Locally
```bash
pip install -r requirements.txt
python run.py
```
Then open:
- On the same PC: `http://localhost:5000`
- On your Smart TV / Phone browser (same Wi-Fi): `http://<YOUR_PC_IP>:5000`

### Deploy with Docker (Render / Railway / VPS)
```bash
docker build -t iptvmine-web .
docker run -p 5000:5000 iptvmine-web
```

## Project Folder Structure (`v1.6.0`)

```text
iptvmine-flask-web/
├── app.py                        # Flask app factory & Blueprint registration
├── run.py                        # Server entry point
├── backend/
│   ├── core/                     # Core engines & data layer
│   │   ├── database.py           # SQLite persistence
│   │   ├── dns_resolver.py       # DNS-over-HTTPS resolver & latency tester
│   │   ├── m3u_parser.py         # M3U/M3U8 playlist parser & cache
│   │   ├── stream_selector.py    # Live stream prober & browser-compatibility ranker
│   │   ├── subtitles.py          # .srt / .vtt to WebVTT converter & sync offset
│   │   ├── vega_runner.py        # Extension runner & TTL cache
│   │   └── vega_exec.mjs         # Zero-dependency Node.js 18+ extension runtime
│   └── routes/                   # Modular Flask Blueprints
│       ├── pages.py              # Page routes (/, /home, /live, /movies, /history, /settings)
│       ├── providers.py          # Providers, extensions, DoH DNS, settings, backup, stats
│       ├── live.py               # Live TV channels, favorites, custom groups, hidden channels
│       ├── movies.py             # VOD home rows, catalog, posts, meta, episodes, stream resolver
│       ├── library.py            # Watch history & bookmarks
│       └── media.py              # HLS/Range stream proxy & subtitle conversion
├── templates/
│   ├── base.html                 # Master HTML layout shell
│   ├── components/               # Reusable UI partials
│   │   ├── navbar.html           # Top header bar
│   │   ├── sidebar.html          # Navigation rail / mobile bottom bar
│   │   ├── modals.html           # Provider, Detail, Search, Hidden & Group modals
│   │   └── player.html           # Fullscreen video player & subtitle panel
│   └── pages/                    # Dedicated template for each page
│       ├── home.html             # Home dashboard
│       ├── live.html             # Live TV channels
│       ├── movies.html           # Movies & Series catalog
│       ├── history.html          # Watch History & Bookmarks
│       └── settings.html         # Settings, Extensions, DoH & Backup
└── static/
    ├── css/style.css             # Responsive 4-breakpoint theme styles
    └── js/app.js                 # SPA router, instant UI cache, HLS player & controls
```
