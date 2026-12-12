/**
 * FebCineBox — Full Single-File Cloudflare Worker
 * Includes:
 * - Exact showbox.js engine + compact ORG < (720p & 1080p) rule
 * - Manual "Lock" button (locks immediately) + "+" button (Create / Change / No Lock)
 * - Remove button inside World Favorites modal cards
 * - Balanced top-right header layout (world pills moved to top-right on wide screens)
 * - Fixed add-on URL text wrapping inside the Catch setup box
 * - Google Cast Web Sender integration in the Player tab
 */

const TMDB_API_KEY = "439c478a771f35c05022f9feabcca01c";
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
  "Access-Control-Allow-Headers": "Content-Type, X-Vault-Password, X-Web-Lock",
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

const DEFAULT_XTREAM = {
  username: "febcinebox",
  password: "123456",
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

// ============================================================================
// PURE-JS TRIPLE-DES CBC / PKCS7 FOR eyJ... UI COOKIE TOKENS
// ============================================================================
const TDES_SBOX = [
  [
    [14,4,13,1,2,15,11,8,3,10,6,12,5,9,0,7],[0,15,7,4,14,2,13,1,10,6,12,11,9,5,3,8],
    [4,1,14,8,13,6,2,11,15,12,9,7,3,10,5,0],[15,12,8,2,4,9,1,7,5,11,3,14,10,0,6,13]
  ],
  [
    [15,1,8,14,6,11,3,4,9,7,2,13,12,0,5,10],[3,13,4,7,15,2,8,14,12,0,1,10,6,9,11,5],
    [0,14,7,11,10,4,13,1,5,8,12,6,9,3,2,15],[13,8,10,1,3,15,4,2,11,6,7,12,0,5,14,9]
  ],
  [
    [10,0,9,14,6,3,15,5,1,13,12,7,11,4,2,8],[13,7,0,9,3,4,6,10,2,8,5,14,12,11,15,1],
    [13,6,4,9,8,15,3,0,11,1,2,12,5,10,14,7],[1,10,13,0,6,9,8,7,4,15,14,3,11,5,2,12]
  ],
  [
    [7,13,14,3,0,6,9,10,1,2,8,5,11,12,4,15],[13,8,11,5,6,15,0,3,4,7,2,12,1,10,14,9],
    [10,6,9,0,12,11,7,13,15,1,3,14,5,2,8,4],[3,15,0,6,10,1,13,8,9,4,5,11,12,7,2,14]
  ],
  [
    [2,12,4,1,7,10,11,6,8,5,3,15,13,0,14,9],[14,11,2,12,4,7,13,1,5,0,15,10,3,9,8,6],
    [4,2,1,11,10,13,7,8,15,9,12,5,6,3,0,14],[11,8,12,7,1,14,2,13,6,15,0,9,10,4,5,3]
  ],
  [
    [12,1,10,15,9,2,6,8,0,13,3,4,14,7,5,11],[10,15,4,2,7,12,9,5,6,1,13,14,0,11,3,8],
    [9,14,15,5,2,8,12,3,7,0,4,10,1,13,11,6],[4,3,2,12,9,5,15,10,11,14,1,7,6,0,8,13]
  ],
  [
    [4,11,2,14,15,0,8,13,3,12,9,7,5,10,6,1],[13,0,11,7,4,9,1,10,14,3,5,12,2,15,8,6],
    [1,4,11,13,12,3,7,14,10,15,6,8,0,5,9,2],[6,11,13,8,1,4,10,7,9,5,0,15,14,2,3,12]
  ],
  [
    [13,2,8,4,6,15,11,1,10,9,3,14,5,0,12,7],[1,15,13,8,10,3,7,4,12,5,6,11,0,14,9,2],
    [7,11,4,1,9,12,14,2,0,6,10,13,15,3,5,8],[2,1,14,7,4,10,8,13,15,12,9,0,3,5,6,11]
  ]
];
const TDES_PC1 = [57,49,41,33,25,17,9,1,58,50,42,34,26,18,10,2,59,51,43,35,27,19,11,3,60,52,44,36,63,55,47,39,31,23,15,7,62,54,46,38,30,22,14,6,61,53,45,37,29,21,13,5,28,20,12,4];
const TDES_PC2 = [14,17,11,24,1,5,3,28,15,6,21,10,23,19,12,4,26,8,16,7,27,20,13,2,41,52,31,37,47,55,30,40,51,45,33,48,44,49,39,56,34,53,46,42,50,57,29,18,25,43,35,38,22,54,40,32];
const TDES_SHIFTS = [1,1,2,2,2,2,2,2,1,2,2,2,2,2,2,1];
const TDES_IP = [58,50,42,34,26,18,10,2,60,52,44,36,28,20,12,4,62,54,46,38,30,22,14,6,64,56,48,40,32,24,16,8,57,49,41,33,25,17,9,1,59,51,43,35,27,19,11,3,61,53,45,37,29,21,13,5,63,55,47,39,31,23,15,7];
const TDES_FP = [40,8,48,16,56,24,64,32,39,7,47,15,55,23,63,31,38,6,46,14,54,22,62,30,37,5,45,13,53,21,61,29,36,4,44,12,52,20,60,28,35,3,43,11,51,19,59,27,34,2,42,10,50,18,58,26,33,1,41,9,49,17,57,25];
const TDES_E = [32,1,2,3,4,5,4,5,6,7,8,9,8,9,10,11,12,13,12,13,14,15,16,17,16,17,18,19,20,21,20,21,22,23,24,25,24,25,26,27,28,29,28,29,30,31,32,1];
const TDES_P = [16,7,20,21,29,12,28,17,1,15,23,26,5,18,31,10,2,8,24,14,32,27,3,9,19,13,30,6,22,11,4,25];

function bytesToBits(b) {
  const bits = [];
  for (let i = 0; i < b.length; i++) for (let j = 7; j >= 0; j--) bits.push((b[i] >> j) & 1);
  return bits;
}
function bitsToBytes(bits) {
  const out = new Uint8Array(bits.length / 8);
  for (let i = 0; i < out.length; i++) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i * 8 + j];
    out[i] = v;
  }
  return out;
}
function permute(bits, table) { return table.map((pos) => bits[pos - 1]); }
function rotLeft(arr, n) { return arr.slice(n).concat(arr.slice(0, n)); }
function desSubkeys(key8) {
  const kb = permute(bytesToBits(key8), TDES_PC1);
  let c = kb.slice(0, 28), d = kb.slice(28, 56);
  const keys = [];
  for (let i = 0; i < 16; i++) {
    c = rotLeft(c, TDES_SHIFTS[i]);
    d = rotLeft(d, TDES_SHIFTS[i]);
    keys.push(permute(c.concat(d), TDES_PC2));
  }
  return keys;
}
function desBlock(block8, subkeys, decrypt) {
  const b = permute(bytesToBits(block8), TDES_IP);
  let L = b.slice(0, 32), R = b.slice(32, 64);
  const seq = decrypt ? [...subkeys].reverse() : subkeys;
  for (let round = 0; round < 16; round++) {
    const exp = permute(R, TDES_E);
    const x = exp.map((bit, idx) => bit ^ seq[round][idx]);
    let sOut = [];
    for (let s = 0; s < 8; s++) {
      const chunk = x.slice(s * 6, s * 6 + 6);
      const row = (chunk[0] << 1) | chunk[5];
      const col = (chunk[1] << 3) | (chunk[2] << 2) | (chunk[3] << 1) | chunk[4];
      const val = TDES_SBOX[s][row][col];
      for (let bit = 3; bit >= 0; bit--) sOut.push((val >> bit) & 1);
    }
    const f = permute(sOut, TDES_P);
    const nextR = L.map((bit, idx) => bit ^ f[idx]);
    L = R;
    R = nextR;
  }
  return bitsToBytes(permute(R.concat(L), TDES_FP));
}
function xor8(a, b) { const o = new Uint8Array(8); for (let i = 0; i < 8; i++) o[i] = a[i] ^ b[i]; return o; }

function decryptTripleDesCbcPkcs7(base64Cipher, keyStr, ivStr) {
  const enc = new TextEncoder();
  const keyBytes = enc.encode(keyStr);
  const k1 = keyBytes.slice(0, 8), k2 = keyBytes.slice(8, 16), k3 = keyBytes.slice(16, 24);
  const sk1 = desSubkeys(k1), sk2 = desSubkeys(k2), sk3 = desSubkeys(k3);
  let prev = enc.encode(ivStr);
  const raw = Uint8Array.from(atob(base64Cipher.trim()), (ch) => ch.charCodeAt(0));
  const blocks = [];
  for (let i = 0; i < raw.length; i += 8) {
    const blk = raw.slice(i, i + 8);
    const d3 = desBlock(blk, sk3, true);
    const e2 = desBlock(d3, sk2, false);
    const d1 = desBlock(e2, sk1, true);
    blocks.push(xor8(d1, prev));
    prev = blk;
  }
  const full = new Uint8Array(blocks.length * 8);
  blocks.forEach((blk, idx) => full.set(blk, idx * 8));
  const pad = full[full.length - 1];
  const unpadded = pad > 0 && pad <= 8 ? full.slice(0, full.length - pad) : full;
  return new TextDecoder().decode(unpadded);
}

// ============================================================================
// SHOWBOX.JS ENGINE FUNCTIONS (UNCHANGED CORE)
// ============================================================================
export function resolveUiToken(rawInput = "") {
  const rawToken = String(rawInput || "").trim().replace(/^ui=/i, "");
  if (!rawToken) return "";

  if (rawToken.startsWith("eyJ")) {
    try {
      const normalized = rawToken.replace(/-/g, "+").replace(/_/g, "/");
      const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
      const parsed = JSON.parse(atob(padded));
      if (parsed && parsed.encrypt_data) {
        const decryptedText = decryptTripleDesCbcPkcs7(
          parsed.encrypt_data,
          "123d6cedf626dy54233aa1w6",
          "wEiphTn!"
        );
        const decryptedJson = JSON.parse(decryptedText);
        if (decryptedJson && decryptedJson.uid) {
          return String(decryptedJson.uid);
        }
      }
    } catch {
      // Fall back to raw token
    }
  }

  return rawToken;
}

function mapTmdbItem(item, endpoint) {
  const title =
    endpoint === "tv"
      ? item.name || item.original_name
      : item.title || item.original_title;
  const dateStr = endpoint === "tv" ? item.first_air_date : item.release_date;
  const releaseYear = dateStr ? String(dateStr).slice(0, 4) : "";
  return {
    tmdbId: String(item.id),
    mediaType: endpoint === "tv" ? "series" : "movie",
    title: title || "Untitled",
    year: releaseYear,
    poster: item.poster_path
      ? `https://image.tmdb.org/t/p/w342${item.poster_path}`
      : "",
    backdrop: item.backdrop_path
      ? `https://image.tmdb.org/t/p/w780${item.backdrop_path}`
      : "",
    overview: item.overview || "",
    rating: item.vote_average ? Number(item.vote_average).toFixed(1) : "",
  };
}

export async function getTrendingTmdb(mediaType = "movie", limit = 20) {
  const endpoint = mediaType === "series" || mediaType === "tv" ? "tv" : "movie";
  const maxItems = Math.max(10, Math.min(Number(limit) || 20, 40));

  try {
    const [res1, res2] = await Promise.all([
      fetch(`${TMDB_BASE_URL}/trending/${endpoint}/day?api_key=${TMDB_API_KEY}&page=1`),
      fetch(`${TMDB_BASE_URL}/trending/${endpoint}/day?api_key=${TMDB_API_KEY}&page=2`),
    ]);

    const data1 = res1.ok ? await res1.json().catch(() => ({})) : {};
    const data2 = res2.ok ? await res2.json().catch(() => ({})) : {};
    const combined = [
      ...(Array.isArray(data1?.results) ? data1.results : []),
      ...(Array.isArray(data2?.results) ? data2.results : []),
    ];

    const seen = new Set();
    const out = [];
    for (const raw of combined) {
      if (!raw?.id || seen.has(raw.id)) continue;
      seen.add(raw.id);
      out.push(mapTmdbItem(raw, endpoint));
      if (out.length >= maxItems) break;
    }
    return out;
  } catch {
    return [];
  }
}

export async function getTmdbTvSeasons(tmdbId) {
  const cleanId = String(tmdbId || "").replace(/^tmdb:/i, "").trim();
  if (!cleanId) return null;

  try {
    const res = await fetch(
      `${TMDB_BASE_URL}/tv/${encodeURIComponent(cleanId)}?api_key=${TMDB_API_KEY}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    const rawSeasons = Array.isArray(data?.seasons) ? data.seasons : [];
    const regularSeasons = rawSeasons.filter((s) => Number(s.season_number) > 0);
    const chosen = regularSeasons.length > 0 ? regularSeasons : rawSeasons;

    return {
      tmdbId: String(data.id || cleanId),
      title: data.name || data.original_name || "Series",
      year: data.first_air_date ? String(data.first_air_date).slice(0, 4) : "",
      overview: data.overview || "",
      seasons: chosen.map((s) => ({
        seasonNumber: Number(s.season_number),
        name: s.name || `Season ${s.season_number}`,
        poster: s.poster_path ? `https://image.tmdb.org/t/p/w300${s.poster_path}` : "",
        episodeCount: Number(s.episode_count) || 0,
      })),
    };
  } catch {
    return null;
  }
}

export async function getTmdbSeasonEpisodes(tmdbId, seasonNumber = 1) {
  const cleanId = String(tmdbId || "").replace(/^tmdb:/i, "").trim();
  const sNum = Number(seasonNumber) || 1;
  if (!cleanId) return [];

  try {
    const res = await fetch(
      `${TMDB_BASE_URL}/tv/${encodeURIComponent(cleanId)}/season/${sNum}?api_key=${TMDB_API_KEY}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    const episodes = Array.isArray(data?.episodes) ? data.episodes : [];

    return episodes.map((ep) => ({
      seasonNumber: Number(ep.season_number ?? sNum),
      episodeNumber: Number(ep.episode_number),
      name: ep.name || `Episode ${ep.episode_number}`,
      airDate: ep.air_date || "",
      still: ep.still_path ? `https://image.tmdb.org/t/p/w300${ep.still_path}` : "",
    }));
  } catch {
    return [];
  }
}

export async function searchTmdbMulti(query) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) return [];

  try {
    const params = new URLSearchParams({
      api_key: TMDB_API_KEY,
      query: cleanQuery,
      include_adult: "false",
    });
    const resp = await fetch(`${TMDB_BASE_URL}/search/multi?${params.toString()}`);
    if (!resp.ok) return [];
    const data = await resp.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    return results
      .filter((r) => r.media_type === "movie" || r.media_type === "tv")
      .slice(0, 14)
      .map((item) => mapTmdbItem(item, item.media_type));
  } catch {
    return [];
  }
}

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
    const resolution = parseInt(match[1], 10);
    if (resolution >= 2160) return "4K";
    if (resolution >= 1440) return "1440p";
    if (resolution >= 1080) return "1080p";
    if (resolution >= 720) return "720p";
    if (resolution >= 480) return "480p";
    if (resolution >= 360) return "360p";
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

async function getTMDBDetails(tmdbId, mediaType) {
  const endpoint = mediaType === "tv" ? "tv" : "movie";
  const url = `${TMDB_BASE_URL}/${endpoint}/${tmdbId}?api_key=${TMDB_API_KEY}`;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const title = mediaType === "tv" ? data.name : data.title;
    const releaseDate =
      mediaType === "tv" ? data.first_air_date : data.release_date;
    const year = releaseDate ? parseInt(releaseDate.split("-")[0], 10) : null;
    const runtimeSec =
      Number(data.runtime || (Array.isArray(data.episode_run_time) ? data.episode_run_time[0] : 0) || 25) * 60;
    return { title, year, overview: data.overview || "", durationSec: Math.max(60, runtimeSec) };
  } catch {
    return { title: `TMDB ID ${tmdbId}`, year: null, overview: "", durationSec: 1500 };
  }
}

function parseQualityBlocksFromHtml(html = "") {
  const results = [];
  const parts = String(html).split(
    /<div[^>]*class=["'][^"']*file_quality[^"']*["']/i
  );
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

async function extractFebBoxShare(
  showboxId,
  mediaType,
  seasonNum,
  episodeNum,
  uiToken
) {
  const streams = [];
  try {
    const boxType = mediaType === "tv" ? 2 : 1;
    const sharePageUrl = `https://www.febbox.com/mbp/to_share_page?box_type=${boxType}&mid=${showboxId}&json=1`;
    const shareRes = await fetch(sharePageUrl, {
      headers: WORKING_HEADERS,
    }).then((res) => res.json());
    if (!shareRes || shareRes.code !== 1 || !shareRes.data) return [];

    const shareLink = shareRes.data.share_link || shareRes.data.shareLink;
    if (!shareLink) return [];

    const shareKey = shareLink.split("/").pop();
    const listUrl = `https://www.febbox.com/file/file_share_list?share_key=${shareKey}`;
    const listRes = await fetch(listUrl, {
      headers: { ...WORKING_HEADERS, "Accept-Language": "en" },
    }).then((res) => res.json());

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
      }).then((res) => res.json());

      if (!seasonRes || seasonRes.code !== 1 || !seasonRes.data?.file_list)
        return [];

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
        headers: {
          ...WORKING_HEADERS,
          Cookie: formattedCookie,
        },
      })
        .then((res) => res.json())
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

function processShowBoxResponse(
  data,
  mediaInfo,
  mediaType,
  seasonNum,
  episodeNum
) {
  const streams = [];
  try {
    if (!data || !data.success) return streams;
    if (!Array.isArray(data.versions) || data.versions.length === 0)
      return streams;

    let streamTitle = mediaInfo.title || "Unknown Title";
    if (mediaInfo.year) streamTitle += ` (${mediaInfo.year})`;
    if (mediaType === "tv" && seasonNum && episodeNum) {
      streamTitle = `${mediaInfo.title || "Unknown"} S${String(seasonNum).padStart(
        2,
        "0"
      )}E${String(episodeNum).padStart(2, "0")}`;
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
    const mediaInfo =
      knownMediaInfo || (await getTMDBDetails(tmdbId, mediaType));
    let proxyUrl;
    if (mediaType === "tv" && seasonNum && episodeNum) {
      proxyUrl = ossGroup
        ? `${DEFAULT_API_BASE}/tv/${tmdbId}/oss=${ossGroup}/${seasonNum}/${episodeNum}?cookie=${encodeURIComponent(
            uiToken
          )}`
        : `${DEFAULT_API_BASE}/tv/${tmdbId}/${seasonNum}/${episodeNum}?cookie=${encodeURIComponent(
            uiToken
          )}`;
    } else {
      proxyUrl = `${DEFAULT_API_BASE}/movie/${tmdbId}?cookie=${encodeURIComponent(
        uiToken
      )}`;
    }

    let showboxId = null;
    let streams = [];

    try {
      const response = await fetch(proxyUrl, { headers: WORKING_HEADERS });
      if (response.ok) {
        const data = await response.json();
        streams = processShowBoxResponse(
          data,
          mediaInfo,
          mediaType,
          seasonNum,
          episodeNum
        );
        showboxId =
          data.id || data.mid || data.data?.id || data.data?.mid || null;
      }
    } catch {
      // Ignore proxy lookup error
    }

    if (showboxId) {
      const directStreams = await extractFebBoxShare(
        showboxId,
        mediaType,
        seasonNum,
        episodeNum,
        uiToken
      );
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
    streams.sort(
      (a, b) => (qualityOrder[b.quality] || -2) - (qualityOrder[a.quality] || -2)
    );

    return { streams, mediaInfo };
  } catch {
    return { streams: [], mediaInfo: knownMediaInfo };
  }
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
  if (/(?<![0-9])1080P?(?![0-9])|(?<![A-Z0-9])FHD(?![A-Z0-9])/.test(upper)) {
    return "1080P";
  }
  if (/(?<![0-9])720P?(?![0-9])|(?<![A-Z0-9])HD(?![A-Z0-9])/.test(upper)) {
    return "720P";
  }
  if (/(?<![0-9])480P?(?![0-9])|(?<![A-Z0-9])SD(?![A-Z0-9])/.test(upper)) {
    return "480P";
  }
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
  const hay = [stream?.url, stream?.title, stream?.name]
    .filter(Boolean)
    .join(" ")
    .toUpperCase();
  return hay.includes(".M3U8") || hay.includes("HLS");
}

function isCamOrJunk(stream) {
  const hay = [stream?.title, stream?.name].filter(Boolean).join(" ").toUpperCase();
  return /\b(CAM|HDCAM|TS|TELESYNC|TC|SCR|SCREENER|SAMPLE)\b/.test(hay);
}

export function selectStreamsForCache(allStreams, mediaType = "movie", opts = {}) {
  if (!Array.isArray(allStreams) || allStreams.length === 0) return [];

  const ttlMinutes = Number(opts.ttlMinutes) || 60;
  const isShortWindow = ttlMinutes <= 120;
  const prefer1080pSeries = Boolean(opts.prefer1080pSeries);
  const maxCapGB = Number(opts.maxCacheGB) > 0 ? Number(opts.maxCacheGB) : 8;

  const valid = allStreams.filter((s) => s && s.url && !isCamOrJunk(s));
  if (valid.length === 0) return [];

  const bySizeAsc = (a, b) => (parseSizeGB(a) ?? 999) - (parseSizeGB(b) ?? 999);

  const hls720 = valid.find((s) => getQualityLabel(s) === "720P" && isHlsStream(s));
  const any720 = valid.filter((s) => getQualityLabel(s) === "720P").sort(bySizeAsc)[0];
  const chosen720 = hls720 || any720 || null;

  const hls1080 = valid.find((s) => getQualityLabel(s) === "1080P" && isHlsStream(s));
  const any1080 = valid
    .filter((s) => getQualityLabel(s) === "1080P" && (parseSizeGB(s) ?? 4) <= maxCapGB)
    .sort(bySizeAsc)[0];
  const chosen1080 = hls1080 || any1080 || null;

  const smallestOrg = valid
    .filter((s) => getQualityLabel(s) === "ORG")
    .sort(bySizeAsc)[0];
  if (smallestOrg) {
    const orgGb = parseSizeGB(smallestOrg);
    const gb720 = chosen720 ? parseSizeGB(chosen720) : null;
    const gb1080 = chosen1080 ? parseSizeGB(chosen1080) : null;
    if (
      orgGb !== null &&
      orgGb > 0 &&
      (gb720 === null || orgGb < gb720) &&
      (gb1080 === null || orgGb < gb1080)
    ) {
      return [smallestOrg];
    }
  }

  const picks = [];
  const addUnique = (s) => {
    if (s && !picks.some((x) => x.url === s.url)) picks.push(s);
  };

  if (mediaType === "series") {
    if (prefer1080pSeries) {
      addUnique(chosen1080);
      addUnique(chosen720);
    } else {
      addUnique(chosen720);
      if (!chosen720) addUnique(chosen1080);
    }

    if (picks.length === 0) {
      const lowRes = valid
        .filter((s) => {
          const gb = parseSizeGB(s);
          return gb === null || gb <= maxCapGB;
        })
        .sort(bySizeAsc)[0];
      addUnique(lowRes || valid[0]);
    }

    return picks.slice(0, 2);
  }

  addUnique(chosen1080);
  addUnique(chosen720);

  if (picks.length === 0) {
    const fallback = valid
      .filter((s) => isHlsStream(s) || getQualityLabel(s) !== "ORG" || isShortWindow)
      .sort(bySizeAsc)[0];
    addUnique(fallback || valid[0]);
  }

  return picks.slice(0, 3);
}

// ============================================================================
// KV STATE, WEB LOCK, XTREAM CODES API & SINGLE STREMIO/NUVIO ADD-ON
// ============================================================================
async function getAppState(kv, env) {
  const saved = kv ? await kv.get("app:state", { type: "json" }) : null;
  const cookies =
    Array.isArray(saved?.cookies) && saved.cookies.length > 0 ? saved.cookies : DEFAULT_COOKIES;
  const activeCookieId =
    cookies.find((c) => c.id === saved?.activeCookieId)?.id || cookies[0].id;
  const vaultFavorites =
    saved?.vaultFavorites && typeof saved.vaultFavorites === "object" ? { ...saved.vaultFavorites } : {};
  const xtream = {
    username: String(saved?.xtream?.username || DEFAULT_XTREAM.username),
    password: String(saved?.xtream?.password || DEFAULT_XTREAM.password),
  };
  const webLockPassword = String(
    (env && env.WEB_PASSWORD) || saved?.webLockPassword || ""
  ).trim();
  return { cookies, activeCookieId, vaultFavorites, xtream, webLockPassword };
}

async function saveAppState(kv, state) {
  if (kv) await kv.put("app:state", JSON.stringify(state));
}

function getEffectiveWebPassword(state, env) {
  return String((env && env.WEB_PASSWORD) || state?.webLockPassword || "").trim();
}

function isWebAuthorized(request, state, env) {
  const required = getEffectiveWebPassword(state, env);
  if (!required) return true;
  const provided =
    request.headers.get("X-Web-Lock") ||
    new URL(request.url).searchParams.get("lock_pass") ||
    "";
  return provided === required;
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
    if ((entry.expiresAt || 0) <= now) {
      await kv.delete(k.name);
      continue;
    }
    items.push(entry);
  }
  items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return items;
}

function detectExtension(url = "") {
  const clean = String(url).split("?")[0].toLowerCase();
  if (clean.endsWith(".m3u8")) return "m3u8";
  if (clean.endsWith(".mkv")) return "mkv";
  if (clean.endsWith(".ts")) return "ts";
  return "mp4";
}

function numericIdFromString(str) {
  let hash = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0) % 899999 + 100000;
}

function formatDurationHMS(sec = 1500) {
  const total = Math.max(60, Number(sec) || 1500);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function authenticateXtream(state, username, password) {
  const u = String(username || "").trim();
  const p = String(password || "").trim();
  if (!u || p !== state.xtream.password) return null;

  if (u.toLowerCase() === state.xtream.username.toLowerCase() || u.toLowerCase() === "active") {
    return state.cookies.find((c) => c.id === state.activeCookieId) || state.cookies[0];
  }

  const specificVault = state.cookies.find(
    (c) => c.id.toLowerCase() === u.toLowerCase() || c.name.toLowerCase() === u.toLowerCase()
  );
  return specificVault || null;
}

function buildXtreamCatalog(cachedItems) {
  const vodStreams = [];
  const seriesMap = new Map();
  const streamLookup = new Map();

  for (const item of cachedItems) {
    const links = Array.isArray(item.links) ? item.links : [];
    const minsLeft = Math.max(1, Math.ceil(((item.expiresAt || Date.now()) - Date.now()) / 60000));
    const durSec = Math.max(60, Number(item.durationSec) || 1500);

    if (item.type === "movie") {
      links.forEach((lnk, idx) => {
        const streamId = numericIdFromString(`${item.key}:m:${idx}`);
        const qExt = detectExtension(lnk.url);
        streamLookup.set(String(streamId), { url: lnk.url, ext: qExt, item, link: lnk });

        vodStreams.push({
          num: vodStreams.length + 1,
          name: `${item.label} [${lnk.quality} · ${lnk.size} · ${minsLeft}m]`,
          stream_type: "movie",
          stream_id: streamId,
          stream_icon: item.poster || "",
          rating: "8.0",
          rating_5based: 4.0,
          added: String(Math.floor((item.cachedAt || Date.now()) / 1000)),
          category_id: "1",
          container_extension: qExt,
          custom_sid: "",
          direct_source: lnk.url,
          _durationSec: durSec,
          _overview: item.overview || "",
        });
      });
    } else {
      const baseTitle = item.label.replace(/\s+S\d+E\d+.*$/i, "").trim() || item.label;
      const sNum = String(item.season || 1);

      links.forEach((lnk, idx) => {
        const qTag = lnk.quality || "720p";
        const seriesKey = `series:${item.tmdbId || baseTitle}:${qTag}`;
        const seriesId = numericIdFromString(seriesKey);

        if (!seriesMap.has(seriesId)) {
          seriesMap.set(seriesId, {
            series_id: seriesId,
            name: `${baseTitle} [${qTag}]`,
            cover: item.poster || "",
            plot: item.overview || "",
            cast: "",
            director: "",
            genre: `Caught Series (${qTag})`,
            releaseDate: "",
            last_modified: String(Math.floor((item.updatedAt || Date.now()) / 1000)),
            rating: "8.5",
            rating_5based: 4.3,
            backdrop_path: item.poster ? [item.poster] : [],
            youtube_trailer: "",
            episode_run_time: String(Math.round(durSec / 60)),
            category_id: "2",
            episodesBySeason: {},
          });
        }

        const sEntry = seriesMap.get(seriesId);
        if (!sEntry.episodesBySeason[sNum]) sEntry.episodesBySeason[sNum] = [];

        const epId = numericIdFromString(`${item.key}:e:${idx}`);
        const qExt = detectExtension(lnk.url);
        streamLookup.set(String(epId), { url: lnk.url, ext: qExt, item, link: lnk });

        sEntry.episodesBySeason[sNum].push({
          id: String(epId),
          episode_num: Number(item.episode) || 1,
          title: `${item.label} [${qTag} · ${lnk.size} · ${minsLeft}m]`,
          container_extension: qExt,
          info: {
            movie_image: item.poster || "",
            plot: item.overview || "",
            releasedate: "",
            rating: 8.5,
            duration_secs: durSec,
            duration: formatDurationHMS(durSec),
          },
          custom_sid: "",
          added: String(Math.floor((item.cachedAt || Date.now()) / 1000)),
          season: Number(item.season) || 1,
          direct_source: lnk.url,
        });
      });
    }
  }

  for (const sEntry of seriesMap.values()) {
    for (const sKey of Object.keys(sEntry.episodesBySeason)) {
      sEntry.episodesBySeason[sKey].sort((a, b) => a.episode_num - b.episode_num);
    }
  }

  return { vodStreams, seriesMap, streamLookup };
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
    return (Array.isArray(data?.subtitles) ? data.subtitles : []).slice(0, 5).map((s, idx) => ({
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
    const state = await getAppState(kv, env);

    // ========================================================================
    // SINGLE STREMIO / NUVIO ADD-ON ENDPOINT (REFLECTS ACTIVE COOKIE WORLD ONLY)
    // ========================================================================
    if (path === "/manifest.json" && request.method === "GET") {
      const world = state.cookies.find((c) => c.id === state.activeCookieId) || state.cookies[0];
      return jsonResponse({
        id: "org.febcinebox.active.addon",
        version: "1.0.0",
        name: `FebCineBox · ${world?.name || "Main World"}`,
        description: "Single add-on link serving only the currently active Cookie World's cached streams",
        resources: ["stream"],
        types: ["movie", "series"],
        idPrefixes: ["tt", "tmdb"],
        catalogs: [],
      });
    }

    const addonStreamMatch = path.match(/^\/stream\/(movie|series)\/(.+)\.json$/);
    if (addonStreamMatch && request.method === "GET") {
      const stremioType = addonStreamMatch[1];
      const rawId = decodeURIComponent(addonStreamMatch[2]);
      const parts = rawId.split(":");
      const baseId = parts[0];
      const reqSeason = stremioType === "series" ? Number(parts[1]) || null : null;
      const reqEpisode = stremioType === "series" ? Number(parts[2]) || null : null;

      let targetTmdbId = baseId.startsWith("tmdb:") ? baseId.replace("tmdb:", "") : "";
      if (!targetTmdbId && /^\d+$/.test(baseId)) targetTmdbId = baseId;
      if (!targetTmdbId && baseId.startsWith("tt")) {
        const findRes = await fetch(
          `${TMDB_BASE_URL}/find/${encodeURIComponent(baseId)}?api_key=${TMDB_API_KEY}&external_source=imdb_id`
        ).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        const hit = stremioType === "series" ? findRes?.tv_results?.[0] : findRes?.movie_results?.[0];
        if (hit?.id) targetTmdbId = String(hit.id);
      }

      const activeCached = await listCachedForCookie(kv, state.activeCookieId);
      const matchingRecords = activeCached.filter((rec) => {
        const sameId =
          (targetTmdbId && String(rec.tmdbId) === String(targetTmdbId)) ||
          (baseId.startsWith("tt") && rec.imdbId && rec.imdbId === baseId);
        if (!sameId) return false;
        if (stremioType === "movie") return rec.type === "movie";
        return (
          rec.type === "series" &&
          (!reqSeason || Number(rec.season) === reqSeason) &&
          (!reqEpisode || Number(rec.episode) === reqEpisode)
        );
      });

      const streams = [];
      for (const rec of matchingRecords) {
        const minsLeft = Math.max(1, Math.ceil(((rec.expiresAt || Date.now()) - Date.now()) / 60000));
        for (const lnk of rec.links || []) {
          if (!lnk?.url) continue;
          streams.push({
            name: `${rec.cookieName} · ${lnk.quality}`,
            title: `${rec.label}\n${lnk.quality} · ${lnk.size} · ${minsLeft}m left`,
            url: lnk.url,
          });
        }
      }

      return jsonResponse({ streams });
    }

    // ========================================================================
    // XTREAM CODES API ENDPOINT (/player_api.php)
    // ========================================================================
    if (path === "/player_api.php") {
      const username = url.searchParams.get("username") || "";
      const password = url.searchParams.get("password") || "";
      const action = url.searchParams.get("action") || "";

      const world = authenticateXtream(state, username, password);
      if (!world) {
        return jsonResponse({ user_info: { auth: 0, status: "Disabled" } }, 200);
      }

      const nowSec = Math.floor(Date.now() / 1000);
      if (!action) {
        return jsonResponse({
          user_info: {
            username,
            password,
            message: `FebCineBox (${world.name})`,
            auth: 1,
            status: "Active",
            exp_date: String(nowSec + 31536000),
            is_trial: "0",
            active_cons: "1",
            created_at: String(nowSec - 86400),
            max_connections: "5",
            allowed_output_formats: ["m3u8", "ts", "mp4", "mkv"],
          },
          server_info: {
            url: url.hostname,
            port: "443",
            https_port: "443",
            server_protocol: "https",
            rtmp_port: "8880",
            timezone: "Asia/Kolkata",
            timestamp_now: nowSec,
            time_now: new Date().toISOString().replace("T", " ").slice(0, 19),
          },
        });
      }

      const cachedItems = await listCachedForCookie(kv, world.id);
      const { vodStreams, seriesMap } = buildXtreamCatalog(cachedItems);

      if (action === "get_live_categories" || action === "get_live_streams") {
        return jsonResponse([]);
      }
      if (action === "get_vod_categories") {
        return jsonResponse([{ category_id: "1", category_name: `${world.name} Movies`, parent_id: 0 }]);
      }
      if (action === "get_vod_streams") {
        return jsonResponse(vodStreams);
      }
      if (action === "get_vod_info") {
        const vodId = String(url.searchParams.get("vod_id") || "");
        const hit = vodStreams.find((v) => String(v.stream_id) === vodId);
        if (!hit) return jsonResponse({ info: {}, movie_data: {} });
        return jsonResponse({
          info: {
            movie_image: hit.stream_icon,
            plot: hit._overview || "",
            duration_secs: hit._durationSec || 5400,
            duration: formatDurationHMS(hit._durationSec || 5400),
            rating: hit.rating,
          },
          movie_data: {
            stream_id: hit.stream_id,
            name: hit.name,
            added: hit.added,
            category_id: "1",
            container_extension: hit.container_extension,
            custom_sid: "",
            direct_source: hit.direct_source,
          },
        });
      }
      if (action === "get_series_categories") {
        return jsonResponse([{ category_id: "2", category_name: `${world.name} Series`, parent_id: 0 }]);
      }
      if (action === "get_series") {
        const list = Array.from(seriesMap.values()).map(({ episodesBySeason, ...rest }) => rest);
        return jsonResponse(list);
      }
      if (action === "get_series_info") {
        const seriesId = Number(url.searchParams.get("series_id") || 0);
        const sObj = seriesMap.get(seriesId);
        if (!sObj) return jsonResponse({ seasons: [], info: {}, episodes: {} });
        const { episodesBySeason, ...info } = sObj;
        const seasons = Object.keys(episodesBySeason).map((sNum) => ({
          season_number: Number(sNum),
          name: `Season ${sNum}`,
          episode_count: episodesBySeason[sNum].length,
          cover: info.cover || "",
        }));
        return jsonResponse({ seasons, info, episodes: episodesBySeason });
      }
      return jsonResponse([]);
    }

    const xtreamPlayMatch = path.match(/^\/(movie|series)\/([^/]+)\/([^/]+)\/(\d+)(?:\.[a-z0-9]+)?$/i);
    if (xtreamPlayMatch) {
      const username = decodeURIComponent(xtreamPlayMatch[2]);
      const password = decodeURIComponent(xtreamPlayMatch[3]);
      const streamId = xtreamPlayMatch[4];
      const world = authenticateXtream(state, username, password);
      if (!world) return new Response("Unauthorized", { status: 401 });
      const cachedItems = await listCachedForCookie(kv, world.id);
      const { streamLookup } = buildXtreamCatalog(cachedItems);
      const hit = streamLookup.get(streamId);
      if (!hit?.url) return new Response("Stream expired or not found", { status: 404 });
      return Response.redirect(hit.url, 302);
    }

    // ========================================================================
    // WEB LOCK CHECK FOR /api/* ROUTES
    // ========================================================================
    if (path === "/api/lock/status" && request.method === "GET") {
      const locked = Boolean(getEffectiveWebPassword(state, env));
      return jsonResponse({ locked, unlocked: isWebAuthorized(request, state, env) });
    }

    if (path === "/api/lock/verify" && request.method === "POST") {
      const { password } = await request.json().catch(() => ({}));
      const required = getEffectiveWebPassword(state, env);
      if (!required || String(password || "") === required) {
        return jsonResponse({ ok: true, unlocked: true });
      }
      return jsonResponse({ ok: false, error: "Incorrect web lock password." }, 401);
    }

    if (path.startsWith("/api/")) {
      if (!isWebAuthorized(request, state, env)) {
        return jsonResponse({ error: "Web lock password required" }, 401);
      }
    }

    // ========================================================================
    // PROTECTED APP STATE & ENGINE ROUTES
    // ========================================================================
    if (path === "/api/state" && request.method === "GET") {
      const cached = await listCachedForCookie(kv, state.activeCookieId);
      return jsonResponse({
        cookies: state.cookies,
        activeCookieId: state.activeCookieId,
        vaultFavorites: state.vaultFavorites,
        xtream: state.xtream,
        webLockEnabled: Boolean(getEffectiveWebPassword(state, env)),
        envLocked: Boolean(env && env.WEB_PASSWORD),
        cached,
        kvConnected: Boolean(kv),
      });
    }

    if (path === "/api/lock/password" && request.method === "PUT") {
      const { password } = await request.json().catch(() => ({}));
      if (env && env.WEB_PASSWORD) {
        return jsonResponse({ ok: false, error: "WEB_PASSWORD is managed in Worker environment variables." }, 400);
      }
      state.webLockPassword = String(password || "").trim();
      await saveAppState(kv, state);
      return jsonResponse({ ok: true, webLockEnabled: Boolean(state.webLockPassword) });
    }

    if (path === "/api/xtream" && request.method === "PUT") {
      const { username, password } = await request.json();
      if (String(username || "").trim()) state.xtream.username = String(username).trim();
      if (String(password || "").trim()) state.xtream.password = String(password).trim();
      await saveAppState(kv, state);
      return jsonResponse({ ok: true, xtream: state.xtream });
    }

    if (path === "/api/cookies" && request.method === "PUT") {
      const body = await request.json();
      if (Array.isArray(body.cookies) && body.cookies.length > 0) {
        const existingById = new Map(state.cookies.map((c) => [c.id, c.uiCookie]));
        state.cookies = body.cookies.map((c) => ({
          ...c,
          uiCookie: existingById.has(c.id) ? existingById.get(c.id) : String(c.uiCookie || ""),
        }));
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
      if (activeCookieId && state.cookies.some((c) => c.id === activeCookieId)) {
        state.activeCookieId = activeCookieId;
        await saveAppState(kv, state);
      }
      const cached = await listCachedForCookie(kv, state.activeCookieId);
      return jsonResponse({ ok: true, activeCookieId: state.activeCookieId, cached });
    }

    if (path === "/api/cookies/quota" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const target = state.cookies.find((c) => c.id === body.cookieId) || state.cookies[0];
      const q = await inspectCookieQuota(target?.uiCookie);
      return jsonResponse({ ok: true, quota: q });
    }

    if (path === "/api/favorites/toggle" && request.method === "POST") {
      const body = await request.json();
      const item = body?.item;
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
      const page = Number(url.searchParams.get("page") || "1");
      if (endpoint === "/trending/all/day" && !q) {
        const [m, s] = await Promise.all([getTrendingTmdb("movie", 12), getTrendingTmdb("series", 12)]);
        const merged = [];
        const len = Math.max(m.length, s.length);
        for (let i = 0; i < len; i++) {
          if (m[i]) merged.push(m[i]);
          if (s[i]) merged.push(s[i]);
        }
        return jsonResponse({ results: merged });
      }
      if (q) {
        return jsonResponse({ results: await searchTmdbMulti(q) });
      }
      const cleanPath = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
      const r = await fetch(`${TMDB_BASE_URL}${cleanPath}?api_key=${TMDB_API_KEY}&page=${page}`);
      const d = r.ok ? await r.json() : {};
      const isTv = cleanPath.includes("/tv");
      const results = (Array.isArray(d?.results) ? d.results : []).map((item) =>
        mapTmdbItem(item, item.media_type || (isTv ? "tv" : "movie"))
      );
      return jsonResponse({ results });
    }

    const tvMatch = path.match(/^\/api\/tmdb\/tv\/(\d+)$/);
    if (tvMatch && request.method === "GET") {
      const details = await getTmdbTvSeasons(tvMatch[1]);
      return jsonResponse(details || { seasons: [] });
    }

    const epMatch = path.match(/^\/api\/tmdb\/tv\/(\d+)\/season\/(\d+)$/);
    if (epMatch && request.method === "GET") {
      const episodes = await getTmdbSeasonEpisodes(epMatch[1], epMatch[2]);
      return jsonResponse({ episodes });
    }

    if (path === "/api/tmdb/external" && request.method === "GET") {
      const type = url.searchParams.get("type");
      const tmdbId = url.searchParams.get("tmdbId");
      if (!tmdbId) return jsonResponse({ imdbId: "" });
      const ext = await fetchExternalIds(tmdbId, type === "series" ? "tv" : "movie");
      return jsonResponse({ imdbId: ext.imdbId || "" });
    }

    if (path === "/api/engine/catch" && request.method === "POST") {
      const body = await request.json();
      const {
        tmdbId,
        mediaType,
        season,
        episode,
        cookieId,
        poster = "",
        ttlMinutes = 60,
        prefer1080pSeries = false,
        ossGroup = null,
      } = body;

      const world =
        state.cookies.find((c) => c.id === cookieId) ||
        state.cookies.find((c) => c.id === state.activeCookieId) ||
        state.cookies[0];

      if (!world?.uiCookie) {
        return jsonResponse({ ok: false, error: "No FebBox UI cookie set for this Cookie World." }, 200);
      }

      const mins = Math.max(20, Math.min(Number(ttlMinutes) || 60, 10080));
      const tvOrMovie = mediaType === "series" ? "tv" : "movie";

      const [{ streams, mediaInfo }, ext] = await Promise.all([
        getShowboxStreams(
          tmdbId,
          tvOrMovie,
          season ? Number(season) : null,
          episode ? Number(episode) : null,
          world.uiCookie,
          ossGroup
        ),
        fetchExternalIds(tmdbId, tvOrMovie),
      ]);

      if (!Array.isArray(streams) || streams.length === 0) {
        return jsonResponse(
          {
            ok: false,
            imdbId: ext.imdbId || "",
            error: `No ShowBox/FebBox streams returned for "${mediaInfo?.title || tmdbId}".`,
          },
          200
        );
      }

      const picked = selectStreamsForCache(streams, mediaType, {
        ttlMinutes: mins,
        prefer1080pSeries: Boolean(prefer1080pSeries),
      });
      const finalStreams = picked.length > 0 ? picked : streams;
      const topSubs = await fetchOpenSubtitlesV3(
        ext.imdbId || "",
        season ? Number(season) : "",
        episode ? Number(episode) : ""
      );

      const now = Date.now();
      const expiresAt = now + mins * 60000;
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
        imdbId: ext.imdbId || "",
        season: season ? Number(season) : null,
        episode: episode ? Number(episode) : null,
        durationSec: mediaInfo?.durationSec || 1500,
        overview: mediaInfo?.overview || "",
        label,
        poster,
        ttlMinutes: mins,
        cachedAt: now,
        updatedAt: now,
        expiresAt,
        subtitles: topSubs,
        links: finalStreams.map((s) => ({
          name: s.name || s.quality || "Stream",
          quality: s.quality || getQualityLabel(s),
          size: s.size || "Unknown",
          url: s.url,
          title: s.title || label,
        })),
      };

      if (kv) {
        await kv.put(record.key, JSON.stringify(record));
      }

      return jsonResponse({ ok: true, record, imdbId: ext.imdbId || "" });
    }

    if (path === "/api/cache/extend" && request.method === "POST") {
      const { key, addMinutes } = await request.json();
      if (!key) return jsonResponse({ error: "key required" }, 400);
      const addMins = Math.max(1, Number(addMinutes) || 20);
      const deltaMs = addMins * 60000;

      const entry = kv ? await kv.get(key, { type: "json" }) : null;
      if (!entry) return jsonResponse({ error: "Caught item not found in KV" }, 404);

      const now = Date.now();
      const base = Math.max(now, entry.expiresAt || now);
      entry.expiresAt = base + deltaMs;
      entry.updatedAt = now;

      if (kv) await kv.put(key, JSON.stringify(entry));
      return jsonResponse({ ok: true, record: entry });
    }

    if (path === "/api/cache/item" && request.method === "DELETE") {
      const key = url.searchParams.get("key");
      if (!key) return jsonResponse({ error: "key required" }, 400);
      if (kv) await kv.delete(key);
      return jsonResponse({ ok: true });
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

    return new Response(renderFebCineBoxHtml(Boolean(getEffectiveWebPassword(state, env))), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  },
};

function renderFebCineBoxHtml(serverLockActive = false) {
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FebCineBox</title>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet">
  <script src="https://cdnjs.cloudflare.com/ajax/libs/shaka-player/5.3.7/shaka-player.compiled.js"></script>
  <script src="https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1"></script>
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

    .lock-screen {
      position: fixed; inset: 0; z-index: 100; background: var(--bg);
      display: none; align-items: center; justify-content: center; padding: 16px;
    }
    .lock-screen.open { display: flex; }
    .lock-card {
      width: 100%; max-width: 380px; background: var(--surface);
      border: 1.5px solid var(--border); border-radius: var(--radius);
      box-shadow: var(--shadow); padding: 18px; display: grid; gap: 10px;
    }

    .topbar {
      position: sticky; top: 0; z-index: 40;
      background: var(--surface); border-bottom: 1.5px solid var(--border); padding: 10px 14px;
    }
    .row-top {
      display: flex; justify-content: space-between; align-items: center;
      gap: 8px; margin-bottom: 8px; flex-wrap: wrap;
    }
    .top-right-group {
      display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-left: auto;
    }
    .brand-home-btn {
      display: inline-flex; align-items: center; gap: 8px; font-weight: 800; font-size: 1.02rem;
      background: transparent; border: none; color: var(--text); cursor: pointer; padding: 2px 4px; border-radius: 6px;
    }
    .brand-sq { width: 14px; height: 14px; border-radius: 4px; background: var(--world-color); border: 1.5px solid var(--border); }

    .btn {
      font-family: inherit; font-weight: 700; font-size: 0.75rem; padding: 6px 10px;
      border-radius: var(--radius-sm); border: 1.5px solid var(--border);
      background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm); cursor: pointer;
    }
    .btn-accent { background: var(--world-color); color: var(--world-ink); }
    .btn-sm { padding: 4px 8px; font-size: 0.72rem; white-space: nowrap; }

    .strip { display: flex; gap: 7px; overflow-x: auto; scrollbar-width: none; }
    .strip::-webkit-scrollbar { display: none; }
    .pill {
      flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 11px; border-radius: 999px; border: 1.5px solid var(--border);
      background: var(--surface-alt); color: var(--text); font-weight: 700; font-size: 0.75rem; cursor: pointer;
    }
    .pill.active { background: var(--world-color); color: var(--world-ink); box-shadow: var(--shadow-sm); }
    .dot { width: 9px; height: 9px; border-radius: 50%; border: 1px solid #18181B; }

    .quota-strip {
      margin-top: 6px; padding: 6px 10px; border-radius: var(--radius-sm);
      border: 1.5px solid var(--border); background: var(--world-soft);
      display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.74rem;
    }
    .q-summary { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .q-track { flex: 0 0 84px; height: 8px; border-radius: 999px; border: 1.5px solid var(--border); background: var(--surface); overflow: hidden; }
    .q-fill { height: 100%; background: var(--world-color); width: 0%; transition: width 0.25s ease; }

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
    .options-bar {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 8px; margin-bottom: 10px;
    }
    .opt-field { display: flex; flex-direction: column; gap: 4px; }
    .opt-label { font-size: 0.72rem; font-weight: 800; color: var(--muted); }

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
    .meta {
      font-family: 'JetBrains Mono', monospace; font-size: 0.68rem; color: var(--muted);
      overflow-wrap: anywhere; word-break: break-word;
    }

    .detail-page, .player-box, .catch-card {
      background: var(--surface); border: 1.5px solid var(--border); border-radius: var(--radius);
      box-shadow: var(--shadow); padding: 12px; margin-bottom: 14px;
    }
    .bulk-box {
      border: 1.5px solid var(--border); border-radius: var(--radius-sm);
      background: var(--world-soft); padding: 10px; margin: 10px 0 12px;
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

    video { width: 100%; aspect-ratio: 16/9; background: #000; border-radius: var(--radius-sm); border: 1.5px solid var(--border); }
    .q-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; align-items: center; }
    .q-btn {
      padding: 4px 10px; border-radius: 6px; border: 1.5px solid var(--border);
      background: var(--surface-alt); color: var(--text); font-family: 'JetBrains Mono', monospace;
      font-size: 0.72rem; font-weight: 700; cursor: pointer;
    }
    .q-btn.active { background: var(--world-color); color: var(--world-ink); }

    google-cast-launcher {
      display: inline-block; width: 22px; height: 22px; vertical-align: middle; cursor: pointer;
    }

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
  <div class="lock-screen" id="lockScreen">
    <div class="lock-card">
      <div style="display:flex; align-items:center; gap:8px;">
        <span class="brand-sq"></span>
        <strong style="font-size:1.05rem;">FebCineBox Locked</strong>
      </div>
      <p class="meta" style="font-size:0.75rem;">Enter password to unlock cookies, vaults, and catches.</p>
      <input class="input" type="password" id="lockPassInput" placeholder="Web lock password" autocomplete="off" />
      <button class="btn btn-accent" id="unlockBtn">Unlock</button>
      <div class="meta" id="lockErrorMsg" style="color:#B91C1C;"></div>
    </div>
  </div>

  <header class="topbar">
    <div class="row-top">
      <div style="display:flex; align-items:center; gap:6px;">
        <button class="brand-home-btn" id="brandHomeBtn" title="Return to active vault home">
          <span class="brand-sq"></span>
          <span>FebCineBox</span>
        </button>
        <span class="pill active" id="activeWorldTag" style="padding:2px 8px; font-size:0.7rem;">Main World</span>
      </div>

      <div class="top-right-group">
        <div class="strip" id="worldStrip"></div>
        <button class="btn btn-sm" id="openFavsBtn">★ Favorites (<span id="favCount">0</span>)</button>
        <button class="btn btn-sm" id="themeBtn">Dark</button>
        <button class="btn btn-sm btn-accent" id="openWorldsBtn">+ Worlds</button>
      </div>
    </div>
    <div class="quota-strip">
      <div class="q-summary"><strong id="qWorldName">Main World</strong>: <span id="qStatusText">Checking...</span></div>
      <div class="q-track"><div class="q-fill" id="qFill"></div></div>
      <button class="btn btn-sm" id="checkQuotaBtn">Check Quota</button>
    </div>
  </header>

  <main class="wrap">
    <div id="statusBanner" class="status-banner"></div>

    <section id="tabDiscover">
      <div id="catalogView">
        <div style="display:flex; gap:8px; margin-bottom:8px;">
          <input class="input" id="searchInput" placeholder="Search movies & shows..." />
          <button class="btn btn-accent" id="searchBtn">Search</button>
        </div>

        <div class="options-bar">
          <div class="opt-field">
            <span class="opt-label">Catch TTL</span>
            <select id="defaultTtlSelect" class="input" style="padding:6px 8px; font-size:0.76rem;">
              <option value="20">20 minutes</option>
              <option value="60" selected>1 hour (60m)</option>
              <option value="120">2 hours (120m)</option>
              <option value="180">3 hours (180m)</option>
              <option value="360">6 hours</option>
              <option value="1440">24 hours</option>
            </select>
          </div>
          <div class="opt-field">
            <span class="opt-label">Episode Quality</span>
            <select id="epQualityModeSelect" class="input" style="padding:6px 8px; font-size:0.76rem;">
              <option value="standard" selected>Standard (720p HLS)</option>
              <option value="hq">High Quality (1080p)</option>
            </select>
          </div>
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
            <div id="playerMeta" class="meta">Catch a title first, then play from Catch</div>
          </div>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            <button class="btn btn-sm" id="googleCastBtn" title="Cast current stream to Google Cast">
              <google-cast-launcher></google-cast-launcher> Google Cast
            </button>
            <a id="extPlayerBtn" class="btn btn-sm btn-accent" href="#" target="_blank">External MKV Player</a>
          </div>
        </div>
        <div class="q-row" id="qualityBar"></div>
        <div class="q-row">
          <strong style="font-size:0.74rem;">Subtitles (OS v3 · max 5):</strong>
          <select id="subSelect" class="input" style="max-width:260px; padding:4px 8px; font-size:0.74rem;">
            <option value="">Off</option>
          </select>
        </div>
      </div>
    </section>

    <section id="tabCached" style="display:none;">
      <div class="catch-card" style="background:var(--world-soft);">
        <div class="row-top" style="margin-bottom:6px;">
          <strong style="font-size:0.86rem;">Add-on & Xtream TV Links</strong>
          <div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">
            <button class="btn btn-sm btn-accent" id="copyAddonManifestBtn">Copy Add-on Link</button>
            <button class="btn btn-sm" id="copyXtreamServerBtn">Copy Xtream Server</button>
            <button class="btn btn-sm" id="copyXtreamUserBtn">Copy User</button>
            <button class="btn btn-sm" id="copyXtreamPassBtn">Copy Pass</button>
            <button class="btn btn-sm" id="editXtreamToggleBtn">Edit Xtream</button>
            <div style="display:inline-flex; gap:3px; align-items:center;">
              <button class="btn btn-sm" id="manualLockBtn" title="Lock screen now">Lock</button>
              <button class="btn btn-sm btn-accent" id="addChangeLockBtn" title="Create, change, or remove lock password">+</button>
            </div>
          </div>
        </div>
        <div class="meta">
          Add-on (follows active world only): <strong id="addonManifestLabel"></strong>
        </div>
        <div class="meta" style="margin-top:3px;">
          Xtream Server (HTTPS ON): <strong id="xtreamHostLabel"></strong> · Login: <strong>•••••••• / ••••••••</strong>
        </div>
        <div class="meta" style="margin-top:3px;">
          Lock Status: <strong id="lockStatusBadge">No Lock</strong>
        </div>

        <div id="xtreamEditForm" style="display:none; margin-top:8px; grid-template-columns:1fr 1fr auto; gap:6px; align-items:center;">
          <input class="input" id="xtreamUserInput" placeholder="Username" style="padding:6px 8px; font-size:0.76rem;" />
          <input class="input" type="password" id="xtreamPassInput" placeholder="Password" style="padding:6px 8px; font-size:0.76rem;" />
          <button class="btn btn-sm btn-accent" id="saveXtreamBtn">Save</button>
        </div>

        <div id="webLockForm" style="display:none; margin-top:8px; grid-template-columns:1fr auto auto; gap:6px; align-items:center;">
          <input class="input" type="password" id="newWebLockInput" placeholder="Create or change lock password" style="padding:6px 8px; font-size:0.76rem;" />
          <button class="btn btn-sm btn-accent" id="saveWebLockBtn">Save Lock</button>
          <button class="btn btn-sm" id="disableWebLockBtn">No Lock</button>
        </div>
      </div>

      <h2 style="font-size:1rem; font-weight:800; margin-bottom:10px;">
        Catch in <span id="cachedWorldLabel">Main World</span>
      </h2>
      <div id="cachedList"></div>
    </section>
  </main>

  <nav class="bottom-nav">
    <button class="nav-b active" data-tab="discover">Discover</button>
    <button class="nav-b" data-tab="player">Player</button>
    <button class="nav-b" data-tab="cached">Catch (<span id="cachedCount">0</span>)</button>
  </nav>

  <div class="modal-bg" id="worldsModal">
    <div class="modal">
      <div class="row-top">
        <strong>Cookie Worlds</strong>
        <button class="btn btn-sm" onclick="closeModal('worldsModal')">Close</button>
      </div>
      <div style="display:grid; gap:8px; margin-bottom:14px; padding:10px; border:1.5px solid var(--border); border-radius:var(--radius-sm); background:var(--surface-alt);">
        <strong style="font-size:0.78rem;">Add Cookie World (Cookie cannot be edited after saving)</strong>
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
        <strong style="font-size:0.78rem;">Edit World Name & Color (Cookie Locked)</strong>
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
    let isLockEnabled = ${serverLockActive ? "true" : "false"};
    let state = {
      cookies: [],
      activeCookieId: "world",
      vaultFavorites: {},
      cached: [],
      xtream: { username: "febcinebox", password: "123456" },
      webLockEnabled: ${serverLockActive ? "true" : "false"},
      kvConnected: false
    };
    let catalog = [];
    let activeSeriesDetail = null;
    let shakaPlayer = null;
    let inspectedFavWorld = null;
    let editingWorldId = null;
    let bulkStopFlag = false;
    let quotaReqSeq = 0;
    let currentPlayingStream = { url: "", title: "", poster: "" };

    const getWorld = () => state.cookies.find(c => c.id === state.activeCookieId) || state.cookies[0];
    const closeModal = (id) => document.getElementById(id).classList.remove("open");
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const getLockToken = () => sessionStorage.getItem("fcb_lock_pass") || "";

    window.__onGCastApiAvailable = function(isAvailable) {
      if (!isAvailable || !window.cast || !window.chrome?.cast) return;
      cast.framework.CastContext.getInstance().setOptions({
        receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
        autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED
      });
    };

    document.getElementById("googleCastBtn").onclick = async () => {
      if (!currentPlayingStream.url) {
        setBanner("Load a stream in Player first before casting.", "error");
        return;
      }
      if (!window.cast?.framework) {
        setBanner("Google Cast requires Chrome on desktop/Android with a Cast device on Wi-Fi.", "error");
        return;
      }
      try {
        const ctx = cast.framework.CastContext.getInstance();
        await ctx.requestSession();
        const session = ctx.getCurrentSession();
        if (!session) return;
        const isHls = currentPlayingStream.url.toLowerCase().includes(".m3u8");
        const mediaInfo = new chrome.cast.media.MediaInfo(
          currentPlayingStream.url,
          isHls ? "application/x-mpegurl" : "video/mp4"
        );
        const meta = new chrome.cast.media.GenericMediaMetadata();
        meta.title = currentPlayingStream.title || "FebCineBox";
        if (currentPlayingStream.poster) {
          meta.images = [new chrome.cast.Image(currentPlayingStream.poster)];
        }
        mediaInfo.metadata = meta;
        const req = new chrome.cast.media.LoadRequest(mediaInfo);
        await session.loadMedia(req);
        setBanner(\`Casting "\${currentPlayingStream.title}" to Google Cast.\`, "ok");
      } catch (err) {
        setBanner(\`Cast failed: \${err?.message || err}\`, "error");
      }
    };

    function authHeaders(extra = {}) {
      const h = { ...extra };
      const lp = getLockToken();
      if (lp) h["X-Web-Lock"] = lp;
      return h;
    }

    function setBanner(msg, mode = "loading") {
      const el = document.getElementById("statusBanner");
      if (!msg) { el.className = "status-banner"; el.textContent = ""; return; }
      el.className = \`status-banner show \${mode}\`;
      el.textContent = msg;
    }

    async function copyText(val, label) {
      try {
        await navigator.clipboard.writeText(val);
        setBanner(\`Copied \${label} to clipboard.\`, "ok");
      } catch {
        prompt(\`Copy \${label}:\`, val);
      }
    }

    document.getElementById("copyAddonManifestBtn").onclick = () =>
      copyText(\`\${location.origin}/manifest.json\`, "Single Stremio/Nuvio Add-on Link");
    document.getElementById("copyXtreamServerBtn").onclick = () =>
      copyText(location.host, "Xtream Server Address");
    document.getElementById("copyXtreamUserBtn").onclick = () =>
      copyText(state.xtream?.username || "febcinebox", "Xtream Username");
    document.getElementById("copyXtreamPassBtn").onclick = () =>
      copyText(state.xtream?.password || "123456", "Xtream Password");

    document.getElementById("editXtreamToggleBtn").onclick = () => {
      const form = document.getElementById("xtreamEditForm");
      const isOpen = form.style.display === "grid";
      form.style.display = isOpen ? "none" : "grid";
      if (!isOpen) {
        document.getElementById("xtreamUserInput").value = state.xtream?.username || "febcinebox";
        document.getElementById("xtreamPassInput").value = state.xtream?.password || "123456";
      }
    };

    document.getElementById("saveXtreamBtn").onclick = async () => {
      const username = document.getElementById("xtreamUserInput").value.trim();
      const password = document.getElementById("xtreamPassInput").value.trim();
      if (!username || !password) {
        setBanner("Enter both Xtream username and password.", "error");
        return;
      }
      const res = await fetch("/api/xtream", {
        method: "PUT",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ username, password })
      }).then(r => r.json()).catch(() => null);

      if (res?.ok) {
        state.xtream = res.xtream;
        localStorage.setItem("fcb_local_state", JSON.stringify(state));
        document.getElementById("xtreamUserInput").value = "";
        document.getElementById("xtreamPassInput").value = "";
        document.getElementById("xtreamEditForm").style.display = "none";
        setBanner("Saved Xtream Login (hidden). Use Copy User / Copy Pass to paste on TV.", "ok");
      }
    };

    // "+" button toggles Create / Change / No Lock panel
    document.getElementById("addChangeLockBtn").onclick = () => {
      const f = document.getElementById("webLockForm");
      f.style.display = f.style.display === "grid" ? "none" : "grid";
    };

    // Manual "Lock" button: locks immediately if password is active, otherwise opens "+" setup
    document.getElementById("manualLockBtn").onclick = async () => {
      if (!isLockEnabled) {
        document.getElementById("webLockForm").style.display = "grid";
        document.getElementById("newWebLockInput").focus();
        setBanner("Set a lock password first using the form below.", "loading");
        return;
      }
      sessionStorage.removeItem("fcb_lock_pass");
      document.getElementById("lockPassInput").value = "";
      document.getElementById("lockErrorMsg").textContent = "";
      await ensureUnlocked();
    };

    async function updateLockPassword(password) {
      const res = await fetch("/api/lock/password", {
        method: "PUT",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ password })
      }).then(r => r.json()).catch(() => null);

      if (res?.ok) {
        isLockEnabled = Boolean(res.webLockEnabled);
        state.webLockEnabled = isLockEnabled;
        if (password) sessionStorage.setItem("fcb_lock_pass", password);
        else sessionStorage.removeItem("fcb_lock_pass");
        document.getElementById("newWebLockInput").value = "";
        document.getElementById("webLockForm").style.display = "none";
        applyTheme();
        setBanner(isLockEnabled ? "Lock password saved. Tap Lock anytime to lock." : "No Lock enabled.", "ok");
      } else if (res?.error) {
        setBanner(res.error, "error");
      }
    }

    document.getElementById("saveWebLockBtn").onclick = () => {
      const password = document.getElementById("newWebLockInput").value.trim();
      if (!password) {
        setBanner("Enter a password or tap No Lock to remove lock.", "error");
        return;
      }
      updateLockPassword(password);
    };

    document.getElementById("disableWebLockBtn").onclick = () => updateLockPassword("");

    async function ensureUnlocked() {
      if (!isLockEnabled) return true;
      const saved = getLockToken();
      if (saved) {
        const check = await fetch("/api/lock/status", { headers: authHeaders() })
          .then(r => r.json()).catch(() => null);
        if (check?.unlocked) return true;
      }
      const screen = document.getElementById("lockScreen");
      screen.classList.add("open");
      return await new Promise((resolve) => {
        const submit = async () => {
          const val = document.getElementById("lockPassInput").value.trim();
          const res = await fetch("/api/lock/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: val })
          }).then(r => r.json()).catch(() => null);
          if (res?.ok && res.unlocked) {
            sessionStorage.setItem("fcb_lock_pass", val);
            document.getElementById("lockErrorMsg").textContent = "";
            screen.classList.remove("open");
            resolve(true);
          } else {
            document.getElementById("lockErrorMsg").textContent = res?.error || "Wrong password";
          }
        };
        document.getElementById("unlockBtn").onclick = submit;
        document.getElementById("lockPassInput").onkeydown = (e) => { if (e.key === "Enter") submit(); };
      });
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
      document.getElementById("xtreamHostLabel").textContent = location.host;
      document.getElementById("addonManifestLabel").textContent = \`\${location.origin}/manifest.json\`;
      document.getElementById("lockStatusBadge").textContent = isLockEnabled ? "Password Active" : "No Lock";
    }

    async function refreshQuotaForWorld(worldObj) {
      const target = worldObj || getWorld();
      if (!target) return;
      const seq = ++quotaReqSeq;
      document.getElementById("qWorldName").textContent = target.name;
      document.getElementById("qStatusText").textContent = "Checking...";
      document.getElementById("qFill").style.width = "0%";

      try {
        const res = await fetch("/api/cookies/quota", {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ cookieId: target.id })
        });
        const data = await res.json();
        if (seq !== quotaReqSeq) return;
        const q = data.quota;
        if (!q?.configured) {
          document.getElementById("qStatusText").textContent = "No cookie set";
          document.getElementById("qFill").style.width = "0%";
          return;
        }
        if (!q.healthy) {
          document.getElementById("qStatusText").textContent = q.status || "Check failed";
          document.getElementById("qFill").style.width = "0%";
          return;
        }
        const pct = q.limitGB > 0 ? Math.max(4, Math.min(100, (q.remainingGB / q.limitGB) * 100)) : 100;
        document.getElementById("qStatusText").textContent = q.isVip ? "VIP" : \`\${q.remainingGB} / \${q.limitGB} GB left\`;
        document.getElementById("qFill").style.width = pct + "%";
      } catch {
        if (seq === quotaReqSeq) {
          document.getElementById("qStatusText").textContent = "Check failed";
          document.getElementById("qFill").style.width = "0%";
        }
      }
    }

    document.getElementById("checkQuotaBtn").onclick = () => refreshQuotaForWorld(getWorld());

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

      const unlocked = await ensureUnlocked();
      if (!unlocked) return;

      const localBackup = localStorage.getItem("fcb_local_state");
      if (localBackup) {
        try { state = { ...state, ...JSON.parse(localBackup) }; } catch {}
      }

      try {
        const res = await fetch("/api/state", { headers: authHeaders() });
        if (res.status === 401) {
          sessionStorage.removeItem("fcb_lock_pass");
          return boot();
        }
        const remote = await res.json();
        if (remote?.cookies?.length) {
          state = remote;
          isLockEnabled = Boolean(remote.webLockEnabled);
        }
      } catch {}

      localStorage.setItem("fcb_local_state", JSON.stringify(state));
      renderWorldStrip();
      applyTheme();
      renderCatchList();
      refreshQuotaForWorld(getWorld());
      setInterval(() => {
        if (document.getElementById("tabCached").style.display !== "none") renderCatchList();
      }, 15000);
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
      const nextWorld = getWorld();
      document.getElementById("qWorldName").textContent = nextWorld?.name || "World";
      document.getElementById("qStatusText").textContent = "Checking...";
      document.getElementById("qFill").style.width = "0%";

      localStorage.setItem("fcb_local_state", JSON.stringify(state));
      await fetch("/api/cookies/active", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ activeCookieId: id })
      }).catch(() => {});
      const res = await fetch("/api/state", { headers: authHeaders() }).catch(() => null);
      if (res?.ok) state = await res.json();
      renderWorldStrip();
      applyTheme();
      renderCatalog();
      renderCatchList();
      refreshQuotaForWorld(getWorld());
    }

    async function loadCatalog(endpoint, heading, q = "") {
      document.getElementById("catHeading").textContent = heading;
      const u = new URL("/api/tmdb/catalog", location.origin);
      u.searchParams.set("endpoint", endpoint);
      if (q) u.searchParams.set("q", q);
      const data = await (await fetch(u, { headers: authHeaders() })).json();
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
            <button class="btn btn-sm btn-accent" style="margin-top:auto;">\${item.mediaType === "series" ? "Open Series" : "Catch Movie"}</button>
          </div>
        \`;
        card.querySelector(".star-btn").onclick = () => toggleFav(item);
        card.querySelector(".btn-accent").onclick = () => {
          if (item.mediaType === "series") openSeriesDetailPage(item);
          else catchOnly({ tmdbId: item.tmdbId, mediaType: "movie", title: item.title, poster: item.poster });
        };
        grid.appendChild(card);
      });
    }

    async function openSeriesDetailPage(item) {
      document.getElementById("catalogView").style.display = "none";
      const detail = document.getElementById("seriesDetailView");
      detail.style.display = "block";
      detail.innerHTML = \`<strong>Loading \${item.title} details...</strong>\`;

      const data = await (await fetch(\`/api/tmdb/tv/\${item.tmdbId}\`, { headers: authHeaders() })).json();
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
      const epRes = await (await fetch(\`/api/tmdb/tv/\${activeSeriesDetail.tmdbId}/season/\${seasonNumber}\`, { headers: authHeaders() })).json();
      const episodes = epRes.episodes || [];
      const maxEp = episodes.length || 1;

      const seasonCardsHtml = activeSeriesDetail.seasons.map(s => \`
        <button class="season-card \${s.seasonNumber === seasonNumber ? "active" : ""}" onclick="renderSeriesDetail(\${s.seasonNumber})">
          \${s.poster ? \`<img src="\${s.poster}" loading="lazy">\` : ""}
          <div style="padding:5px; font-weight:800; font-size:0.72rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">\${s.name}</div>
          <div class="meta" style="padding:0 5px 5px;">\${s.episodeCount} eps</div>
        </button>
      \`).join("");

      const epOptions = episodes.map(ep => \`<option value="\${ep.episodeNumber}">E\${String(ep.episodeNumber).padStart(2, "0")}</option>\`).join("");

      const epCardsHtml = episodes.map(ep => \`
        <div class="ep-card">
          \${ep.still ? \`<img class="ep-still" src="\${ep.still}" loading="lazy">\` : ""}
          <div style="padding:8px; display:flex; flex-direction:column; gap:6px; flex:1;">
            <div style="font-weight:800; font-size:0.8rem;">E\${String(ep.episodeNumber).padStart(2, "0")} · \${ep.name}</div>
            <div style="display:flex; gap:5px; margin-top:auto;">
              <button class="btn btn-sm btn-accent" style="flex:1;" onclick="catchOnly({ tmdbId: '\${activeSeriesDetail.tmdbId}', mediaType: 'series', season: \${seasonNumber}, episode: \${ep.episodeNumber}, title: '\${activeSeriesDetail.title.replace(/'/g, "")}', poster: '\${activeSeriesDetail.poster || ""}', prefer1080pSeries: false })">Catch 720p</button>
              <button class="btn btn-sm" onclick="catchOnly({ tmdbId: '\${activeSeriesDetail.tmdbId}', mediaType: 'series', season: \${seasonNumber}, episode: \${ep.episodeNumber}, title: '\${activeSeriesDetail.title.replace(/'/g, "")}', poster: '\${activeSeriesDetail.poster || ""}', prefer1080pSeries: true })">HQ 1080p</button>
            </div>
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

        <div class="bulk-box">
          <div class="row-top" style="margin-bottom:6px;">
            <strong style="font-size:0.8rem;">Bulk Catch Range (4.5s gap between episodes)</strong>
            <button class="btn btn-sm" id="stopBulkBtn" style="display:none;" onclick="bulkStopFlag = true;">Stop Bulk</button>
          </div>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            <span class="meta">From:</span>
            <select id="bulkFromEp" class="input" style="max-width:85px; padding:4px 6px; font-size:0.76rem;">\${epOptions}</select>
            <span class="meta">To:</span>
            <select id="bulkToEp" class="input" style="max-width:85px; padding:4px 6px; font-size:0.76rem;">\${epOptions}</select>
            <select id="bulkQualSelect" class="input" style="max-width:165px; padding:4px 6px; font-size:0.76rem;">
              <option value="standard" selected>720p HLS (Compact ORG)</option>
              <option value="hq">High Quality 1080p</option>
            </select>
            <button class="btn btn-sm btn-accent" onclick="runBulkRangeCatch(\${seasonNumber})">Catch Range</button>
          </div>
        </div>

        <strong style="font-size:0.82rem;">Episodes (Season \${seasonNumber})</strong>
        <div class="ep-grid" style="margin-top:8px;">\${epCardsHtml}</div>
      \`;

      const toSel = document.getElementById("bulkToEp");
      if (toSel && maxEp > 1) toSel.value = String(Math.min(maxEp, 5));
    }
    window.renderSeriesDetail = renderSeriesDetail;

    window.backToCatalog = () => {
      document.getElementById("seriesDetailView").style.display = "none";
      document.getElementById("catalogView").style.display = "block";
    };

    async function catchOnly(payload, silentBanner = false) {
      const w = getWorld();
      const ttlMinutes = Number(document.getElementById("defaultTtlSelect").value) || 60;
      const globalHq = document.getElementById("epQualityModeSelect").value === "hq";
      const prefer1080pSeries =
        payload.prefer1080pSeries !== undefined ? Boolean(payload.prefer1080pSeries) : globalHq;

      const targetLabel = payload.season && payload.episode
        ? \`\${payload.title} S\${String(payload.season).padStart(2, "0")}E\${String(payload.episode).padStart(2, "0")}\`
        : payload.title;

      if (!silentBanner) {
        setBanner(\`Catching "\${targetLabel}" (\${ttlMinutes}m TTL) into \${w.name}...\`, "loading");
      }

      try {
        const res = await fetch("/api/engine/catch", {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ ...payload, cookieId: w.id, ttlMinutes, prefer1080pSeries })
        });
        const data = await res.json();

        if (!data.ok || !data.record?.links?.length) {
          if (!silentBanner) setBanner(data.error || \`No links returned for \${targetLabel}\`, "error");
          return false;
        }

        const st = await fetch("/api/state", { headers: authHeaders() }).then(r => r.json()).catch(() => null);
        if (st?.cookies?.length) {
          state = st;
          localStorage.setItem("fcb_local_state", JSON.stringify(state));
        }
        applyTheme();
        renderCatchList();

        if (!silentBanner) {
          const qSummary = data.record.links.map(l => \`\${l.quality} (\${l.size})\`).join(", ");
          setBanner(\`Cached "\${targetLabel}" [\${qSummary}]. Open Catch tab to play.\`, "ok");
        }
        return true;
      } catch (err) {
        if (!silentBanner) setBanner(\`Request error: \${err.message}\`, "error");
        return false;
      }
    }
    window.catchOnly = catchOnly;

    async function runBulkRangeCatch(seasonNumber) {
      const fromEp = Number(document.getElementById("bulkFromEp").value) || 1;
      const toEp = Number(document.getElementById("bulkToEp").value) || fromEp;
      const start = Math.min(fromEp, toEp);
      const end = Math.max(fromEp, toEp);
      const prefer1080pSeries = document.getElementById("bulkQualSelect").value === "hq";

      bulkStopFlag = false;
      const stopBtn = document.getElementById("stopBulkBtn");
      if (stopBtn) stopBtn.style.display = "inline-block";

      let caughtCount = 0;
      for (let ep = start; ep <= end; ep++) {
        if (bulkStopFlag) {
          setBanner(\`Bulk catch stopped after \${caughtCount} episode(s).\`, "error");
          break;
        }

        setBanner(\`Bulk Catching S\${String(seasonNumber).padStart(2, "0")}E\${String(ep).padStart(2, "0")} (\${ep - start + 1}/\${end - start + 1})...\`, "loading");
        const ok = await catchOnly(
          {
            tmdbId: activeSeriesDetail.tmdbId,
            mediaType: "series",
            season: seasonNumber,
            episode: ep,
            title: activeSeriesDetail.title,
            poster: activeSeriesDetail.poster || "",
            prefer1080pSeries,
          },
          true
        );
        if (ok) caughtCount++;

        if (ep < end && !bulkStopFlag) {
          setBanner(\`Cached E\${String(ep).padStart(2, "0")}. Waiting 4.5s before E\${String(ep + 1).padStart(2, "0")}...\`, "loading");
          await sleep(4500);
        }
      }

      if (stopBtn) stopBtn.style.display = "none";
      if (!bulkStopFlag) {
        setBanner(\`Bulk catch complete: \${caughtCount} episode(s) cached. Go to Catch tab to play.\`, "ok");
      }
    }
    window.runBulkRangeCatch = runBulkRangeCatch;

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
      (rec.subtitles || []).slice(0, 5).forEach(s => {
        const opt = document.createElement("option");
        opt.value = s.url;
        opt.textContent = s.label;
        subSel.appendChild(opt);
      });

      const chosen = rec.links[idx];
      if (!chosen) return;
      currentPlayingStream = { url: chosen.url, title: rec.label, poster: rec.poster || "" };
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

    function formatRemaining(expiresAt) {
      const diffMs = Math.max(0, (expiresAt || 0) - Date.now());
      const totalMins = Math.ceil(diffMs / 60000);
      if (totalMins <= 0) return "Expired";
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      return h > 0 ? \`\${h}h \${m}m left\` : \`\${m}m left\`;
    }

    function renderCatchList() {
      const box = document.getElementById("cachedList");
      const activeList = (state.cached || []).filter(c => (c.expiresAt || 0) > Date.now());
      box.innerHTML = activeList.length ? "" : "<p class='meta'>No active caught links in this Cookie World.</p>";

      activeList.forEach(rec => {
        const card = document.createElement("div");
        card.className = "catch-card";
        const qualities = (rec.links || []).map(l => \`\${l.quality} (\${l.size})\`).join(" · ");
        card.innerHTML = \`
          <div class="row-top" style="margin-bottom:4px;">
            <div>
              <div class="title" style="font-size:0.9rem;">\${rec.label}</div>
              <div class="meta">\${qualities} · TTL: \${formatRemaining(rec.expiresAt)}</div>
            </div>
            <div style="display:flex; gap:6px;">
              <button class="btn btn-sm btn-accent" data-play>Play</button>
              <button class="btn btn-sm" data-del>Delete</button>
            </div>
          </div>
          <div class="q-row" style="margin-top:6px;">
            <span class="meta">Extend TTL:</span>
            <button class="q-btn" data-add="20">+20m</button>
            <button class="q-btn" data-add="60">+1h</button>
            <button class="q-btn" data-add="120">+2h</button>
            <button class="q-btn" data-add="180">+3h</button>
          </div>
        \`;

        card.querySelector("[data-play]").onclick = () => playRecord(rec, 0);

        card.querySelectorAll("[data-add]").forEach(btn => {
          btn.onclick = async () => {
            const addMinutes = Number(btn.dataset.add);
            const res = await fetch("/api/cache/extend", {
              method: "POST",
              headers: authHeaders({ "Content-Type": "application/json" }),
              body: JSON.stringify({ key: rec.key, addMinutes })
            }).then(r => r.json());
            if (res?.ok && res.record) {
              state.cached = state.cached.map(x => x.key === rec.key ? res.record : x);
              localStorage.setItem("fcb_local_state", JSON.stringify(state));
              renderCatchList();
              setBanner(\`Extended "\${rec.label}" by +\${addMinutes}m\`, "ok");
            }
          };
        });

        card.querySelector("[data-del]").onclick = async () => {
          await fetch(\`/api/cache/item?key=\${encodeURIComponent(rec.key)}\`, {
            method: "DELETE",
            headers: authHeaders()
          }).catch(() => {});
          state.cached = state.cached.filter(x => x.key !== rec.key);
          localStorage.setItem("fcb_local_state", JSON.stringify(state));
          applyTheme();
          renderCatchList();
          setBanner(\`Deleted "\${rec.label}" from server KV\`, "ok");
        };

        box.appendChild(card);
      });
    }

    async function toggleFav(item, targetCookieId = null) {
      const wId = targetCookieId || getWorld().id;
      const res = await fetch("/api/favorites/toggle", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ item, cookieId: wId })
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
          <div class="poster">
            \${item.poster ? \`<img src="\${item.poster}">\` : ""}
            <button class="star-btn on" title="Remove from Favorites">★</button>
          </div>
          <div class="card-b">
            <div class="title">\${item.title}</div>
            <div style="display:flex; gap:5px; margin-top:auto;">
              <button class="btn btn-sm \${isCurrent ? "btn-accent" : ""}" style="flex:1;" data-act>\${isCurrent ? "Catch" : "Switch"}</button>
              <button class="btn btn-sm" data-rem>Remove</button>
            </div>
          </div>
        \`;
        const removeFav = async () => {
          await toggleFav(item, targetW.id);
          renderFavModal();
        };
        card.querySelector(".star-btn").onclick = removeFav;
        card.querySelector("[data-rem]").onclick = removeFav;
        card.querySelector("[data-act]").onclick = async () => {
          if (!isCurrent) {
            await switchWorld(targetW.id);
            renderFavModal();
          } else {
            closeModal("favsModal");
            if (item.mediaType === "series") openSeriesDetailPage(item);
            else catchOnly({ tmdbId: item.tmdbId, mediaType: "movie", title: item.title, poster: item.poster });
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
        headers: authHeaders({ "Content-Type": "application/json" }),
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

    window.deleteWorld = async (id) => {
      if (state.cookies.length <= 1) {
        setBanner("At least one Cookie World must remain.", "error");
        return;
      }
      const next = state.cookies.filter(c => c.id !== id);
      const nextActive = state.activeCookieId === id ? next[0].id : state.activeCookieId;
      await fetch("/api/cookies", {
        method: "PUT",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ cookies: next })
      }).catch(() => {});
      state.cookies = next;
      state.activeCookieId = nextActive;
      localStorage.setItem("fcb_local_state", JSON.stringify(state));
      await switchWorld(state.activeCookieId);
      renderWorldsList();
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
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ cookieId: editingWorldId, name: target.name, color: target.color })
      }).catch(() => {});

      localStorage.setItem("fcb_local_state", JSON.stringify(state));
      document.getElementById("editWorldBox").style.display = "none";
      renderWorldStrip();
      renderWorldsList();
      applyTheme();
      if (target.id === state.activeCookieId) {
        document.getElementById("qWorldName").textContent = target.name;
      }
    };

    function renderWorldsList() {
      const box = document.getElementById("worldsList");
      box.innerHTML = state.cookies.map(w => \`
        <div class="drawer" style="margin-bottom:8px; padding:8px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
            <span class="dot" style="background:\${w.color}; width:12px; height:12px;"></span>
            <strong>\${w.name}</strong>
            <button class="btn btn-sm" onclick="startEditWorld('\${w.id}')">Edit</button>
            <button class="btn btn-sm" onclick="deleteWorld('\${w.id}')">Delete</button>
            <span class="meta">(Cookie: \${w.uiCookie ? "•••••••• Locked" : "Empty"})</span>
          </div>
          <button class="btn btn-sm btn-accent" onclick="switchWorld('\${w.id}'); closeModal('worldsModal');">Use</button>
        </div>
      \`).join("");
    }

    function switchTab(t) {
      document.getElementById("tabDiscover").style.display = t === "discover" ? "block" : "none";
      document.getElementById("tabPlayer").style.display = t === "player" ? "block" : "none";
      document.getElementById("tabCached").style.display = t === "cached" ? "block" : "none";
      if (t === "cached") renderCatchList();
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
