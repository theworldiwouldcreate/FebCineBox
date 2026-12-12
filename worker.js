/**
 * FebCineBox — Standalone ShowBox/FebBox Host & Player Web App
 * Includes:
 * 1. Dual TMDB + IMDb resolution + FebBox share extraction + optional STREAM_ADDON_URL fallback
 * 2. Stremio/Nuvio compatible /manifest.json and /stream/:type/:id.json endpoints
 * 3. Top-left FebCineBox brand button that resets to the active vault's home view
 * 4. Horizontal season strip, episode thumbnails, OS v3 subtitles, and Shaka/HTML5 player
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

function resolveUiToken(rawInput = "") {
  const rawToken = String(rawInput || "").trim().replace(/^ui=/i, "");
  if (!rawToken) return "";
  if (rawToken.startsWith("eyJ")) {
    try {
      const parts = rawToken.split(".");
      if (parts.length >= 2) {
        const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        const parsed = JSON.parse(atob(padded));
        if (parsed?.uid) return String(parsed.uid);
        if (parsed?.data?.uid) return String(parsed.data.uid);
      }
    } catch {}
  }
  return rawToken;
}

function getQualityFromName(qualityStr) {
  if (!qualityStr) return "Unknown";
  const q = String(qualityStr).toUpperCase();
  if (q === "ORG" || q === "ORIGINAL") return "ORG";
  if (q === "4K" || q === "2160P") return "4K";
  if (q === "1440P" || q === "2K") return "1440p";
  if (q === "1080P" || q === "FHD") return "1080p";
  if (q === "720P" || q === "HD") return "720p";
  if (q === "480P" || q === "SD") return "480p";
  if (q === "360P") return "360p";
  if (q === "240P") return "240p";

  const m = String(qualityStr).match(/(\d{3,4})[pP]?/);
  if (m) {
    const res = parseInt(m[1], 10);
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
  if (typeof sizeStr === "string" && /(GB|MB|KB)/i.test(sizeStr)) return sizeStr;
  if (typeof sizeStr === "number") {
    const gb = sizeStr / (1024 * 1024 * 1024);
    if (gb >= 1) return `${gb.toFixed(2)} GB`;
    return `${(sizeStr / (1024 * 1024)).toFixed(2)} MB`;
  }
  return String(sizeStr);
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

async function fetchExternalIds(tmdbId, mediaType) {
  if (!tmdbId) return { imdbId: "" };
  try {
    const ep = mediaType === "tv" ? "tv" : "movie";
    const res = await fetch(`${TMDB_BASE_URL}/${ep}/${tmdbId}/external_ids?api_key=${TMDB_API_KEY}`);
    if (!res.ok) return { imdbId: "" };
    const d = await res.json();
    return { imdbId: d.imdb_id || "" };
  } catch {
    return { imdbId: "" };
  }
}

async function extractFebBoxShare(showboxId, mediaType, seasonNum, episodeNum, uiToken) {
  const streams = [];
  if (!showboxId) return streams;

  try {
    const boxType = mediaType === "tv" ? 2 : 1;
    const shareRes = await fetch(
      `https://www.febbox.com/mbp/to_share_page?box_type=${boxType}&mid=${showboxId}&json=1`,
      { headers: WORKING_HEADERS }
    ).then((r) => r.json()).catch(() => null);

    const shareLink = shareRes?.data?.share_link || shareRes?.data?.shareLink || "";
    const shareKey = shareLink ? shareLink.split("/").filter(Boolean).pop() : "";
    if (!shareKey) return [];

    const listRes = await fetch(
      `https://www.febbox.com/file/file_share_list?share_key=${encodeURIComponent(shareKey)}`,
      { headers: { ...WORKING_HEADERS, Cookie: `ui=${uiToken}`, "Accept-Language": "en" } }
    ).then((r) => r.json()).catch(() => null);

    const rootList = listRes?.data?.file_list;
    if (!Array.isArray(rootList) || rootList.length === 0) return [];

    let candidateFiles = [];

    if (mediaType === "movie") {
      candidateFiles = rootList.filter((f) => !f.is_dir && f.fid);
    } else {
      const sPad = String(seasonNum || 1).padStart(2, "0");
      const seasonFolder = rootList.find((f) => {
        const name = String(f.file_name || "").toLowerCase().trim();
        return (
          Boolean(f.is_dir) &&
          (name === `season ${seasonNum}` ||
            name === `season ${sPad}` ||
            name === `s${sPad}` ||
            name === `s${seasonNum}` ||
            name.includes(`season ${seasonNum}`) ||
            name.includes(`s${sPad}`))
        );
      });

      const pool = seasonFolder
        ? (
            await fetch(
              `https://www.febbox.com/file/file_share_list?share_key=${encodeURIComponent(shareKey)}&parent_id=${encodeURIComponent(seasonFolder.fid)}&page=1`,
              { headers: { ...WORKING_HEADERS, Cookie: `ui=${uiToken}`, "Accept-Language": "en" } }
            )
              .then((r) => r.json())
              .catch(() => null)
          )?.data?.file_list || []
        : rootList;

      const filesOnly = pool.filter((f) => !f.is_dir && f.fid);
      if (episodeNum) {
        const ePad = String(episodeNum).padStart(2, "0");
        const epRe = new RegExp(
          `(?:^|[^a-z0-9])s0?${seasonNum}e0?${episodeNum}(?:[^0-9]|$)|(?:^|[^0-9])0?${episodeNum}(?:[^0-9]|$)`,
          "i"
        );
        const exact = filesOnly.filter(
          (f) =>
            epRe.test(f.file_name || "") ||
            String(f.file_name || "").toLowerCase().includes(`s${sPad}e${ePad}`) ||
            String(f.file_name || "").toLowerCase().includes(`s${seasonNum}e${episodeNum}`)
        );
        candidateFiles = exact.length > 0 ? exact : filesOnly.slice(0, 5);
      } else {
        candidateFiles = filesOnly.slice(0, 5);
      }
    }

    const formattedCookie = uiToken.startsWith("ui=") ? uiToken : `ui=${uiToken}`;
    for (const file of candidateFiles.slice(0, 4)) {
      const qualityRes = await fetch(
        `https://www.febbox.com/console/video_quality_list?fid=${encodeURIComponent(file.fid)}&share_key=${encodeURIComponent(shareKey)}`,
        { headers: { ...WORKING_HEADERS, Cookie: formattedCookie } }
      )
        .then((r) => r.json())
        .catch(() => null);

      if (!qualityRes?.html) continue;
      for (const block of parseQualityBlocksFromHtml(qualityRes.html)) {
        const q = getQualityFromName(block.qualityLabel);
        streams.push({
          name: `FebBox [${q}]`,
          title: file.file_name || "FebBox Stream",
          url: block.streamUrl,
          quality: q,
          size: block.sizeText || formatFileSize(file.file_size) || "Unknown",
        });
      }
    }
  } catch {}

  return streams;
}

// Add-on stream fetcher fallback (queries an external Stremio/Nuvio-style /stream/:type/:id.json add-on if configured)
async function fetchFromAddonFallback(addonBaseUrl, tmdbId, imdbId, mediaType, seasonNum, episodeNum) {
  if (!addonBaseUrl) return [];
  const cleanBase = String(addonBaseUrl).replace(/\/+$/, "").replace(/\/manifest\.json$/i, "");
  const stremioType = mediaType === "tv" ? "series" : "movie";
  const ids = [imdbId, tmdbId ? `tmdb:${tmdbId}` : ""].filter(Boolean);
  const out = [];

  for (const baseId of ids) {
    const streamId =
      stremioType === "series" && seasonNum && episodeNum
        ? `${baseId}:${seasonNum}:${episodeNum}`
        : baseId;
    const endpoint = `${cleanBase}/stream/${stremioType}/${encodeURIComponent(streamId)}.json`;
    try {
      const res = await fetch(endpoint, { headers: WORKING_HEADERS });
      if (!res.ok) continue;
      const json = await res.json().catch(() => null);
      const list = Array.isArray(json?.streams) ? json.streams : [];
      for (const s of list) {
        if (!s?.url) continue;
        const combined = `${s.name || ""} ${s.title || ""}`;
        const q = getQualityFromName(combined);
        const szMatch = combined.match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i);
        out.push({
          name: s.name || `Add-on [${q}]`,
          title: s.title || "Add-on Stream",
          url: s.url,
          quality: q,
          size: szMatch ? szMatch[1] : "Unknown",
        });
      }
      if (out.length > 0) break;
    } catch {}
  }

  return out;
}

async function getShowboxStreams(tmdbId, mediaType, seasonNum, episodeNum, rawUiCookie, env) {
  const uiToken = resolveUiToken(rawUiCookie);
  if (!uiToken) {
    return { streams: [], imdbId: "", error: "No FebBox UI cookie saved in this Cookie World." };
  }

  let mediaInfo = { title: `TMDB ${tmdbId}`, year: null };
  let imdbId = "";
  try {
    const ep = mediaType === "tv" ? "tv" : "movie";
    const [dRes, ext] = await Promise.all([
      fetch(`${TMDB_BASE_URL}/${ep}/${tmdbId}?api_key=${TMDB_API_KEY}`),
      fetchExternalIds(tmdbId, mediaType),
    ]);
    imdbId = ext.imdbId || "";
    if (dRes.ok) {
      const d = await dRes.json();
      const rawTitle = mediaType === "tv" ? d.name : d.title;
      const rawDate = mediaType === "tv" ? d.first_air_date : d.release_date;
      mediaInfo = {
        title: rawTitle || `TMDB ${tmdbId}`,
        year: rawDate ? String(rawDate).slice(0, 4) : null,
      };
    }
  } catch {}

  const apiBase = (env && env.SHOWBOX_API_BASE) || DEFAULT_API_BASE;
  const idsToTry = [...new Set([String(tmdbId), imdbId].filter(Boolean))];

  let streams = [];
  const showboxIds = new Set();
  const diagnostics = [];

  for (const lookupId of idsToTry) {
    const proxyUrl =
      mediaType === "tv" && seasonNum && episodeNum
        ? `${apiBase}/tv/${encodeURIComponent(lookupId)}/${seasonNum}/${episodeNum}?cookie=${encodeURIComponent(uiToken)}`
        : `${apiBase}/movie/${encodeURIComponent(lookupId)}?cookie=${encodeURIComponent(uiToken)}`;

    try {
      const res = await fetch(proxyUrl, { headers: WORKING_HEADERS });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        const foundMid = data?.id || data?.mid || data?.data?.id || data?.data?.mid || null;
        if (foundMid) showboxIds.add(String(foundMid));

        if (data?.success && Array.isArray(data.versions)) {
          data.versions.forEach((ver, idx) => {
            (ver.links || []).forEach((lnk) => {
              if (!lnk.url) return;
              const q = getQualityFromName(lnk.quality || "Unknown");
              streams.push({
                name: data.versions.length > 1 ? `ShowBox V${idx + 1} ${q}` : `ShowBox ${q}`,
                title: mediaInfo.title,
                url: lnk.url,
                quality: q,
                size: formatFileSize(lnk.size || ver.size || "Unknown"),
              });
            });
          });
        } else if (data?.message || data?.error) {
          diagnostics.push(`${lookupId}: ${data.message || data.error}`);
        }
      } else {
        diagnostics.push(`${lookupId} HTTP ${res.status}`);
      }
    } catch (e) {
      diagnostics.push(`${lookupId}: ${e.message}`);
    }
  }

  for (const mid of showboxIds) {
    const direct = await extractFebBoxShare(mid, mediaType, seasonNum, episodeNum, uiToken);
    if (direct.length) streams = streams.concat(direct);
    else diagnostics.push(`mid=${mid} share empty`);
  }

  // Fallback to add-on stream resolver if direct/proxy returned nothing
  if (streams.length === 0 && env?.STREAM_ADDON_URL) {
    const addonStreams = await fetchFromAddonFallback(
      env.STREAM_ADDON_URL,
      tmdbId,
      imdbId,
      mediaType,
      seasonNum,
      episodeNum
    );
    if (addonStreams.length > 0) streams = streams.concat(addonStreams);
  }

  const seenUrls = new Set();
  streams = streams.filter((s) => {
    if (!s.url || seenUrls.has(s.url)) return false;
    seenUrls.add(s.url);
    return true;
  });

  const order = {
    ORG: 7,
    "4K": 6,
    "1440p": 5,
    "1080p": 4,
    "720p": 3,
    "480p": 2,
    "360p": 1,
    "240p": 0,
    Unknown: -1,
  };
  streams.sort((a, b) => (order[b.quality] ?? -1) - (order[a.quality] ?? -1));

  return {
    streams,
    mediaInfo,
    imdbId,
    error:
      streams.length === 0
        ? `No links for "${mediaInfo.title}" (${diagnostics.join(" · ") || "no match"})`
        : "",
  };
}

// ============================================================================
// KV STATE & QUOTA
// ============================================================================
async function getAppState(kv) {
  const saved = kv ? await kv.get("app:state", { type: "json" }) : null;
  const cookies =
    Array.isArray(saved?.cookies) && saved.cookies.length > 0 ? saved.cookies : DEFAULT_COOKIES;
  const activeCookieId =
    cookies.find((c) => c.id === saved?.activeCookieId)?.id || cookies[0].id;
  const vaultFavorites =
    saved?.vaultFavorites && typeof saved.vaultFavorites === "object" ? { ...saved.vaultFavorites } : {};
  return { cookies, activeCookieId, vaultFavorites };
}

async function saveAppState(kv, state) {
  if (kv) await kv.put("app:state", JSON.stringify(state));
}

function cacheKeyFor(cookieId, mediaType, id) {
  return `cache:${encodeURIComponent(cookieId)}:${mediaType}:${encodeURIComponent(id)}`;
}

async function listCachedForCookie(kv, cookieId) {
  if (!kv) return [];
  const prefix = `cache:${encodeURIComponent(cookieId)}:`;
  const listed = await kv.list({ prefix });
  const now = Date.now();
  const items = [];
  for (const k of listed.keys) {
    const entry = await kv.get(k.name, { type: "json" });
    if (!entry) continue;
    if (entry.expiresAt <= now) {
      await kv.delete(k.name);
      continue;
    }
    items.push(entry);
  }
  items.sort((a, b) => b.updatedAt - a.updatedAt);
  return items;
}

async function inspectCookieQuota(rawCookie) {
  const rawClean = String(rawCookie || "").trim().replace(/^ui=/i, "");
  const decrypted = resolveUiToken(rawClean);
  const candidates = [...new Set([rawClean, decrypted].filter(Boolean))];
  if (!candidates.length) return { configured: false, healthy: false, status: "EMPTY" };

  const started = Date.now();
  for (const token of candidates) {
    try {
      const resp = await fetch("https://www.febbox.com/console/user_cards", {
        headers: {
          ...WORKING_HEADERS,
          "X-Requested-With": "XMLHttpRequest",
          Referer: "https://www.febbox.com/",
          Origin: "https://www.febbox.com",
          Cookie: `ui=${token}`,
        },
      });
      if (!resp.ok) continue;
      const payload = await resp.json().catch(() => null);
      const flow = payload?.data?.flow;
      if (flow && typeof flow === "object") {
        const limitMB = Number(flow.traffic_limit_mb) || 0;
        const usageMB = Number(flow.traffic_usage_mb) || 0;
        const remainingMB = Math.max(0, limitMB - usageMB);
        return {
          configured: true,
          healthy: true,
          status: "ACTIVE",
          isVip: Boolean(flow.is_vip),
          limitGB: Number((limitMB / 1024).toFixed(2)),
          remainingGB: Number((remainingMB / 1024).toFixed(2)),
          latencyMs: Date.now() - started,
        };
      }
    } catch {}
  }
  return { configured: true, healthy: false, status: "CHECK FAILED", latencyMs: Date.now() - started };
}

// ============================================================================
// TMDB & OPENSUBTITLES V3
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
    overview: item.overview || "",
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
// WORKER ROUTER (INCLUDING ADD-ON MANIFEST & STREAM ENDPOINTS)
// ============================================================================
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const kv = getKv(env);

    // Optional Stremio/Nuvio Add-on Endpoints backed by active Cookie World
    if (path === "/manifest.json") {
      const state = await getAppState(kv);
      const world = state.cookies.find((c) => c.id === state.activeCookieId) || state.cookies[0];
      return jsonResponse({
        id: "org.febcinebox.addon",
        version: "1.0.0",
        name: `FebCineBox (${world?.name || "Main World"})`,
        description: "ShowBox / FebBox stream endpoint for FebCineBox",
        resources: ["stream"],
        types: ["movie", "series"],
        idPrefixes: ["tt", "tmdb"],
        catalogs: [],
      });
    }

    const addonStreamMatch = path.match(/^\/stream\/(movie|series)\/(.+)\.json$/);
    if (addonStreamMatch) {
      const stremioType = addonStreamMatch[1];
      const rawId = decodeURIComponent(addonStreamMatch[2]);
      const parts = rawId.split(":");
      const baseId = parts[0];
      const seasonNum = stremioType === "series" ? Number(parts[1]) || 1 : null;
      const episodeNum = stremioType === "series" ? Number(parts[2]) || 1 : null;

      let tmdbId = baseId.startsWith("tmdb:") ? baseId.replace("tmdb:", "") : "";
      if (!tmdbId && baseId.startsWith("tt")) {
        const findRes = await fetch(
          `${TMDB_BASE_URL}/find/${encodeURIComponent(baseId)}?api_key=${TMDB_API_KEY}&external_source=imdb_id`
        ).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        const hit = stremioType === "series" ? findRes?.tv_results?.[0] : findRes?.movie_results?.[0];
        if (hit?.id) tmdbId = String(hit.id);
      }

      const state = await getAppState(kv);
      const world = state.cookies.find((c) => c.id === state.activeCookieId) || state.cookies[0];
      const { streams } = await getShowboxStreams(
        tmdbId,
        stremioType === "series" ? "tv" : "movie",
        seasonNum,
        episodeNum,
        world?.uiCookie || "",
        env
      );

      return jsonResponse({
        streams: streams.map((s) => ({
          name: s.name,
          title: `${s.title} · ${s.size}`,
          url: s.url,
        })),
      });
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
        for (const k of Object.keys(state.vaultFavorites)) {
          if (!validIds.has(k)) delete state.vaultFavorites[k];
        }
        if (!validIds.has(state.activeCookieId)) state.activeCookieId = state.cookies[0].id;
        await saveAppState(kv, state);
      }
      const cached = await listCachedForCookie(kv, state.activeCookieId);
      return jsonResponse({ ok: true, ...state, cached, kvConnected: Boolean(kv) });
    }

    if (path === "/api/cookies/meta" && request.method === "PATCH") {
      const { cookieId, name, color } = await request.json();
      const state = await getAppState(kv);
      const target = state.cookies.find((c) => c.id === cookieId);
      if (!target) return jsonResponse({ error: "World not found" }, 404);
      if (String(name || "").trim()) target.name = String(name).trim();
      if (color && /^#[0-9a-fA-F]{6}$/.test(String(color).trim())) {
        target.color = String(color).trim();
      }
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
      const target = state.cookies.find((c) => c.id === body.cookieId) || state.cookies[0];
      const q = await inspectCookieQuota(target?.uiCookie);
      return jsonResponse({ ok: true, quota: q });
    }

    if (path === "/api/favorites/toggle" && request.method === "POST") {
      const body = await request.json();
      const item = body?.item;
      const state = await getAppState(kv);
      const cookieId = body?.cookieId || state.activeCookieId;
      if (!item?.tmdbId) return jsonResponse({ error: "Invalid item" }, 400);

      if (!Array.isArray(state.vaultFavorites[cookieId])) state.vaultFavorites[cookieId] = [];
      const list = state.vaultFavorites[cookieId];
      const idx = list.findIndex(
        (f) => String(f.tmdbId) === String(item.tmdbId) && f.mediaType === item.mediaType
      );
      if (idx >= 0) list.splice(idx, 1);
      else list.unshift(item);

      await saveAppState(kv, state);
      return jsonResponse({ ok: true, vaultFavorites: state.vaultFavorites });
    }

    if (path === "/api/tmdb/catalog" && request.method === "GET") {
      const endpoint = url.searchParams.get("endpoint") || "/trending/all/day";
      const q = (url.searchParams.get("q") || "").trim();
      const page = url.searchParams.get("page") || "1";
      const results = await fetchTmdbCatalog(endpoint, q, page);
      return jsonResponse({ results });
    }

    const tvMatch = path.match(/^\/api\/tmdb\/tv\/(\d+)$/);
    if (tvMatch && request.method === "GET") {
      const res = await fetch(`${TMDB_BASE_URL}/tv/${tvMatch[1]}?api_key=${TMDB_API_KEY}`);
      const d = res.ok ? await res.json() : {};
      const seasons = (Array.isArray(d?.seasons) ? d.seasons : [])
        .filter((s) => Number(s.season_number) > 0)
        .map((s) => ({
          seasonNumber: Number(s.season_number),
          name: s.name || `Season ${s.season_number}`,
          poster: s.poster_path ? `https://image.tmdb.org/t/p/w185${s.poster_path}` : "",
          episodeCount: Number(s.episode_count) || 0,
        }));
      return jsonResponse({
        tmdbId: tvMatch[1],
        title: d.name || "Series",
        overview: d.overview || "",
        seasons,
      });
    }

    const epMatch = path.match(/^\/api\/tmdb\/tv\/(\d+)\/season\/(\d+)$/);
    if (epMatch && request.method === "GET") {
      const res = await fetch(
        `${TMDB_BASE_URL}/tv/${epMatch[1]}/season/${epMatch[2]}?api_key=${TMDB_API_KEY}`
      );
      const d = res.ok ? await res.json() : {};
      const episodes = (Array.isArray(d?.episodes) ? d.episodes : []).map((ep) => ({
        seasonNumber: Number(ep.season_number ?? epMatch[2]),
        episodeNumber: Number(ep.episode_number),
        name: ep.name || `Episode ${ep.episode_number}`,
        still: ep.still_path ? `https://image.tmdb.org/t/p/w300${ep.still_path}` : "",
        overview: ep.overview || "",
      }));
      return jsonResponse({ episodes });
    }

    if (path === "/api/tmdb/external" && request.method === "GET") {
      const type = url.searchParams.get("type");
      const tmdbId = url.searchParams.get("tmdbId");
      if (!tmdbId) return jsonResponse({ imdbId: "" });
      const ext = await fetchExternalIds(tmdbId, type === "series" ? "tv" : "movie");
      return jsonResponse({ imdbId: ext.imdbId || "" });
    }

    if (path === "/api/engine/resolve" && request.method === "POST") {
      const body = await request.json();
      const { tmdbId, mediaType, season, episode, cookieId, poster = "", ttlMinutes = 120 } = body;
      const state = await getAppState(kv);
      const world =
        state.cookies.find((c) => c.id === cookieId) ||
        state.cookies.find((c) => c.id === state.activeCookieId) ||
        state.cookies[0];

      const { streams, mediaInfo, imdbId, error } = await getShowboxStreams(
        tmdbId,
        mediaType === "series" ? "tv" : "movie",
        season ? Number(season) : null,
        episode ? Number(episode) : null,
        world?.uiCookie || "",
        env
      );

      if (!streams.length) {
        return jsonResponse({ ok: false, imdbId, error: error || "No stream links found." }, 200);
      }

      const now = Date.now();
      const label =
        mediaType === "series" && season && episode
          ? `${mediaInfo.title} S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`
          : mediaInfo.title;

      const record = {
        key: cacheKeyFor(world.id, mediaType, `${tmdbId}:${season || 0}:${episode || 0}`),
        cookieId: world.id,
        cookieName: world.name,
        type: mediaType,
        tmdbId: String(tmdbId),
        imdbId,
        season: season ? Number(season) : null,
        episode: episode ? Number(episode) : null,
        label,
        poster,
        cachedAt: now,
        updatedAt: now,
        expiresAt: now + (Number(ttlMinutes) || 120) * 60000,
        links: streams.map((s) => ({
          quality: s.quality || "Unknown",
          size: s.size || "Unknown",
          url: s.url,
          title: s.title || label,
        })),
      };

      if (kv) await kv.put(record.key, JSON.stringify(record));
      return jsonResponse({ ok: true, record, imdbId });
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

    return new Response(renderFebCineBoxHtml(), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  },
};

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
      --world-ink: #121215;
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
    body { font-family: 'Plus Jakarta Sans', sans-serif; background: var(--bg); color: var(--text); padding-bottom: 78px; }

    .topbar {
      position: sticky; top: 0; z-index: 40;
      background: var(--surface); border-bottom: 1.5px solid var(--border); padding: 10px 14px;
    }
    .row-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
    .brand-home-btn {
      display: inline-flex; align-items: center; gap: 8px; font-weight: 800; font-size: 1.02rem;
      background: transparent; border: none; color: var(--text); cursor: pointer; padding: 2px 4px;
      border-radius: 6px;
    }
    .brand-home-btn:hover { background: var(--surface-alt); }
    .brand-sq { width: 14px; height: 14px; border-radius: 4px; background: var(--world-color); border: 1.5px solid var(--border); }

    .btn {
      font-family: inherit; font-weight: 700; font-size: 0.75rem; padding: 6px 10px;
      border-radius: var(--radius-sm); border: 1.5px solid var(--border);
      background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm); cursor: pointer;
    }
    .btn-accent { background: var(--world-color); color: var(--world-ink); }
    .btn-sm { padding: 4px 8px; font-size: 0.72rem; }

    .strip { display: flex; gap: 7px; overflow-x: auto; padding-bottom: 4px; scrollbar-width: none; }
    .strip::-webkit-scrollbar { display: none; }
    .pill {
      flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 11px; border-radius: 999px; border: 1.5px solid var(--border);
      background: var(--surface-alt); color: var(--text); font-weight: 700; font-size: 0.75rem; cursor: pointer;
    }
    .pill.active { background: var(--world-color); color: var(--world-ink); box-shadow: var(--shadow-sm); }
    .dot { width: 9px; height: 9px; border-radius: 50%; border: 1px solid #18181B; }

    .quota-strip {
      margin-top: 8px; padding: 6px 10px; border-radius: var(--radius-sm);
      border: 1.5px solid var(--border); background: var(--world-soft);
      display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.74rem;
    }
    .q-track { flex: 1; max-width: 140px; height: 8px; border-radius: 999px; border: 1.5px solid var(--border); background: var(--surface); overflow: hidden; }
    .q-fill { height: 100%; background: var(--world-color); width: 0%; }

    .status-banner {
      margin-bottom: 12px; padding: 9px 12px; border-radius: var(--radius-sm);
      border: 1.5px solid var(--border); background: var(--surface); box-shadow: var(--shadow-sm);
      font-size: 0.78rem; font-weight: 700; display: none; word-break: break-word;
    }
    .status-banner.show { display: block; }
    .status-banner.loading { background: var(--world-soft); }
    .status-banner.error { background: #FDE2E2; color: #7F1D1D; }
    .status-banner.ok { background: #DCFCE7; color: #14532D; }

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
    .star-btn.on { background: var(--world-color); color: var(--world-ink); }
    .card-b { padding: 8px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
    .title { font-weight: 800; font-size: 0.82rem; line-height: 1.25; }
    .meta { font-family: 'JetBrains Mono', monospace; font-size: 0.68rem; color: var(--muted); }

    .detail-page {
      background: var(--surface); border: 1.5px solid var(--border); border-radius: var(--radius);
      box-shadow: var(--shadow); padding: 14px; margin-bottom: 16px;
    }
    .season-cards {
      display: flex; flex-direction: row; gap: 8px; overflow-x: auto;
      padding: 8px 2px 12px; scrollbar-width: thin;
    }
    .season-card {
      flex: 0 0 92px; width: 92px;
      border: 1.5px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-alt);
      overflow: hidden; cursor: pointer; text-align: left; color: var(--text);
    }
    .season-card.active { outline: 2.5px solid var(--world-color); background: var(--world-soft); }
    .season-card img { width: 100%; height: 118px; object-fit: cover; display: block; }

    .ep-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
    .ep-card {
      border: 1.5px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-alt);
      overflow: hidden; display: flex; flex-direction: column;
    }
    .ep-still { width: 100%; aspect-ratio: 16/9; object-fit: cover; background: var(--surface); display: block; border-bottom: 1.5px solid var(--border); }

    .player-box {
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
    .q-btn.active { background: var(--world-color); color: var(--world-ink); }

    .bottom-nav {
      position: fixed; bottom: 0; left: 0; right: 0; z-index: 40; height: 56px;
      display: grid; grid-template-columns: repeat(3, 1fr);
      background: var(--surface); border-top: 1.5px solid var(--border);
    }
    .nav-b { border: none; border-right: 1.5px solid var(--border); background: var(--surface); color: var(--text); font-weight: 800; cursor: pointer; }
    .nav-b:last-child { border-right: none; }
    .nav-b.active { background: var(--world-color); color: var(--world-ink); }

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
      <div style="display:flex; align-items:center; gap:6px;">
        <button class="brand-home-btn" id="brandHomeBtn" title="Return to active vault home">
          <span class="brand-sq"></span>
          <span>FebCineBox</span>
        </button>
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
    <div id="statusBanner" class="status-banner"></div>

    <section id="tabDiscover">
      <div id="catalogView">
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
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <h2 id="catHeading" style="font-size:1rem; font-weight:800;">Trending</h2>
          <span class="meta" id="storageBadge"></span>
        </div>
        <div class="grid" id="catalogGrid"></div>
      </div>

      <div id="seriesDetailView" class="detail-page" style="display:none;"></div>
    </section>

    <section id="tabPlayer" style="display:none;">
      <div class="player-box">
        <video id="video" controls playsinline crossorigin="anonymous"></video>
        <div style="margin-top:8px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <div>
            <div id="playerTitle" style="font-weight:800;">No stream loaded</div>
            <div id="playerMeta" class="meta">Select a title or play from Cached</div>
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

  <div class="modal-bg" id="worldsModal">
    <div class="modal">
      <div class="row-top">
        <strong>Cookie Worlds</strong>
        <button class="btn btn-sm" onclick="closeModal('worldsModal')">Close</button>
      </div>
      <div style="display:grid; gap:8px; margin-bottom:14px; padding:10px; border:1.5px solid var(--border); border-radius:var(--radius-sm); background:var(--surface-alt);">
        <strong style="font-size:0.78rem;">Add Cookie World</strong>
        <input class="input" id="wName" placeholder="World Name (e.g. Pod, Tyler, MATT)" />
        <div style="display:flex; gap:8px; align-items:center;">
          <span style="font-size:0.76rem; font-weight:700;">World Color:</span>
          <input type="color" id="wColor" value="#86EFAC" />
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <input class="input" type="password" id="wCookie" placeholder="FebBox UI cookie (ui=...)" autocomplete="off" />
          <button class="btn btn-sm" type="button" id="toggleCookieVisBtn">Show</button>
        </div>
        <button class="btn btn-accent" id="saveWorldBtn">Save Cookie World</button>
      </div>

      <div id="editWorldBox" style="display:none; margin-bottom:14px; padding:10px; border:1.5px solid var(--border); border-radius:var(--radius-sm); background:var(--world-soft);">
        <strong style="font-size:0.78rem;">Edit World Name & Color (Cookie Hidden)</strong>
        <input class="input" id="editWName" style="margin-top:6px;" placeholder="World Name" />
        <div style="display:flex; gap:8px; align-items:center; margin-top:6px;">
          <span style="font-size:0.76rem; font-weight:700;">Color:</span>
          <input type="color" id="editWColor" value="#9B8AFB" />
          <button class="btn btn-sm btn-accent" id="applyEditWorldBtn">Save Changes</button>
          <button class="btn btn-sm" onclick="document.getElementById('editWorldBox').style.display='none'">Cancel</button>
        </div>
      </div>

      <div id="worldsList"></div>
    </div>
  </div>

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
    let state = { cookies: [], activeCookieId: "world", vaultFavorites: {}, cached: [], kvConnected: false };
    let catalog = [];
    let activeSeriesDetail = null;
    let shakaPlayer = null;
    let inspectedFavWorld = null;
    let editingWorldId = null;

    const getWorld = () => state.cookies.find(c => c.id === state.activeCookieId) || state.cookies[0];
    const closeModal = (id) => document.getElementById(id).classList.remove("open");

    function setBanner(msg, mode = "loading") {
      const el = document.getElementById("statusBanner");
      if (!msg) { el.className = "status-banner"; el.textContent = ""; return; }
      el.className = \`status-banner show \${mode}\`;
      el.textContent = msg;
    }

    function getContrastInk(hex) {
      const clean = String(hex || "#9B8AFB").replace("#", "");
      if (clean.length !== 6) return "#121215";
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return lum < 0.42 ? "#F4F4F6" : "#121215";
    }

    function applyTheme() {
      const w = getWorld();
      if (!w) return;
      const color = w.color || "#9B8AFB";
      document.documentElement.style.setProperty("--world-color", color);
      document.documentElement.style.setProperty("--world-ink", getContrastInk(color));
      document.getElementById("activeWorldTag").textContent = w.name;
      document.getElementById("qWorldName").textContent = w.name;
      document.getElementById("cachedWorldLabel").textContent = w.name;
      const favs = state.vaultFavorites?.[w.id] || [];
      document.getElementById("favCount").textContent = favs.length;
      document.getElementById("cachedCount").textContent = (state.cached || []).length;
      document.getElementById("storageBadge").textContent = state.kvConnected ? "Server KV Synced" : "Browser LocalStorage";
    }

    // Top-left FebCineBox button acts as a home & refresh button for the active vault
    document.getElementById("brandHomeBtn").onclick = () => {
      switchTab("discover");
      backToCatalog();
      document.getElementById("searchInput").value = "";
      document.querySelectorAll("#catStrip .pill").forEach((p, idx) => p.classList.toggle("active", idx === 0));
      setBanner(\`Refreshed \${getWorld()?.name || "Main World"} home\`, "loading");
      loadCatalog("/trending/all/day", "Trending").then(() => setTimeout(() => setBanner(""), 1400));
    };

    async function boot() {
      const savedTheme = localStorage.getItem("fcb_theme") || "light";
      document.documentElement.setAttribute("data-theme", savedTheme);
      document.getElementById("themeBtn").textContent = savedTheme === "dark" ? "Light" : "Dark";

      const localBackup = localStorage.getItem("fcb_local_state");
      if (localBackup) {
        try { state = { ...state, ...JSON.parse(localBackup) }; } catch {}
      }

      try {
        const res = await fetch("/api/state");
        const remote = await res.json();
        if (remote?.cookies?.length) state = remote;
      } catch {}

      localStorage.setItem("fcb_local_state", JSON.stringify(state));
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
      localStorage.setItem("fcb_local_state", JSON.stringify(state));
      await fetch("/api/cookies/active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activeCookieId: id })
      }).catch(() => {});
      const res = await fetch("/api/state").catch(() => null);
      if (res?.ok) state = await res.json();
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
      const q = data.quota;
      if (!q?.configured) {
        document.getElementById("qStatusText").textContent = "No cookie set";
        return;
      }
      if (!q.healthy) {
        document.getElementById("qStatusText").textContent = q.status || "Check failed";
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
            <button class="btn btn-sm btn-accent" style="margin-top:auto;">\${item.mediaType === "series" ? "Open Series" : "Host & Play"}</button>
          </div>
        \`;
        card.querySelector(".star-btn").onclick = () => toggleFav(item);
        card.querySelector(".btn-accent").onclick = () => {
          if (item.mediaType === "series") openSeriesDetailPage(item);
          else resolveAndPlay({ tmdbId: item.tmdbId, mediaType: "movie", title: item.title, poster: item.poster });
        };
        grid.appendChild(card);
      });
    }

    async function openSeriesDetailPage(item) {
      document.getElementById("catalogView").style.display = "none";
      const detail = document.getElementById("seriesDetailView");
      detail.style.display = "block";
      detail.innerHTML = \`<strong>Loading \${item.title} details...</strong>\`;

      const data = await (await fetch(\`/api/tmdb/tv/\${item.tmdbId}\`)).json();
      activeSeriesDetail = {
        ...item,
        overview: data.overview || item.overview || "",
        seasons: data.seasons || []
      };

      const firstSeason = activeSeriesDetail.seasons[0]?.seasonNumber || 1;
      await renderSeriesDetail(firstSeason);
    }

    async function renderSeriesDetail(seasonNumber) {
      const detail = document.getElementById("seriesDetailView");
      const epRes = await (await fetch(\`/api/tmdb/tv/\${activeSeriesDetail.tmdbId}/season/\${seasonNumber}\`)).json();
      const episodes = epRes.episodes || [];

      const seasonCardsHtml = activeSeriesDetail.seasons.map(s => \`
        <button class="season-card \${s.seasonNumber === seasonNumber ? "active" : ""}" onclick="renderSeriesDetail(\${s.seasonNumber})">
          \${s.poster ? \`<img src="\${s.poster}" loading="lazy">\` : ""}
          <div style="padding:5px; font-weight:800; font-size:0.72rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">\${s.name}</div>
          <div class="meta" style="padding:0 5px 5px;">\${s.episodeCount} eps</div>
        </button>
      \`).join("");

      const epCardsHtml = episodes.map(ep => \`
        <div class="ep-card">
          \${ep.still ? \`<img class="ep-still" src="\${ep.still}" loading="lazy">\` : ""}
          <div style="padding:8px; display:flex; flex-direction:column; gap:6px; flex:1;">
            <div style="font-weight:800; font-size:0.8rem;">E\${String(ep.episodeNumber).padStart(2, "0")} · \${ep.name}</div>
            <button class="btn btn-sm btn-accent" style="margin-top:auto;" onclick="resolveAndPlay({ tmdbId: '\${activeSeriesDetail.tmdbId}', mediaType: 'series', season: \${seasonNumber}, episode: \${ep.episodeNumber}, title: '\${activeSeriesDetail.title.replace(/'/g, "")}', poster: '\${activeSeriesDetail.poster || ""}' })">Host & Play</button>
          </div>
        </div>
      \`).join("");

      detail.innerHTML = \`
        <div class="row-top">
          <button class="btn btn-sm" onclick="backToCatalog()">← Back to Catalog</button>
          <span class="meta">Series Detail</span>
        </div>
        <h2 style="font-size:1.12rem; font-weight:800; margin-bottom:4px;">\${activeSeriesDetail.title}</h2>
        <p style="font-size:0.78rem; color:var(--muted); margin-bottom:10px;">\${activeSeriesDetail.overview}</p>
        <strong style="font-size:0.82rem;">Seasons (Scroll horizontally)</strong>
        <div class="season-cards">\${seasonCardsHtml}</div>
        <strong style="font-size:0.82rem;">Episodes (Season \${seasonNumber})</strong>
        <div class="ep-grid" style="margin-top:8px;">\${epCardsHtml}</div>
      \`;
    }
    window.renderSeriesDetail = renderSeriesDetail;

    window.backToCatalog = () => {
      document.getElementById("seriesDetailView").style.display = "none";
      document.getElementById("catalogView").style.display = "block";
    };

    async function resolveAndPlay(payload) {
      const w = getWorld();
      const targetLabel = payload.season && payload.episode
        ? \`\${payload.title} S\${payload.season}E\${payload.episode}\`
        : payload.title;

      setBanner(\`Searching TMDB, IMDb & add-on stream engine for "\${targetLabel}" in \${w.name}...\`, "loading");

      try {
        const res = await fetch("/api/engine/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, cookieId: w.id })
        });
        const data = await res.json();

        if (!data.ok || !data.record?.links?.length) {
          setBanner(data.error || \`No links returned for \${targetLabel}\`, "error");
          return;
        }

        setBanner(\`Resolved \${data.record.links.length} quality link(s) for "\${targetLabel}". Opening player...\`, "ok");

        const imdbId = data.imdbId || "";
        const subRes = await fetch(\`/api/subtitles?imdbId=\${encodeURIComponent(imdbId)}&season=\${payload.season || ""}&episode=\${payload.episode || ""}\`)
          .then(r => r.json()).catch(() => ({ subtitles: [] }));

        const st = await fetch("/api/state").then(r => r.json()).catch(() => null);
        if (st?.cookies?.length) {
          state = st;
          localStorage.setItem("fcb_local_state", JSON.stringify(state));
        }
        applyTheme();
        renderCached();
        playRecord({ ...data.record, subtitles: subRes.subtitles || [] }, 0);
      } catch (err) {
        setBanner(\`Request error: \${err.message}\`, "error");
      }
    }
    window.resolveAndPlay = resolveAndPlay;

    async function playRecord(rec, idx = 0) {
      switchTab("player");
      document.getElementById("playerTitle").textContent = rec.label;
      document.getElementById("playerMeta").textContent = \`Cookie World: \${rec.cookieName}\`;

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
        body: JSON.stringify({ item, cookieId: w.id })
      });
      const data = await res.json();
      if (data.vaultFavorites) state.vaultFavorites = data.vaultFavorites;
      localStorage.setItem("fcb_local_state", JSON.stringify(state));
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
            if (item.mediaType === "series") openSeriesDetailPage(item);
            else resolveAndPlay({ tmdbId: item.tmdbId, mediaType: "movie", title: item.title, poster: item.poster });
          }
        };
        grid.appendChild(card);
      });
    }

    document.getElementById("toggleCookieVisBtn").onclick = () => {
      const inp = document.getElementById("wCookie");
      const isPwd = inp.type === "password";
      inp.type = isPwd ? "text" : "password";
      document.getElementById("toggleCookieVisBtn").textContent = isPwd ? "Hide" : "Show";
    };

    document.getElementById("openWorldsBtn").onclick = () => {
      document.getElementById("editWorldBox").style.display = "none";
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
      }).catch(() => {});
      state.cookies = next;
      state.activeCookieId = next[next.length - 1].id;
      document.getElementById("wName").value = "";
      document.getElementById("wCookie").value = "";
      localStorage.setItem("fcb_local_state", JSON.stringify(state));
      await switchWorld(state.activeCookieId);
      closeModal("worldsModal");
    };

    window.startEditWorld = (id) => {
      const w = state.cookies.find(c => c.id === id);
      if (!w) return;
      editingWorldId = id;
      document.getElementById("editWName").value = w.name;
      document.getElementById("editWColor").value = w.color || "#9B8AFB";
      document.getElementById("editWorldBox").style.display = "block";
    };

    document.getElementById("applyEditWorldBtn").onclick = async () => {
      if (!editingWorldId) return;
      const name = document.getElementById("editWName").value.trim();
      const color = document.getElementById("editWColor").value;
      const target = state.cookies.find(c => c.id === editingWorldId);
      if (!target) return;
      if (name) target.name = name;
      target.color = color;

      await fetch("/api/cookies/meta", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookieId: editingWorldId, name: target.name, color: target.color })
      }).catch(() => {});

      localStorage.setItem("fcb_local_state", JSON.stringify(state));
      document.getElementById("editWorldBox").style.display = "none";
      renderWorldStrip();
      renderWorldsList();
      applyTheme();
    };

    function renderWorldsList() {
      const box = document.getElementById("worldsList");
      box.innerHTML = state.cookies.map(w => \`
        <div class="drawer" style="margin-bottom:8px; padding:8px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <div style="display:flex; align-items:center; gap:7px;">
            <span class="dot" style="background:\${w.color}; width:12px; height:12px;"></span>
            <strong>\${w.name}</strong>
            <span class="meta">(\${w.uiCookie ? "••••••••" : "Empty"})</span>
          </div>
          <div style="display:flex; gap:5px;">
            <button class="btn btn-sm" onclick="startEditWorld('\${w.id}')">Edit</button>
            <button class="btn btn-sm btn-accent" onclick="switchWorld('\${w.id}'); closeModal('worldsModal');">Use</button>
          </div>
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
        backToCatalog();
        document.querySelectorAll("#catStrip .pill").forEach(x => x.classList.remove("active"));
        p.classList.add("active");
        loadCatalog(p.dataset.ep, p.textContent);
      };
    });
    document.getElementById("searchBtn").onclick = () => {
      backToCatalog();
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
