/**
 * FebCineBox — Standalone ShowBox/FebBox Host & Player Web App
 * Refined Neo-Brutalist (Bruddle-inspired) Light & Dark UI
 * Cloudflare Worker + KV Sync (FEBCINEBOX_KV)
 */

const TMDB_API_KEY = "307b7b8ef035c6aa336900aef4e203bd";
const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";
const TMDB_BACKDROP = "https://image.tmdb.org/t/p/w780";

const DEFAULT_STATE = {
  activeWorldId: "world-default",
  worlds: [
    {
      id: "world-default",
      name: "Main World",
      color: "#9B8AFB", // Muted Lavender
      cookie: "",
      quota: null,
      favorites: [],
      cached: []
    }
  ]
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders() });
    }

    try {
      // 1. State Sync (Cloudflare KV with graceful fallback)
      if (path === "/api/state") {
        if (request.method === "GET") {
          const state = await loadState(env);
          return jsonResponse(state);
        }
        if (request.method === "POST") {
          const body = await request.json();
          const saved = await saveState(env, body);
          return jsonResponse({ ok: true, state: saved });
        }
      }

      // 2. FebBox Quota Checker for Selected Cookie World
      if (path === "/api/quota" && request.method === "POST") {
        const { cookie } = await request.json();
        const quota = await checkFebBoxQuota(cookie);
        return jsonResponse(quota);
      }

      // 3. TMDB Catalogs & Search Proxy
      if (path === "/api/tmdb") {
        const endpoint = url.searchParams.get("endpoint") || "/trending/all/day";
        const query = url.searchParams.get("query") || "";
        const page = url.searchParams.get("page") || "1";
        const data = await fetchTmdb(endpoint, query, page);
        return jsonResponse(data);
      }

      // 4. TMDB Season Details + External IDs (IMDb ID)
      if (path === "/api/tmdb/details") {
        const type = url.searchParams.get("type") || "movie";
        const id = url.searchParams.get("id");
        const season = url.searchParams.get("season");
        const data = await fetchTmdbDetails(type, id, season);
        return jsonResponse(data);
      }

      // 5. ShowBox / FebBox Stream Resolver (ORG, 4K, 1080p, 720p, 360p + FebBox Subs)
      if (path === "/api/resolve" && request.method === "POST") {
        const payload = await request.json();
        const resolved = await resolveShowBoxEngine(payload, env);
        return jsonResponse(resolved);
      }

      // 6. Unified Subtitles (OpenSubtitles v3 + FebBox tracks + SRT->VTT proxy)
      if (path === "/api/subtitles") {
        const imdbId = url.searchParams.get("imdbId") || "";
        const season = url.searchParams.get("season") || "";
        const episode = url.searchParams.get("episode") || "";
        const subs = await fetchOpenSubtitlesV3(imdbId, season, episode);
        return jsonResponse({ subtitles: subs });
      }

      if (path === "/api/sub-vtt") {
        const subUrl = url.searchParams.get("url");
        if (!subUrl) return new Response("Missing url", { status: 400 });
        return await proxySubtitleAsVtt(subUrl);
      }

      // Serve Standalone Web App HTML
      return new Response(renderAppHtml(), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store"
        }
      });
    } catch (err) {
      return jsonResponse({ error: err.message || "Internal error" }, 500);
    }
  }
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders()
    }
  });
}

// ============================================================================
// KV STORAGE SYNC
// ============================================================================
async function loadState(env) {
  if (!env || !env.FEBCINEBOX_KV) {
    return { ...DEFAULT_STATE, kvConnected: false };
  }
  const raw = await env.FEBCINEBOX_KV.get("FEBCINEBOX_STATE_V1");
  if (!raw) {
    return { ...DEFAULT_STATE, kvConnected: true };
  }
  try {
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_STATE, ...parsed, kvConnected: true };
  } catch {
    return { ...DEFAULT_STATE, kvConnected: true };
  }
}

async function saveState(env, incoming) {
  const clean = {
    activeWorldId: incoming.activeWorldId || DEFAULT_STATE.activeWorldId,
    worlds: Array.isArray(incoming.worlds) && incoming.worlds.length ? incoming.worlds : DEFAULT_STATE.worlds
  };
  if (env && env.FEBCINEBOX_KV) {
    await env.FEBCINEBOX_KV.put("FEBCINEBOX_STATE_V1", JSON.stringify(clean));
    return { ...clean, kvConnected: true };
  }
  return { ...clean, kvConnected: false };
}

// ============================================================================
// FEBBOX QUOTA CHECKER (user_cards endpoint)
// ============================================================================
async function checkFebBoxQuota(rawCookie) {
  if (!rawCookie || !rawCookie.trim()) {
    return { ok: false, error: "No UI cookie set for this world." };
  }
  const cookieHeader = rawCookie.includes("ui=") ? rawCookie.trim() : `ui=${rawCookie.trim()}`;
  const start = Date.now();
  try {
    const res = await fetch("https://www.febbox.com/console/user_cards", {
      headers: {
        "Cookie": cookieHeader,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        "Referer": "https://www.febbox.com/"
      }
    });
    const ms = Date.now() - start;
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, error: "Invalid or expired FebBox UI cookie.", latencyMs: ms };
    }

    // Parse standard FebBox user_cards flow/traffic fields
    const data = json.data || json;
    const flow = data.flow || data.traffic || data;
    const totalMb = Number(flow.traffic_limit_mb || flow.total_mb || 10240);
    const usedMb = Number(flow.traffic_used_mb || flow.used_mb || 0);
    const leftMb = Math.max(0, totalMb - usedMb);

    return {
      ok: true,
      totalGb: +(totalMb / 1024).toFixed(2),
      usedGb: +(usedMb / 1024).toFixed(2),
      leftGb: +(leftMb / 1024).toFixed(2),
      leftMb: Math.round(leftMb),
      percentUsed: totalMb > 0 ? Math.min(100, Math.round((usedMb / totalMb) * 100)) : 0,
      latencyMs: ms,
      checkedAt: Date.now()
    };
  } catch (err) {
    return { ok: false, error: err.message || "Quota check failed" };
  }
}

// ============================================================================
// TMDB CATALOGS & METADATA
// ============================================================================
async function fetchTmdb(endpoint, query, page) {
  const safePath = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const url = new URL(`${TMDB_BASE}${safePath}`);
  url.searchParams.set("api_key", TMDB_API_KEY);
  url.searchParams.set("language", "en-US");
  url.searchParams.set("page", page);
  if (query) url.searchParams.set("query", query);

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`TMDB error ${res.status}`);
  return await res.json();
}

async function fetchTmdbDetails(type, id, season) {
  const mediaType = type === "tv" ? "tv" : "movie";
  const detailUrl = `${TMDB_BASE}/${mediaType}/${id}?api_key=${TMDB_API_KEY}&append_to_response=external_ids`;
  const detailRes = await fetch(detailUrl);
  const details = await detailRes.json();

  let episodes = [];
  if (mediaType === "tv" && season) {
    const sRes = await fetch(`${TMDB_BASE}/tv/${id}/season/${season}?api_key=${TMDB_API_KEY}`);
    if (sRes.ok) {
      const sData = await sRes.json();
      episodes = sData.episodes || [];
    }
  }
  return { details, episodes };
}

// ============================================================================
// SHOWBOX / FEBBOX STREAMING ENGINE (ORG, 4K, 1080p, 720p, 360p)
// ============================================================================
async function resolveShowBoxEngine({ tmdbId, imdbId, title, year, type, season, episode, cookie }, env) {
  if (!cookie || !cookie.trim()) {
    throw new Error("Active Cookie World has no FebBox UI cookie configured.");
  }

  // Optional custom upstream ShowBox/FebBox worker endpoint if configured in env.SHOWBOX_UPSTREAM
  if (env && env.SHOWBOX_UPSTREAM) {
    const u = new URL(env.SHOWBOX_UPSTREAM);
    u.searchParams.set("tmdbId", tmdbId || "");
    u.searchParams.set("imdbId", imdbId || "");
    u.searchParams.set("type", type || "movie");
    if (season) u.searchParams.set("season", season);
    if (episode) u.searchParams.set("episode", episode);
    const upRes = await fetch(u.toString(), {
      headers: { "x-febbox-cookie": cookie.trim() }
    });
    if (upRes.ok) {
      const raw = await upRes.json();
      return normalizeQualityTiers(raw.streams || raw, raw.subtitles || []);
    }
  }

  // Direct ShowBox -> FebBox share & file quality lookup
  const cookieHeader = cookie.includes("ui=") ? cookie.trim() : `ui=${cookie.trim()}`;
  const searchQuery = encodeURIComponent(title || "");
  const sbSearchUrl = `https://www.showbox.media/index/share_link?id=${tmdbId}&type=${type === "tv" ? 2 : 1}`;

  let shareKey = "";
  try {
    const sbRes = await fetch(sbSearchUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json"
      }
    });
    if (sbRes.ok) {
      const sbJson = await sbRes.json();
      const link = sbJson?.data?.link || "";
      const match = link.match(/\/share\/([a-zA-Z0-9_-]+)/);
      if (match) shareKey = match[1];
    }
  } catch (_) {}

  if (!shareKey) {
    return {
      tiers: {},
      availableOrder: [],
      febboxSubtitles: [],
      warning: `No direct FebBox share returned for "${title}" (${searchQuery}). Plug your showbox.js scraper URL into SHOWBOX_UPSTREAM or paste a direct FebBox share/stream in Cache.`
    };
  }

  // Fetch file list from FebBox share using the active World's UI cookie
  const listUrl = `https://www.febbox.com/file/file_share_list?share_key=${shareKey}&pwd=&parent_id=0`;
  const listRes = await fetch(listUrl, {
    headers: {
      "Cookie": cookieHeader,
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
      "Referer": `https://www.febbox.com/share/${shareKey}`
    }
  });
  const listJson = await listRes.json();
  const files = listJson?.data?.file_list || [];

  // Filter target episode if TV show
  let targetFiles = files;
  if (type === "tv" && season && episode) {
    const sPad = String(season).padStart(2, "0");
    const ePad = String(episode).padStart(2, "0");
    const epRegex = new RegExp(`S0?${season}E0?${episode}\\b|S${sPad}E${ePad}|\\b${season}x${ePad}\\b`, "i");
    const matched = files.filter(f => epRegex.test(f.file_name || ""));
    if (matched.length) targetFiles = matched;
  }

  // Request playable quality links (ORG, 4K, 1080p, 720p, 360p) via FebBox player endpoint
  const rawStreams = [];
  const febboxSubtitles = [];

  for (const file of targetFiles.slice(0, 4)) {
    const playerRes = await fetch("https://www.febbox.com/file/player", {
      method: "POST",
      headers: {
        "Cookie": cookieHeader,
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        "Referer": `https://www.febbox.com/share/${shareKey}`
      },
      body: `fid=${encodeURIComponent(file.fid)}&share_key=${encodeURIComponent(shareKey)}`
    });

    if (!playerRes.ok) continue;
    const pData = await playerRes.json();
    const sources = pData?.data?.sources || pData?.sources || [];
    const tracks = pData?.data?.tracks || pData?.tracks || [];

    for (const src of sources) {
      rawStreams.push({
        url: src.file || src.url,
        label: src.label || src.quality || "",
        size: file.file_size || src.size || "",
        fileName: file.file_name || "",
        isOrg: /org|original/i.test(src.label || "") || src.type === "org"
      });
    }

    for (const tr of tracks) {
      if (tr.file || tr.url) {
        febboxSubtitles.push({
          id: `fb-${febboxSubtitles.length}`,
          label: `${tr.label || tr.lang || "Subtitle"} [FebBox]`,
          lang: tr.lang || "en",
          source: "FebBox",
          url: tr.file || tr.url
        });
      }
    }
  }

  return normalizeQualityTiers(rawStreams, febboxSubtitles);
}

function normalizeQualityTiers(rawStreams, febboxSubtitles = []) {
  const order = ["ORG", "4K", "1080p", "720p", "360p"];
  const tiers = {};

  for (const item of rawStreams) {
    if (!item || !item.url) continue;
    const text = `${item.label} ${item.fileName}`.toUpperCase();
    let tier = "1080p";
    if (item.isOrg || text.includes("ORG")) tier = "ORG";
    else if (text.includes("2160") || text.includes("4K")) tier = "4K";
    else if (text.includes("1080")) tier = "1080p";
    else if (text.includes("720")) tier = "720p";
    else if (text.includes("360") || text.includes("480")) tier = "360p";

    const ext = item.url.includes(".m3u8")
      ? "HLS"
      : item.url.toLowerCase().includes(".mkv") || (item.fileName || "").toLowerCase().endsWith(".mkv")
      ? "MKV"
      : "MP4";

    if (!tiers[tier]) {
      tiers[tier] = {
        tier,
        url: item.url,
        size: item.size || "",
        container: ext,
        fileName: item.fileName || `${tier} Stream`
      };
    }
  }

  const availableOrder = order.filter(t => Boolean(tiers[t]));
  return { tiers, availableOrder, febboxSubtitles };
}

// ============================================================================
// OPENSUBTITLES V3 FREE LOOKUP + SRT TO VTT CONVERTER
// ============================================================================
async function fetchOpenSubtitlesV3(imdbId, season, episode) {
  if (!imdbId) return [];
  const cleanImdb = imdbId.startsWith("tt") ? imdbId : `tt${imdbId}`;
  const targetPath =
    season && episode
      ? `https://opensubtitles-v3.strem.io/subtitles/series/${cleanImdb}:${season}:${episode}.json`
      : `https://opensubtitles-v3.strem.io/subtitles/movie/${cleanImdb}.json`;

  try {
    const res = await fetch(targetPath, {
      headers: { "User-Agent": "FebCineBox/1.0" }
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data.subtitles) ? data.subtitles : [];
    return list.slice(0, 25).map((s, idx) => ({
      id: `osv3-${idx}-${s.id || idx}`,
      label: `${(s.lang || "eng").toUpperCase()} — ${s.title || "OpenSubtitles v3"} [OS v3]`,
      lang: s.lang || "en",
      source: "OS v3",
      url: s.url
    }));
  } catch {
    return [];
  }
}

async function proxySubtitleAsVtt(subUrl) {
  const res = await fetch(subUrl);
  if (!res.ok) return new Response("Subtitle fetch failed", { status: 502 });
  let text = await res.text();

  // Convert SRT timestamps (00:01:23,456) to WebVTT (00:01:23.456)
  if (!text.trim().startsWith("WEBVTT")) {
    text =
      "WEBVTT\n\n" +
      text
        .replace(/\r+/g, "")
        .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  }

  return new Response(text, {
    headers: {
      "Content-Type": "text/vtt; charset=utf-8",
      ...corsHeaders()
    }
  });
}

// ============================================================================
// FRONTEND HTML/CSS/JS (BRUDDLE NEO-BRUTALIST LIGHT & DARK + SHAKA PLAYER)
// ============================================================================
function renderAppHtml() {
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <title>FebCineBox — Cookie World Host & Player</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet">
  <script src="https://cdnjs.cloudflare.com/ajax/libs/shaka-player/5.3.7/shaka-player.compiled.js"></script>
  <style>
    :root {
      --world-accent: #9B8AFB;
      --world-accent-soft: color-mix(in srgb, var(--world-accent) 18%, transparent);
      --world-accent-contrast: #121215;

      /* Bruddle Refined Neo-Brutalist Light Mode */
      --bg: #FAF8F5;
      --surface: #FFFFFF;
      --surface-alt: #F3EFEA;
      --pastel-pink: #FBD5D5;
      --pastel-blue: #D3F1FA;
      --pastel-yellow: #FDF3C7;
      --pastel-mint: #D7F5E3;
      --text: #16161A;
      --text-muted: #5C5C66;
      --border: #18181B;
      --shadow: 3px 3px 0px #18181B;
      --shadow-sm: 2px 2px 0px #18181B;
      --radius: 12px;
      --radius-sm: 8px;
    }

    html[data-theme="dark"] {
      /* Bruddle Refined Neo-Brutalist Dark Mode */
      --bg: #121215;
      --surface: #1B1B20;
      --surface-alt: #24242B;
      --pastel-pink: #2E2023;
      --pastel-blue: #1D2B32;
      --pastel-yellow: #2D291C;
      --pastel-mint: #1C2D24;
      --text: #F4F4F6;
      --text-muted: #9E9EA9;
      --border: #383842;
      --shadow: 3px 3px 0px #09090B;
      --shadow-sm: 2px 2px 0px #09090B;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Plus Jakarta Sans', sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      padding-bottom: 78px;
      transition: background 0.2s ease, color 0.2s ease;
    }

    /* Sticky Top Header & Compact Cookie World Bar */
    .topbar {
      position: sticky;
      top: 0;
      z-index: 40;
      background: var(--surface);
      border-bottom: 1.5px solid var(--border);
      padding: 10px 14px;
    }
    .topbar-row1 {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 800;
      font-size: 1.05rem;
      letter-spacing: -0.02em;
    }
    .brand-dot {
      width: 14px;
      height: 14px;
      border-radius: 4px;
      background: var(--world-accent);
      border: 1.5px solid var(--border);
      box-shadow: 1.5px 1.5px 0px var(--border);
    }
    .top-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    /* Neo-Brutalist Buttons & Pills */
    .btn {
      font-family: inherit;
      font-weight: 700;
      font-size: 0.78rem;
      padding: 6px 11px;
      border-radius: var(--radius-sm);
      border: 1.5px solid var(--border);
      background: var(--surface);
      color: var(--text);
      box-shadow: var(--shadow-sm);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: transform 0.1s ease, box-shadow 0.1s ease;
    }
    .btn:active {
      transform: translate(1.5px, 1.5px);
      box-shadow: 0 0 0 var(--border);
    }
    .btn-accent {
      background: var(--world-accent);
      color: #121215;
    }
    .btn-sm { padding: 4px 8px; font-size: 0.72rem; }

    /* Compact Cookie World Switcher Strip */
    .world-strip {
      display: flex;
      align-items: center;
      gap: 7px;
      overflow-x: auto;
      padding-bottom: 4px;
      scrollbar-width: none;
    }
    .world-strip::-webkit-scrollbar { display: none; }
    .world-pill {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 11px;
      border-radius: 999px;
      border: 1.5px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
      font-weight: 700;
      font-size: 0.76rem;
      cursor: pointer;
    }
    .world-pill.active {
      background: var(--world-accent);
      color: #121215;
      box-shadow: var(--shadow-sm);
    }
    .world-swatch {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      border: 1px solid #18181B;
    }

    /* Compact Live Quota Strip for Selected World */
    .quota-bar-wrap {
      margin-top: 8px;
      padding: 7px 10px;
      border-radius: var(--radius-sm);
      border: 1.5px solid var(--border);
      background: var(--world-accent-soft);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 0.74rem;
    }
    .quota-progress {
      flex: 1;
      height: 8px;
      border-radius: 999px;
      border: 1.5px solid var(--border);
      background: var(--surface);
      overflow: hidden;
      max-width: 160px;
    }
    .quota-fill {
      height: 100%;
      background: var(--world-accent);
      width: 0%;
      transition: width 0.3s ease;
    }

    /* Main Container */
    .container {
      max-width: 1120px;
      margin: 0 auto;
      padding: 14px;
    }

    /* Search & Category Chips */
    .search-box {
      display: flex;
      gap: 8px;
      margin-bottom: 12px;
    }
    .input {
      width: 100%;
      font-family: inherit;
      font-size: 0.86rem;
      font-weight: 600;
      padding: 9px 12px;
      border-radius: var(--radius-sm);
      border: 1.5px solid var(--border);
      background: var(--surface);
      color: var(--text);
      box-shadow: var(--shadow-sm);
      outline: none;
    }
    .input:focus {
      border-color: var(--world-accent);
    }

    .cat-pills {
      display: flex;
      gap: 7px;
      overflow-x: auto;
      padding-bottom: 8px;
      margin-bottom: 12px;
      scrollbar-width: none;
    }
    .cat-pill {
      flex: 0 0 auto;
      padding: 6px 12px;
      border-radius: var(--radius-sm);
      border: 1.5px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-weight: 700;
      font-size: 0.76rem;
      cursor: pointer;
    }
    .cat-pill.active {
      background: var(--world-accent);
      color: #121215;
      box-shadow: var(--shadow-sm);
    }

    /* Media Grid */
    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin: 10px 0 10px;
    }
    .section-title {
      font-size: 1rem;
      font-weight: 800;
      letter-spacing: -0.02em;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(152px, 1fr));
      gap: 12px;
    }
    .card {
      background: var(--surface);
      border: 1.5px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .poster-wrap {
      position: relative;
      aspect-ratio: 2 / 3;
      background: var(--surface-alt);
      border-bottom: 1.5px solid var(--border);
    }
    .poster-wrap img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .fav-btn {
      position: absolute;
      top: 7px;
      right: 7px;
      width: 30px;
      height: 30px;
      border-radius: 8px;
      border: 1.5px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-weight: 800;
      cursor: pointer;
      display: grid;
      place-items: center;
      box-shadow: var(--shadow-sm);
    }
    .fav-btn.is-fav {
      background: var(--world-accent);
      color: #121215;
    }
    .card-body {
      padding: 9px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      flex: 1;
    }
    .meta-row {
      display: flex;
      gap: 5px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.68rem;
      color: var(--text-muted);
    }
    .badge {
      padding: 1px 5px;
      border-radius: 4px;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
      font-weight: 700;
    }
    .card-title {
      font-size: 0.84rem;
      font-weight: 800;
      line-height: 1.25;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .card-actions {
      margin-top: auto;
      display: flex;
      gap: 5px;
    }
    .card-actions .btn {
      flex: 1;
      justify-content: center;
    }

    /* Seasons & Episodes Drawer */
    .drawer {
      background: var(--surface);
      border: 1.5px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
      padding: 12px;
      margin-bottom: 16px;
    }
    .season-pills {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      padding: 8px 0;
    }
    .ep-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 8px;
      margin-top: 10px;
    }
    .ep-card {
      border: 1.5px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--surface-alt);
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    /* Custom Neo-Brutalist Video Player Stage */
    .player-shell {
      background: var(--surface);
      border: 1.5px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
      overflow: hidden;
      margin-bottom: 16px;
    }
    .video-frame {
      position: relative;
      background: #09090B;
      aspect-ratio: 16 / 9;
      width: 100%;
    }
    video {
      width: 100%;
      height: 100%;
      display: block;
      background: #000;
    }
    .player-controls {
      padding: 10px 12px;
      border-top: 1.5px solid var(--border);
      background: var(--surface);
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .scrub-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.72rem;
    }
    .scrub-bar {
      flex: 1;
      accent-color: var(--world-accent);
      cursor: pointer;
    }
    .quality-strip {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      border: 1.5px solid var(--border);
      background: var(--surface-alt);
    }
    .q-pill {
      padding: 4px 10px;
      border-radius: 6px;
      border: 1.5px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.74rem;
      font-weight: 700;
      cursor: pointer;
    }
    .q-pill.active {
      background: var(--world-accent);
      color: #121215;
      box-shadow: var(--shadow-sm);
    }

    /* Bottom Navigation */
    .bottom-nav {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      z-index: 40;
      background: var(--surface);
      border-top: 1.5px solid var(--border);
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      height: 58px;
    }
    .nav-item {
      border: none;
      border-right: 1.5px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-family: inherit;
      font-weight: 800;
      font-size: 0.82rem;
      cursor: pointer;
    }
    .nav-item:last-child { border-right: none; }
    .nav-item.active {
      background: var(--world-accent);
      color: #121215;
    }

    /* Modals */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 60;
      background: rgba(12, 12, 15, 0.65);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 14px;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: 100%;
      max-width: 560px;
      max-height: 86vh;
      overflow-y: auto;
      background: var(--surface);
      border: 1.5px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
      padding: 14px;
    }
    .world-card-item {
      padding: 10px;
      border-radius: var(--radius-sm);
      border: 1.5px solid var(--border);
      background: var(--surface-alt);
      margin-bottom: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .toast {
      position: fixed;
      bottom: 70px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 80;
      padding: 8px 14px;
      border-radius: 999px;
      border: 1.5px solid var(--border);
      background: var(--world-accent);
      color: #121215;
      font-weight: 800;
      font-size: 0.78rem;
      box-shadow: var(--shadow);
      display: none;
    }
  </style>
</head>
<body>

  <!-- TOP BAR: BRAND, THEME, FAVORITES BUTTON, COMPACT COOKIE WORLD SWITCHER & LIVE QUOTA -->
  <header class="topbar">
    <div class="topbar-row1">
      <div class="brand">
        <span class="brand-dot"></span>
        <span>FebCineBox</span>
        <span id="activeWorldBadge" class="badge">Main World</span>
      </div>
      <div class="top-actions">
        <button class="btn btn-sm" id="openFavoritesBtn" title="Cookie World Favorites">★ Favorites (<span id="favCountBadge">0</span>)</button>
        <button class="btn btn-sm" id="themeToggleBtn">Dark</button>
        <button class="btn btn-sm btn-accent" id="openWorldsModalBtn">+ Worlds</button>
      </div>
    </div>

    <div class="world-strip" id="worldStrip"></div>

    <div class="quota-bar-wrap">
      <div>
        <strong id="quotaWorldLabel">Main World</strong>:
        <span id="quotaText">Tap Check Quota</span>
      </div>
      <div class="quota-progress">
        <div class="quota-fill" id="quotaFill"></div>
      </div>
      <button class="btn btn-sm" id="checkQuotaBtn">Check Quota</button>
    </div>
  </header>

  <!-- MAIN VIEWPORT -->
  <main class="container">

    <!-- TAB 1: DISCOVERY (TRENDING, TMDB POPULAR, CATALOGS & SEASONS/EPISODES) -->
    <section id="viewDiscover">
      <div class="search-box">
        <input class="input" id="searchInput" type="text" placeholder="Search movies & TV shows on TMDB..." />
        <button class="btn btn-accent" id="searchBtn">Search</button>
      </div>

      <div class="cat-pills" id="catPills">
        <button class="cat-pill active" data-endpoint="/trending/all/day">Trending Today</button>
        <button class="cat-pill" data-endpoint="/movie/popular">Popular Movies</button>
        <button class="cat-pill" data-endpoint="/tv/popular">Popular TV</button>
        <button class="cat-pill" data-endpoint="/movie/top_rated">Top Rated Movies</button>
        <button class="cat-pill" data-endpoint="/tv/top_rated">Top Rated TV</button>
      </div>

      <!-- Seasons & Episodes Drawer (Opens when a TV Show is selected) -->
      <div id="seriesDrawer" class="drawer" style="display:none;"></div>

      <div class="section-head">
        <h2 class="section-title" id="catalogHeading">Trending Today</h2>
        <span class="meta-row" id="kvSyncStatus">Syncing...</span>
      </div>
      <div class="grid" id="catalogGrid"></div>
    </section>

    <!-- TAB 2: PLAYER & STREAM ENGINE -->
    <section id="viewPlayer" style="display:none;">
      <div class="player-shell">
        <div class="video-frame">
          <video id="videoEl" playsinline crossorigin="anonymous"></video>
        </div>
        <div class="player-controls">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div>
              <strong id="nowPlayingTitle">Select a title to play</strong>
              <div class="meta-row" id="nowPlayingMeta">Ready</div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button class="btn btn-sm" id="playPauseBtn">Play / Pause</button>
              <button class="btn btn-sm" id="seekBackBtn">-10s</button>
              <button class="btn btn-sm" id="seekFwdBtn">+10s</button>
              <button class="btn btn-sm" id="fullscreenBtn">Fullscreen</button>
              <a class="btn btn-sm btn-accent" id="externalPlayLink" href="#" target="_blank">Open External MKV</a>
            </div>
          </div>

          <div class="scrub-row">
            <span id="timeCur">00:00</span>
            <input type="range" class="scrub-bar" id="scrubBar" min="0" max="100" value="0" step="0.1" />
            <span id="timeDur">00:00</span>
          </div>

          <!-- QUALITY SWITCHER RIGHT UNDER THE PLAYER (ORG, 4K, 1080p, 720p, 360p) -->
          <div class="quality-strip">
            <span style="font-size:0.74rem; font-weight:800;">Quality:</span>
            <div id="qualityButtons" style="display:flex; gap:5px; flex-wrap:wrap;"></div>
          </div>

          <!-- SUBTITLE SELECTOR (FEBBOX + OPENSUBTITLES V3) -->
          <div class="quality-strip">
            <span style="font-size:0.74rem; font-weight:800;">Subtitles:</span>
            <select class="input" id="subtitleSelect" style="max-width:280px; padding:4px 8px; font-size:0.75rem;">
              <option value="">Off</option>
            </select>
            <button class="btn btn-sm" id="subDelayMinus">-0.5s</button>
            <span id="subOffsetLabel" class="meta-row">0.0s</span>
            <button class="btn btn-sm" id="subDelayPlus">+0.5s</button>
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 3: HOSTED / CACHED LINKS FOR ACTIVE COOKIE WORLD -->
    <section id="viewCached" style="display:none;">
      <div class="section-head">
        <h2 class="section-title">Hosted & Cached in <span id="cachedWorldName">Main World</span></h2>
        <button class="btn btn-sm" id="clearWorldCacheBtn">Clear World Cache</button>
      </div>
      <div class="grid" id="cachedGrid"></div>
    </section>

  </main>

  <!-- BOTTOM NAVIGATION -->
  <nav class="bottom-nav">
    <button class="nav-item active" data-tab="discover">Discover</button>
    <button class="nav-item" data-tab="player">Player</button>
    <button class="nav-item" data-tab="cached">Cached (<span id="cachedCountBadge">0</span>)</button>
  </nav>

  <!-- COOKIE WORLDS MANAGER MODAL -->
  <div class="modal-backdrop" id="worldsModal">
    <div class="modal">
      <div class="section-head">
        <h3 class="section-title">Manage Cookie Worlds</h3>
        <button class="btn btn-sm" id="closeWorldsModalBtn">Close [x]</button>
      </div>

      <div style="display:grid; gap:8px; margin-bottom:14px; padding:10px; border:1.5px solid var(--border); border-radius:var(--radius-sm); background:var(--pastel-yellow);">
        <strong style="font-size:0.8rem;">Create New Cookie World</strong>
        <input class="input" id="newWorldName" placeholder="World Name (e.g. Pod, Tyler, MATT)" />
        <div style="display:flex; gap:8px; align-items:center;">
          <label style="font-size:0.76rem; font-weight:700;">Universal World Color:</label>
          <input type="color" id="newWorldColor" value="#86EFAC" style="width:44px; height:32px; border:1.5px solid var(--border); border-radius:6px;" />
        </div>
        <input class="input" id="newWorldCookie" placeholder="Paste FebBox UI cookie (ui=...)" />
        <button class="btn btn-accent" id="addWorldBtn">Save Cookie World</button>
      </div>

      <div id="worldsList"></div>
    </div>
  </div>

  <!-- PER-WORLD FAVORITES MODAL (OPENS ACTIVE WORLD FIRST, ALLOWS SWITCHING TO INSPECT OTHERS) -->
  <div class="modal-backdrop" id="favoritesModal">
    <div class="modal">
      <div class="section-head">
        <h3 class="section-title">World Favorites</h3>
        <button class="btn btn-sm" id="closeFavoritesModalBtn">Close [x]</button>
      </div>
      <p style="font-size:0.76rem; color:var(--text-muted); margin-bottom:8px;">
        Viewing favorites per Cookie World. Switch worlds to play titles saved in another world.
      </p>
      <div class="world-strip" id="favWorldTabs" style="margin-bottom:10px;"></div>
      <div class="grid" id="favModalGrid"></div>
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    // =========================================================================
    // APP STATE & UNIVERSAL COOKIE WORLD THEMING
    // =========================================================================
    const TMDB_IMG = "https://image.tmdb.org/t/p/w500";
    let appState = {
      activeWorldId: "world-default",
      worlds: [
        {
          id: "world-default",
          name: "Main World",
          color: "#9B8AFB",
          cookie: "",
          quota: null,
          favorites: [],
          cached: []
        }
      ]
    };

    let currentCatalogItems = [];
    let activeSeries = null;
    let activeSeasonEpisodes = [];
    let currentPlayerSession = null;
    let shakaInstance = null;
    let subOffsetSeconds = 0;
    let inspectedFavWorldId = null;

    function getActiveWorld() {
      return appState.worlds.find(w => w.id === appState.activeWorldId) || appState.worlds[0];
    }

    function applyWorldTheme(world) {
      if (!world) return;
      document.documentElement.style.setProperty("--world-accent", world.color || "#9B8AFB");
      document.getElementById("activeWorldBadge").textContent = world.name;
      document.getElementById("cachedWorldName").textContent = world.name;
      document.getElementById("quotaWorldLabel").textContent = world.name;
      document.getElementById("favCountBadge").textContent = (world.favorites || []).length;
      document.getElementById("cachedCountBadge").textContent = (world.cached || []).length;
      renderQuotaDisplay(world.quota);
    }

    function showToast(msg) {
      const el = document.getElementById("toast");
      el.textContent = msg;
      el.style.display = "block";
      clearTimeout(window.__toastTimer);
      window.__toastTimer = setTimeout(() => { el.style.display = "none"; }, 2600);
    }

    async function initState() {
      const savedTheme = localStorage.getItem("febcinebox_theme") || "light";
      document.documentElement.setAttribute("data-theme", savedTheme);
      document.getElementById("themeToggleBtn").textContent = savedTheme === "dark" ? "Light" : "Dark";

      try {
        const localCache = localStorage.getItem("febcinebox_state");
        if (localCache) appState = JSON.parse(localCache);

        const res = await fetch("/api/state");
        const remote = await res.json();
        if (remote && Array.isArray(remote.worlds) && remote.worlds.length) {
          appState = remote;
        }
        document.getElementById("kvSyncStatus").textContent = remote.kvConnected ? "KV Synced" : "Local Mode";
      } catch {
        document.getElementById("kvSyncStatus").textContent = "Offline Cache";
      }

      renderWorldStrip();
      applyWorldTheme(getActiveWorld());
      renderCachedGrid();
      loadCatalog("/trending/all/day", "Trending Today");
    }

    async function persistState() {
      localStorage.setItem("febcinebox_state", JSON.stringify(appState));
      try {
        await fetch("/api/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(appState)
        });
      } catch (_) {}
    }

    function switchWorld(worldId) {
      appState.activeWorldId = worldId;
      const world = getActiveWorld();
      applyWorldTheme(world);
      renderWorldStrip();
      renderCatalogGrid();
      renderCachedGrid();
      persistState();
      showToast(\`Switched to \${world.name}\`);
      if (world.cookie && !world.quota) {
        checkActiveWorldQuota();
      }
    }

    function renderWorldStrip() {
      const strip = document.getElementById("worldStrip");
      strip.innerHTML = "";
      appState.worlds.forEach(w => {
        const btn = document.createElement("button");
        btn.className = "world-pill" + (w.id === appState.activeWorldId ? " active" : "");
        btn.innerHTML = \`<span class="world-swatch" style="background:\${w.color}"></span><span>\${escapeHtml(w.name)}</span>\`;
        btn.onclick = () => switchWorld(w.id);
        strip.appendChild(btn);
      });
    }

    // =========================================================================
    // QUOTA CHECKER FOR SELECTED COOKIE WORLD
    // =========================================================================
    function renderQuotaDisplay(q) {
      const txt = document.getElementById("quotaText");
      const fill = document.getElementById("quotaFill");
      if (!q || !q.ok) {
        txt.textContent = q && q.error ? q.error : "Tap Check Quota";
        fill.style.width = "0%";
        return;
      }
      txt.textContent = \`\${q.leftGb} GB left / \${q.totalGb} GB (\${q.latencyMs}ms)\`;
      fill.style.width = \`\${Math.max(4, 100 - q.percentUsed)}%\`;
    }

    async function checkActiveWorldQuota() {
      const world = getActiveWorld();
      if (!world.cookie) {
        showToast("Add a FebBox UI cookie in + Worlds first");
        return;
      }
      document.getElementById("quotaText").textContent = "Checking...";
      const res = await fetch("/api/quota", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookie: world.cookie })
      });
      const data = await res.json();
      world.quota = data;
      renderQuotaDisplay(data);
      persistState();
    }

    document.getElementById("checkQuotaBtn").onclick = checkActiveWorldQuota;

    // =========================================================================
    // TMDB CATALOGS, SEARCH & SEASONS/EPISODES PICKER
    // =========================================================================
    async function loadCatalog(endpoint, label, query = "") {
      document.getElementById("catalogHeading").textContent = label;
      const grid = document.getElementById("catalogGrid");
      grid.innerHTML = "<p>Loading catalog...</p>";
      const url = new URL("/api/tmdb", location.origin);
      url.searchParams.set("endpoint", endpoint);
      if (query) url.searchParams.set("query", query);
      const res = await fetch(url);
      const data = await res.json();
      currentCatalogItems = (data.results || []).filter(i => i.media_type !== "person");
      renderCatalogGrid();
    }

    function renderCatalogGrid() {
      const grid = document.getElementById("catalogGrid");
      const world = getActiveWorld();
      const favIds = new Set((world.favorites || []).map(f => \`\${f.type}-\${f.id}\`));
      grid.innerHTML = "";

      currentCatalogItems.forEach(item => {
        const type = item.media_type || (item.first_air_date ? "tv" : "movie");
        const title = item.title || item.name || "Untitled";
        const year = (item.release_date || item.first_air_date || "").slice(0, 4);
        const rating = item.vote_average ? item.vote_average.toFixed(1) : "NR";
        const poster = item.poster_path ? TMDB_IMG + item.poster_path : "";
        const key = \`\${type}-\${item.id}\`;
        const isFav = favIds.has(key);

        const card = document.createElement("div");
        card.className = "card";
        card.innerHTML = \`
          <div class="poster-wrap">
            \${poster ? \`<img src="\${poster}" loading="lazy" alt="\${escapeHtml(title)}">\` : ""}
            <button class="fav-btn \${isFav ? "is-fav" : ""}" data-fav="\${key}">\${isFav ? "★" : "☆"}</button>
          </div>
          <div class="card-body">
            <div class="meta-row">
              <span class="badge">\${type.toUpperCase()}</span>
              <span>\${year}</span>
              <span>★ \${rating}</span>
            </div>
            <div class="card-title">\${escapeHtml(title)}</div>
            <div class="card-actions">
              <button class="btn btn-sm btn-accent" data-open="\${key}">\${type === "tv" ? "Seasons" : "Host & Play"}</button>
            </div>
          </div>
        \`;

        card.querySelector("[data-fav]").onclick = () => toggleFavorite({ id: item.id, type, title, year, poster, rating });
        card.querySelector("[data-open]").onclick = () => {
          if (type === "tv") openSeriesDrawer(item.id, title, poster);
          else resolveAndPlayOrCache({ tmdbId: item.id, type: "movie", title, year, poster });
        };
        grid.appendChild(card);
      });
    }

    async function openSeriesDrawer(tvId, title, poster) {
      const drawer = document.getElementById("seriesDrawer");
      drawer.style.display = "block";
      drawer.innerHTML = \`<strong>Loading seasons for \${escapeHtml(title)}...</strong>\`;
      drawer.scrollIntoView({ behavior: "smooth", block: "nearest" });

      const res = await fetch(\`/api/tmdb/details?type=tv&id=\${tvId}&season=1\`);
      const data = await res.json();
      const seasons = (data.details.seasons || []).filter(s => s.season_number > 0);
      activeSeries = {
        id: tvId,
        title,
        poster,
        imdbId: data.details?.external_ids?.imdb_id || "",
        seasons
      };
      activeSeasonEpisodes = data.episodes || [];
      renderSeriesDrawer(1);
    }

    async function selectSeason(seasonNum) {
      const res = await fetch(\`/api/tmdb/details?type=tv&id=\${activeSeries.id}&season=\${seasonNum}\`);
      const data = await res.json();
      activeSeasonEpisodes = data.episodes || [];
      renderSeriesDrawer(seasonNum);
    }

    function renderSeriesDrawer(selectedSeason) {
      const drawer = document.getElementById("seriesDrawer");
      const seasonButtons = activeSeries.seasons
        .map(s => \`<button class="cat-pill \${s.season_number === selectedSeason ? "active" : ""}" onclick="selectSeason(\${s.season_number})">S\${String(s.season_number).padStart(2, "0")}</button>\`)
        .join("");

      const epCards = activeSeasonEpisodes
        .map(ep => \`
          <div class="ep-card">
            <div style="font-weight:800; font-size:0.8rem;">E\${String(ep.episode_number).padStart(2, "0")} · \${escapeHtml(ep.name || "Episode")}</div>
            <div style="display:flex; gap:5px;">
              <button class="btn btn-sm btn-accent" onclick="resolveEpisode(\${selectedSeason}, \${ep.episode_number}, '\${escapeHtml(ep.name || "").replace(/'/g, "")}')">Host & Play</button>
            </div>
          </div>
        \`)
        .join("");

      drawer.innerHTML = \`
        <div class="section-head">
          <h3 class="section-title">\${escapeHtml(activeSeries.title)} — Seasons & Episodes</h3>
          <button class="btn btn-sm" onclick="document.getElementById('seriesDrawer').style.display='none'">Close [x]</button>
        </div>
        <div class="season-pills">\${seasonButtons}</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:6px;">
          <button class="btn btn-sm" onclick="batchHostSeason(\${selectedSeason})">Host Full Season S\${String(selectedSeason).padStart(2, "0")}</button>
        </div>
        <div class="ep-grid">\${epCards}</div>
      \`;
    }

    window.selectSeason = selectSeason;
    window.resolveEpisode = (season, episode, epName) => {
      resolveAndPlayOrCache({
        tmdbId: activeSeries.id,
        imdbId: activeSeries.imdbId,
        type: "tv",
        title: activeSeries.title,
        episodeTitle: \`S\${String(season).padStart(2, "0")}E\${String(episode).padStart(2, "0")} · \${epName}\`,
        season,
        episode,
        poster: activeSeries.poster
      });
    };

    window.batchHostSeason = async (season) => {
      showToast(\`Hosting \${activeSeasonEpisodes.length} episodes in \${getActiveWorld().name}...\`);
      for (const ep of activeSeasonEpisodes) {
        await resolveAndPlayOrCache({
          tmdbId: activeSeries.id,
          imdbId: activeSeries.imdbId,
          type: "tv",
          title: activeSeries.title,
          episodeTitle: \`S\${String(season).padStart(2, "0")}E\${String(ep.episode_number).padStart(2, "0")} · \${ep.name}\`,
          season,
          episode: ep.episode_number,
          poster: activeSeries.poster,
          silent: true
        });
        await new Promise(r => setTimeout(r, 4000));
      }
      showToast("Season hosted in Cached!");
    };

    // =========================================================================
    // STREAM ENGINE RESOLVER & IN-APP PLAYER (ORG, 4K, 1080p, 720p, 360p + SUBS)
    // =========================================================================
    async function resolveAndPlayOrCache(meta) {
      const world = getActiveWorld();
      if (!world.cookie) {
        showToast("Set a FebBox UI cookie in + Worlds first");
        document.getElementById("worldsModal").classList.add("open");
        return;
      }

      if (!meta.silent) showToast(\`Resolving streams in \${world.name}...\`);

      // Ensure IMDb ID is present for OpenSubtitles v3
      let imdbId = meta.imdbId || "";
      if (!imdbId) {
        const dRes = await fetch(\`/api/tmdb/details?type=\${meta.type}&id=\${meta.tmdbId}\`);
        const dJson = await dRes.json();
        imdbId = dJson.details?.external_ids?.imdb_id || "";
      }

      const [streamRes, subRes] = await Promise.all([
        fetch("/api/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...meta, imdbId, cookie: world.cookie })
        }).then(r => r.json()),
        fetch(\`/api/subtitles?imdbId=\${imdbId}&season=\${meta.season || ""}&episode=\${meta.episode || ""}\`).then(r => r.json())
      ]);

      const hostedEntry = {
        id: \`\${meta.type}-\${meta.tmdbId}-\${meta.season || 0}-\${meta.episode || 0}\`,
        title: meta.episodeTitle ? \`\${meta.title} — \${meta.episodeTitle}\` : meta.title,
        poster: meta.poster || "",
        type: meta.type,
        tiers: streamRes.tiers || {},
        availableOrder: streamRes.availableOrder || [],
        subtitles: [...(streamRes.febboxSubtitles || []), ...(subRes.subtitles || [])],
        hostedAt: Date.now()
      };

      // Save to active world's hosted cache
      world.cached = [hostedEntry, ...(world.cached || []).filter(c => c.id !== hostedEntry.id)];
      applyWorldTheme(world);
      renderCachedGrid();
      persistState();

      if (streamRes.warning && !hostedEntry.availableOrder.length) {
        showToast(streamRes.warning);
        return;
      }

      if (!meta.silent) {
        launchPlayerSession(hostedEntry);
      }
    }

    async function launchPlayerSession(entry, preferredTier = null) {
      currentPlayerSession = entry;
      switchTab("player");

      document.getElementById("nowPlayingTitle").textContent = entry.title;
      const tierToPlay = preferredTier || entry.availableOrder[0];
      const streamObj = entry.tiers[tierToPlay];

      // Render Quality Switcher Pills (ORG, 4K, 1080p, 720p, 360p)
      const qBox = document.getElementById("qualityButtons");
      qBox.innerHTML = "";
      ["ORG", "4K", "1080p", "720p", "360p"].forEach(tierName => {
        const info = entry.tiers[tierName];
        if (!info) return;
        const btn = document.createElement("button");
        btn.className = "q-pill" + (tierName === tierToPlay ? " active" : "");
        btn.textContent = info.size ? \`\${tierName} (\${info.size})\` : tierName;
        btn.onclick = () => switchStreamQuality(tierName);
        qBox.appendChild(btn);
      });

      // Populate Unified Subtitles (FebBox + OpenSubtitles v3)
      const subSel = document.getElementById("subtitleSelect");
      subSel.innerHTML = \`<option value="">Off</option>\`;
      (entry.subtitles || []).forEach((s, idx) => {
        const opt = document.createElement("option");
        opt.value = s.url;
        opt.textContent = s.label;
        subSel.appendChild(opt);
      });

      if (!streamObj) {
        document.getElementById("nowPlayingMeta").textContent = "No playable tiers returned.";
        return;
      }

      document.getElementById("nowPlayingMeta").textContent = \`\${tierToPlay} · \${streamObj.container} · \${getActiveWorld().name}\`;
      document.getElementById("externalPlayLink").href = buildExternalPlayerUrl(streamObj.url);

      await loadVideoUrlIntoEngine(streamObj.url, 0);
    }

    async function switchStreamQuality(tierName) {
      if (!currentPlayerSession || !currentPlayerSession.tiers[tierName]) return;
      const video = document.getElementById("videoEl");
      const resumeAt = video.currentTime || 0;
      const streamObj = currentPlayerSession.tiers[tierName];

      document.querySelectorAll(".q-pill").forEach(el => {
        el.classList.toggle("active", el.textContent.startsWith(tierName));
      });
      document.getElementById("nowPlayingMeta").textContent = \`\${tierName} · \${streamObj.container} · \${getActiveWorld().name}\`;
      document.getElementById("externalPlayLink").href = buildExternalPlayerUrl(streamObj.url);

      await loadVideoUrlIntoEngine(streamObj.url, resumeAt);
      showToast(\`Switched to \${tierName}\`);
    }

    async function loadVideoUrlIntoEngine(url, seekTime = 0) {
      const video = document.getElementById("videoEl");
      if (shakaInstance) {
        await shakaInstance.destroy();
        shakaInstance = null;
      }

      if (window.shaka && shaka.Player.isBrowserSupported()) {
        shaka.polyfill.installAll();
        shakaInstance = new shaka.Player();
        await shakaInstance.attach(video);
        try {
          await shakaInstance.load(url);
          if (seekTime > 0) video.currentTime = seekTime;
          video.play().catch(() => {});
          return;
        } catch (_) {
          // Fallback to native HTML5 video element if Shaka MSE rejects raw container
        }
      }

      video.src = url;
      video.onloadedmetadata = () => {
        if (seekTime > 0) video.currentTime = seekTime;
        video.play().catch(() => {});
      };
    }

    function buildExternalPlayerUrl(streamUrl) {
      const ua = navigator.userAgent || "";
      if (/Android/i.test(ua)) {
        return \`intent:\${streamUrl}#Intent;type=video/*;end\`;
      }
      if (/iPhone|iPad|iPod/i.test(ua)) {
        return \`vlc-x-callback://x-callback-url/stream?url=\${encodeURIComponent(streamUrl)}\`;
      }
      return streamUrl;
    }

    // Subtitle Selection & Timing Offset
    document.getElementById("subtitleSelect").onchange = async (e) => {
      const video = document.getElementById("videoEl");
      video.querySelectorAll("track").forEach(t => t.remove());
      const rawUrl = e.target.value;
      if (!rawUrl) return;

      const track = document.createElement("track");
      track.kind = "subtitles";
      track.label = "Selected";
      track.srclang = "en";
      track.default = true;
      track.src = \`/api/sub-vtt?url=\${encodeURIComponent(rawUrl)}\`;
      video.appendChild(track);
      if (video.textTracks[0]) video.textTracks[0].mode = "showing";
    };

    function shiftSubtitleCues(delta) {
      subOffsetSeconds = +(subOffsetSeconds + delta).toFixed(1);
      document.getElementById("subOffsetLabel").textContent = \`\${subOffsetSeconds}s\`;
      const track = document.getElementById("videoEl").textTracks[0];
      if (!track || !track.cues) return;
      for (let i = 0; i < track.cues.length; i++) {
        track.cues[i].startTime = Math.max(0, track.cues[i].startTime + delta);
        track.cues[i].endTime = Math.max(0, track.cues[i].endTime + delta);
      }
    }
    document.getElementById("subDelayMinus").onclick = () => shiftSubtitleCues(-0.5);
    document.getElementById("subDelayPlus").onclick = () => shiftSubtitleCues(0.5);

    // Custom Video Controls Wiring
    const videoEl = document.getElementById("videoEl");
    const scrubBar = document.getElementById("scrubBar");
    document.getElementById("playPauseBtn").onclick = () => videoEl.paused ? videoEl.play() : videoEl.pause();
    document.getElementById("seekBackBtn").onclick = () => { videoEl.currentTime = Math.max(0, videoEl.currentTime - 10); };
    document.getElementById("seekFwdBtn").onclick = () => { videoEl.currentTime += 10; };
    document.getElementById("fullscreenBtn").onclick = () => videoEl.requestFullscreen?.();
    videoEl.ontimeupdate = () => {
      if (!videoEl.duration) return;
      scrubBar.value = (videoEl.currentTime / videoEl.duration) * 100;
      document.getElementById("timeCur").textContent = formatTime(videoEl.currentTime);
      document.getElementById("timeDur").textContent = formatTime(videoEl.duration);
    };
    scrubBar.oninput = () => {
      if (videoEl.duration) videoEl.currentTime = (scrubBar.value / 100) * videoEl.duration;
    };

    function formatTime(sec) {
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      return \`\${String(m).padStart(2, "0")}:\${String(s).padStart(2, "0")}\`;
    }

    // =========================================================================
    // PER-WORLD FAVORITES (ACTIVE WORLD FIRST + CROSS-WORLD INSPECTOR)
    // =========================================================================
    function toggleFavorite(item) {
      const world = getActiveWorld();
      world.favorites = world.favorites || [];
      const exists = world.favorites.some(f => f.id === item.id && f.type === item.type);
      if (exists) {
        world.favorites = world.favorites.filter(f => !(f.id === item.id && f.type === item.type));
        showToast(\`Removed from \${world.name} Favorites\`);
      } else {
        world.favorites.unshift(item);
        showToast(\`Saved to \${world.name} Favorites\`);
      }
      applyWorldTheme(world);
      renderCatalogGrid();
      persistState();
    }

    document.getElementById("openFavoritesBtn").onclick = () => {
      inspectedFavWorldId = appState.activeWorldId;
      renderFavoritesModal();
      document.getElementById("favoritesModal").classList.add("open");
    };
    document.getElementById("closeFavoritesModalBtn").onclick = () => {
      document.getElementById("favoritesModal").classList.remove("open");
    };

    function renderFavoritesModal() {
      const tabs = document.getElementById("favWorldTabs");
      const grid = document.getElementById("favModalGrid");
      tabs.innerHTML = "";

      appState.worlds.forEach(w => {
        const btn = document.createElement("button");
        btn.className = "world-pill" + (w.id === inspectedFavWorldId ? " active" : "");
        btn.style.background = w.id === inspectedFavWorldId ? w.color : "";
        btn.innerHTML = \`<span class="world-swatch" style="background:\${w.color}"></span><span>\${escapeHtml(w.name)} (\${(w.favorites || []).length})</span>\`;
        btn.onclick = () => {
          inspectedFavWorldId = w.id;
          renderFavoritesModal();
        };
        tabs.appendChild(btn);
      });

      const targetWorld = appState.worlds.find(w => w.id === inspectedFavWorldId) || getActiveWorld();
      const isCurrentActiveWorld = targetWorld.id === appState.activeWorldId;
      const favs = targetWorld.favorites || [];
      grid.innerHTML = favs.length ? "" : \`<p style="font-size:0.8rem;">No favorites saved in \${escapeHtml(targetWorld.name)} yet.</p>\`;

      favs.forEach(item => {
        const card = document.createElement("div");
        card.className = "card";
        card.innerHTML = \`
          <div class="poster-wrap">
            \${item.poster ? \`<img src="\${item.poster}" alt="\${escapeHtml(item.title)}">\` : ""}
          </div>
          <div class="card-body">
            <div class="meta-row"><span class="badge">\${item.type.toUpperCase()}</span><span>\${item.year || ""}</span></div>
            <div class="card-title">\${escapeHtml(item.title)}</div>
            <div class="card-actions">
              \${
                isCurrentActiveWorld
                  ? \`<button class="btn btn-sm btn-accent" data-play-fav>Play in \${escapeHtml(targetWorld.name)}</button>\`
                  : \`<button class="btn btn-sm" style="background:\${targetWorld.color}; color:#121215;" data-switch-play>Switch to \${escapeHtml(targetWorld.name)} to Play</button>\`
              }
            </div>
          </div>
        \`;

        if (isCurrentActiveWorld) {
          card.querySelector("[data-play-fav]").onclick = () => {
            document.getElementById("favoritesModal").classList.remove("open");
            if (item.type === "tv") openSeriesDrawer(item.id, item.title, item.poster);
            else resolveAndPlayOrCache({ tmdbId: item.id, type: "movie", title: item.title, year: item.year, poster: item.poster });
          };
        } else {
          card.querySelector("[data-switch-play]").onclick = () => {
            switchWorld(targetWorld.id);
            renderFavoritesModal();
          };
        }
        grid.appendChild(card);
      });
    }

    // =========================================================================
    // CACHED / HOSTED TAB FOR ACTIVE COOKIE WORLD
    // =========================================================================
    function renderCachedGrid() {
      const world = getActiveWorld();
      const grid = document.getElementById("cachedGrid");
      const list = world.cached || [];
      grid.innerHTML = list.length ? "" : \`<p style="font-size:0.84rem;">No hosted links in \${escapeHtml(world.name)} yet.</p>\`;

      list.forEach(entry => {
        const card = document.createElement("div");
        card.className = "card";
        card.innerHTML = \`
          <div class="poster-wrap">
            \${entry.poster ? \`<img src="\${entry.poster}">\` : ""}
          </div>
          <div class="card-body">
            <div class="meta-row">
              <span class="badge">\${(entry.availableOrder || []).join(" · ") || "HOSTED"}</span>
            </div>
            <div class="card-title">\${escapeHtml(entry.title)}</div>
            <div class="card-actions">
              <button class="btn btn-sm btn-accent" data-play>Play</button>
              <button class="btn btn-sm" data-del>Del</button>
            </div>
          </div>
        \`;
        card.querySelector("[data-play]").onclick = () => launchPlayerSession(entry);
        card.querySelector("[data-del]").onclick = () => {
          world.cached = world.cached.filter(c => c.id !== entry.id);
          applyWorldTheme(world);
          renderCachedGrid();
          persistState();
        };
        grid.appendChild(card);
      });
    }

    document.getElementById("clearWorldCacheBtn").onclick = () => {
      const world = getActiveWorld();
      world.cached = [];
      applyWorldTheme(world);
      renderCachedGrid();
      persistState();
    };

    // =========================================================================
    // COOKIE WORLDS MODAL (CREATE, COLOR PICKER, DELETE)
    // =========================================================================
    document.getElementById("openWorldsModalBtn").onclick = () => {
      renderWorldsModalList();
      document.getElementById("worldsModal").classList.add("open");
    };
    document.getElementById("closeWorldsModalBtn").onclick = () => {
      document.getElementById("worldsModal").classList.remove("open");
    };

    document.getElementById("addWorldBtn").onclick = () => {
      const name = document.getElementById("newWorldName").value.trim();
      const color = document.getElementById("newWorldColor").value;
      const cookie = document.getElementById("newWorldCookie").value.trim();
      if (!name) return showToast("Enter a Cookie World name");

      const newWorld = {
        id: "world-" + Date.now(),
        name,
        color,
        cookie,
        quota: null,
        favorites: [],
        cached: []
      };
      appState.worlds.push(newWorld);
      appState.activeWorldId = newWorld.id;
      document.getElementById("newWorldName").value = "";
      document.getElementById("newWorldCookie").value = "";

      applyWorldTheme(newWorld);
      renderWorldStrip();
      renderWorldsModalList();
      persistState();
      if (cookie) checkActiveWorldQuota();
    };

    function renderWorldsModalList() {
      const box = document.getElementById("worldsList");
      box.innerHTML = "";
      appState.worlds.forEach(w => {
        const div = document.createElement("div");
        div.className = "world-card-item";
        div.innerHTML = \`
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="world-swatch" style="background:\${w.color}; width:14px; height:14px;"></span>
              <strong>\${escapeHtml(w.name)}</strong>
              \${w.id === appState.activeWorldId ? '<span class="badge">ACTIVE</span>' : ""}
            </div>
            <div style="display:flex; gap:5px;">
              <button class="btn btn-sm" data-use>Switch</button>
              \${appState.worlds.length > 1 ? '<button class="btn btn-sm" data-remove>Delete</button>' : ""}
            </div>
          </div>
          <div class="meta-row">Cookie: \${w.cookie ? w.cookie.slice(0, 18) + "..." : "Not set"} · Favs: \${(w.favorites || []).length} · Cached: \${(w.cached || []).length}</div>
        \`;
        div.querySelector("[data-use]").onclick = () => {
          switchWorld(w.id);
          renderWorldsModalList();
        };
        const delBtn = div.querySelector("[data-remove]");
        if (delBtn) {
          delBtn.onclick = () => {
            appState.worlds = appState.worlds.filter(item => item.id !== w.id);
            if (appState.activeWorldId === w.id) appState.activeWorldId = appState.worlds[0].id;
            applyWorldTheme(getActiveWorld());
            renderWorldStrip();
            renderWorldsModalList();
            persistState();
          };
        }
        box.appendChild(div);
      });
    }

    // =========================================================================
    // NAVIGATION, CATEGORY CHIPS & THEME TOGGLE
    // =========================================================================
    function switchTab(tabName) {
      document.getElementById("viewDiscover").style.display = tabName === "discover" ? "block" : "none";
      document.getElementById("viewPlayer").style.display = tabName === "player" ? "block" : "none";
      document.getElementById("viewCached").style.display = tabName === "cached" ? "block" : "none";
      document.querySelectorAll(".nav-item").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.tab === tabName);
      });
    }
    document.querySelectorAll(".nav-item").forEach(btn => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });

    document.querySelectorAll("#catPills .cat-pill").forEach(pill => {
      pill.onclick = () => {
        document.querySelectorAll("#catPills .cat-pill").forEach(p => p.classList.remove("active"));
        pill.classList.add("active");
        loadCatalog(pill.dataset.endpoint, pill.textContent);
      };
    });

    document.getElementById("searchBtn").onclick = () => {
      const q = document.getElementById("searchInput").value.trim();
      if (q) loadCatalog("/search/multi", \`Results for "\${q}"\`, q);
    };
    document.getElementById("searchInput").onkeydown = (e) => {
      if (e.key === "Enter") document.getElementById("searchBtn").click();
    };

    document.getElementById("themeToggleBtn").onclick = () => {
      const cur = document.documentElement.getAttribute("data-theme");
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("febcinebox_theme", next);
      document.getElementById("themeToggleBtn").textContent = next === "dark" ? "Light" : "Dark";
    };

    function escapeHtml(str) {
      return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    initState();
  </script>
</body>
</html>`;
}
