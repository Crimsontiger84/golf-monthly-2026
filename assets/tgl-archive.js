/**
 * Fairway 2026 — Archive Home (#/, #/archive), Today's Lead (#/lead/<id>),
 * TGL·WTGL League Panel & Article Detail (#/tgl/article/<id>), Official Capture Lightbox
 * - Uses relative paths (./data/...) compatible with GitHub Pages subpaths
 * - Strict TGL image rule: ZERO AI illustrations on TGL/WTGL cards (YouTube thumbs, press photos, or official captures only)
 * - In-place youtube-nocookie lite-embed (single active player across entire page)
 */
(function (global) {
  'use strict';

  const { STRINGS, pickText, hostLabel } = global.FairwayI18n;
  const ARCHIVE_PAGE_SIZE = 24;
  const OFFICIAL_CAPTURE_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

  const tglCache = {
    loaded: false,
    loadingPromise: null,
    status: null,
    index: null,
    standings: null,
    schedule: null,
    archiveRaw: [],
    tglItems: [],
    matchHighlightMap: new Map(),
    matchMediaImageMap: new Map(),
    screenshots: [],
    unavailableVideoIds: new Set(),
  };

  const leadCache = {
    loaded: false,
    loadingPromise: null,
    latestId: null,
    items: [],
    latest: null,
  };

  const viewState = {
    archiveSearch: '',
    archiveType: 'all',   // all | article | event | video
    archiveTour: 'all',   // all | PGA | LPGA | KPGA | KLPGA | TGL | WTGL
    archiveYear: 'all',   // all | YYYY
    archiveMonth: 'all',  // all | YYYY-MM
    archiveLimit: ARCHIVE_PAGE_SIZE,
    archiveVideoLimit: 12,
    drawerOpen: false,
    tglShowAllSchedule: false,

    lastListHash: '#/',
    lastListScrollY: 0,
    pendingRestoreHash: null,
  };

  function resetArchiveFilters() {
    viewState.archiveSearch = '';
    viewState.archiveType = 'all';
    viewState.archiveTour = 'all';
    viewState.archiveYear = 'all';
    viewState.archiveMonth = 'all';
    viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
    viewState.archiveVideoLimit = 12;
    viewState.drawerOpen = false;
    viewState.tglShowAllSchedule = false;
    viewState.pendingRestoreHash = null;
  }

  const TEAM_KO_MAP = [
    [/Motor City Golf Club/gi, '모터 시티'],
    [/Los Angeles Golf Club/gi, '로스앤젤레스'],
    [/Atlanta Drive(?: Golf Club| GC)?/gi, '애틀랜타 드라이브'],
    [/New York Golf Club/gi, '뉴욕 골프 클럽'],
    [/The Bay Golf Club/gi, '더 베이 골프 클럽'],
    [/Jupiter Links(?: Golf Club| GC)?/gi, '주피터 링크스'],
    [/Boston Common Golf/gi, '보스턴 커먼'],
    [/\bMotor City\b/gi, '모터 시티'],
    [/\bLos Angeles\b/gi, '로스앤젤레스'],
    [/\bBoston Common\b/gi, '보스턴 커먼'],
    [/\bNew York\b/gi, '뉴욕 골프 클럽'],
    [/\bThe Bay\b/gi, '더 베이 골프 클럽'],
  ];

  function localizeTeamName(name, lang) {
    if (lang !== 'ko') return String(name || '');
    let out = String(name || '');
    for (const [rx, ko] of TEAM_KO_MAP) {
      if (rx.test(out)) {
        out = out.replace(rx, ko);
        break;
      }
    }
    return out;
  }

  function localizeTeamsInText(text, lang) {
    if (lang !== 'ko' || !text) return String(text || '');
    let out = String(text);
    for (const [rx, ko] of TEAM_KO_MAP) {
      out = out.replace(rx, ko);
    }
    return out;
  }

  function formatLeadDate(dateStr, lang) {
    const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(dateStr || '');
    const y = Number(m[1]);
    const mon = Number(m[2]);
    const day = Number(m[3]);
    if (lang === 'en') {
      const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      return `${names[mon - 1] || mon} ${day}, ${y}`;
    }
    return `${y}년 ${mon}월 ${day}일`;
  }

  function pickClosestLeagueVideoId(league, targetIso) {
    const targetTs = parseTs(targetIso);
    const candidates = tglCache.tglItems.filter(
      (it) => it.rawType === 'video' && it.tour === league && it.videoId && !isUnavailableVideoId(it.videoId)
    );
    if (!candidates.length) return null;
    if (!targetTs) return candidates[0].videoId;
    let best = candidates[0];
    let bestDiff = Math.abs(parseTs(best.publishedAt) - targetTs);
    for (let i = 1; i < candidates.length; i += 1) {
      const diff = Math.abs(parseTs(candidates[i].publishedAt) - targetTs);
      if (diff < bestDiff) {
        best = candidates[i];
        bestDiff = diff;
      }
    }
    return best.videoId;
  }

  let lightboxBound = false;

  function isUnavailableVideoId(vid) {
    if (!vid || typeof vid !== 'string') return false;
    return tglCache.unavailableVideoIds.has(vid.trim());
  }

  function extractYoutubeIdFromUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const m = url.match(/(?:i\.ytimg\.com|img\.youtube\.com)\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\//i);
    return m ? m[1] : '';
  }

  function isBlockedOfficialUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return /^https?:\/\/(www\.)?(tglgolf|wtglgolf)\.com(\/|$)/i.test(url.trim());
  }

  function isBlockedArticleUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return /^https?:\/\/(www\.)?(tglgolf|wtglgolf)\.com\/articles(\/|$)/i.test(url.trim());
  }

  function buildTglArticleHash(rawId) {
    return `#/tgl/article/${encodeURIComponent(rawId)}`;
  }

  function resolveRefHref(refId) {
    if (!refId || typeof refId !== 'string') return '#/';
    const id = refId.trim();
    if (id.startsWith('art-')) {
      return buildTglArticleHash(id);
    }
    const ymMatch = id.match(/^(\d{4}-\d{2})-/);
    if (ymMatch) {
      return `#/${ymMatch[1]}/article/${encodeURIComponent(id)}`;
    }
    return '#/';
  }

  function rememberListPosition() {
    const h = (window.location.hash || '#/').toLowerCase();
    if (!h.startsWith('#/tgl/article/') && !h.startsWith('#/lead/') && !/\/article\//.test(h)) {
      viewState.lastListHash = window.location.hash || '#/';
      viewState.lastListScrollY = window.scrollY || document.documentElement.scrollTop || 0;
    }
  }

  function restoreListScrollIfNeeded() {
    if (viewState.pendingRestoreHash) {
      const y = viewState.lastListScrollY || 0;
      viewState.pendingRestoreHash = null;
      requestAnimationFrame(() => {
        window.scrollTo({ top: y, behavior: 'instant' });
      });
      return true;
    }
    return false;
  }

  function escapeHtml(strVal) {
    return String(strVal ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function wrapScoresInEscapedText(escapedText) {
    return String(escapedText || '').replace(
      /(^|[\s(·,])(\d{1,2}-\d{1,2})(?=[\s).,·으로에서와과의승패]|$)/g,
      '$1<span class="score">$2</span>'
    );
  }

  function wrapScoresInHtml(htmlStr) {
    return String(htmlStr || '').replace(/(<[^>]+>)|([^<]+)/g, (match, tag, text) => {
      if (tag) return tag;
      return wrapScoresInEscapedText(text);
    });
  }

  function str(lang, key) {
    return STRINGS[lang]?.[key] ?? STRINGS.ko[key];
  }

  function resolveRel(path) {
    if (!path) return '';
    if (/^(https?:|data:|\/|\.\.?\/)/i.test(path)) return path;
    return `./${path}`;
  }

  function buildMobileWebp(src) {
    if (!src || !/assets\/img\/.*\.webp(\?.*)?$/i.test(src) || /-800\.webp(\?.*)?$/i.test(src)) {
      return src;
    }
    return src.replace(/\.webp(\?.*)?$/i, '-800.webp$1');
  }

  function extractHHMM(isoStr) {
    if (!isoStr) return '--:--';
    const m = String(isoStr).match(/T(\d{2}:\d{2})/);
    return m ? m[1] : '--:--';
  }

  function formatUpdatedLabel(isoStr) {
    if (!isoStr) return '';
    const m = String(isoStr).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
    return m ? `${m[1]} ${m[2]} KST` : String(isoStr).slice(0, 16);
  }

  function formatDateOnly(iso) {
    if (!iso) return '';
    return String(iso).slice(0, 10);
  }

  function formatMonthHeading(ym, lang) {
    const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return ym;
    const y = m[1];
    const mon = Number(m[2]);
    if (lang === 'en') {
      const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${names[mon - 1] || mon} ${y}`;
    }
    return `${y}년 ${mon}월`;
  }

  function tourKey(tour) {
    const t = String(tour || '').toLowerCase();
    return ['pga', 'lpga', 'kpga', 'klpga', 'tgl', 'wtgl'].includes(t) ? t : 'editorial';
  }

  function parseTs(iso) {
    const ts = Date.parse(iso || '');
    return Number.isFinite(ts) ? ts : 0;
  }

  // =========================================================================
  // Lightbox Modal for Official Site Captures
  // =========================================================================
  function bindLightbox() {
    if (lightboxBound) return;
    lightboxBound = true;
    const overlay = document.getElementById('screenshot-lightbox');
    if (!overlay) return;
    const closeBtn = document.getElementById('lightbox-close-btn');
    const backdrop = document.getElementById('lightbox-backdrop');
    const close = () => {
      overlay.classList.add('hidden');
      document.body.style.overflow = '';
    };
    if (closeBtn) closeBtn.addEventListener('click', close);
    if (backdrop) backdrop.addEventListener('click', close);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !overlay.classList.contains('hidden')) {
        close();
      }
    });
  }

  function openScreenshotLightbox(shot, lang) {
    bindLightbox();
    const overlay = document.getElementById('screenshot-lightbox');
    const img = document.getElementById('lightbox-img');
    const titleEl = document.getElementById('lightbox-title');
    const capEl = document.getElementById('lightbox-caption');
    const linkEl = document.getElementById('lightbox-source-link');
    if (!overlay || !img) return;

    const league = (shot.league || 'TGL').toUpperCase();
    const pageNames = str(lang, 'tglPageNames') || {};
    const pageLabel = pageNames[shot.page] || shot.page || '';
    const hhmm = extractHHMM(shot.captured_at);
    const credit = str(lang, 'tglCaptureCredit')(league, hhmm);

    titleEl.textContent = `${league} · ${pageLabel}`;
    img.src = resolveRel(shot.path);
    img.alt = `${league} ${pageLabel} (${credit})`;
    capEl.textContent = credit;
    linkEl.href = shot.source_url || '#';
    linkEl.textContent = str(lang, 'tglOpenOfficial');
    linkEl.classList.toggle('hidden', !shot.source_url);

    overlay.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  // =========================================================================
  // Data Loaders: Lead (./data/lead/**) & TGL (./data/tgl/**)
  // =========================================================================
  async function loadLeadData(fetchJson) {
    if (leadCache.loaded) return leadCache;
    if (leadCache.loadingPromise) return leadCache.loadingPromise;

    leadCache.loadingPromise = (async () => {
      try {
        const idx = await fetchJson('./data/lead/index.json');
        const months = Array.isArray(idx?.months) ? idx.months : [];
        const latestId = typeof idx?.latest === 'string' ? idx.latest : null;
        const docs = await Promise.all(
          months.map((ym) => fetchJson(`./data/lead/${ym}.json`).catch(() => null))
        );
        const items = [];
        docs.forEach((doc) => {
          if (doc && Array.isArray(doc.items)) {
            doc.items.forEach((it) => {
              if (it && it.id) items.push(it);
            });
          }
        });
        items.sort((a, b) => String(b.published_at || b.date || '').localeCompare(String(a.published_at || a.date || '')));
        leadCache.latestId = latestId;
        leadCache.items = items;
        leadCache.latest = (latestId && items.find((i) => i.id === latestId)) || items[0] || null;
      } catch (_) {
        leadCache.latestId = null;
        leadCache.items = [];
        leadCache.latest = null;
      }
      leadCache.loaded = true;
      return leadCache;
    })();

    return leadCache.loadingPromise;
  }

  function normalizeMediaImage(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const url = typeof raw.url === 'string' ? raw.url.trim() : '';
    if (!/^https:\/\//i.test(url) || /github\.io/i.test(url)) return null;
    const ytId = extractYoutubeIdFromUrl(url);
    if (ytId && isUnavailableVideoId(ytId)) return null;
    const link = typeof raw.link === 'string' && /^https?:\/\//i.test(raw.link.trim()) ? raw.link.trim() : '';
    const credit = typeof raw.credit === 'string' && raw.credit.trim()
      ? raw.credit.trim()
      : (typeof hostLabel === 'function' ? hostLabel(link || url) : '');
    return { url, credit, link };
  }

  async function loadTglData(fetchJson, externalUnavailableSet) {
    if (tglCache.loaded) return tglCache;
    if (tglCache.loadingPromise) return tglCache.loadingPromise;

    tglCache.loadingPromise = (async () => {
      const safe = (p) => fetchJson(p).catch(() => null);
      const needsUnavailableFetch = !(externalUnavailableSet instanceof Set);
      const [status, index, standings, schedule, unavailableData] = await Promise.all([
        safe('./data/tgl/status.json'),
        safe('./data/tgl/index.json'),
        safe('./data/tgl/standings.json'),
        safe('./data/tgl/schedule.json'),
        needsUnavailableFetch ? safe('./data/tgl/unavailable.json') : Promise.resolve(null),
      ]);

      if (externalUnavailableSet instanceof Set) {
        tglCache.unavailableVideoIds = externalUnavailableSet;
      } else {
        const ids = Array.isArray(unavailableData?.video_ids) ? unavailableData.video_ids : [];
        tglCache.unavailableVideoIds = new Set(
          ids.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim())
        );
      }

      tglCache.status = status;
      tglCache.index = index;
      tglCache.standings = standings;
      tglCache.schedule = schedule;
      tglCache.screenshots = Array.isArray(status?.screenshots) ? status.screenshots : [];

      const months = Array.isArray(index?.months) ? index.months.map((m) => m.month) : [];
      const fetched = await Promise.all(
        months.map(async (ym) => {
          const data = await safe(`./data/tgl/archive/${ym}.json`);
          return { ym, items: Array.isArray(data?.items) ? data.items : [] };
        })
      );
      tglCache.archiveRaw = fetched;

      const highlightMap = new Map();
      const mediaImageMap = new Map();
      const allRawItems = [];
      fetched.forEach(({ ym, items }) => {
        items.forEach((it) => {
          if (it.type === 'video' && isUnavailableVideoId(it.video_id)) return;
          allRawItems.push({ ym, it });
          if (it.type === 'video' && it.match_ref && it.video_id) {
            const existing = highlightMap.get(it.match_ref);
            const isHl = /highlight|하이라이트/i.test(it.title || '');
            if (!existing || (isHl && !existing.isHl)) {
              highlightMap.set(it.match_ref, {
                youtube_id: it.video_id,
                title: it.title || '',
                channel: it.source_name || it.league || 'TGL',
                isHl,
              });
            }
          }
          if (it.type === 'article' && it.match_ref && it.media_image) {
            const mi = normalizeMediaImage(it.media_image);
            if (mi && !mediaImageMap.has(it.match_ref)) {
              mediaImageMap.set(it.match_ref, mi);
            }
          }
        });
      });
      tglCache.matchHighlightMap = highlightMap;
      tglCache.matchMediaImageMap = mediaImageMap;

      const normalized = allRawItems.map(({ ym, it }) => {
        const league = String(it.league || 'TGL').toUpperCase();
        const dateStr = formatDateOnly(it.published_at) || `${ym}-01`;
        const year = dateStr.slice(0, 4) || ym.slice(0, 4);
        const mappedType = it.type === 'match' ? 'event' : (it.type === 'video' ? 'video' : 'article');
        const isArticle = it.type === 'article';
        const isVideo = it.type === 'video';
        const safeVideoId = it.video_id && !isUnavailableVideoId(it.video_id) ? it.video_id : null;
        const linkedHl = it.type === 'match' ? highlightMap.get(it.id) : null;

        let cardUrl = '';
        let isInternal = false;
        if (isArticle) {
          cardUrl = buildTglArticleHash(it.id);
          isInternal = true;
        } else if (isVideo && safeVideoId) {
          cardUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(safeVideoId)}`;
        } else if (it.type === 'match' && linkedHl && linkedHl.youtube_id) {
          cardUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(linkedHl.youtube_id)}`;
        } else if (it.source_url && !isBlockedOfficialUrl(it.source_url)) {
          cardUrl = it.source_url;
        }

        const safeReadUrl =
          typeof it.read_url === 'string' && /^https?:\/\//i.test(it.read_url.trim()) && !isBlockedOfficialUrl(it.read_url)
            ? it.read_url.trim()
            : null;

        const rawTitle = typeof it.title === 'string' ? it.title.trim() : '';
        const rawHeadlineKo = typeof it.headline_ko === 'string' ? it.headline_ko.trim() : '';
        const hasKoHeadline = Boolean(rawHeadlineKo && rawHeadlineKo !== rawTitle);

        return {
          id: `tgl-${it.id}`,
          rawId: it.id,
          origin: 'tgl',
          rawType: it.type,
          kind: it.kind || null,
          type: mappedType,
          tour: league,
          year,
          month: ym,
          date: dateStr,
          publishedAt: it.published_at || `${dateStr}T00:00:00+09:00`,
          title: { ko: rawHeadlineKo || rawTitle, en: rawTitle },
          originalTitle: rawTitle,
          hasKoHeadline,
          summary: { ko: it.summary_ko || '', en: it.summary_en || '' },
          dek: { ko: it.dek_ko || '', en: it.dek_en || '' },
          body: { ko: it.body_ko || '', en: it.body_en || '' },
          readMin: typeof it.read_min === 'number' ? it.read_min : null,
          readUrl: safeReadUrl,
          sources: Array.isArray(it.sources) ? it.sources : [],
          vocab: Array.isArray(it.vocab) && it.vocab.length ? it.vocab : null,
          videoId: safeVideoId,
          channel: it.source_name || league,
          matchRef: it.match_ref || null,
          matchData: it.match || null,
          mediaImage: normalizeMediaImage(it.media_image),
          sourceName: it.source_name || league,
          sourceUrl: cardUrl,
          isInternalLink: isInternal,
        };
      });

      normalized.sort((a, b) => String(b.publishedAt || b.date).localeCompare(String(a.publishedAt || a.date)));
      tglCache.tglItems = normalized;
      tglCache.loaded = true;
      return tglCache;
    })();

    return tglCache.loadingPromise;
  }

  // =========================================================================
  // TGL/WTGL 4-Tier Media Priority Resolver (Zero AI Illustrations)
  // =========================================================================
  function pickOfficialCapture(league, targetIso, preferredPages, maxDiffMs = null) {
    const targetTs = parseTs(targetIso);
    let shots = tglCache.screenshots.filter(
      (s) => s && s.path && String(s.league || '').toUpperCase() === String(league || '').toUpperCase()
    );
    if (!shots.length) return { primary: null, fallback: null };

    const byLatest = [...shots].sort((a, b) => parseTs(b.captured_at) - parseTs(a.captured_at));
    const latest = byLatest[0];

    if (typeof maxDiffMs === 'number' && Number.isFinite(maxDiffMs)) {
      if (!targetTs) return { primary: null, fallback: null };
      shots = shots.filter((s) => {
        const capTs = parseTs(s.captured_at);
        return capTs > 0 && Math.abs(capTs - targetTs) <= maxDiffMs;
      });
      if (!shots.length) return { primary: null, fallback: null };
    }

    let pool = [];
    for (const p of preferredPages) {
      const matched = shots.filter((s) => s.page === p);
      if (matched.length) {
        pool = matched;
        break;
      }
    }
    if (!pool.length) pool = shots;

    let best = pool[0];
    let bestDiff = Math.abs(parseTs(best.captured_at) - targetTs);
    for (let i = 1; i < pool.length; i += 1) {
      const diff = Math.abs(parseTs(pool[i].captured_at) - targetTs);
      if (diff < bestDiff) {
        best = pool[i];
        bestDiff = diff;
      }
    }
    return { primary: best, fallback: latest && latest.path !== best.path ? latest : null };
  }

  function resolveTglMedia(item) {
    const isMatch = item.rawType === 'match';
    const preferredPages = isMatch ? ['results', 'schedule', 'home'] : ['home', 'results', 'schedule'];

    const recentCap = pickOfficialCapture(item.tour, item.publishedAt, preferredPages, OFFICIAL_CAPTURE_MAX_AGE_MS);
    if (recentCap && recentCap.primary) {
      return { kind: 'official', capture: recentCap };
    }

    if (item.videoId && !isUnavailableVideoId(item.videoId)) {
      return {
        kind: 'youtube',
        video: {
          youtube_id: item.videoId,
          title: item.originalTitle || '',
          channel: item.channel || item.tour,
        },
      };
    }
    const hlKey = isMatch ? item.rawId : item.matchRef;
    const linkedHl = hlKey ? tglCache.matchHighlightMap.get(hlKey) : null;
    if (linkedHl && linkedHl.youtube_id && !isUnavailableVideoId(linkedHl.youtube_id)) {
      return { kind: 'youtube', video: linkedHl };
    }

    const anyCap = pickOfficialCapture(item.tour, item.publishedAt, preferredPages, null);
    const pressImg = item.mediaImage || (isMatch ? tglCache.matchMediaImageMap.get(item.rawId) : null);
    if (pressImg && pressImg.url) {
      return {
        kind: 'press',
        mediaImage: pressImg,
        fallbackCapture: anyCap && anyCap.primary ? anyCap : null,
      };
    }

    if (anyCap && anyCap.primary) {
      return { kind: 'official', capture: anyCap };
    }

    return { kind: 'none' };
  }

  // =========================================================================
  // Shared Interactions (YouTube Lite-Embed, Press/Official Image Fallbacks, Lead Image)
  // =========================================================================
  function bindCardInteractions(root, lang, ctx) {
    if (!root) return;
    if (typeof ctx.bindYoutubePlayers === 'function') {
      ctx.bindYoutubePlayers(root);
    }

    // Lead YouTube maxresdefault -> hqdefault fallback (error OR 120px gray placeholder)
    root.querySelectorAll('img.lead-hero-img[data-yt-fallback]').forEach((img) => {
      const swapToHq = () => {
        if (img.dataset.ytFallbackApplied) return;
        img.dataset.ytFallbackApplied = '1';
        img.src = img.dataset.ytFallback;
      };
      img.addEventListener('error', swapToHq);
      img.addEventListener('load', () => {
        if (img.naturalWidth > 0 && img.naturalWidth <= 120) {
          swapToHq();
        }
      });
      if (img.complete && (img.naturalWidth === 0 || img.naturalWidth <= 120)) {
        swapToHq();
      }
    });

    const bindOfficialThumb = (img) => {
      if (img.dataset.officialBound) return;
      img.dataset.officialBound = '1';
      img.addEventListener('error', () => {
        const fb = img.dataset.fallbackCapture || '';
        if (fb && !img.dataset.triedFallback) {
          img.dataset.triedFallback = '1';
          img.src = fb;
          return;
        }
        const fig = img.closest('.article-hero-figure');
        if (fig) {
          fig.remove();
          return;
        }
        img.remove();
      });
      if (img.dataset.shot) {
        img.addEventListener('click', (e) => {
          if (img.closest('a.arc-row-link')) return;
          e.preventDefault();
          try {
            const shot = JSON.parse(decodeURIComponent(img.dataset.shot || ''));
            if (shot && shot.path) openScreenshotLightbox(shot, lang);
          } catch (_) {}
        });
      }
    };

    root.querySelectorAll('img.tgl-official-thumb').forEach(bindOfficialThumb);

    root.querySelectorAll('img.tgl-press-thumb').forEach((img) => {
      img.addEventListener('error', () => {
        if (img.dataset.pressFallbackApplied) return;
        img.dataset.pressFallbackApplied = '1';

        const ytFb = img.dataset.fallbackYt || '';
        if (ytFb) {
          img.removeAttribute('referrerpolicy');
          img.classList.remove('tgl-press-thumb');
          img.src = ytFb;
          return;
        }

        let fbObj = null;
        try {
          if (img.dataset.fallbackCaptureJson) {
            fbObj = JSON.parse(decodeURIComponent(img.dataset.fallbackCaptureJson));
          }
        } catch (_) {}

        if (fbObj && fbObj.primary && fbObj.primary.path) {
          const primary = fbObj.primary;
          const fallback = fbObj.fallback;
          const lg = String(primary.league || 'TGL').toUpperCase();
          const hhmm = extractHHMM(primary.captured_at);
          img.removeAttribute('referrerpolicy');
          img.classList.remove('tgl-press-thumb');
          img.classList.add('tgl-official-thumb');
          img.dataset.shot = encodeURIComponent(JSON.stringify(primary));
          img.dataset.fallbackCapture = fallback ? resolveRel(fallback.path) : '';
          img.src = resolveRel(primary.path);
          img.alt = `${lg} official capture`;

          const fig = img.closest('.article-hero-figure');
          if (fig) {
            const capEl = fig.querySelector('.article-hero-caption');
            if (capEl) capEl.textContent = str(lang, 'tglCaptureCredit')(lg, hhmm);
          }
          bindOfficialThumb(img);
          return;
        }

        const fig = img.closest('.article-hero-figure');
        if (fig) {
          fig.remove();
          return;
        }
        img.remove();
      });
    });

    root.querySelectorAll('img.fw-archive-thumb').forEach((img) => {
      img.addEventListener('error', () => {
        if (!img.dataset.triedFull && /-800\.webp/i.test(img.src)) {
          img.dataset.triedFull = '1';
          img.src = img.src.replace(/-800\.webp/i, '.webp');
          return;
        }
        img.remove();
      });
    });

    root.querySelectorAll('a[data-tgl-nav="1"]').forEach((a) => {
      a.addEventListener('click', () => {
        rememberListPosition();
      });
    });
  }

  // =========================================================================
  // Unified Archive Items Builder (Fairway + TGL/WTGL + Past Lead Articles)
  // =========================================================================
  function buildUnifiedArchiveItems(ctx) {
    const items = [];
    const seenVideos = new Set();

    const monthKeys = Object.keys(ctx.monthCache || {});
    const artKeys = Object.keys(ctx.articlesCache || {});
    const allYm = Array.from(new Set([...monthKeys, ...artKeys])).sort((a, b) => b.localeCompare(a));

    allYm.forEach((ym) => {
      const mData = ctx.monthCache[ym];
      const aData = ctx.articlesCache[ym];
      const year = ym.slice(0, 4);

      if (aData && Array.isArray(aData.articles)) {
        aData.articles.forEach((art) => {
          const firstSource = Array.isArray(art.sources) && art.sources[0] ? art.sources[0] : null;
          items.push({
            id: `fw-art-${ym}-${art.id}`,
            rawId: art.id,
            origin: 'fairway',
            type: 'article',
            tour: art.tour || 'EDITORIAL',
            year,
            month: ym,
            date: art.date || `${ym}-28`,
            publishedAt: `${art.date || `${ym}-28`}T12:00:00+09:00`,
            title: art.title,
            summary: art.dek,
            image: art.hero?.src || '',
            alt: art.hero?.alt || art.title,
            sourceName: firstSource ? firstSource.outlet : (ctx.lang === 'en' ? 'Fairway 2026' : '페어웨이 2026'),
            sourceUrl: `#/${ym}/article/${encodeURIComponent(art.id)}`,
            isInternalLink: true,
          });
        });
      }

      if (mData && Array.isArray(mData.events)) {
        mData.events.forEach((ev) => {
          if (ev.verified !== true) return;
          const dateStr = ev.end || ev.start || `${ym}-15`;
          const sourceUrl = (Array.isArray(ev.sources) && ev.sources[0]) || '#';
          let sourceHost = ev.tour || 'Tour';
          try { sourceHost = new URL(sourceUrl).hostname.replace(/^www\./, ''); } catch (_) {}

          items.push({
            id: `fw-ev-${ev.id}`,
            rawId: ev.id,
            origin: 'fairway',
            type: 'event',
            tour: ev.tour || 'PGA',
            year,
            month: ym,
            date: dateStr,
            publishedAt: `${dateStr}T10:00:00+09:00`,
            title: ev.name,
            summary: ev.notes,
            eventData: ev,
            sourceName: sourceHost,
            sourceUrl,
            isInternalLink: false,
          });

          if (ev.video && ev.video.youtube_id && !isUnavailableVideoId(ev.video.youtube_id) && !seenVideos.has(ev.video.youtube_id)) {
            seenVideos.add(ev.video.youtube_id);
            items.push({
              id: `fw-vid-${ev.id}`,
              rawId: ev.video.youtube_id,
              origin: 'fairway',
              type: 'video',
              tour: ev.tour || 'PGA',
              year,
              month: ym,
              date: dateStr,
              publishedAt: `${dateStr}T11:00:00+09:00`,
              title: {
                ko: `${pickText(ev.name, 'ko')} 공식 하이라이트`,
                en: `${pickText(ev.name, 'en') || ev.video.title} Official Highlights`,
              },
              summary: {
                ko: ev.video.title || pickText(ev.notes, 'ko'),
                en: ev.video.title || pickText(ev.notes, 'en'),
              },
              videoId: ev.video.youtube_id,
              channel: ev.video.channel || 'YouTube',
              sourceName: ev.video.channel || 'YouTube',
              sourceUrl: ev.video.url || `https://www.youtube.com/watch?v=${ev.video.youtube_id}`,
              isInternalLink: false,
            });
          }
        });
      }
    });

    // TGL/WTGL items
    tglCache.tglItems.forEach((it) => {
      if (it.videoId) seenVideos.add(it.videoId);
      items.push(it);
    });

    // Past Lead articles (excluding latest, which is displayed at the top of Archive Home)
    leadCache.items.forEach((ld) => {
      if (!ld || !ld.id || ld.id === leadCache.latestId) return;
      const dateStr = ld.date || formatDateOnly(ld.published_at) || '2026-12-01';
      const ym = dateStr.slice(0, 7);
      const year = dateStr.slice(0, 4);
      items.push({
        id: `lead-item-${ld.id}`,
        rawId: ld.id,
        origin: 'lead',
        type: 'article',
        tour: 'LEAD',
        year,
        month: ym,
        date: dateStr,
        publishedAt: ld.published_at || `${dateStr}T11:30:00+09:00`,
        title: ld.title,
        summary: ld.dek,
        leadImage: ld.image || null,
        sourceName: ctx.lang === 'en' ? 'Fairway 2026' : '페어웨이 2026',
        sourceUrl: `#/lead/${encodeURIComponent(ld.id)}`,
        isInternalLink: true,
      });
    });

    items.sort((a, b) => String(b.publishedAt || b.date).localeCompare(String(a.publishedAt || a.date)));
    return items;
  }

  function itemMatchesQuery(item, qLower, ctx) {
    if (!qLower) return true;
    const wNames = [];
    if (item.eventData) {
      const ids = [item.eventData.winner_id, ...(item.eventData.co_winner_ids || [])].filter(Boolean);
      ids.forEach((id) => {
        const p = ctx.playerMap[id];
        if (p) wNames.push(p.name?.ko || '', p.name?.en || '', ...(p.aliases || []));
      });
    }
    const hay = [
      item.title?.ko,
      item.title?.en,
      item.originalTitle,
      item.summary?.ko,
      item.summary?.en,
      item.tour,
      item.sourceName,
      item.eventData ? pickText(item.eventData.venue, 'ko') : '',
      item.eventData ? pickText(item.eventData.venue, 'en') : '',
      item.matchData ? `${item.matchData.home} ${item.matchData.away} ${item.matchData.stage}` : '',
      ...wNames,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(qLower);
  }

  // =========================================================================
  // Option C Hero Lead Renderer (Used on Archive Home & #/lead/<id>)
  // =========================================================================
  function resolveRefItemInfo(refId, lang, allItems) {
    const found = allItems.find((it) => it.rawId === refId);
    const title = found ? pickText(found.title, lang) : refId;
    const tourLabel = found
      ? (found.tour === 'EDITORIAL' ? str(lang, 'editorialTour') : found.tour)
      : (refId.startsWith('art-') ? 'TGL' : '');
    return { title, tourLabel, href: resolveRefHref(refId) };
  }

  function renderLeadSectionHtml(lead, lang, allItems, ctx, { expanded = false } = {}) {
    if (!lead) return '';
    const titleHtml = wrapScoresInEscapedText(escapeHtml(pickText(lead.title, lang)));
    const dekHtml = wrapScoresInEscapedText(escapeHtml(pickText(lead.dek, lang)));
    const rawDate = lead.date || formatDateOnly(lead.published_at) || '';
    const dateText = formatLeadDate(rawDate, lang);
    const isSingle = lead.mode === 'single';

    // Hero Image (YouTube maxresdefault -> hqdefault fallback, or local)
    let figureHtml = '';
    if (lead.image) {
      const credit = pickText(lead.image.credit, lang);
      if (lead.image.kind === 'youtube' && lead.image.video_id) {
        const vid = encodeURIComponent(lead.image.video_id);
        figureHtml = `
          <figure class="c-hero-figure">
            <img
              class="lead-hero-img"
              src="https://i.ytimg.com/vi/${vid}/maxresdefault.jpg"
              data-yt-fallback="https://i.ytimg.com/vi/${vid}/hqdefault.jpg"
              alt="${escapeHtml(pickText(lead.title, lang))}"
              loading="eager"
              decoding="async"
            />
            ${credit ? `<figcaption>${escapeHtml(credit)}</figcaption>` : ''}
          </figure>
        `;
      } else if (lead.image.kind === 'local' && lead.image.src) {
        figureHtml = `
          <figure class="c-hero-figure">
            <img
              class="lead-hero-img"
              src="${escapeHtml(resolveRel(lead.image.src))}"
              alt="${escapeHtml(pickText(lead.title, lang))}"
              loading="eager"
              decoding="async"
            />
            ${credit ? `<figcaption>${escapeHtml(credit)}</figcaption>` : ''}
          </figure>
        `;
      }
    }

    // 3 Key Points (① ② ③)
    const circled = ['①', '②', '③', '④'];
    const points = Array.isArray(lead.points) ? lead.points.slice(0, 3) : [];
    const pointsHtml = points.length
      ? `
        <div class="c-keypoints-block">
          <ul class="c-keypoints-list" aria-label="${escapeHtml(lang === 'en' ? 'Key points' : '핵심 요점')}">
            ${points
              .map((pt, idx) => {
                const ptText = wrapScoresInEscapedText(escapeHtml(pickText(pt.text, lang)));
                const href = resolveRefHref(pt.ref);
                return `
                  <li>
                    <a href="${escapeHtml(href)}" data-tgl-nav="1">
                      <span>${circled[idx] || `${idx + 1}.`} ${ptText}</span>
                      <span class="c-kp-arrow" aria-hidden="true">→</span>
                    </a>
                  </li>
                `;
              })
              .join('')}
          </ul>
        </div>
      `
      : '';

    // Expandable Full Essay + Related Refs (mode: "single" links directly to ref; "synthesis" expands in place)
    let expandHtml = '';
    if (isSingle && !expanded) {
      const targetRef = (Array.isArray(lead.refs) && lead.refs[0]) || (points[0] && points[0].ref) || '';
      if (targetRef) {
        expandHtml = `
          <div class="c-expand-wrap">
            <a class="c-outline-btn" href="${escapeHtml(resolveRefHref(targetRef))}" data-tgl-nav="1">
              ${escapeHtml(str(lang, 'leadReadMore'))}
            </a>
          </div>
        `;
      }
    } else {
      const bodyMd = pickText(lead.body, lang);
      const bodyHtml = wrapScoresInHtml(ctx.renderSafeMarkdown(bodyMd));
      const refs = !isSingle && Array.isArray(lead.refs) ? lead.refs : [];
      const relatedHtml = refs.length
        ? `
          <div class="c-related-list">
            <h2 class="c-related-title">${escapeHtml(str(lang, 'leadRelatedTitle'))}</h2>
            <ul class="c-related-items">
              ${refs
                .map((refId) => {
                  const info = resolveRefItemInfo(refId, lang, allItems);
                  return `
                    <li>
                      <a href="${escapeHtml(info.href)}" data-tgl-nav="1">
                        <span>${wrapScoresInEscapedText(escapeHtml(info.title))}</span>
                        ${info.tourLabel ? `<span class="c-related-meta">${escapeHtml(info.tourLabel)}</span>` : ''}
                      </a>
                    </li>
                  `;
                })
                .join('')}
            </ul>
          </div>
        `
        : '';

      expandHtml = `
        <div class="c-expand-wrap">
          ${
            expanded
              ? ''
              : `
                <button type="button" class="c-outline-btn" id="lead-read-more-btn" aria-expanded="false" aria-controls="lead-full-essay">
                  ${escapeHtml(str(lang, 'leadReadMore'))}
                </button>
              `
          }
          <div id="lead-full-essay" class="c-full-essay ${expanded ? '' : 'hidden'}">
            <div class="c-essay-body">${bodyHtml}</div>
            ${relatedHtml}
          </div>
        </div>
      `;
    }

    return `
      <section class="c-hero-section" id="archive-lead-section" aria-label="${escapeHtml(pickText(lead.title, lang))}">
        <div class="c-grid">
          <div class="c-main">
            ${dateText ? `<p class="c-hero-date tabular-nums">${escapeHtml(dateText)}</p>` : ''}
            <h1 class="c-hero-headline">${titleHtml}</h1>
            ${dekHtml ? `<p class="c-hero-lead">${dekHtml}</p>` : ''}
            ${figureHtml}
          </div>
          ${pointsHtml}
          ${expandHtml}
        </div>
      </section>
    `;
  }

  // =========================================================================
  // League Panel (Next Match 1-Line in ALL mode; Status + Standings + Schedule in TGL/WTGL mode)
  // =========================================================================
  function getUpcomingMatchesAfterNow(leagueFilter = 'all') {
    const list = Array.isArray(tglCache.schedule?.upcoming) ? tglCache.schedule.upcoming : [];
    const nowMs = Date.now();
    return list
      .filter((m) => {
        if (leagueFilter !== 'all' && String(m.league || '').toUpperCase() !== leagueFilter) return false;
        const ts = parseTs(m.start_iso);
        return ts > nowMs;
      })
      .sort((a, b) => parseTs(a.start_iso) - parseTs(b.start_iso));
  }

  function shortTeamName(name) {
    return String(name || '')
      .replace(/\s+(Golf Club|Common Golf|Drive GC|Links GC|GC)$/i, '')
      .trim();
  }

  function renderStandingsTableHtml(leagueKey, standingsData, lang) {
    const lg = standingsData?.leagues?.[leagueKey];
    if (!lg || !Array.isArray(lg.rows)) return '';
    const playoffSpots = lg.playoff_spots || 4;
    const rowsHtml = lg.rows
      .map((r, idx) => {
        const isCutline = idx + 1 === playoffSpots && idx + 1 < lg.rows.length;
        const displayFull = localizeTeamName(r.team, lang);
        const shortName = lang === 'ko' ? displayFull : shortTeamName(r.team);
        const mobileLabel = lang === 'ko'
          ? `<span class="tgl-team-ko">${escapeHtml(displayFull)}</span>`
          : (r.abbr
            ? `<strong class="tgl-team-abbr">${escapeHtml(r.abbr)}</strong><span class="tgl-team-short">${escapeHtml(shortName)}</span>`
            : `<span class="tgl-team-short">${escapeHtml(shortName)}</span>`);
        return `
          <tr class="${isCutline ? 'cutline-after' : ''}">
            <td><strong>${escapeHtml(r.rank)}</strong></td>
            <td class="team-cell">
              <span class="tgl-team-full">${escapeHtml(displayFull)}</span>
              <span class="tgl-team-mobile" title="${escapeHtml(displayFull)}">${mobileLabel}</span>
            </td>
            <td class="num">${escapeHtml(r.mp)}</td>
            <td class="num"><span class="score">${escapeHtml(`${r.w}-${r.l}-${r.otl ?? 0}`)}</span></td>
            <td class="num pts-cell">${escapeHtml(r.pts)}</td>
            <td class="num">${escapeHtml(r.hw ?? '—')}</td>
          </tr>
        `;
      })
      .join('');

    return `
      <div class="arc-standings-block">
        <div class="arc-panel-head">
          <h2>${escapeHtml(`${leagueKey} ${lg.season || ''} ${str(lang, 'tglStandingsTitle')}`)}</h2>
          ${
            lg.official_url
              ? `<a class="arc-ext-link" href="${escapeHtml(lg.official_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(str(lang, 'tglOpenOfficial'))}</a>`
              : ''
          }
        </div>
        ${lg.note ? `<p class="arc-panel-note">${wrapScoresInEscapedText(escapeHtml(lg.note))}</p>` : ''}
        <div class="arc-standings-wrap">
          <table class="arc-standings-table tabular-nums">
            <thead>
              <tr>
                <th>${escapeHtml(str(lang, 'tglColRank'))}</th>
                <th>${escapeHtml(str(lang, 'tglColTeam'))}</th>
                <th class="num">${escapeHtml(str(lang, 'tglColMp'))}</th>
                <th class="num">${escapeHtml(str(lang, 'tglColRecord'))}</th>
                <th class="num">${escapeHtml(str(lang, 'tglColPts'))}</th>
                <th class="num">${escapeHtml(str(lang, 'tglColHw'))}</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <p class="arc-cutline-note">--- ${escapeHtml(str(lang, 'tglPlayoffLine'))}</p>
      </div>
    `;
  }

  function renderLeaguePanelHtml(leagueKey, lang) {
    const info = tglCache.status?.leagues?.[leagueKey];
    const updatedText = formatUpdatedLabel(tglCache.status?.updated_at);
    const isMatch = info?.state === 'match_day';
    const stateText =
      info?.state === 'match_day'
        ? str(lang, 'tglStatusMatchDay')
        : info?.state === 'no_match'
          ? str(lang, 'tglStatusNoMatch')
          : str(lang, 'tglStatusOffSeason');
    const statusMsg = info
      ? localizeTeamsInText(lang === 'en' ? (info.message_en || info.message_ko) : (info.message_ko || info.message_en), lang)
      : '';

    const upcoming = getUpcomingMatchesAfterNow(leagueKey);
    const visibleUpcoming = viewState.tglShowAllSchedule ? upcoming : upcoming.slice(0, 3);
    const scheduleOfficialUrl =
      (upcoming[0] && upcoming[0].official_url) ||
      info?.next_match?.official_url ||
      (leagueKey === 'WTGL' ? 'https://wtglgolf.com/schedule' : 'https://tglgolf.com/schedule');

    const scheduleListHtml = visibleUpcoming.length
      ? `
        <ul class="arc-schedule-list">
          ${visibleUpcoming
            .map(
              (m) => `
                <li>
                  <span class="arc-sched-date tabular-nums">${escapeHtml(m.date_kst || m.date_local || '')}</span>
                  <span class="arc-sched-match">${escapeHtml(localizeTeamName(m.home, lang))} vs ${escapeHtml(localizeTeamName(m.away, lang))}</span>
                  ${m.broadcast ? `<span class="arc-sched-tv">${escapeHtml(m.broadcast)}</span>` : ''}
                </li>
              `
            )
            .join('')}
        </ul>
        ${
          upcoming.length > 3
            ? `
              <button type="button" id="tgl-schedule-toggle-btn" class="c-outline-btn arc-sched-toggle">
                ${escapeHtml(viewState.tglShowAllSchedule ? str(lang, 'tglHideSchedule') : str(lang, 'tglShowAllSchedule')(upcoming.length))}
              </button>
            `
            : ''
        }
      `
      : `<p class="arc-panel-note">${escapeHtml(statusMsg || (lang === 'en' ? 'No upcoming matches scheduled.' : '예정된 경기가 없습니다.'))}</p>`;

    return `
      <section class="arc-tgl-panel" aria-label="${escapeHtml(`${leagueKey} ${str(lang, 'tglStatusHeading')}`)}">
        <div class="arc-tgl-status-line">
          <div class="arc-tgl-status-left">
            <span class="fw-pill fw-pill--${leagueKey.toLowerCase()}">${escapeHtml(leagueKey)}</span>
            <span class="arc-state-text ${isMatch ? 'is-live' : ''}">${escapeHtml(stateText)}</span>
            ${statusMsg ? `<span class="arc-status-msg">${wrapScoresInEscapedText(escapeHtml(statusMsg))}</span>` : ''}
          </div>
          ${updatedText ? `<span class="arc-updated-time tabular-nums">${escapeHtml(updatedText)}</span>` : ''}
        </div>
        <div class="arc-tgl-grid">
          ${renderStandingsTableHtml(leagueKey, tglCache.standings, lang)}
          <div class="arc-schedule-block">
            <div class="arc-panel-head">
              <h2>${escapeHtml(str(lang, 'tglScheduleTitle'))}</h2>
              <a class="arc-ext-link" href="${escapeHtml(scheduleOfficialUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(str(lang, 'tglOpenOfficial'))}</a>
            </div>
            ${scheduleListHtml}
          </div>
        </div>
      </section>
    `;
  }

  // =========================================================================
  // Option C Compact List Item Renderers (Video Strip + Article Row + Match/Event Row)
  // =========================================================================
  function renderVideoStripItemHtml(item, lang) {
    const titleText = pickText(item.title, lang);
    const playLabel = str(lang, 'videoPlayLabel')(titleText || item.channel);
    const metaText = `${item.tour} · ${item.date}`;
    return `
      <article class="arc-video-item">
        <div
          class="yt-lite-player arc-video-player"
          data-yt-id="${escapeHtml(item.videoId)}"
          data-yt-title="${escapeHtml(titleText || item.channel)}"
          data-yt-channel="${escapeHtml(item.channel || item.tour)}"
        >
          <button type="button" class="yt-lite-btn" aria-label="${escapeHtml(playLabel)}">
            <img
              class="yt-lite-thumb"
              src="https://i.ytimg.com/vi/${encodeURIComponent(item.videoId)}/hqdefault.jpg"
              alt="${escapeHtml(titleText)}"
              loading="lazy"
              decoding="async"
            />
            <span class="yt-lite-scrim" aria-hidden="true"></span>
            <span class="yt-lite-play" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.86-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z" />
              </svg>
            </span>
          </button>
        </div>
        <p class="arc-video-title">${wrapScoresInEscapedText(escapeHtml(titleText))}</p>
        <div class="arc-video-meta-row">
          <span class="arc-video-meta tabular-nums">${escapeHtml(metaText)}</span>
          ${
            item.sourceUrl
              ? `<a class="arc-video-yt-link" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(str(lang, 'watchYoutube'))}</a>`
              : ''
          }
        </div>
      </article>
    `;
  }

  function renderArticleThumbHtml(item, lang, titleText) {
    if (item.origin === 'lead' && item.leadImage) {
      if (item.leadImage.kind === 'youtube' && item.leadImage.video_id) {
        return `<img class="arc-row-thumb" src="https://i.ytimg.com/vi/${encodeURIComponent(item.leadImage.video_id)}/hqdefault.jpg" alt="${escapeHtml(titleText)}" loading="lazy" decoding="async" />`;
      }
      if (item.leadImage.kind === 'local' && item.leadImage.src) {
        return `<img class="arc-row-thumb fw-archive-thumb" src="${escapeHtml(resolveRel(buildMobileWebp(item.leadImage.src)))}" alt="${escapeHtml(titleText)}" loading="lazy" decoding="async" />`;
      }
      return '';
    }

    if (item.origin === 'fairway' && item.image) {
      return `<img class="arc-row-thumb fw-archive-thumb" src="${escapeHtml(resolveRel(buildMobileWebp(item.image)))}" alt="${escapeHtml(pickText(item.alt, lang) || titleText)}" loading="lazy" decoding="async" />`;
    }

    if (item.origin === 'tgl') {
      // Compact list thumbnail priority (NO official site captures):
      // 1. Linked match_ref (or item) YouTube thumbnail
      const linkedHl = item.matchRef ? tglCache.matchHighlightMap.get(item.matchRef) : null;
      const directYtId = (item.videoId && !isUnavailableVideoId(item.videoId))
        ? item.videoId
        : (linkedHl && linkedHl.youtube_id && !isUnavailableVideoId(linkedHl.youtube_id) ? linkedHl.youtube_id : null);
      if (directYtId) {
        return `<img class="arc-row-thumb" src="https://i.ytimg.com/vi/${encodeURIComponent(directYtId)}/hqdefault.jpg" alt="${escapeHtml(titleText)}" loading="lazy" decoding="async" />`;
      }

      // 3rd fallback precomputed: closest-date YouTube thumbnail in same league
      const closestYtId = pickClosestLeagueVideoId(item.tour, item.publishedAt);
      const closestYtUrl = closestYtId ? `https://i.ytimg.com/vi/${encodeURIComponent(closestYtId)}/hqdefault.jpg` : '';

      // 2. Press article lead photo (direct load + onerror -> closest same-league YouTube thumb)
      if (item.mediaImage && item.mediaImage.url) {
        return `<img class="arc-row-thumb tgl-press-thumb" src="${escapeHtml(item.mediaImage.url)}" alt="${escapeHtml(titleText)}" referrerpolicy="no-referrer" loading="lazy" decoding="async" data-fallback-yt="${escapeHtml(closestYtUrl)}" />`;
      }

      // 3. Closest-date YouTube thumbnail in same league
      if (closestYtUrl) {
        return `<img class="arc-row-thumb" src="${escapeHtml(closestYtUrl)}" alt="${escapeHtml(titleText)}" loading="lazy" decoding="async" />`;
      }

      // 4. None -> omit thumbnail completely
      return '';
    }

    return '';
  }

  function renderCompactListRowHtml(item, lang, ctx) {
    const titleText = pickText(item.title, lang);
    const tourLabel = item.tour === 'LEAD'
      ? str(lang, 'leadBadge')
      : item.tour === 'EDITORIAL'
        ? str(lang, 'editorialTour')
        : item.tour;

    // Match / Event short score row
    if (item.type === 'event') {
      const displayTitle = item.origin === 'tgl' ? localizeTeamsInText(titleText, lang) : titleText;
      let scoreText = '';
      let subText = '';
      if (item.matchData) {
        const m = item.matchData;
        const titleScoreMatch = String(titleText || '').match(/\b(\d{1,2})\s*-\s*(\d{1,2})\b/);
        if (titleScoreMatch) {
          scoreText = `${titleScoreMatch[1]}-${titleScoreMatch[2]}`;
        } else {
          scoreText = `${m.score_home ?? '-'}-${m.score_away ?? '-'}`;
        }
      } else if (item.eventData) {
        const ev = item.eventData;
        const wIds = [ev.winner_id, ...(ev.co_winner_ids || [])].filter(Boolean);
        const winnerNames = wIds
          .map((id) => {
            const p = ctx.playerMap[id];
            return p ? pickText(p.name, lang) : id;
          })
          .join(' & ');
        scoreText = ev.score || '';
        subText = winnerNames;
      }

      const hasLink = Boolean(item.sourceUrl && item.sourceUrl !== '#' && !isBlockedArticleUrl(item.sourceUrl));
      const inner = `
        <div class="arc-row-text">
          <span class="arc-row-meta tabular-nums">${escapeHtml(tourLabel)} · ${escapeHtml(item.date)}</span>
          <h3 class="arc-row-title">${wrapScoresInEscapedText(escapeHtml(displayTitle))}</h3>
          ${subText ? `<span class="arc-row-sub">${escapeHtml(subText)}</span>` : ''}
        </div>
        ${scoreText ? `<span class="arc-row-score score tabular-nums">${escapeHtml(scoreText)}</span>` : ''}
      `;
      return `
        <li class="arc-row arc-row--event">
          ${
            hasLink
              ? `<a class="arc-row-link" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
              : `<div class="arc-row-link">${inner}</div>`
          }
        </li>
      `;
    }

    // Article row (small photo + title)
    const thumbHtml = renderArticleThumbHtml(item, lang, titleText);
    const hasLink = Boolean(item.sourceUrl && item.sourceUrl !== '#' && !isBlockedArticleUrl(item.sourceUrl));
    const linkAttrs = item.isInternalLink ? 'data-tgl-nav="1"' : 'target="_blank" rel="noopener noreferrer"';
    const inner = `
      <div class="arc-row-text">
        <span class="arc-row-meta tabular-nums">${escapeHtml(tourLabel)} · ${escapeHtml(item.date)}</span>
        <h3 class="arc-row-title">${wrapScoresInEscapedText(escapeHtml(titleText))}</h3>
      </div>
      ${thumbHtml}
    `;

    return `
      <li class="arc-row">
        ${
          hasLink
            ? `<a class="arc-row-link" href="${escapeHtml(item.sourceUrl)}" ${linkAttrs}>${inner}</a>`
            : `<div class="arc-row-link">${inner}</div>`
        }
      </li>
    `;
  }

  // =========================================================================
  // 1. Archive Home View (#/, #/archive, #/tgl, #/tgl/videos, #/tgl/articles)
  // =========================================================================
  async function renderArchiveView(root, ctx, preset = null) {
    const lang = ctx.lang;
    root.innerHTML = `<div class="loading-state">${escapeHtml(lang === 'en' ? 'Loading archive...' : '아카이브를 불러오는 중...')}</div>`;

    if (preset && typeof preset === 'object') {
      viewState.archiveTour = preset.tour || 'all';
      viewState.archiveType = preset.type || 'all';
      viewState.archiveYear = 'all';
      viewState.archiveMonth = 'all';
      viewState.archiveSearch = '';
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      viewState.archiveVideoLimit = 12;
      viewState.tglShowAllSchedule = false;
    }

    await Promise.all([
      ctx.ensureAllPublishedMonthsLoaded(),
      loadTglData(ctx.fetchJson, ctx.unavailableVideoIds),
      loadLeadData(ctx.fetchJson),
    ]);

    const allItems = buildUnifiedArchiveItems(ctx);
    const latestLead = leadCache.latest;
    const years = Array.from(new Set(allItems.map((i) => i.year).filter(Boolean))).sort((a, b) => b.localeCompare(a));
    const allMonths = Array.from(new Set(allItems.map((i) => i.month).filter(Boolean))).sort((a, b) => b.localeCompare(a));

    const leadRefSet = new Set(Array.isArray(latestLead?.refs) ? latestLead.refs : []);
    const leadHeroVideoId = latestLead?.image?.kind === 'youtube' ? latestLead.image.video_id : null;

    root.innerHTML = `
      <div class="arc-page">
      <div id="archive-lead-mount"></div>

      <section class="arc-filter-bar ${viewState.archiveSearch ? 'is-search-active' : ''}" id="archive-filter-bar" aria-label="${escapeHtml(lang === 'en' ? 'Archive filters' : '아카이브 필터')}">
        <div class="arc-search-box">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><line x1="20" y1="20" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            id="archive-search-input"
            value="${escapeHtml(viewState.archiveSearch)}"
            placeholder="${escapeHtml(lang === 'en' ? 'Search' : '검색')}"
            aria-label="${escapeHtml(str(lang, 'archiveSearchPlaceholder'))}"
            autocomplete="off"
          />
          <button type="button" id="archive-search-clear" class="arc-search-clear ${viewState.archiveSearch ? '' : 'hidden'}" aria-label="${escapeHtml(lang === 'en' ? 'Clear search' : '검색어 지우기')}">×</button>
        </div>

        <div class="arc-chip-scroll" id="archive-tour-row" role="group" aria-label="${escapeHtml(lang === 'en' ? 'Tour filter' : '투어 필터')}"></div>

        <button
          type="button"
          id="archive-filter-toggle-btn"
          class="arc-filter-toggle-btn"
          aria-expanded="${viewState.drawerOpen ? 'true' : 'false'}"
          aria-controls="archive-filter-drawer"
        >
          <span>${escapeHtml(str(lang, 'filterBtn'))}</span>
          <span id="archive-filter-dot" class="arc-filter-dot hidden" aria-hidden="true"></span>
        </button>
      </section>

      <div id="archive-filter-drawer" class="arc-filter-drawer ${viewState.drawerOpen ? '' : 'hidden'}">
        <div class="arc-drawer-group">
          <label for="archive-type-select">${escapeHtml(str(lang, 'filterType'))}</label>
          <select id="archive-type-select">
            <option value="all">${escapeHtml(str(lang, 'archiveTypeAll'))}</option>
            <option value="article">${escapeHtml(str(lang, 'archiveTypeArticle'))}</option>
            <option value="event">${escapeHtml(str(lang, 'archiveTypeEvent'))}</option>
            <option value="video">${escapeHtml(str(lang, 'archiveTypeVideo'))}</option>
          </select>
        </div>
        <div class="arc-drawer-group">
          <label for="archive-year-select">${escapeHtml(str(lang, 'filterYear'))}</label>
          <select id="archive-year-select">
            <option value="all">${escapeHtml(str(lang, 'filterAll'))}</option>
            ${years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join('')}
          </select>
        </div>
        <div class="arc-drawer-group">
          <label for="archive-month-select">${escapeHtml(str(lang, 'filterMonth'))}</label>
          <select id="archive-month-select">
            <option value="all">${escapeHtml(str(lang, 'filterAll'))}</option>
            ${allMonths.map((ym) => `<option value="${escapeHtml(ym)}">${escapeHtml(formatMonthHeading(ym, lang))}</option>`).join('')}
          </select>
        </div>
        <button type="button" id="archive-drawer-reset-btn" class="arc-reset-link hidden">
          ${escapeHtml(str(lang, 'archiveResetFilters'))}
        </button>
      </div>

      <div id="archive-active-bar" class="arc-active-bar hidden">
        <span id="archive-active-summary" class="tabular-nums"></span>
        <button type="button" id="archive-reset-btn" class="arc-reset-link">${escapeHtml(str(lang, 'archiveResetFilters'))}</button>
      </div>

      <div id="archive-league-mount"></div>

      <div id="archive-results-mount"></div>
      </div>
    `;

    const leadMount = document.getElementById('archive-lead-mount');
    let leadRendered = false;

    const searchInput = document.getElementById('archive-search-input');
    const searchClear = document.getElementById('archive-search-clear');
    const typeSelect = document.getElementById('archive-type-select');
    const yearSelect = document.getElementById('archive-year-select');
    const monthSelect = document.getElementById('archive-month-select');
    const filterToggleBtn = document.getElementById('archive-filter-toggle-btn');
    const filterDrawer = document.getElementById('archive-filter-drawer');
    const filterDot = document.getElementById('archive-filter-dot');
    const drawerResetBtn = document.getElementById('archive-drawer-reset-btn');

    function paintArchive(isInitialPaint = false) {
      const q = viewState.archiveSearch.trim().toLowerCase();
      const hasDrawerFilter =
        viewState.archiveType !== 'all' ||
        viewState.archiveYear !== 'all' ||
        viewState.archiveMonth !== 'all';
      const hasActiveFilter = hasDrawerFilter || viewState.archiveTour !== 'all' || q.length > 0;

      const filterBarEl = document.getElementById('archive-filter-bar');
      const wasLeadHidden = leadMount ? leadMount.classList.contains('hidden') : true;
      const beforeBarTop = (!isInitialPaint && filterBarEl) ? filterBarEl.getBoundingClientRect().top : null;

      // Hide Today's Lead when any filter/chip/search is active (remove from DOM so first visible <section> is filter bar)
      if (leadMount) {
        if (hasActiveFilter || !latestLead) {
          if (leadRendered || leadMount.innerHTML) {
            leadMount.innerHTML = '';
            leadRendered = false;
          }
          leadMount.classList.add('hidden');
        } else {
          leadMount.classList.remove('hidden');
          if (!leadRendered) {
            leadMount.innerHTML = renderLeadSectionHtml(latestLead, lang, allItems, ctx, { expanded: false });
            leadRendered = true;
            const leadBtn = document.getElementById('lead-read-more-btn');
            const leadEssay = document.getElementById('lead-full-essay');
            if (leadBtn && leadEssay) {
              leadBtn.addEventListener('click', () => {
                const isExpanded = leadBtn.getAttribute('aria-expanded') === 'true';
                leadBtn.setAttribute('aria-expanded', String(!isExpanded));
                leadEssay.classList.toggle('hidden', isExpanded);
                leadBtn.textContent = isExpanded ? str(lang, 'leadReadMore') : str(lang, 'leadCollapse');
              });
            }
            bindCardInteractions(leadMount, lang, ctx);
          }
        }
      }

      const nowLeadHidden = leadMount ? leadMount.classList.contains('hidden') : true;
      if (!isInitialPaint && filterBarEl && beforeBarTop !== null && wasLeadHidden !== nowLeadHidden) {
        const headerEl = document.querySelector('.site-header');
        const headerBottom = headerEl ? headerEl.getBoundingClientRect().bottom : 0;
        const targetTop = Math.max(headerBottom + 8, Math.min(beforeBarTop, window.innerHeight - 60));
        const afterBarTop = filterBarEl.getBoundingClientRect().top;
        const delta = afterBarTop - targetTop;
        if (Math.abs(delta) > 1) {
          window.scrollBy({ top: delta, behavior: 'instant' });
        }
      }

      // Sync drawer selects & indicator dot
      typeSelect.value = viewState.archiveType;
      yearSelect.value = viewState.archiveYear;
      monthSelect.value = viewState.archiveMonth;
      filterDot.classList.toggle('hidden', !hasDrawerFilter);
      filterToggleBtn.classList.toggle('has-active', hasDrawerFilter);
      drawerResetBtn.classList.toggle('hidden', !hasActiveFilter);

      // Tour chips
      const tourSpecs = ['all', 'PGA', 'LPGA', 'KPGA', 'KLPGA', 'TGL', 'WTGL'];
      document.getElementById('archive-tour-row').innerHTML = tourSpecs
        .map(
          (tr) => `
            <button type="button" class="arc-chip" data-tour="${tr}" aria-pressed="${viewState.archiveTour === tr}">
              ${escapeHtml(tr === 'all' ? str(lang, 'allTours') : tr)}
            </button>
          `
        )
        .join('');

      // Next Match (1 line) OR TGL/WTGL Panel
      const leagueMount = document.getElementById('archive-league-mount');
      if (viewState.archiveTour === 'TGL' || viewState.archiveTour === 'WTGL') {
        leagueMount.innerHTML = renderLeaguePanelHtml(viewState.archiveTour, lang);
        const schedBtn = document.getElementById('tgl-schedule-toggle-btn');
        if (schedBtn) {
          schedBtn.addEventListener('click', () => {
            viewState.tglShowAllSchedule = !viewState.tglShowAllSchedule;
            paintArchive();
          });
        }
      } else if (viewState.archiveTour === 'all' && !q) {
        const nextList = getUpcomingMatchesAfterNow('all');
        if (nextList.length > 0) {
          const nm = nextList[0];
          leagueMount.innerHTML = `
            <div class="arc-next-match-line">
              <span class="arc-nm-label">${escapeHtml(str(lang, 'tglNextMatchLabel'))}</span>
              <span class="arc-nm-text tabular-nums">${escapeHtml(nm.date_kst || nm.date_local || '')} · ${escapeHtml(localizeTeamName(nm.home, lang))} vs ${escapeHtml(localizeTeamName(nm.away, lang))}</span>
            </div>
          `;
        } else {
          leagueMount.innerHTML = '';
        }
      } else {
        leagueMount.innerHTML = '';
      }

      // Filter items
      const filtered = allItems.filter((it) => {
        if (viewState.archiveYear !== 'all' && it.year !== viewState.archiveYear) return false;
        if (viewState.archiveMonth !== 'all' && it.month !== viewState.archiveMonth) return false;
        if (viewState.archiveTour !== 'all' && it.tour !== viewState.archiveTour) return false;
        if (viewState.archiveType !== 'all' && it.type !== viewState.archiveType) return false;
        return itemMatchesQuery(it, q, ctx);
      });

      const activeBar = document.getElementById('archive-active-bar');
      const activeSum = document.getElementById('archive-active-summary');
      if (hasActiveFilter) {
        activeSum.textContent = str(lang, 'archiveFilteredSummary')(filtered.length, allItems.length);
        activeBar.classList.remove('hidden');
      } else {
        activeBar.classList.add('hidden');
      }

      const mount = document.getElementById('archive-results-mount');
      if (!filtered.length) {
        mount.innerHTML = `<div class="empty-card">${escapeHtml(str(lang, 'archiveEmpty'))}</div>`;
        return;
      }

      // Separate videos (horizontal strip) vs articles/events (monthly compact list)
      let videoItems = filtered.filter((it) => it.type === 'video' && it.videoId);
      let listItems = filtered.filter((it) => it.type !== 'video');

      // On default unfiltered home view, exclude lead hero video & lead refs from first batch
      if (!hasActiveFilter && latestLead) {
        if (leadHeroVideoId) {
          videoItems = videoItems.filter((v) => v.videoId !== leadHeroVideoId);
        }
        if (leadRefSet.size > 0) {
          const deduped = listItems.filter((it) => !leadRefSet.has(it.rawId));
          const removed = listItems.filter((it) => leadRefSet.has(it.rawId));
          // Keep removed items out of the first page batch
          listItems = deduped.length >= ARCHIVE_PAGE_SIZE ? [...deduped, ...removed] : deduped;
        }
      }

      // Video section HTML
      let videoSectionHtml = '';
      if (videoItems.length > 0 && (viewState.archiveType === 'all' || viewState.archiveType === 'video')) {
        const isVideoOnly = viewState.archiveType === 'video';
        const shownVideos = isVideoOnly ? videoItems.slice(0, viewState.archiveVideoLimit) : videoItems.slice(0, 10);
        const remVideos = isVideoOnly ? Math.max(0, videoItems.length - shownVideos.length) : 0;
        videoSectionHtml = `
          <section class="arc-section-block" aria-label="${escapeHtml(str(lang, 'videoStripHeading'))}">
            <h2 class="arc-section-heading">${escapeHtml(str(lang, 'videoStripHeading'))}</h2>
            <div class="${isVideoOnly ? 'arc-video-grid' : 'arc-video-strip'}">
              ${shownVideos.map((v) => renderVideoStripItemHtml(v, lang)).join('')}
            </div>
            ${
              remVideos > 0
                ? `
                  <div class="arc-load-more-wrap">
                    <button type="button" id="archive-video-more-btn" class="c-outline-btn">
                      ${escapeHtml(str(lang, 'archiveLoadMore')(remVideos))}
                    </button>
                  </div>
                `
                : ''
            }
          </section>
        `;
      }

      // Monthly grouped compact list for articles + match/event results
      let listSectionHtml = '';
      if (listItems.length > 0 && viewState.archiveType !== 'video') {
        const visibleList = listItems.slice(0, viewState.archiveLimit);
        const remaining = Math.max(0, listItems.length - visibleList.length);

        const byMonth = new Map();
        visibleList.forEach((it) => {
          if (!byMonth.has(it.month)) byMonth.set(it.month, []);
          byMonth.get(it.month).push(it);
        });

        const monthBlocks = Array.from(byMonth.keys())
          .sort((a, b) => b.localeCompare(a))
          .map((ym) => {
            const rows = byMonth.get(ym);
            return `
              <section class="arc-section-block" data-month-group="${escapeHtml(ym)}">
                <h2 class="arc-section-heading tabular-nums">${escapeHtml(formatMonthHeading(ym, lang))}</h2>
                <ul class="arc-list">
                  ${rows.map((it) => renderCompactListRowHtml(it, lang, ctx)).join('')}
                </ul>
              </section>
            `;
          })
          .join('');

        const loadMoreHtml = remaining > 0
          ? `
            <div class="arc-load-more-wrap">
              <button type="button" id="archive-load-more-btn" class="c-outline-btn">
                ${escapeHtml(str(lang, 'archiveLoadMore')(remaining))}
              </button>
            </div>
          `
          : '';

        listSectionHtml = `${monthBlocks}${loadMoreHtml}`;
      }

      mount.innerHTML = `${videoSectionHtml}${listSectionHtml}`;
      bindCardInteractions(mount, lang, ctx);

      const loadMoreBtn = document.getElementById('archive-load-more-btn');
      if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => {
          viewState.archiveLimit += ARCHIVE_PAGE_SIZE;
          paintArchive();
        });
      }
      const vidMoreBtn = document.getElementById('archive-video-more-btn');
      if (vidMoreBtn) {
        vidMoreBtn.addEventListener('click', () => {
          viewState.archiveVideoLimit += 12;
          paintArchive();
        });
      }
    }

    function resetAllFilters() {
      viewState.archiveSearch = '';
      viewState.archiveType = 'all';
      viewState.archiveTour = 'all';
      viewState.archiveYear = 'all';
      viewState.archiveMonth = 'all';
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      viewState.archiveVideoLimit = 12;
      searchInput.value = '';
      searchClear.classList.add('hidden');
      paintArchive();
    }

    const filterBarEl = document.getElementById('archive-filter-bar');
    function syncSearchExpanded() {
      if (!filterBarEl) return;
      const isFocused = document.activeElement === searchInput;
      const hasVal = Boolean((searchInput.value || '').trim());
      filterBarEl.classList.toggle('is-search-active', isFocused || hasVal);
    }

    searchInput.addEventListener('focus', syncSearchExpanded);
    searchInput.addEventListener('blur', syncSearchExpanded);
    searchInput.addEventListener('input', (e) => {
      viewState.archiveSearch = e.target.value || '';
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      searchClear.classList.toggle('hidden', !viewState.archiveSearch);
      syncSearchExpanded();
      paintArchive();
    });
    searchClear.addEventListener('click', () => {
      viewState.archiveSearch = '';
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      searchInput.value = '';
      searchClear.classList.add('hidden');
      syncSearchExpanded();
      paintArchive();
    });

    document.getElementById('archive-tour-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tour]');
      if (!btn) return;
      viewState.archiveTour = btn.dataset.tour;
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      viewState.tglShowAllSchedule = false;
      paintArchive();
    });

    filterToggleBtn.addEventListener('click', () => {
      viewState.drawerOpen = !viewState.drawerOpen;
      filterToggleBtn.setAttribute('aria-expanded', String(viewState.drawerOpen));
      filterDrawer.classList.toggle('hidden', !viewState.drawerOpen);
    });

    typeSelect.addEventListener('change', () => {
      viewState.archiveType = typeSelect.value;
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      paintArchive();
    });
    yearSelect.addEventListener('change', () => {
      viewState.archiveYear = yearSelect.value;
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      paintArchive();
    });
    monthSelect.addEventListener('change', () => {
      viewState.archiveMonth = monthSelect.value;
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      paintArchive();
    });

    drawerResetBtn.addEventListener('click', resetAllFilters);
    document.getElementById('archive-reset-btn').addEventListener('click', resetAllFilters);

    paintArchive(true);
    restoreListScrollIfNeeded();
  }

  // =========================================================================
  // 2. Dedicated Lead Article Detail View (#/lead/<id>)
  // =========================================================================
  async function renderLeadArticleView(root, leadId, ctx) {
    const lang = ctx.lang;
    root.innerHTML = `<div class="loading-state">${escapeHtml(lang === 'en' ? 'Loading story...' : '기사를 불러오는 중...')}</div>`;

    await Promise.all([
      ctx.ensureAllPublishedMonthsLoaded(),
      loadTglData(ctx.fetchJson, ctx.unavailableVideoIds),
      loadLeadData(ctx.fetchJson),
    ]);

    const lead = leadCache.items.find((i) => i.id === leadId) || null;
    const backHash = viewState.lastListHash || '#/';

    if (!lead) {
      root.innerHTML = `
        <div class="article-page">
          <div class="article-top-nav">
            <a class="article-back-link" id="lead-back-link" href="${escapeHtml(backHash)}">${escapeHtml(str(lang, 'backToArchive'))}</a>
          </div>
          <div class="empty-card">${escapeHtml(str(lang, 'articleNotFound'))}</div>
        </div>
      `;
      return;
    }

    const allItems = buildUnifiedArchiveItems(ctx);
    document.title = `${pickText(lead.title, lang)} — ${str(lang, 'brandTitle')}`;

    root.innerHTML = `
      <div class="lead-detail-page">
        <div class="article-top-nav">
          <a class="article-back-link" id="lead-back-link" href="${escapeHtml(backHash)}">${escapeHtml(str(lang, 'backToArchive'))}</a>
          <span class="win-month-pill">${escapeHtml(str(lang, 'leadBadge'))}</span>
        </div>
        ${renderLeadSectionHtml(lead, lang, allItems, ctx, { expanded: true })}
      </div>
    `;

    const backBtn = document.getElementById('lead-back-link');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        viewState.pendingRestoreHash = backHash;
      });
    }
    bindCardInteractions(root, lang, ctx);
  }

  // =========================================================================
  // 3. TGL·WTGL Magazine Article Detail View (#/tgl/article/<id>)
  // =========================================================================
  async function renderTglArticleView(root, articleId, ctx) {
    const lang = ctx.lang;
    root.innerHTML = `<div class="loading-state">${escapeHtml(lang === 'en' ? 'Loading story...' : '기사를 불러오는 중...')}</div>`;

    await loadTglData(ctx.fetchJson, ctx.unavailableVideoIds);

    const tglArticles = tglCache.tglItems.filter((it) => it.rawType === 'article');
    const currentIndex = tglArticles.findIndex((a) => a.rawId === articleId || a.id === articleId);
    const article = currentIndex >= 0 ? tglArticles[currentIndex] : null;

    const backHash = viewState.lastListHash || '#/';
    const backLabel = str(lang, 'backToArchive');

    if (!article) {
      root.innerHTML = `
        <div class="article-page">
          <div class="article-top-nav">
            <a class="article-back-link" id="tgl-article-back-link" href="${escapeHtml(backHash)}">${escapeHtml(backLabel)}</a>
          </div>
          <div class="empty-card">${escapeHtml(str(lang, 'articleNotFound'))}</div>
        </div>
      `;
      return;
    }

    const title = pickText(article.title, lang);
    const dek = lang === 'en'
      ? (article.dek.en || article.summary.en || article.dek.ko || article.summary.ko)
      : (article.dek.ko || article.summary.ko || article.dek.en || article.summary.en);
    const bodyMd = lang === 'en'
      ? (article.body.en || article.body.ko)
      : (article.body.ko || article.body.en);
    const hasFullBody = Boolean(bodyMd && bodyMd.trim());
    const fallbackSummary = lang === 'en'
      ? (article.summary.en || article.summary.ko)
      : (article.summary.ko || article.summary.en);
    const readMinText = article.readMin ? str(lang, 'readMin')(article.readMin) : '';
    const tKey = tourKey(article.tour);

    document.title = `${title} — ${str(lang, 'brandTitle')}`;

    const heroMedia = resolveTglMedia(article);
    const heroYoutubeId = heroMedia.kind === 'youtube' ? heroMedia.video.youtube_id : null;
    let heroHtml = '';
    if (heroMedia.kind === 'youtube') {
      const vid = heroMedia.video;
      const playLabel = str(lang, 'videoPlayLabel')(vid.title || title);
      heroHtml = `
        <figure class="article-hero-figure">
          <div class="tgl-article-hero-video">
            <div
              class="yt-lite-player"
              data-yt-id="${escapeHtml(vid.youtube_id)}"
              data-yt-title="${escapeHtml(vid.title || title)}"
              data-yt-channel="${escapeHtml(vid.channel || article.tour)}"
            >
              <button type="button" class="yt-lite-btn" aria-label="${escapeHtml(playLabel)}">
                <img
                  class="yt-lite-thumb"
                  src="https://i.ytimg.com/vi/${encodeURIComponent(vid.youtube_id)}/hqdefault.jpg"
                  alt="${escapeHtml(vid.title || title)}"
                  loading="eager"
                  decoding="async"
                />
                <span class="yt-lite-scrim" aria-hidden="true"></span>
                <span class="yt-lite-play" aria-hidden="true">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.86-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z" />
                  </svg>
                </span>
              </button>
            </div>
          </div>
          <figcaption class="article-hero-caption">▶ ${escapeHtml(vid.channel || article.tour)} · ${escapeHtml(vid.title || title)}</figcaption>
        </figure>
      `;
    } else if (heroMedia.kind === 'press') {
      const mi = heroMedia.mediaImage;
      const creditText = str(lang, 'photoCredit')(mi.credit || (typeof hostLabel === 'function' ? hostLabel(mi.link || mi.url) : 'Press'));
      const fbPayload = heroMedia.fallbackCapture && heroMedia.fallbackCapture.primary
        ? encodeURIComponent(JSON.stringify(heroMedia.fallbackCapture))
        : '';
      const captionInner = mi.link
        ? `<a class="tgl-hero-credit-link" href="${escapeHtml(mi.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(creditText)} ↗</a>`
        : escapeHtml(creditText);
      heroHtml = `
        <figure class="article-hero-figure">
          <div class="tgl-article-hero-capture tgl-article-hero-press">
            <img
              class="tgl-press-thumb"
              src="${escapeHtml(mi.url)}"
              alt="${escapeHtml(title)}"
              referrerpolicy="no-referrer"
              loading="lazy"
              decoding="async"
              data-fallback-capture-json="${escapeHtml(fbPayload)}"
              data-lang="${escapeHtml(lang)}"
            />
          </div>
          <figcaption class="article-hero-caption">${captionInner}</figcaption>
        </figure>
      `;
    } else if (heroMedia.kind === 'official' && heroMedia.capture && heroMedia.capture.primary) {
      const primary = heroMedia.capture.primary;
      const fallback = heroMedia.capture.fallback;
      const lg = String(primary.league || article.tour).toUpperCase();
      const hhmm = extractHHMM(primary.captured_at);
      const credit = str(lang, 'tglCaptureCredit')(lg, hhmm);
      const shotData = encodeURIComponent(JSON.stringify(primary));
      heroHtml = `
        <figure class="article-hero-figure">
          <div class="tgl-article-hero-capture">
            <img
              class="tgl-official-thumb"
              src="${escapeHtml(resolveRel(primary.path))}"
              alt="${escapeHtml(`${lg} official site capture`)}"
              loading="eager"
              decoding="async"
              data-fallback-capture="${fallback ? escapeHtml(resolveRel(fallback.path)) : ''}"
              data-shot="${escapeHtml(shotData)}"
            />
          </div>
          <figcaption class="article-hero-caption">${escapeHtml(credit)}</figcaption>
        </figure>
      `;
    }

    let vocabPanelHtml = '';
    if (lang === 'en' && Array.isArray(article.vocab) && article.vocab.length > 0) {
      vocabPanelHtml = `
        <div class="tgl-article-vocab-panel">
          <span class="hub-vocab-label">${escapeHtml(str(lang, 'tglVocabHeading'))}</span>
          <div class="hub-vocab-chips">
            ${article.vocab
              .map(
                (v) => `
                  <span class="hub-vocab-chip">
                    <strong>${escapeHtml(v.word)}</strong>
                    <span>${escapeHtml(v.meaning_ko)}</span>
                  </span>
                `
              )
              .join('')}
          </div>
        </div>
      `;
    }

    const bodyHtml = hasFullBody
      ? `<div class="article-body">${wrapScoresInHtml(ctx.renderSafeMarkdown(bodyMd))}</div>`
      : `
        <div class="tgl-article-pending-banner">${escapeHtml(str(lang, 'tglArticlePending'))}</div>
        ${fallbackSummary ? `<div class="article-body"><p>${wrapScoresInEscapedText(escapeHtml(fallbackSummary))}</p></div>` : ''}
      `;

    const relatedMatch = article.matchRef
      ? tglCache.tglItems.find((it) => it.rawType === 'match' && it.rawId === article.matchRef)
      : null;
    let relatedMatchHtml = '';
    if (relatedMatch && relatedMatch.matchData) {
      const m = relatedMatch.matchData;
      const homeWin = m.winner === m.home || Number(m.score_home) > Number(m.score_away);
      const awayWin = m.winner === m.away || Number(m.score_away) > Number(m.score_home);
      const subBits = [m.stage, m.venue, m.date_local].filter(Boolean).join(' · ');
      const matchSummary = lang === 'en'
        ? (relatedMatch.summary.en || relatedMatch.summary.ko)
        : (relatedMatch.summary.ko || relatedMatch.summary.en);
      relatedMatchHtml = `
        <section class="article-subblock" aria-label="${escapeHtml(str(lang, 'tglRelatedMatchTitle'))}">
          <h2 class="article-subblock-title">${escapeHtml(str(lang, 'tglRelatedMatchTitle'))}</h2>
          <div class="hub-scoreboard">
            <div class="hub-score-row ${homeWin ? 'is-winner' : ''}">
              <span>${escapeHtml(m.home || 'Home')}</span>
              <span class="hub-score-num">${escapeHtml(m.score_home ?? '-')}</span>
            </div>
            <div class="hub-score-row ${awayWin ? 'is-winner' : ''}">
              <span>${escapeHtml(m.away || 'Away')}</span>
              <span class="hub-score-num">${escapeHtml(m.score_away ?? '-')}</span>
            </div>
            ${subBits ? `<div class="hub-score-sub">${escapeHtml(subBits)}</div>` : ''}
            ${matchSummary ? `<p class="hub-card-summary" style="margin-top:6px;-webkit-line-clamp:unset;">${escapeHtml(matchSummary)}</p>` : ''}
          </div>
        </section>
      `;
    }

    let relatedVideosHtml = '';
    if (article.matchRef) {
      const sameMatchVideos = tglCache.tglItems.filter(
        (it) => it.rawType === 'video' && it.matchRef === article.matchRef && it.videoId
      );
      const nonHero = heroYoutubeId
        ? sameMatchVideos.filter((v) => v.videoId !== heroYoutubeId)
        : sameMatchVideos;
      const pickedVideos = (nonHero.length > 0 ? nonHero : sameMatchVideos).slice(0, 3);
      if (pickedVideos.length > 0) {
        relatedVideosHtml = `
          <section class="article-subblock" aria-label="${escapeHtml(str(lang, 'tglRelatedVideosTitle'))}">
            <h2 class="article-subblock-title">${escapeHtml(str(lang, 'tglRelatedVideosTitle'))}</h2>
            <div class="tgl-related-videos-grid">
              ${pickedVideos
                .map((vid) => {
                  const vTitle = pickText(vid.title, lang);
                  const playLabel = str(lang, 'videoPlayLabel')(vTitle);
                  return `
                    <div class="tgl-related-video-card">
                      <div
                        class="yt-lite-player"
                        data-yt-id="${escapeHtml(vid.videoId)}"
                        data-yt-title="${escapeHtml(vTitle)}"
                        data-yt-channel="${escapeHtml(vid.channel || article.tour)}"
                      >
                        <button type="button" class="yt-lite-btn" aria-label="${escapeHtml(playLabel)}">
                          <img
                            class="yt-lite-thumb"
                            src="https://i.ytimg.com/vi/${encodeURIComponent(vid.videoId)}/hqdefault.jpg"
                            alt="${escapeHtml(vTitle)}"
                            loading="lazy"
                            decoding="async"
                          />
                          <span class="yt-lite-scrim" aria-hidden="true"></span>
                          <span class="yt-lite-play" aria-hidden="true">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.86-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z" />
                            </svg>
                          </span>
                        </button>
                      </div>
                      <div class="tgl-related-video-meta">
                        <span class="tgl-related-video-title">${escapeHtml(vTitle)}</span>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </section>
        `;
      }
    }

    const sourcesRowsHtml = (article.sources || [])
      .map((s) => {
        const sName = s.name || article.sourceName;
        const sUrl = s.url || '';
        const clickable = Boolean(sUrl && /^https?:\/\//i.test(sUrl) && !isBlockedOfficialUrl(sUrl));
        return `
          <li>
            <span>${escapeHtml(sName)}</span>
            ${
              clickable
                ? `<a class="tgl-source-link" href="${escapeHtml(sUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(str(lang, 'viewOriginal'))}</a>`
                : `<span class="hub-card-date">${escapeHtml(sName)}</span>`
            }
          </li>
        `;
      })
      .join('');

    const originFooterHtml = article.readUrl
      ? `
        <div class="tgl-origin-footer">
          <span class="tgl-origin-label">${escapeHtml(str(lang, 'tglOriginalSourceText')(article.sourceName))}</span>
          <a class="tgl-read-original-btn" href="${escapeHtml(article.readUrl)}" target="_blank" rel="noopener noreferrer">
            ${escapeHtml(str(lang, 'tglReadOriginalBtn'))}
          </a>
        </div>
      `
      : `
        <div class="tgl-origin-footer">
          <span class="tgl-origin-label">${escapeHtml(str(lang, 'tglOriginalSourceText')(article.sourceName))}</span>
        </div>
      `;

    const sourcesBoxHtml = `
      <section class="article-subblock" aria-label="${escapeHtml(str(lang, 'sourcesCardTitle'))}">
        <h2 class="article-subblock-title">${escapeHtml(str(lang, 'sourcesCardTitle'))}</h2>
        <div class="tgl-sources-panel">
          ${sourcesRowsHtml ? `<ul class="tgl-sources-list">${sourcesRowsHtml}</ul>` : ''}
          ${originFooterHtml}
        </div>
      </section>
    `;

    const prevArt = currentIndex > 0 ? tglArticles[currentIndex - 1] : null;
    const nextArt = currentIndex < tglArticles.length - 1 ? tglArticles[currentIndex + 1] : null;
    const pagerHtml =
      prevArt || nextArt
        ? `
          <nav class="article-pager" aria-label="이전 및 다음 기사">
            ${
              prevArt
                ? `
                  <a class="pager-card prev" href="${buildTglArticleHash(prevArt.rawId)}">
                    <span class="pager-dir">← ${escapeHtml(str(lang, 'prevArticle'))}</span>
                    <span class="pager-title">${escapeHtml(pickText(prevArt.title, lang))}</span>
                  </a>
                `
                : `<div class="pager-card empty" aria-hidden="true"></div>`
            }
            ${
              nextArt
                ? `
                  <a class="pager-card next" href="${buildTglArticleHash(nextArt.rawId)}">
                    <span class="pager-dir">${escapeHtml(str(lang, 'nextArticle'))} →</span>
                    <span class="pager-title">${escapeHtml(pickText(nextArt.title, lang))}</span>
                  </a>
                `
                : `<div class="pager-card empty" aria-hidden="true"></div>`
            }
          </nav>
        `
        : '';

    root.innerHTML = `
      <div class="article-page">
        <div class="article-top-nav">
          <a class="article-back-link" id="tgl-article-back-link" href="${escapeHtml(backHash)}">${escapeHtml(backLabel)}</a>
          <span class="win-month-pill">${escapeHtml(`${article.tour} · ${article.month}`)}</span>
        </div>

        <article class="article-sheet">
          <header class="article-header">
            <div class="article-badges-row">
              <span class="fw-pill fw-pill--${tKey}">${escapeHtml(article.tour)}</span>
              <span class="section-pill">${escapeHtml(str(lang, 'tglArticleBadge'))}</span>
            </div>
            <h1 class="article-title">${wrapScoresInEscapedText(escapeHtml(title))}</h1>
            ${
              lang === 'ko' && article.hasKoHeadline && article.originalTitle
                ? `<p class="tgl-article-orig-title">원제: ${escapeHtml(article.originalTitle)}</p>`
                : ''
            }
            ${dek ? `<p class="article-dek">${wrapScoresInEscapedText(escapeHtml(dek))}</p>` : ''}
            <div class="article-meta-bar">
              <span>${escapeHtml(str(lang, 'tglByline'))}</span>
              ${article.date ? `<span class="meta-sep">·</span><span>${escapeHtml(article.date)}</span>` : ''}
              ${readMinText ? `<span class="meta-sep">·</span><span>${escapeHtml(readMinText)}</span>` : ''}
            </div>
          </header>

          ${heroHtml}

          ${vocabPanelHtml}

          ${bodyHtml}

          ${relatedMatchHtml}

          ${relatedVideosHtml}

          ${sourcesBoxHtml}
        </article>

        ${pagerHtml}
      </div>
    `;

    root.querySelectorAll('.article-body a[href]').forEach((a) => {
      if (/^https?:/i.test(a.getAttribute('href') || '')) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    });

    const backBtn = document.getElementById('tgl-article-back-link');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        viewState.pendingRestoreHash = backHash;
      });
    }

    bindCardInteractions(root, lang, ctx);
  }

  global.FairwayTglArchive = {
    loadTglData,
    loadLeadData,
    resetArchiveFilters,
    renderArchiveView,
    renderLeadArticleView,
    renderTglArticleView,
    restoreListScrollIfNeeded,
  };
})(window);
