/**
 * FebCineBox — Standalone ShowBox/FebBox Host & Player Web App
 * Merges your showbox.js engine + KV vault/favorites logic + Bruddle Light/Dark UI + Shaka Player
 */

const TMDB_API_KEY = "307b7b8ef035c6aa336900aef4e203bd";
const TMDB_BASE_URL = "https://api.themoviedb.org/3";
const DEFAULT_API_BASE = "https://id-mapping-api-showbox-proxy.hf.space/api/media";

const WORKING_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Vault-Password",
};

const DEFAULT_COOKIES = [
  {
    id: "world",
    name: "Main World",
    color: "#9B8AFB",
    formatter: "pawplay",
    uiCookie: "",
    enabled: true,
  },
];

const DEFAULT_SETTINGS = {
  prefer1080pSeries: false,
  allowCompactOrgShort: true,
};

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function getKv(env) {
  return env?.FEBCINEBOX_KV || env?.SFL_CACHE || null;
}

function isVaultAuthorized(request, env) {
  const expected = String(env?.VAULT_PASSWORD || "").trim();
  if (!expected) return true;
  const provided = String(request.headers.get("X-Vault-Password") || "").trim();
  return provided.length > 0 && provided === expected;
}

// ============================================================================
// UI TOKEN RESOLVER (Supports raw token, ui=..., or JWT encrypt_data)
// ============================================================================
export function resolveUiToken(rawInput = "") {
  const rawToken = String(rawInput || "").trim().replace(/^ui=/i, "");
  if (!rawToken) return "";

  if (rawToken.startsWith("eyJ")) {
    try {
      const parts = rawToken.split(".");
      if (parts.length >= 2) {
        const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        const decodedStr = atob(padded);
        const parsed = JSON.parse(decodedStr);
        if (parsed?.uid) return String(parsed.uid);
        if (parsed?.data?.uid) return String(parsed.data.uid);
      }
    } catch {
      // Fall back to raw token
    }
  }
  return rawToken;
}

// ============================================================================
// STREAM QUALITY, SIZE & SELECTION HELPERS (FROM SHOWBOX.JS)
// ============================================================================
function getQualityFromName(qualityStr) {
  if (!qualityStr) return "Unknown";
  const quality = String(qualityStr).toUpperCase();
  if (quality === "ORG" || quality === "ORIGINAL") return "Original";
  if (quality === "4K" || quality === "2160P") return "4K";
  if (quality === "1440P" || quality === "2K") return "1440p";
  if (quality === "1080P" || quality === "FHD") return "1080p";
  if (quality === "720P" || quality === "HD") return "720p";
  if (quality === "480P" || quality === "SD") return "480p";
  if (quality === "360P") return "360p";
  if (quality === "240P") return "240p";

  const match = String(qualityStr).match(/(\d{3,4})[pP]?/);
  if (match) {
    const res = parseInt(match[1], 10);
    if (res >= 2160) return "4K";
    if (res >= 1440) return "1440p";
    if (res >= 1080) return "1080p";
    if (res >= 720) return "720p";
    if (res >= 480) return "480p";
    if (res >= 360) return "360p";
    return "240p";
  }
  return "Unknown";
}

function formatFileSize(sizeStr) {
  if (!sizeStr) return "Unknown";
  if (
    typeof sizeStr === "string" &&
    (sizeStr.includes("GB") || sizeStr.includes("MB") || sizeStr.includes("KB"))
  ) {
    return sizeStr;
  }
  if (typeof sizeStr === "number") {
    const gb = sizeStr / (1024 * 1024 * 1024);
    if (gb >= 1) return `${gb.toFixed(2)} GB`;
    const mb = sizeStr / (1024 * 1024);
    return `${mb.toFixed(2)} MB`;
  }
  return String(sizeStr);
}

export function parseSizeGB(stream) {
  const hay = [
    stream?.size,
    stream?.title,
    stream?.name,
    stream?.behaviorHints?.bingeGroup,
  ]
    .filter(Boolean)
    .join(" ");

  const gbMatch = hay.match(/(\d+(?:\.\d+)?)\s*GB/i);
  if (gbMatch) return parseFloat(gbMatch[1]);

  const mbMatch = hay.match(/(\d+(?:\.\d+)?)\s*MB/i);
  if (mbMatch) return parseFloat(mbMatch[1]) / 1024;

  const kbMatch = hay.match(/(\d+(?:\.\d+)?)\s*KB/i);
  if (kbMatch) return parseFloat(kbMatch[1]) / (1024 * 1024);

  return null;
}

function matchResolutionTag(text) {
  const upper = String(text || "").toUpperCase();
  if (!upper) return null;
  if (/(?<![A-Z0-9])(ORG|ORIGINAL)(?![A-Z0-9])/.test(upper)) return "ORG";
  if (/(?<![A-Z0-9])(4K|2160P?|UHD)(?![A-Z0-9])/.test(upper)) return "4K";
  if (/(?<![A-Z0-9])(1440P?|2K|QHD)(?![A-Z0-9])/.test(upper)) return "1440P";
  if (/(?<![0-9])1080P?(?![0-9])|(?<![A-Z0-9])FHD(?![A-Z0-9])/.test(upper)) return "1080P";
  if (/(?<![0-9])720P?(?![0-9])|(?<![A-Z0-9])HD(?![A-Z0-9])/.test(upper)) return "720P";
  if (/(?<![0-9])480P?(?![0-9])|(?<![A-Z0-9])SD(?![A-Z0-9])/.test(upper)) return "480P";
  if (/(?<![0-9])360P?(?![0-9])/.test(upper)) return "360P";
  return null;
}

export function getQualityLabel(stream) {
  const primary = matchResolutionTag(`${stream?.quality || ""} ${stream?.name || ""}`);
  if (primary) return primary;
  const secondary = matchResolutionTag(`${stream?.title || ""} ${stream?.url || ""}`);
  return secondary || "OTHER";
}

function isHlsStream(stream) {
  const hay = [stream?.url, stream?.title, stream?.name].filter(Boolean).join(" ").toUpperCase();
  return hay.includes(".M3U8") || hay.includes("HLS");
}

function isCamOrJunk(stream) {
  const hay = [stream?.title, stream?.name].filter(Boolean).join(" ").toUpperCase();
  return /\b(CAM|HDCAM|TS|TELESYNC|TC|SCR|SCREENER|SAMPLE)\b/.test(hay);
}

function parseQualityBlocksFromHtml(html = "") {
  const results = [];
  const parts = String(html).split(/<div[^>]*class=["'][^"']*file_quality[^"']*["']/i);
  for (let i = 1; i < parts.length; i++) {
    const chunk = parts[i];
    const tagEnd = chunk.indexOf(">");
    if (tagEnd === -1) continue;
    const attrs = chunk.slice(0, tagEnd);
    const body = chunk.slice(tagEnd + 1);

    const urlMatch = attrs.match(/data-url=["']([^"']+)["']/i);
    const qualityMatch = attrs.match(/data-quality=["']([^"']+)["']/i);
    const sizeMatch = body.match(/class=["'][^"']*size[^"']*["'][^>]*>([^<]+)</i);

    const streamUrl = urlMatch ? urlMatch[1].trim() : "";
    const qualityLabel = qualityMatch ? qualityMatch[1].trim() : "";
    const sizeText = sizeMatch ? sizeMatch[1].trim() : "";

    if (streamUrl && streamUrl.startsWith("http")) {
      results.push({ streamUrl, qualityLabel, sizeText });
    }
  }
  return results;
}

async function extractFebBoxShare(showboxId, mediaType, seasonNum, episodeNum, uiToken) {
  const streams = [];
  try {
    const boxType = mediaType === "tv" ? 2 : 1;
    const sharePageUrl = `https://www.febbox.com/mbp/to_share_page?box_type=${boxType}&mid=${showboxId}&json=1`;
    const shareRes = await fetch(sharePageUrl, { headers: WORKING_HEADERS }).then((r) => r.json());
    if (!shareRes || shareRes.code !== 1 || !shareRes.data) return [];

    const shareLink = shareRes.data.share_link || shareRes.data.shareLink;
    if (!shareLink) return [];

    const shareKey = shareLink.split("/").pop();
    const listUrl = `https://www.febbox.com/file/file_share_list?share_key=${shareKey}`;
    const listRes = await fetch(listUrl, {
      headers: { ...WORKING_HEADERS, "Accept-Language": "en" },
    }).then((r) => r.json());

    if (!listRes || listRes.code !== 1 || !listRes.data?.file_list) return [];

    let fids = [];
    if (mediaType === "movie") {
      fids = listRes.data.file_list;
    } else {
      const seasonName = `season ${seasonNum}`;
      const seasonFolder = listRes.data.file_list.find(
        (f) => f.file_name && f.file_name.toLowerCase().trim() === seasonName
      );
      if (!seasonFolder) return [];

      const seasonListUrl = `https://www.febbox.com/file/file_share_list?share_key=${shareKey}&parent_id=${seasonFolder.fid}&page=1`;
      const seasonRes = await fetch(seasonListUrl, {
        headers: { ...WORKING_HEADERS, "Accept-Language": "en" },
      }).then((r) => r.json());

      if (!seasonRes || seasonRes.code !== 1 || !seasonRes.data?.file_list) return [];

      const seasonSlug = String(seasonNum).padStart(2, "0");
      const episodeSlug = String(episodeNum).padStart(2, "0");
      fids = seasonRes.data.file_list.filter(
        (f) =>
          f.file_name &&
          (f.file_name.toLowerCase().includes(`s${seasonSlug}e${episodeSlug}`) ||
            f.file_name.toLowerCase().includes(`s${seasonNum}e${episodeNum}`))
      );
    }

    const videoHeaders = {
      Referer: "https://www.febbox.com/",
      "User-Agent": WORKING_HEADERS["User-Agent"],
    };
    const formattedCookie = uiToken.startsWith("ui=") ? uiToken : `ui=${uiToken}`;

    for (const file of fids) {
      const qualityUrl = `https://www.febbox.com/console/video_quality_list?fid=${file.fid}&share_key=${shareKey}`;
      const qualityRes = await fetch(qualityUrl, {
        headers: { ...WORKING_HEADERS, Cookie: formattedCookie },
      })
        .then((r) => r.json())
        .catch(() => null);

      if (!qualityRes || !qualityRes.html) continue;

      const parsedBlocks = parseQualityBlocksFromHtml(qualityRes.html);
      for (const block of parsedBlocks) {
        const normalizedQuality = getQualityFromName(block.qualityLabel);
        streams.push({
          name: `ShowBox FebBox [${normalizedQuality}]`,
          title: file.file_name,
          url: block.streamUrl,
          quality: normalizedQuality,
          size: block.sizeText || formatFileSize(file.file_size) || "Unknown",
          headers: videoHeaders,
          provider: "showbox",
        });
      }
    }
  } catch {
    // Ignore extraction error
  }
  return streams;
}

function processShowBoxResponse(data, mediaInfo, mediaType, seasonNum, episodeNum) {
  const streams = [];
  try {
    if (!data || !data.success || !Array.isArray(data.versions)) return streams;

    let streamTitle = mediaInfo.title || "Unknown Title";
    if (mediaInfo.year) streamTitle += ` (${mediaInfo.year})`;
    if (mediaType === "tv" && seasonNum && episodeNum) {
      streamTitle = `${mediaInfo.title || "Unknown"} S${String(seasonNum).padStart(2, "0")}E${String(episodeNum).padStart(2, "0")}`;
      if (mediaInfo.year) streamTitle += ` (${mediaInfo.year})`;
    }

    data.versions.forEach((version, versionIndex) => {
      const versionSize = version.size || "Unknown";
      if (Array.isArray(version.links)) {
        version.links.forEach((link) => {
          if (!link.url) return;
          const normalizedQuality = getQualityFromName(link.quality || "Unknown");
          const linkSize = link.size || versionSize;
          let streamName = "ShowBox";
          if (data.versions.length > 1) streamName += ` V${versionIndex + 1}`;
          streamName += ` ${normalizedQuality}`;
          streams.push({
            name: streamName,
            title: streamTitle,
            url: link.url,
            quality: normalizedQuality,
            size: formatFileSize(linkSize),
            provider: "showbox",
            speed: link.speed || null,
          });
        });
      }
    });
  } catch {
    // Ignore
  }
  return streams;
}

export async function getShowboxStreams(
  tmdbId,
  mediaType = "movie",
  seasonNum = null,
  episodeNum = null,
  rawUiCookie = "",
  ossGroup = null,
  knownMediaInfo = null
) {
  const uiToken = resolveUiToken(rawUiCookie);
  if (!uiToken || !tmdbId) return { streams: [], mediaInfo: knownMediaInfo };

  try {
    const detailEndpoint = mediaType === "tv" ? "tv" : "movie";
    let mediaInfo = knownMediaInfo;
    if (!mediaInfo) {
      const dRes = await fetch(`${TMDB_BASE_URL}/${detailEndpoint}/${tmdbId}?api_key=${TMDB_API_KEY}`);
      if (dRes.ok) {
        const dJson = await dRes.json();
        const title = mediaType === "tv" ? dJson.name : dJson.title;
        const dateStr = mediaType === "tv" ? dJson.first_air_date : dJson.release_date;
        mediaInfo = {
          title: title || `TMDB ID ${tmdbId}`,
          year: dateStr ? parseInt(dateStr.split("-")[0], 10) : null,
        };
      } else {
        mediaInfo = { title: `TMDB ID ${tmdbId}`, year: null };
      }
    }

    const proxyUrl =
      mediaType === "tv" && seasonNum && episodeNum
        ? ossGroup
          ? `${DEFAULT_API_BASE}/tv/${tmdbId}/oss=${ossGroup}/${seasonNum}/${episodeNum}?cookie=${encodeURIComponent(uiToken)}`
          : `${DEFAULT_API_BASE}/tv/${tmdbId}/${seasonNum}/${episodeNum}?cookie=${encodeURIComponent(uiToken)}`
        : `${DEFAULT_API_BASE}/movie/${tmdbId}?cookie=${encodeURIComponent(uiToken)}`;

    let showboxId = null;
    let streams = [];

    try {
      const response = await fetch(proxyUrl, { headers: WORKING_HEADERS });
      if (response.ok) {
        const data = await response.json();
        streams = processShowBoxResponse(data, mediaInfo, mediaType, seasonNum, episodeNum);
        showboxId = data.id || data.mid || data.data?.id || data.data?.mid || null;
      }
    } catch {
      // Ignore proxy lookup error
    }

    if (showboxId) {
      const directStreams = await extractFebBoxShare(showboxId, mediaType, seasonNum, episodeNum, uiToken);
      if (directStreams.length > 0) {
        streams = streams.concat(directStreams);
      }
    }

    if (streams.length === 0) return { streams: [], mediaInfo };

    const qualityOrder = {
      Original: 6,
      "4K": 5,
      "1440p": 4,
      "1080p": 3,
      "720p": 2,
      "480p": 1,
      "360p": 0,
      "240p": -1,
      Unknown: -2,
    };
    streams.sort((a, b) => (qualityOrder[b.quality] || -2) - (qualityOrder[a.quality] || -2));

    return { streams, mediaInfo };
  } catch {
    return { streams: [], mediaInfo: knownMediaInfo };
  }
}

function formatStream(raw, fallbackTitle, cookieName, formatter = "pawplay") {
  const q = raw.quality || getQualityLabel(raw);
  const sz = raw.size || "Unknown";
  return {
    name: `${formatter.toUpperCase()} · ${q}`,
    title: `${raw.title || fallbackTitle}\n📦 ${sz} · 🌍 ${cookieName}`,
  };
}

// ============================================================================
// KV STATE & QUOTA HELPERS
// ============================================================================
async function getAppState(kv) {
  const saved = kv ? await kv.get("app:state", { type: "json" }) : null;
  const cookies =
    Array.isArray(saved?.cookies) && saved.cookies.length > 0 ? saved.cookies : DEFAULT_COOKIES;
  const activeCookieId =
    cookies.find((c) => c.id === saved?.activeCookieId)?.id || cookies[0].id;

  const vaultFavorites =
    saved?.vaultFavorites && typeof saved.vaultFavorites === "object"
      ? { ...saved.vaultFavorites }
      : {};

  const universalFavorites = Array.isArray(saved?.universalFavorites)
    ? saved.universalFavorites
    : Array.isArray(saved?.favorites)
    ? saved.favorites
    : [];

  return {
    cookies,
    activeCookieId,
    vaultFavorites,
    universalFavorites,
    settings: { ...DEFAULT_SETTINGS, ...(saved?.settings || {}) },
  };
}

async function saveAppState(kv, state) {
  if (kv) await kv.put("app:state", JSON.stringify(state));
}

function cacheKeyFor(cookieId, type, id) {
  return `cache:${encodeURIComponent(cookieId)}:${type}:${encodeURIComponent(id)}`;
}

async function listCachedForCookie(kv, cookieId) {
  if (!kv) return [];
  const prefix = `cache:${encodeURIComponent(cookieId)}:`;
  const listed = await kv.list({ prefix });
  const now = Date.now();
  const items = [];

  for (const key of listed.keys) {
    const entry = await kv.get(key.name, { type: "json" });
    if (!entry) continue;
    if (entry.expiresAt <= now || !Array.isArray(entry.links) || entry.links.length === 0) {
      await kv.delete(key.name);
      continue;
    }
    items.push(entry);
  }

  items.sort((a, b) => b.updatedAt - a.updatedAt);
  return items;
}

async function inspectCookieQuota(rawCookie) {
  const rawClean = String(rawCookie || "").trim().replace(/^ui=/i, "");
  const decryptedUid = resolveUiToken(rawClean);
  const candidates = [...new Set([rawClean, decryptedUid].filter(Boolean))];

  if (candidates.length === 0) {
    return {
      configured: false,
      healthy: false,
      status: "EMPTY",
      isVip: false,
      limitMB: 0,
      usageMB: 0,
      remainingMB: 0,
      limitGB: 0,
      usageGB: 0,
      remainingGB: 0,
      latencyMs: 0,
    };
  }

  const started = Date.now();
  const baseHeaders = {
    ...WORKING_HEADERS,
    "X-Requested-With": "XMLHttpRequest",
    Accept: "application/json, text/javascript, */*; q=0.01",
    Referer: "https://www.febbox.com/",
    Origin: "https://www.febbox.com",
  };

  for (const token of candidates) {
    try {
      const resp = await fetch("https://www.febbox.com/console/user_cards", {
        headers: { ...baseHeaders, Cookie: `ui=${token}` },
      });
      if (!resp.ok) continue;
      const payload = await resp.json().catch(() => null);
      const flow = payload?.data?.flow;

      if (flow && typeof flow === "object") {
        const limitMB = Number(flow.traffic_limit_mb) || 0;
        const usageMB = Number(flow.traffic_usage_mb) || 0;
        const remainingMB = Math.max(0, limitMB - usageMB);
        const isVip = Boolean(flow.is_vip);

        return {
          configured: true,
          healthy: remainingMB > 0 || isVip,
          status: "ACTIVE",
          isVip,
          limitMB,
          usageMB,
          remainingMB,
          limitGB: Number((limitMB / 1024).toFixed(2)),
          usageGB: Number((usageMB / 1024).toFixed(2)),
          remainingGB: Number((remainingMB / 1024).toFixed(2)),
          latencyMs: Date.now() - started,
        };
      }
    } catch {
      // Try next candidate
    }
  }

  return {
    configured: true,
    healthy: false,
    status: "QUOTA_UNAVAILABLE",
    isVip: false,
    limitMB: 0,
    usageMB: 0,
    remainingMB: 0,
    limitGB: 0,
    usageGB: 0,
    remainingGB: 0,
    latencyMs: Date.now() - started,
  };
}

// ============================================================================
// TMDB & OPENSUBTITLES V3 HELPERS
// ============================================================================
function mapTmdbItem(item, endpoint) {
  const isTv = endpoint === "tv" || item.media_type === "tv";
  const title = isTv ? item.name || item.original_name : item.title || item.original_title;
  const dateStr = isTv ? item.first_air_date : item.release_date;
  return {
    tmdbId: String(item.id),
    mediaType: isTv ? "series" : "movie",
    title: title || "Untitled",
    year: dateStr ? String(dateStr).slice(0, 4) : "",
    poster: item.poster_path ? `https://image.tmdb.org/t/p/w342${item.poster_path}` : "",
    backdrop: item.backdrop_path ? `https://image.tmdb.org/t/p/w780${item.backdrop_path}` : "",
    rating: item.vote_average ? Number(item.vote_average).toFixed(1) : "",
  };
}

async function fetchTmdbCatalog(endpoint = "/trending/all/day", query = "", page = "1") {
  const cleanPath = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const url = new URL(`${TMDB_BASE_URL}${cleanPath}`);
  url.searchParams.set("api_key", TMDB_API_KEY);
  url.searchParams.set("page", page);
  if (query) url.searchParams.set("query", query);
  const res = await fetch(url.toString());
  if (!res.ok) return [];
  const data = await res.json();
  return (Array.isArray(data?.results) ? data.results : [])
    .filter((r) => r.media_type !== "person")
    .map((item) => mapTmdbItem(item, item.media_type || (cleanPath.includes("/tv") ? "tv" : "movie")));
}

async function fetchOpenSubtitlesV3(imdbId, season, episode) {
  if (!imdbId || !imdbId.startsWith("tt")) return [];
  const target =
    season && episode
      ? `https://opensubtitles-v3.strem.io/subtitles/series/${imdbId}:${season}:${episode}.json`
      : `https://opensubtitles-v3.strem.io/subtitles/movie/${imdbId}.json`;
  try {
    const res = await fetch(target, { headers: { "User-Agent": "FebCineBox/1.0" } });
    if (!res.ok) return [];
    const data = await res.json();
    return (Array.isArray(data?.subtitles) ? data.subtitles : []).slice(0, 25).map((s, idx) => ({
      id: `osv3-${idx}`,
      label: `${(s.lang || "eng").toUpperCase()} · ${s.title || "Subtitle"} [OS v3]`,
      url: s.url,
    }));
  } catch {
    return [];
  }
}

async function proxySubtitleAsVtt(subUrl) {
  const res = await fetch(subUrl);
  if (!res.ok) return new Response("Subtitle fetch failed", { status: 502 });
  let text = await res.text();
  if (!text.trim().startsWith("WEBVTT")) {
    text =
      "WEBVTT\n\n" +
      text.replace(/\r+/g, "").replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  }
  return new Response(text, {
    headers: { "Content-Type": "text/vtt; charset=utf-8", ...CORS_HEADERS },
  });
}

// ============================================================================
// WORKER ROUTER
// ============================================================================
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const kv = getKv(env);

    if (path === "/api/unlock" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const expected = String(env?.VAULT_PASSWORD || "").trim();
      const attempt = String(body.password || "").trim();
      if (!expected || attempt === expected) {
        return jsonResponse({ ok: true, locked: false });
      }
      return jsonResponse({ ok: false, error: "Incorrect vault password." }, 401);
    }

    if (path.startsWith("/api/") && !isVaultAuthorized(request, env)) {
      return jsonResponse({ error: "Vault locked", locked: true }, 401);
    }

    if (path === "/api/state" && request.method === "GET") {
      const state = await getAppState(kv);
      const cached = await listCachedForCookie(kv, state.activeCookieId);
      return jsonResponse({ ...state, cached, kvConnected: Boolean(kv) });
    }

    if (path === "/api/cookies" && request.method === "PUT") {
      const body = await request.json();
      const state = await getAppState(kv);
      if (Array.isArray(body.cookies) && body.cookies.length > 0) {
        state.cookies = body.cookies;
        const validIds = new Set(state.cookies.map((c) => c.id));
        for (const keyId of Object.keys(state.vaultFavorites)) {
          if (!validIds.has(keyId)) delete state.vaultFavorites[keyId];
        }
        if (!validIds.has(state.activeCookieId)) state.activeCookieId = state.cookies[0].id;
        await saveAppState(kv, state);
      }
      const cached = await listCachedForCookie(kv, state.activeCookieId);
      return jsonResponse({ ok: true, ...state, cached });
    }

    if (path === "/api/cookies/meta" && request.method === "PATCH") {
      const { cookieId, name, color } = await request.json();
      const state = await getAppState(kv);
      const target = state.cookies.find((c) => c.id === cookieId);
      if (!target) return jsonResponse({ error: "Cookie World not found." }, 404);
      if (String(name || "").trim()) target.name = String(name).trim();
      if (color && /^#[0-9a-fA-F]{6}$/.test(String(color).trim())) target.color = String(color).trim();
      await saveAppState(kv, state);
      return jsonResponse({ ok: true, cookies: state.cookies, activeCookieId: state.activeCookieId });
    }

    if (path === "/api/cookies/active" && request.method === "POST") {
      const { activeCookieId } = await request.json();
      const state = await getAppState(kv);
      if (activeCookieId && state.cookies.some((c) => c.id === activeCookieId)) {
        state.activeCookieId = activeCookieId;
        await saveAppState(kv, state);
      }
      const cached = await listCachedForCookie(kv, state.activeCookieId);
      return jsonResponse({ ok: true, activeCookieId: state.activeCookieId, cached });
    }

    if (path === "/api/cookies/quota" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const state = await getAppState(kv);
      const targets = body.cookieId
        ? state.cookies.filter((c) => c.id === body.cookieId)
        : state.cookies;
      const quotas = {};
      await Promise.all(
        targets.map(async (c) => {
          quotas[c.id] = await inspectCookieQuota(c.uiCookie);
        })
      );
      return jsonResponse({ ok: true, quotas });
    }

    if (path === "/api/favorites/toggle" && request.method === "POST") {
      const body = await request.json();
      const item = body?.item;
      const scope = body?.scope === "universal" ? "universal" : "vault";
      const state = await getAppState(kv);
      const cookieId = body?.cookieId || state.activeCookieId;
      if (!item?.tmdbId) return jsonResponse({ error: "Invalid favorite item" }, 400);

      const mediaType = item.mediaType === "series" ? "series" : "movie";
      const tmdbId = String(item.tmdbId);
      const cleanRecord = {
        tmdbId,
        mediaType,
        title: String(item.title || "Untitled"),
        year: String(item.year || ""),
        poster: String(item.poster || ""),
        rating: String(item.rating || ""),
        addedAt: Date.now(),
      };

      let added = false;
      if (scope === "universal") {
        const idx = state.universalFavorites.findIndex(
          (f) => String(f.tmdbId) === tmdbId && f.mediaType === mediaType
        );
        if (idx >= 0) state.universalFavorites.splice(idx, 1);
        else {
          state.universalFavorites.unshift(cleanRecord);
          added = true;
        }
      } else {
        if (!Array.isArray(state.vaultFavorites[cookieId])) state.vaultFavorites[cookieId] = [];
        const list = state.vaultFavorites[cookieId];
        const idx = list.findIndex((f) => String(f.tmdbId) === tmdbId && f.mediaType === mediaType);
        if (idx >= 0) list.splice(idx, 1);
        else {
          list.unshift(cleanRecord);
          added = true;
        }
      }

      await saveAppState(kv, state);
      return jsonResponse({
        ok: true,
        added,
        scope,
        cookieId,
        vaultFavorites: state.vaultFavorites,
        universalFavorites: state.universalFavorites,
      });
    }

    if (path === "/api/tmdb/catalog" && request.method === "GET") {
      const endpoint = url.searchParams.get("endpoint") || "/trending/all/day";
      const q = (url.searchParams.get("q") || "").trim();
      const page = url.searchParams.get("page") || "1";
      const results = await fetchTmdbCatalog(endpoint, q, page);
      return jsonResponse({ results });
    }

    const tvSeasonsMatch = path.match(/^\/api\/tmdb\/tv\/(\d+)$/);
    if (tvSeasonsMatch && request.method === "GET") {
      const res = await fetch(`${TMDB_BASE_URL}/tv/${tvSeasonsMatch[1]}?api_key=${TMDB_API_KEY}`);
      const data = res.ok ? await res.json() : {};
      const seasons = (Array.isArray(data?.seasons) ? data.seasons : [])
        .filter((s) => Number(s.season_number) > 0)
        .map((s) => ({
          seasonNumber: Number(s.season_number),
          name: s.name || `Season ${s.season_number}`,
          episodeCount: Number(s.episode_count) || 0,
        }));
      return jsonResponse({ tmdbId: tvSeasonsMatch[1], title: data.name || "Series", seasons });
    }

    const tvEpisodesMatch = path.match(/^\/api\/tmdb\/tv\/(\d+)\/season\/(\d+)$/);
    if (tvEpisodesMatch && request.method === "GET") {
      const res = await fetch(
        `${TMDB_BASE_URL}/tv/${tvEpisodesMatch[1]}/season/${tvEpisodesMatch[2]}?api_key=${TMDB_API_KEY}`
      );
      const data = res.ok ? await res.json() : {};
      const episodes = (Array.isArray(data?.episodes) ? data.episodes : []).map((ep) => ({
        seasonNumber: Number(ep.season_number ?? tvEpisodesMatch[2]),
        episodeNumber: Number(ep.episode_number),
        name: ep.name || `Episode ${ep.episode_number}`,
      }));
      return jsonResponse({ episodes });
    }

    if (path === "/api/tmdb/external" && request.method === "GET") {
      const type = url.searchParams.get("type");
      const tmdbId = url.searchParams.get("tmdbId");
      if (!tmdbId) return jsonResponse({ imdbId: null });
      const tmdbType = type === "series" ? "tv" : "movie";
      const res = await fetch(`${TMDB_BASE_URL}/${tmdbType}/${tmdbId}/external_ids?api_key=${TMDB_API_KEY}`);
      const data = res.ok ? await res.json() : {};
      return jsonResponse({ imdbId: data.imdb_id || "" });
    }

    if (path === "/api/engine/resolve" && request.method === "POST") {
      const { tmdbId, mediaType, season, episode, cookieId, ttlMinutes = 120 } = await request.json();
      const state = await getAppState(kv);
      const world = state.cookies.find((c) => c.id === cookieId) || state.cookies.find((c) => c.id === state.activeCookieId) || state.cookies[0];
      if (!world?.uiCookie) return jsonResponse({ error: "No FebBox UI cookie set in this Cookie World." }, 400);

      const { streams, mediaInfo } = await getShowboxStreams(
        tmdbId,
        mediaType === "series" ? "tv" : "movie",
        season ? Number(season) : null,
        episode ? Number(episode) : null,
        world.uiCookie
      );

      const now = Date.now();
      const expiresAt = now + (Number(ttlMinutes) || 120) * 60000;
      const label =
        mediaType === "series" && season && episode
          ? `${mediaInfo?.title || "Series"} S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`
          : mediaInfo?.title || `TMDB ${tmdbId}`;

      const record = {
        key: cacheKeyFor(world.id, mediaType, `${tmdbId}:${season || 0}:${episode || 0}`),
        cookieId: world.id,
        cookieName: world.name,
        type: mediaType,
        tmdbId: String(tmdbId),
        season: season ? Number(season) : null,
        episode: episode ? Number(episode) : null,
        label,
        cachedAt: now,
        updatedAt: now,
        expiresAt,
        links: streams.map((s) => {
          const fmt = formatStream(s, label, world.name, world.formatter || "pawplay");
          return {
            quality: s.quality || "Unknown",
            size: s.size || "Unknown",
            url: s.url,
            headers: s.headers || null,
            stream: { name: fmt.name, title: fmt.title, url: s.url, ...(s.headers ? { headers: s.headers } : {}) },
          };
        }),
      };

      if (kv && record.links.length > 0) {
        await kv.put(record.key, JSON.stringify(record));
      }

      return jsonResponse({ ok: true, record });
    }

    if (path === "/api/subtitles" && request.method === "GET") {
      const imdbId = url.searchParams.get("imdbId") || "";
      const season = url.searchParams.get("season") || "";
      const episode = url.searchParams.get("episode") || "";
      const subtitles = await fetchOpenSubtitlesV3(imdbId, season, episode);
      return jsonResponse({ subtitles });
    }

    if (path === "/api/sub-vtt" && request.method === "GET") {
      const subUrl = url.searchParams.get("url");
      if (!subUrl) return new Response("Missing url", { status: 400 });
      return await proxySubtitleAsVtt(subUrl);
    }

    if (path === "/api/cache/item" && request.method === "DELETE") {
      const key = url.searchParams.get("key");
      if (kv && key) await kv.delete(key);
      return jsonResponse({ ok: true });
    }

    if (env?.ASSETS && path !== "/") {
      return env.ASSETS.fetch(request);
    }

    return new Response(renderFebCineBoxHtml(), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  },
};

// ============================================================================
// FEBCINEBOX FRONTEND (BRUDDLE LIGHT & DARK + WORLD COLOR THEME + SHAKA PLAYER)
// ============================================================================
function renderFebCineBoxHtml() {
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FebCineBox</title>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet">
  <script src="https://cdnjs.cloudflare.com/ajax/libs/shaka-player/5.3.7/shaka-player.compiled.js"></script>
  <style>
    :root {
      --world-color: #9B8AFB;
      --world-soft: color-mix(in srgb, var(--world-color) 18%, transparent);
      --bg: #FAF8F5;
      --surface: #FFFFFF;
      --surface-alt: #F3EFEA;
      --text: #16161A;
      --muted: #5C5C66;
      --border: #18181B;
      --shadow: 3px 3px 0px #18181B;
      --shadow-sm: 2px 2px 0px #18181B;
      --radius: 12px;
      --radius-sm: 8px;
    }
    html[data-theme="dark"] {
      --bg: #121215;
      --surface: #1B1B20;
      --surface-alt: #24242B;
      --text: #F4F4F6;
      --muted: #9E9EA9;
      --border: #383842;
      --shadow: 3px 3px 0px #09090B;
      --shadow-sm: 2px 2px 0px #09090B;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Plus Jakarta Sans', sans-serif;
      background: var(--bg);
      color: var(--text);
      padding-bottom: 76px;
    }
    .topbar {
      position: sticky; top: 0; z-index: 40;
      background: var(--surface); border-bottom: 1.5px solid var(--border);
      padding: 10px 14px;
    }
    .row-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; }
    .brand { display: flex; align-items: center; gap: 8px; font-weight: 800; font-size: 1.05rem; }
    .brand-sq { width: 14px; height: 14px; border-radius: 4px; background: var(--world-color); border: 1.5px solid var(--border); box-shadow: 1.5px 1.5px 0 var(--border); }
    .btn {
      font-family: inherit; font-weight: 700; font-size: 0.76rem; padding: 6px 10px;
      border-radius: var(--radius-sm); border: 1.5px solid var(--border);
      background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm); cursor: pointer;
    }
    .btn-accent { background: var(--world-color); color: #121215; }
    .btn-sm { padding: 4px 8px; font-size: 0.72rem; }
    .strip { display: flex; gap: 7px; overflow-x: auto; padding-bottom: 4px; scrollbar-width: none; }
    .strip::-webkit-scrollbar { display: none; }
    .pill {
      flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 11px; border-radius: 999px; border: 1.5px solid var(--border);
      background: var(--surface-alt); color: var(--text); font-weight: 700; font-size: 0.75rem; cursor: pointer;
    }
    .pill.active { background: var(--world-color); color: #121215; box-shadow: var(--shadow-sm); }
    .dot { width: 9px; height: 9px; border-radius: 50%; border: 1px solid #18181B; }
    .quota-strip {
      margin-top: 8px; padding: 6px 10px; border-radius: var(--radius-sm);
      border: 1.5px solid var(--border); background: var(--world-soft);
      display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.74rem;
    }
    .q-track { flex: 1; max-width: 150px; height: 8px; border-radius: 999px; border: 1.5px solid var(--border); background: var(--surface); overflow: hidden; }
    .q-fill { height: 100%; background: var(--world-color); width: 0%; }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 14px; }
    .input {
      width: 100%; font-family: inherit; font-weight: 600; font-size: 0.85rem;
      padding: 8px 11px; border-radius: var(--radius-sm); border: 1.5px solid var(--border);
      background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm);
    }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; margin-top: 10px; }
    .card {
      background: var(--surface); border: 1.5px solid var(--border); border-radius: var(--radius);
      box-shadow: var(--shadow); overflow: hidden; display: flex; flex-direction: column;
    }
    .poster { aspect-ratio: 2/3; position: relative; background: var(--surface-alt); border-bottom: 1.5px solid var(--border); }
    .poster img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .star-btn {
      position: absolute; top: 6px; right: 6px; width: 28px; height: 28px; border-radius: 7px;
      border: 1.5px solid var(--border); background: var(--surface); color: var(--text); font-weight: 800; cursor: pointer;
    }
    .star-btn.on { background: var(--world-color); color: #121215; }
    .card-b { padding: 8px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
    .title { font-weight: 800; font-size: 0.82rem; line-height: 1.25; }
    .meta { font-family: 'JetBrains Mono', monospace; font-size: 0.68rem; color: var(--muted); }
    .drawer, .player-box {
      background: var(--surface); border: 1.5px solid var(--border); border-radius: var(--radius);
      box-shadow: var(--shadow); padding: 12px; margin-bottom: 14px;
    }
    video { width: 100%; aspect-ratio: 16/9; background: #000; border-radius: var(--radius-sm); border: 1.5px solid var(--border); }
    .q-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; align-items: center; }
    .q-btn {
      padding: 4px 10px; border-radius: 6px; border: 1.5px solid var(--border);
      background: var(--surface-alt); color: var(--text); font-family: 'JetBrains Mono', monospace;
      font-size: 0.72rem; font-weight: 700; cursor: pointer;
    }
    .q-btn.active { background: var(--world-color); color: #121215; }
    .bottom-nav {
      position: fixed; bottom: 0; left: 0; right: 0; z-index: 40; height: 56px;
      display: grid; grid-template-columns: repeat(3, 1fr);
      background: var(--surface); border-top: 1.5px solid var(--border);
    }
    .nav-b { border: none; border-right: 1.5px solid var(--border); background: var(--surface); color: var(--text); font-weight: 800; cursor: pointer; }
    .nav-b:last-child { border-right: none; }
    .nav-b.active { background: var(--world-color); color: #121215; }
    .modal-bg {
      position: fixed; inset: 0; z-index: 60; background: rgba(0,0,0,0.65);
      display: none; align-items: center; justify-content: center; padding: 14px;
    }
    .modal-bg.open { display: flex; }
    .modal {
      width: 100%; max-width: 560px; max-height: 85vh; overflow-y: auto;
      background: var(--surface); border: 1.5px solid var(--border); border-radius: var(--radius);
      box-shadow: var(--shadow); padding: 14px;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="row-top">
      <div class="brand">
        <span class="brand-sq"></span>
        <span>FebCineBox</span>
        <span class="pill active" id="activeWorldTag" style="padding:2px 8px; font-size:0.7rem;">Main World</span>
      </div>
      <div style="display:flex; gap:6px;">
        <button class="btn btn-sm" id="openFavsBtn">★ Favorites (<span id="favCount">0</span>)</button>
        <button class="btn btn-sm" id="themeBtn">Dark</button>
        <button class="btn btn-sm btn-accent" id="openWorldsBtn">+ Worlds</button>
      </div>
    </div>
    <div class="strip" id="worldStrip"></div>
    <div class="quota-strip">
      <div><strong id="qWorldName">Main World</strong>: <span id="qStatusText">Tap Check Quota</span></div>
      <div class="q-track"><div class="q-fill" id="qFill"></div></div>
      <button class="btn btn-sm" id="checkQuotaBtn">Check Quota</button>
    </div>
  </header>

  <main class="wrap">
    <section id="tabDiscover">
      <div style="display:flex; gap:8px; margin-bottom:10px;">
        <input class="input" id="searchInput" placeholder="Search movies & shows..." />
        <button class="btn btn-accent" id="searchBtn">Search</button>
      </div>
      <div class="strip" id="catStrip" style="margin-bottom:10px;">
        <button class="pill active" data-ep="/trending/all/day">Trending</button>
        <button class="pill" data-ep="/movie/popular">Popular Movies</button>
        <button class="pill" data-ep="/tv/popular">Popular TV</button>
        <button class="pill" data-ep="/movie/top_rated">Top Rated Movies</button>
        <button class="pill" data-ep="/tv/top_rated">Top Rated TV</button>
      </div>
      <div id="tvDrawer" class="drawer" style="display:none;"></div>
      <h2 id="catHeading" style="font-size:1rem; font-weight:800;">Trending</h2>
      <div class="grid" id="catalogGrid"></div>
    </section>

    <section id="tabPlayer" style="display:none;">
      <div class="player-box">
        <video id="video" controls playsinline crossorigin="anonymous"></video>
        <div style="margin-top:8px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <div>
            <div id="playerTitle" style="font-weight:800;">No stream loaded</div>
            <div id="playerMeta" class="meta">Select a movie/episode or play from Cached</div>
          </div>
          <a id="extPlayerBtn" class="btn btn-sm btn-accent" href="#" target="_blank">External MKV Player</a>
        </div>
        <div class="q-row" id="qualityBar"></div>
        <div class="q-row">
          <strong style="font-size:0.74rem;">Subtitles (OS v3):</strong>
          <select id="subSelect" class="input" style="max-width:260px; padding:4px 8px; font-size:0.74rem;">
            <option value="">Off</option>
          </select>
        </div>
      </div>
    </section>

    <section id="tabCached" style="display:none;">
      <h2 style="font-size:1rem; font-weight:800;">Cached in <span id="cachedWorldLabel">Main World</span></h2>
      <div class="grid" id="cachedGrid"></div>
    </section>
  </main>

  <nav class="bottom-nav">
    <button class="nav-b active" data-tab="discover">Discover</button>
    <button class="nav-b" data-tab="player">Player</button>
    <button class="nav-b" data-tab="cached">Cached (<span id="cachedCount">0</span>)</button>
  </nav>

  <!-- Worlds Modal -->
  <div class="modal-bg" id="worldsModal">
    <div class="modal">
      <div class="row-top">
        <strong>Cookie Worlds</strong>
        <button class="btn btn-sm" onclick="closeModal('worldsModal')">Close</button>
      </div>
      <div style="display:grid; gap:8px; margin-bottom:12px;">
        <input class="input" id="wName" placeholder="World Name (e.g. Pod, Tyler, MATT)" />
        <div style="display:flex; gap:8px; align-items:center;">
          <span style="font-size:0.76rem; font-weight:700;">World Color:</span>
          <input type="color" id="wColor" value="#86EFAC" />
        </div>
        <input class="input" id="wCookie" placeholder="FebBox UI cookie (ui=...)" />
        <button class="btn btn-accent" id="saveWorldBtn">Add Cookie World</button>
      </div>
      <div id="worldsList"></div>
    </div>
  </div>

  <!-- Per-World Favorites Modal -->
  <div class="modal-bg" id="favsModal">
    <div class="modal">
      <div class="row-top">
        <strong>World Favorites</strong>
        <button class="btn btn-sm" onclick="closeModal('favsModal')">Close</button>
      </div>
      <div class="strip" id="favWorldTabs" style="margin-bottom:10px;"></div>
      <div class="grid" id="favGrid"></div>
    </div>
  </div>

  <script>
    let state = { cookies: [], activeCookieId: "world", vaultFavorites: {}, universalFavorites: [], cached: [] };
    let catalog = [];
    let activeTv = null;
    let currentSession = null;
    let shakaPlayer = null;
    let inspectedFavWorld = null;

    const getWorld = () => state.cookies.find(c => c.id === state.activeCookieId) || state.cookies[0];
    const closeModal = (id) => document.getElementById(id).classList.remove("open");

    function applyTheme() {
      const w = getWorld();
      if (!w) return;
      document.documentElement.style.setProperty("--world-color", w.color || "#9B8AFB");
      document.getElementById("activeWorldTag").textContent = w.name;
      document.getElementById("qWorldName").textContent = w.name;
      document.getElementById("cachedWorldLabel").textContent = w.name;
      const favs = state.vaultFavorites?.[w.id] || [];
      document.getElementById("favCount").textContent = favs.length;
      document.getElementById("cachedCount").textContent = (state.cached || []).length;
    }

    async function boot() {
      const savedTheme = localStorage.getItem("fcb_theme") || "light";
      document.documentElement.setAttribute("data-theme", savedTheme);
      document.getElementById("themeBtn").textContent = savedTheme === "dark" ? "Light" : "Dark";

      const res = await fetch("/api/state");
      state = await res.json();
      renderWorldStrip();
      applyTheme();
      renderCached();
      loadCatalog("/trending/all/day", "Trending");
    }

    function renderWorldStrip() {
      const strip = document.getElementById("worldStrip");
      strip.innerHTML = "";
      state.cookies.forEach(w => {
        const b = document.createElement("button");
        b.className = "pill" + (w.id === state.activeCookieId ? " active" : "");
        b.innerHTML = \`<span class="dot" style="background:\${w.color}"></span><span>\${w.name}</span>\`;
        b.onclick = () => switchWorld(w.id);
        strip.appendChild(b);
      });
    }

    async function switchWorld(id) {
      state.activeCookieId = id;
      await fetch("/api/cookies/active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activeCookieId: id })
      });
      const st = await (await fetch("/api/state")).json();
      state = st;
      renderWorldStrip();
      applyTheme();
      renderCatalog();
      renderCached();
    }

    document.getElementById("checkQuotaBtn").onclick = async () => {
      const w = getWorld();
      document.getElementById("qStatusText").textContent = "Checking...";
      const res = await fetch("/api/cookies/quota", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookieId: w.id })
      });
      const data = await res.json();
      const q = data.quotas?.[w.id];
      if (!q?.configured) {
        document.getElementById("qStatusText").textContent = "No cookie set";
        return;
      }
      if (!q.healthy && !q.isVip) {
        document.getElementById("qStatusText").textContent = q.status;
        return;
      }
      const pct = q.limitGB > 0 ? Math.max(4, Math.min(100, (q.remainingGB / q.limitGB) * 100)) : 100;
      document.getElementById("qStatusText").textContent = q.isVip ? "VIP" : \`\${q.remainingGB} / \${q.limitGB} GB left\`;
      document.getElementById("qFill").style.width = pct + "%";
    };

    async function loadCatalog(endpoint, heading, q = "") {
      document.getElementById("catHeading").textContent = heading;
      const u = new URL("/api/tmdb/catalog", location.origin);
      u.searchParams.set("endpoint", endpoint);
      if (q) u.searchParams.set("q", q);
      const data = await (await fetch(u)).json();
      catalog = data.results || [];
      renderCatalog();
    }

    function renderCatalog() {
      const grid = document.getElementById("catalogGrid");
      const w = getWorld();
      const favSet = new Set((state.vaultFavorites?.[w.id] || []).map(f => \`\${f.mediaType}-\${f.tmdbId}\`));
      grid.innerHTML = "";
      catalog.forEach(item => {
        const key = \`\${item.mediaType}-\${item.tmdbId}\`;
        const isFav = favSet.has(key);
        const card = document.createElement("div");
        card.className = "card";
        card.innerHTML = \`
          <div class="poster">
            \${item.poster ? \`<img src="\${item.poster}" loading="lazy">\` : ""}
            <button class="star-btn \${isFav ? "on" : ""}">\${isFav ? "★" : "☆"}</button>
          </div>
          <div class="card-b">
            <div class="meta">\${item.mediaType.toUpperCase()} · \${item.year} · ★ \${item.rating}</div>
            <div class="title">\${item.title}</div>
            <button class="btn btn-sm btn-accent" style="margin-top:auto;">\${item.mediaType === "series" ? "Seasons" : "Host & Play"}</button>
          </div>
        \`;
        card.querySelector(".star-btn").onclick = () => toggleFav(item);
        card.querySelector(".btn-accent").onclick = () => {
          if (item.mediaType === "series") openSeasons(item);
          else resolveAndPlay({ tmdbId: item.tmdbId, mediaType: "movie", title: item.title });
        };
        grid.appendChild(card);
      });
    }

    async function openSeasons(item) {
      const drawer = document.getElementById("tvDrawer");
      drawer.style.display = "block";
      drawer.innerHTML = \`<strong>Loading \${item.title}...</strong>\`;
      const data = await (await fetch(\`/api/tmdb/tv/\${item.tmdbId}\`)).json();
      activeTv = { ...item, seasons: data.seasons || [] };
      loadSeasonEps(activeTv.seasons[0]?.seasonNumber || 1);
    }

    async function loadSeasonEps(seasonNumber) {
      const data = await (await fetch(\`/api/tmdb/tv/\${activeTv.tmdbId}/season/\${seasonNumber}\`)).json();
      const drawer = document.getElementById("tvDrawer");
      const sBtns = activeTv.seasons.map(s =>
        \`<button class="pill \${s.seasonNumber === seasonNumber ? "active" : ""}" onclick="loadSeasonEps(\${s.seasonNumber})">S\${s.seasonNumber}</button>\`
      ).join("");
      const eBtns = (data.episodes || []).map(ep =>
        \`<button class="btn btn-sm" onclick="resolveAndPlay({ tmdbId: '\${activeTv.tmdbId}', mediaType: 'series', season: \${seasonNumber}, episode: \${ep.episodeNumber}, title: '\${activeTv.title.replace(/'/g, "")}' })">E\${ep.episodeNumber}: \${ep.name}</button>\`
      ).join("");
      drawer.innerHTML = \`
        <div class="row-top"><strong>\${activeTv.title}</strong><button class="btn btn-sm" onclick="document.getElementById('tvDrawer').style.display='none'">Close</button></div>
        <div class="strip" style="margin-bottom:8px;">\${sBtns}</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">\${eBtns}</div>
      \`;
    }
    window.loadSeasonEps = loadSeasonEps;

    async function resolveAndPlay(payload) {
      const w = getWorld();
      const res = await fetch("/api/engine/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, cookieId: w.id })
      });
      const data = await res.json();
      if (!data.record?.links?.length) {
        alert(data.error || "No streams returned. Check your Cookie World UI token.");
        return;
      }

      const extRes = await (await fetch(\`/api/tmdb/external?type=\${payload.mediaType}&tmdbId=\${payload.tmdbId}\`)).json();
      const subRes = await (await fetch(\`/api/subtitles?imdbId=\${extRes.imdbId || ""}&season=\${payload.season || ""}&episode=\${payload.episode || ""}\`)).json();

      const st = await (await fetch("/api/state")).json();
      state = st;
      applyTheme();
      renderCached();

      playRecord({ ...data.record, subtitles: subRes.subtitles || [] });
    }

    async function playRecord(rec, idx = 0) {
      currentSession = rec;
      switchTab("player");
      document.getElementById("playerTitle").textContent = rec.label;
      document.getElementById("playerMeta").textContent = \`World: \${rec.cookieName}\`;

      const qBar = document.getElementById("qualityBar");
      qBar.innerHTML = "<strong style='font-size:0.74rem;'>Quality:</strong>";
      (rec.links || []).forEach((l, i) => {
        const b = document.createElement("button");
        b.className = "q-btn" + (i === idx ? " active" : "");
        b.textContent = \`\${l.quality} (\${l.size})\`;
        b.onclick = () => playRecord(rec, i);
        qBar.appendChild(b);
      });

      const subSel = document.getElementById("subSelect");
      subSel.innerHTML = '<option value="">Off</option>';
      (rec.subtitles || []).forEach(s => {
        const opt = document.createElement("option");
        opt.value = s.url;
        opt.textContent = s.label;
        subSel.appendChild(opt);
      });

      const chosen = rec.links[idx];
      if (!chosen) return;
      document.getElementById("extPlayerBtn").href = chosen.url;

      const video = document.getElementById("video");
      if (shakaPlayer) { await shakaPlayer.destroy(); shakaPlayer = null; }
      if (window.shaka && shaka.Player.isBrowserSupported()) {
        shakaPlayer = new shaka.Player();
        await shakaPlayer.attach(video);
        try { await shakaPlayer.load(chosen.url); video.play().catch(() => {}); return; } catch {}
      }
      video.src = chosen.url;
      video.play().catch(() => {});
    }

    document.getElementById("subSelect").onchange = (e) => {
      const video = document.getElementById("video");
      video.querySelectorAll("track").forEach(t => t.remove());
      if (!e.target.value) return;
      const tr = document.createElement("track");
      tr.kind = "subtitles"; tr.label = "Sub"; tr.default = true;
      tr.src = \`/api/sub-vtt?url=\${encodeURIComponent(e.target.value)}\`;
      video.appendChild(tr);
    };

    function renderCached() {
      const grid = document.getElementById("cachedGrid");
      grid.innerHTML = "";
      (state.cached || []).forEach(rec => {
        const card = document.createElement("div");
        card.className = "card";
        card.innerHTML = \`
          <div class="card-b">
            <div class="meta">\${(rec.links || []).map(l => l.quality).join(" · ")}</div>
            <div class="title">\${rec.label}</div>
            <button class="btn btn-sm btn-accent">Play</button>
          </div>
        \`;
        card.querySelector(".btn-accent").onclick = () => playRecord(rec, 0);
        grid.appendChild(card);
      });
    }

    async function toggleFav(item) {
      const w = getWorld();
      const res = await fetch("/api/favorites/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item, scope: "vault", cookieId: w.id })
      });
      const data = await res.json();
      state.vaultFavorites = data.vaultFavorites;
      applyTheme();
      renderCatalog();
    }

    document.getElementById("openFavsBtn").onclick = () => {
      inspectedFavWorld = state.activeCookieId;
      renderFavModal();
      document.getElementById("favsModal").classList.add("open");
    };

    function renderFavModal() {
      const tabs = document.getElementById("favWorldTabs");
      const grid = document.getElementById("favGrid");
      tabs.innerHTML = "";
      state.cookies.forEach(w => {
        const b = document.createElement("button");
        b.className = "pill" + (w.id === inspectedFavWorld ? " active" : "");
        b.innerHTML = \`<span class="dot" style="background:\${w.color}"></span><span>\${w.name}</span>\`;
        b.onclick = () => { inspectedFavWorld = w.id; renderFavModal(); };
        tabs.appendChild(b);
      });

      const targetW = state.cookies.find(c => c.id === inspectedFavWorld) || getWorld();
      const isCurrent = targetW.id === state.activeCookieId;
      const list = state.vaultFavorites?.[targetW.id] || [];
      grid.innerHTML = list.length ? "" : "<p class='meta'>No favorites in this Cookie World.</p>";

      list.forEach(item => {
        const card = document.createElement("div");
        card.className = "card";
        card.innerHTML = \`
          <div class="poster">\${item.poster ? \`<img src="\${item.poster}">\` : ""}</div>
          <div class="card-b">
            <div class="title">\${item.title}</div>
            <button class="btn btn-sm \${isCurrent ? "btn-accent" : ""}">\${isCurrent ? "Play" : "Switch to " + targetW.name + " to Play"}</button>
          </div>
        \`;
        card.querySelector("button").onclick = async () => {
          if (!isCurrent) {
            await switchWorld(targetW.id);
            renderFavModal();
          } else {
            closeModal("favsModal");
            if (item.mediaType === "series") openSeasons(item);
            else resolveAndPlay({ tmdbId: item.tmdbId, mediaType: "movie", title: item.title });
          }
        };
        grid.appendChild(card);
      });
    }

    document.getElementById("openWorldsBtn").onclick = () => {
      renderWorldsList();
      document.getElementById("worldsModal").classList.add("open");
    };

    document.getElementById("saveWorldBtn").onclick = async () => {
      const name = document.getElementById("wName").value.trim();
      const color = document.getElementById("wColor").value;
      const uiCookie = document.getElementById("wCookie").value.trim();
      if (!name) return;
      const next = [...state.cookies, { id: "w-" + Date.now(), name, color, formatter: "pawplay", uiCookie, enabled: true }];
      await fetch("/api/cookies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookies: next })
      });
      state.cookies = next;
      state.activeCookieId = next[next.length - 1].id;
      await switchWorld(state.activeCookieId);
      closeModal("worldsModal");
    };

    function renderWorldsList() {
      const box = document.getElementById("worldsList");
      box.innerHTML = state.cookies.map(w => \`
        <div class="drawer" style="margin-bottom:8px; padding:8px; display:flex; justify-content:space-between; align-items:center;">
          <span><strong>\${w.name}</strong> <span class="meta">(\${w.uiCookie ? "Cookie set" : "Empty"})</span></span>
          <button class="btn btn-sm" onclick="switchWorld('\${w.id}'); closeModal('worldsModal');">Use</button>
        </div>
      \`).join("");
    }

    function switchTab(t) {
      document.getElementById("tabDiscover").style.display = t === "discover" ? "block" : "none";
      document.getElementById("tabPlayer").style.display = t === "player" ? "block" : "none";
      document.getElementById("tabCached").style.display = t === "cached" ? "block" : "none";
      document.querySelectorAll(".nav-b").forEach(b => b.classList.toggle("active", b.dataset.tab === t));
    }
    document.querySelectorAll(".nav-b").forEach(b => (b.onclick = () => switchTab(b.dataset.tab)));
    document.querySelectorAll("#catStrip .pill").forEach(p => {
      p.onclick = () => {
        document.querySelectorAll("#catStrip .pill").forEach(x => x.classList.remove("active"));
        p.classList.add("active");
        loadCatalog(p.dataset.ep, p.textContent);
      };
    });
    document.getElementById("searchBtn").onclick = () => {
      const q = document.getElementById("searchInput").value.trim();
      if (q) loadCatalog("/search/multi", "Search: " + q, q);
    };
    document.getElementById("themeBtn").onclick = () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("fcb_theme", next);
      document.getElementById("themeBtn").textContent = next === "dark" ? "Light" : "Dark";
    };

    boot();
  </script>
</body>
</html>`;
}
