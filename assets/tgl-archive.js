/**
 * Fairway 2026 — Unified Archive (#/archive), TGL·WTGL Hub (#/tgl),
 * Home TGL·WTGL Strip, Official Capture Gallery & Lightbox
 * - Uses relative paths (./data/tgl/...) compatible with GitHub Pages subpaths
 * - Strict TGL image rule: ZERO AI illustrations on TGL/WTGL cards (YouTube thumbs or official captures only)
 * - In-place youtube-nocookie lite-embed (single active player across entire page)
 */
(function (global) {
  'use strict';

  const { STRINGS, pickText, formatMoney, hostLabel } = global.FairwayI18n;
  const ARCHIVE_PAGE_SIZE = 24;
  const TGL_VIDEO_PAGE_SIZE = 12;
  const OFFICIAL_CAPTURE_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

  const tglCache = {
    loaded: false,
    loadingPromise: null,
    status: null,
    index: null,
    standings: null,
    schedule: null,
    archiveRaw: [],       // { ym, items }
    tglItems: [],         // normalized TGL/WTGL items
    matchHighlightMap: new Map(), // matchId -> { youtube_id, title, channel }
    matchMediaImageMap: new Map(), // matchId -> { url, credit, link }
    screenshots: [],      // from status.json
    unavailableVideoIds: new Set(), // from data/tgl/unavailable.json
  };

  function isUnavailableVideoId(vid) {
    if (!vid || typeof vid !== 'string') return false;
    return tglCache.unavailableVideoIds.has(vid.trim());
  }

  function extractYoutubeIdFromUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const m = url.match(/(?:i\.ytimg\.com|img\.youtube\.com)\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\//i);
    return m ? m[1] : '';
  }

  const viewState = {
    archiveSearch: '',
    archiveType: 'all',   // all | article | event | video
    archiveTour: 'all',   // all | PGA | LPGA | KPGA | KLPGA | TGL | WTGL
    archiveYear: 'all',   // all | YYYY
    archiveMonth: 'all',  // all | YYYY-MM
    archiveLimit: ARCHIVE_PAGE_SIZE,

    tglLeague: 'all',     // all | WTGL | TGL
    tglSearch: '',
    tglShowAllSchedule: false,
    tglShowAllMatches: false,
    tglShowAllExt: false,
    tglVideoLimit: TGL_VIDEO_PAGE_SIZE,
    tglVideosPage: 1,
    tglArticlesPage: 1,

    lastListHash: '#/tgl',
    lastListScrollY: 0,
    pendingRestoreHash: null,
  };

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

  function rememberListPosition() {
    const h = (window.location.hash || '').toLowerCase();
    if (h.startsWith('#/archive') || h.startsWith('#/tgl') && !h.startsWith('#/tgl/article/')) {
      viewState.lastListHash = window.location.hash || '#/tgl';
      viewState.lastListScrollY = window.scrollY || document.documentElement.scrollTop || 0;
    }
  }

  function restoreListScrollIfNeeded(currentHash) {
    if (viewState.pendingRestoreHash && currentHash.toLowerCase().startsWith(viewState.pendingRestoreHash.toLowerCase())) {
      const y = viewState.lastListScrollY || 0;
      viewState.pendingRestoreHash = null;
      requestAnimationFrame(() => {
        window.scrollTo({ top: y, behavior: 'instant' });
      });
      return true;
    }
    return false;
  }

  let lightboxBound = false;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function str(lang, key) {
    return STRINGS[lang]?.[key] ?? STRINGS.ko[key];
  }

  function resolveRel(path) {
    if (!path) return '';
    if (/^(https?:|data:|\/|\.\.?\/)/i.test(path)) return path;
    return `./${path}`;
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

  function formatMonthChipText(ym, count, lang) {
    const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return `${ym} · ${count}`;
    const y = m[1];
    const mon = Number(m[2]);
    if (lang === 'en') {
      const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${names[mon - 1] || mon} '${y.slice(2)} · ${count}`;
    }
    return y === '2026' ? `${mon}월 · ${count}` : `${y.slice(2)}.${mon}월 · ${count}`;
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
  // TGL Data Loader (./data/tgl/**)
  // =========================================================================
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

      // Build match_ref -> best highlight video map & match_ref -> press media_image map
      const highlightMap = new Map();
      const mediaImageMap = new Map();
      const allRawItems = [];
      fetched.forEach(({ ym, items }) => {
        items.forEach((it) => {
          if (it.type === 'video' && isUnavailableVideoId(it.video_id)) {
            return;
          }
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

      // Normalize TGL items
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
          summary: {
            ko: it.summary_ko || '',
            en: it.summary_en || '',
          },
          dek: {
            ko: it.dek_ko || '',
            en: it.dek_en || '',
          },
          body: {
            ko: it.body_ko || '',
            en: it.body_en || '',
          },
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

  /**
   * Official Screenshot Picker:
   * - maxDiffMs: optional window (e.g. 3 days for Priority 1); null/Infinity for Priority 4
   * - Picks preferred page first, then closest capture timestamp
   */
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

  /**
   * 4-Tier TGL/WTGL Image Priority Resolver (CEO Approved 2026-12-07):
   * 1. Official site capture within 3 days of item date
   * 2. Official YouTube highlight thumbnail (linked match_ref or item's videoId)
   * 3. Press article lead image (media_image: direct remote load, onerror -> Tier 4)
   * 4. Closest official site capture (any date)
   * Zero AI illustrations.
   */
  function resolveTglMedia(item) {
    const isMatch = item.rawType === 'match';
    const preferredPages = isMatch ? ['results', 'schedule', 'home'] : ['home', 'results', 'schedule'];

    // Tier 1: Official capture within 3 days
    const recentCap = pickOfficialCapture(item.tour, item.publishedAt, preferredPages, OFFICIAL_CAPTURE_MAX_AGE_MS);
    if (recentCap && recentCap.primary) {
      return { kind: 'official', capture: recentCap };
    }

    // Tier 2: Official YouTube highlight thumbnail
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

    // Tier 4 candidate (precomputed both as onerror fallback for Tier 3 and standalone Tier 4)
    const anyCap = pickOfficialCapture(item.tour, item.publishedAt, preferredPages, null);

    // Tier 3: Press article lead image (media_image)
    const pressImg = item.mediaImage || (isMatch ? tglCache.matchMediaImageMap.get(item.rawId) : null);
    if (pressImg && pressImg.url) {
      return {
        kind: 'press',
        mediaImage: pressImg,
        fallbackCapture: anyCap && anyCap.primary ? anyCap : null,
      };
    }

    // Tier 4: Closest official capture (any date)
    if (anyCap && anyCap.primary) {
      return { kind: 'official', capture: anyCap };
    }

    return { kind: 'none' };
  }

  function renderPressMediaSlotHtml(mediaImage, fallbackCapture, lang, altText) {
    const creditText = str(lang, 'photoCredit')(mediaImage.credit || (typeof hostLabel === 'function' ? hostLabel(mediaImage.link || mediaImage.url) : 'Press'));
    const fbPayload = fallbackCapture && fallbackCapture.primary
      ? encodeURIComponent(JSON.stringify(fallbackCapture))
      : '';
    const creditHtml = mediaImage.link
      ? `<a class="hub-media-credit-link" href="${escapeHtml(mediaImage.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(creditText)} ↗</a>`
      : `<span class="hub-media-credit-text">${escapeHtml(creditText)}</span>`;

    return `
      <div class="hub-media-wrap hub-media-wrap--press">
        <div class="hub-media-slot">
          <img
            class="tgl-press-thumb"
            src="${escapeHtml(mediaImage.url)}"
            alt="${escapeHtml(altText || creditText)}"
            referrerpolicy="no-referrer"
            loading="lazy"
            decoding="async"
            data-fallback-capture-json="${escapeHtml(fbPayload)}"
            data-lang="${escapeHtml(lang)}"
          />
        </div>
        <div class="hub-media-credit-bar">${creditHtml}</div>
      </div>
    `;
  }

  // =========================================================================
  // Shared Card Renderer (Fairway + TGL/WTGL)
  // =========================================================================
  function renderYtSlotHtml(videoId, titleText, channelLabel, lang) {
    if (!videoId || isUnavailableVideoId(videoId)) return '';
    const playLabel = str(lang, 'videoPlayLabel')(titleText || channelLabel);
    return `
      <div class="hub-media-slot">
        <div
          class="yt-lite-player"
          data-yt-id="${escapeHtml(videoId)}"
          data-yt-title="${escapeHtml(titleText || channelLabel)}"
          data-yt-channel="${escapeHtml(channelLabel || 'YouTube')}"
        >
          <button type="button" class="yt-lite-btn" aria-label="${escapeHtml(playLabel)}">
            <img
              class="yt-lite-thumb"
              src="https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg"
              alt="${escapeHtml(titleText)}"
              loading="lazy"
              decoding="async"
            />
            <span class="yt-lite-scrim" aria-hidden="true"></span>
            <span class="yt-lite-play" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.86-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z" />
              </svg>
            </span>
          </button>
        </div>
      </div>
    `;
  }

  function renderOfficialCaptureSlotHtml(shotObj, lang, altText) {
    if (!shotObj || !shotObj.primary) return '';
    const primary = shotObj.primary;
    const fallback = shotObj.fallback;
    const league = String(primary.league || 'TGL').toUpperCase();
    const hhmm = extractHHMM(primary.captured_at);
    const tagText = lang === 'en' ? `${league} Official Site · ${hhmm} KST` : `${league} 공식 사이트 · ${hhmm} KST`;
    const shotData = encodeURIComponent(JSON.stringify(primary));

    return `
      <div class="hub-media-slot">
        <img
          class="tgl-official-thumb"
          src="${escapeHtml(resolveRel(primary.path))}"
          alt="${escapeHtml(altText || `${league} official capture`)}"
          loading="lazy"
          decoding="async"
          data-fallback-capture="${fallback ? escapeHtml(resolveRel(fallback.path)) : ''}"
          data-shot="${escapeHtml(shotData)}"
          style="cursor:zoom-in"
        />
        <span class="hub-official-tag">${escapeHtml(tagText)}</span>
      </div>
    `;
  }

  function renderUnifiedCardHtml(item, lang, ctx) {
    const titleText = pickText(item.title, lang);
    const summaryText = item.origin === 'tgl'
      ? (lang === 'en' ? (item.summary.en || item.summary.ko) : (item.summary.ko || item.summary.en))
      : pickText(item.summary, lang);
    const tKey = tourKey(item.tour);
    const tourLabel = item.tour === 'EDITORIAL' ? str(lang, 'editorialTour') : item.tour;
    const typeLabel =
      item.type === 'article'
        ? str(lang, 'archiveTypeArticle')
        : item.type === 'event'
          ? str(lang, 'archiveTypeEvent')
          : str(lang, 'archiveTypeVideo');

    // Top Media Slot (TGL/WTGL 4-Tier Image Priority: 1. <=3d official capture -> 2. YT highlight -> 3. Press media_image -> 4. Closest official capture)
    let mediaHtml = '';
    if (item.type === 'video' && item.videoId) {
      mediaHtml = renderYtSlotHtml(item.videoId, titleText, item.channel, lang);
    } else if (item.origin === 'tgl' && (item.rawType === 'match' || item.rawType === 'article')) {
      const resolved = resolveTglMedia(item);
      if (resolved.kind === 'official') {
        mediaHtml = renderOfficialCaptureSlotHtml(resolved.capture, lang, titleText);
      } else if (resolved.kind === 'youtube') {
        mediaHtml = renderYtSlotHtml(resolved.video.youtube_id, resolved.video.title || titleText, resolved.video.channel, lang);
      } else if (resolved.kind === 'press') {
        mediaHtml = renderPressMediaSlotHtml(resolved.mediaImage, resolved.fallbackCapture, lang, titleText);
      }
    } else if (item.origin === 'fairway' && item.type === 'article' && item.image) {
      mediaHtml = `
        <div class="hub-media-slot">
          <img
            class="fw-archive-thumb"
            src="${escapeHtml(resolveRel(item.image))}"
            alt="${escapeHtml(pickText(item.alt, lang) || titleText)}"
            loading="lazy"
            decoding="async"
          />
        </div>
      `;
    }

    // Scoreboard for TGL/WTGL match
    let scoreboardHtml = '';
    if (item.matchData) {
      const m = item.matchData;
      const homeWin = m.winner === m.home || Number(m.score_home) > Number(m.score_away);
      const awayWin = m.winner === m.away || Number(m.score_away) > Number(m.score_home);
      const subBits = [m.stage, m.venue].filter(Boolean).join(' · ');
      scoreboardHtml = `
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
        </div>
      `;
    }

    // Fairway Event box
    let eventBoxHtml = '';
    if (item.eventData) {
      const ev = item.eventData;
      const wIds = [];
      if (ev.winner_id) wIds.push(ev.winner_id);
      if (Array.isArray(ev.co_winner_ids)) {
        ev.co_winner_ids.forEach((cid) => { if (cid && !wIds.includes(cid)) wIds.push(cid); });
      }
      const winnerNames = wIds
        .map((id) => {
          const p = ctx.playerMap[id];
          return p ? pickText(p.name, lang) : id;
        })
        .join(' & ') || '—';
      const subBits = [pickText(ev.venue, lang), ev.purse ? formatMoney(ev.purse, lang) : ''].filter(Boolean).join(' · ');
      eventBoxHtml = `
        <div class="hub-event-box">
          <div class="hub-event-top">
            <span>🏆 ${escapeHtml(winnerNames)}</span>
            <span class="hub-event-score">${escapeHtml(ev.score || '—')}</span>
          </div>
          ${subBits ? `<div class="hub-score-sub">${escapeHtml(subBits)}</div>` : ''}
        </div>
      `;
    }

    // Today's Vocab chips (EN mode for TGL articles with vocab)
    let vocabHtml = '';
    if (lang === 'en' && item.origin === 'tgl' && Array.isArray(item.vocab) && item.vocab.length > 0) {
      vocabHtml = `
        <div class="hub-vocab-box">
          <span class="hub-vocab-label">${escapeHtml(str(lang, 'tglVocabHeading'))}</span>
          <div class="hub-vocab-chips">
            ${item.vocab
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

    const hasLink = Boolean(item.sourceUrl && item.sourceUrl !== '#' && !isBlockedArticleUrl(item.sourceUrl));
    const isYtLink = /youtube\.com\/watch/i.test(item.sourceUrl || '');
    const linkLabel = item.isInternalLink
      ? str(lang, 'readStoryShort')
      : isYtLink || item.type === 'video'
        ? str(lang, 'watchYoutube')
        : str(lang, 'sourceShort');
    const linkAttrs = item.isInternalLink ? 'data-tgl-nav="1"' : 'target="_blank" rel="noopener noreferrer"';
    const titleHtml = item.isInternalLink && hasLink
      ? `<a class="hub-card-title-link" href="${escapeHtml(item.sourceUrl)}" data-tgl-nav="1">${escapeHtml(titleText)}</a>`
      : escapeHtml(titleText);

    return `
      <article class="hub-card" data-origin="${escapeHtml(item.origin)}" data-tour="${escapeHtml(item.tour)}">
        ${mediaHtml}
        <div class="hub-card-body">
          <div class="hub-card-meta">
            <div class="hub-pill-group">
              <span class="fw-pill fw-pill--${tKey}">${escapeHtml(tourLabel)}</span>
              <span class="fw-type-pill">${escapeHtml(typeLabel)}</span>
            </div>
            <span class="hub-card-date">${escapeHtml(item.date)}</span>
          </div>
          <h3 class="hub-card-title">${titleHtml}</h3>
          ${scoreboardHtml}
          ${eventBoxHtml}
          ${summaryText ? `<p class="hub-card-summary">${escapeHtml(summaryText)}</p>` : ''}
          ${vocabHtml}
        </div>
        <div class="hub-card-foot">
          <span class="hub-card-source">${escapeHtml(item.sourceName || '')}</span>
          ${hasLink ? `<a class="hub-card-link" href="${escapeHtml(item.sourceUrl)}" ${linkAttrs}>${escapeHtml(linkLabel)}</a>` : ''}
        </div>
      </article>
    `;
  }

  function bindCardInteractions(root, lang, ctx) {
    if (!root) return;
    if (typeof ctx.bindYoutubePlayers === 'function') {
      ctx.bindYoutubePlayers(root);
    }

    // Official capture image fallback & click-to-lightbox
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
        const slot = img.closest('.hub-media-wrap') || img.closest('.hub-media-slot');
        if (slot) slot.remove();
      });
      img.addEventListener('click', () => {
        try {
          const shot = JSON.parse(decodeURIComponent(img.dataset.shot || ''));
          if (shot && shot.path) openScreenshotLightbox(shot, lang);
        } catch (_) {}
      });
    };

    root.querySelectorAll('img.tgl-official-thumb').forEach(bindOfficialThumb);

    // Press image (Tier 3) onerror -> swap cleanly to Tier 4 official capture
    root.querySelectorAll('img.tgl-press-thumb').forEach((img) => {
      img.addEventListener('error', () => {
        if (img.dataset.pressFallbackApplied) return;
        img.dataset.pressFallbackApplied = '1';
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
          const shotData = encodeURIComponent(JSON.stringify(primary));

          img.removeAttribute('referrerpolicy');
          img.classList.remove('tgl-press-thumb');
          img.classList.add('tgl-official-thumb');
          img.style.cursor = 'zoom-in';
          img.dataset.shot = shotData;
          img.dataset.fallbackCapture = fallback ? resolveRel(fallback.path) : '';
          img.src = resolveRel(primary.path);
          img.alt = `${lg} official capture`;

          // Update card credit bar -> official tag, or hero figcaption -> official credit
          const wrap = img.closest('.hub-media-wrap');
          const fig = img.closest('.article-hero-figure');
          if (wrap) {
            const creditBar = wrap.querySelector('.hub-media-credit-bar');
            if (creditBar) creditBar.remove();
            const slot = img.closest('.hub-media-slot');
            if (slot && !slot.querySelector('.hub-official-tag')) {
              const tag = document.createElement('span');
              tag.className = 'hub-official-tag';
              tag.textContent = lang === 'en' ? `${lg} Official Site · ${hhmm} KST` : `${lg} 공식 사이트 · ${hhmm} KST`;
              slot.appendChild(tag);
            }
          } else if (fig) {
            const capWrap = fig.querySelector('.tgl-article-hero-press');
            if (capWrap) capWrap.classList.remove('tgl-article-hero-press');
            const capEl = fig.querySelector('.article-hero-caption');
            if (capEl) capEl.textContent = str(lang, 'tglCaptureCredit')(lg, hhmm);
          }

          bindOfficialThumb(img);
          return;
        }

        // No Tier 4 capture available: remove media container cleanly
        const fig = img.closest('.article-hero-figure');
        if (fig) {
          fig.remove();
          return;
        }
        const wrap = img.closest('.hub-media-wrap') || img.closest('.hub-media-slot');
        if (wrap) wrap.remove();
      });
    });

    // Save list route & scroll position when clicking into a TGL article
    root.querySelectorAll('a[data-tgl-nav="1"]').forEach((a) => {
      a.addEventListener('click', () => {
        rememberListPosition();
      });
    });

    // Fairway editorial illustration error hide
    root.querySelectorAll('img.fw-archive-thumb').forEach((img) => {
      img.addEventListener('error', () => {
        const slot = img.closest('.hub-media-slot');
        if (slot) slot.remove();
      });
    });
  }

  // =========================================================================
  // 1. Home TGL·WTGL News Strip (최신 월호 홈 화면)
  // =========================================================================
  async function renderHomeTglStrip(containerEl, ctx) {
    if (!containerEl) return;
    const lang = ctx.lang;
    try {
      await loadTglData(ctx.fetchJson, ctx.unavailableVideoIds);
    } catch (_) {
      return;
    }
    const status = tglCache.status;
    if (!status || !status.leagues) return;

    const latestVideo =
      tglCache.tglItems.find((i) => i.rawType === 'video' && i.videoId && /highlight/i.test(i.title.en || '')) ||
      tglCache.tglItems.find((i) => i.rawType === 'video' && i.videoId) ||
      null;

    const latestArticle =
      tglCache.tglItems.find((i) => i.rawType === 'article') ||
      null;

    const leagueLines = ['WTGL', 'TGL']
      .map((lg) => {
        const info = status.leagues[lg];
        if (!info) return '';
        const msg = lang === 'en' ? (info.message_en || info.message_ko) : (info.message_ko || info.message_en);
        return `
          <div class="tgl-strip-line">
            <span class="fw-pill fw-pill--${lg.toLowerCase()}">${lg}</span>
            <span class="tgl-strip-line-text">${escapeHtml(msg || '')}</span>
          </div>
        `;
      })
      .filter(Boolean)
      .join('');

    const latestArticleHtml = latestArticle
      ? `
        <a class="tgl-strip-article-link" href="${escapeHtml(buildTglArticleHash(latestArticle.rawId))}" data-tgl-nav="1">
          <span class="fw-type-pill">${escapeHtml(str(lang, 'tglArticleBadge'))}</span>
          <span class="tgl-strip-article-title">${escapeHtml(pickText(latestArticle.title, lang))}</span>
          <span class="tgl-strip-article-arrow" aria-hidden="true">→</span>
        </a>
      `
      : '';

    const videoHtml = latestVideo
      ? `
        <div class="tgl-strip-video-wrap">
          <div class="tgl-strip-video-label">
            <span>▶ ${escapeHtml(str(lang, 'tglHomeLatestClip'))}</span>
            <span class="fw-pill fw-pill--${latestVideo.tour.toLowerCase()}">${escapeHtml(latestVideo.tour)}</span>
          </div>
          ${renderYtSlotHtml(latestVideo.videoId, pickText(latestVideo.title, lang), latestVideo.channel, lang)}
          <div class="tgl-strip-video-title" title="${escapeHtml(pickText(latestVideo.title, lang))}">${escapeHtml(pickText(latestVideo.title, lang))}</div>
        </div>
      `
      : '';

    containerEl.innerHTML = `
      <section class="tgl-home-strip" aria-label="${escapeHtml(str(lang, 'tglHomeStripTitle'))}">
        <div class="tgl-strip-left">
          <div class="tgl-strip-head">
            <div>
              <div class="tgl-strip-kicker">${escapeHtml(str(lang, 'tglHomeStripKicker'))}</div>
              <h2 class="tgl-strip-title">${escapeHtml(str(lang, 'tglHomeStripTitle'))}</h2>
            </div>
            <a class="tgl-strip-cta" href="#/tgl">${escapeHtml(str(lang, 'tglHomeStripLink'))}</a>
          </div>
          <div class="tgl-strip-lines">${leagueLines}</div>
          ${latestArticleHtml}
        </div>
        ${videoHtml}
      </section>
    `;

    bindCardInteractions(containerEl, lang, ctx);
  }

  // =========================================================================
  // 2. Unified Archive View (#/archive)
  // =========================================================================
  function buildUnifiedArchiveItems(ctx) {
    const items = [];
    const seenVideos = new Set();

    // Fairway published months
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

  async function renderArchiveView(root, ctx) {
    const lang = ctx.lang;
    root.innerHTML = `<div class="loading-state">${escapeHtml(lang === 'en' ? 'Loading archive...' : '아카이브를 불러오는 중...')}</div>`;

    await Promise.all([
      ctx.ensureAllPublishedMonthsLoaded(),
      loadTglData(ctx.fetchJson, ctx.unavailableVideoIds),
    ]);

    const allItems = buildUnifiedArchiveItems(ctx);
    const years = Array.from(new Set(allItems.map((i) => i.year).filter(Boolean))).sort((a, b) => b.localeCompare(a));

    const totalCount = allItems.length;
    const videoCount = allItems.filter((i) => i.type === 'video').length;

    root.innerHTML = `
      <section class="hub-banner" aria-label="${escapeHtml(str(lang, 'archiveTitle'))}">
        <div>
          <p class="hub-kicker">FAIRWAY 2026 · UNIFIED ARCHIVE</p>
          <h1 class="hub-title">${escapeHtml(str(lang, 'archiveTitle'))}</h1>
          <p class="hub-desc">${escapeHtml(str(lang, 'archiveDesc'))}</p>
        </div>
        <div class="hub-stats tabular-nums">
          <span class="hub-stat-chip">${escapeHtml(lang === 'en' ? 'Total' : '전체')}<strong>${totalCount}</strong></span>
          <span class="hub-stat-chip">${escapeHtml(lang === 'en' ? 'Videos' : '재생 영상')}<strong>${videoCount}</strong></span>
          <span class="hub-stat-chip">${escapeHtml(lang === 'en' ? 'Tours' : '투어·리그')}<strong>6</strong></span>
        </div>
      </section>

      <section class="hub-controls" aria-label="아카이브 필터">
        <div class="hub-search-row">
          <span class="hub-search-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="7" /><line x1="20" y1="20" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input
            type="search"
            id="archive-search-input"
            class="hub-search-input"
            value="${escapeHtml(viewState.archiveSearch)}"
            placeholder="${escapeHtml(str(lang, 'archiveSearchPlaceholder'))}"
            autocomplete="off"
          />
          <button type="button" id="archive-search-clear" class="hub-search-clear ${viewState.archiveSearch ? '' : 'hidden'}" aria-label="검색어 지우기">×</button>
        </div>

        <div class="hub-filter-group">
          <span class="hub-filter-label">${escapeHtml(lang === 'en' ? 'Type' : '유형')}</span>
          <div class="hub-chip-row" id="archive-type-row"></div>
        </div>

        <div class="hub-filter-group">
          <span class="hub-filter-label">${escapeHtml(lang === 'en' ? 'Tour / League' : '투어 · 리그')}</span>
          <div class="hub-chip-row" id="archive-tour-row"></div>
        </div>

        <div class="hub-filter-group">
          <span class="hub-filter-label">${escapeHtml(lang === 'en' ? 'Year' : '연도')}</span>
          <div class="hub-chip-row" id="archive-year-row"></div>
        </div>

        <div class="hub-filter-group">
          <span class="hub-filter-label">${escapeHtml(lang === 'en' ? 'Month' : '월별')}</span>
          <div class="hub-chip-row" id="archive-month-row"></div>
        </div>

        <div id="archive-active-bar" class="hub-active-bar hidden">
          <span id="archive-active-summary"></span>
          <button type="button" id="archive-reset-btn" class="hub-reset-btn">${escapeHtml(str(lang, 'archiveResetFilters'))}</button>
        </div>
      </section>

      <div id="archive-results-mount"></div>
    `;

    function paintArchive() {
      const q = viewState.archiveSearch.trim().toLowerCase();

      const baseForType = allItems.filter((it) => {
        if (viewState.archiveYear !== 'all' && it.year !== viewState.archiveYear) return false;
        if (viewState.archiveTour !== 'all' && it.tour !== viewState.archiveTour) return false;
        return itemMatchesQuery(it, q, ctx);
      });

      const typeCounts = {
        all: baseForType.length,
        article: baseForType.filter((i) => i.type === 'article').length,
        event: baseForType.filter((i) => i.type === 'event').length,
        video: baseForType.filter((i) => i.type === 'video').length,
      };

      const typeSpecs = [
        { id: 'all', label: str(lang, 'archiveTypeAll') },
        { id: 'article', label: str(lang, 'archiveTypeArticle') },
        { id: 'event', label: str(lang, 'archiveTypeEvent') },
        { id: 'video', label: str(lang, 'archiveTypeVideo') },
      ];
      document.getElementById('archive-type-row').innerHTML = typeSpecs
        .map(
          (sp) => `
            <button type="button" class="hub-chip" data-type="${sp.id}" aria-pressed="${viewState.archiveType === sp.id}">
              <span>${escapeHtml(sp.label)}</span>
              <span class="hub-chip-count">${typeCounts[sp.id]}</span>
            </button>
          `
        )
        .join('');

      const tourSpecs = ['all', 'PGA', 'LPGA', 'KPGA', 'KLPGA', 'TGL', 'WTGL'];
      document.getElementById('archive-tour-row').innerHTML = tourSpecs
        .map(
          (tr) => `
            <button type="button" class="hub-chip" data-tour="${tr}" aria-pressed="${viewState.archiveTour === tr}">
              <span>${escapeHtml(tr === 'all' ? str(lang, 'allTours') : tr)}</span>
            </button>
          `
        )
        .join('');

      const yearSpecs = ['all', ...years];
      document.getElementById('archive-year-row').innerHTML = yearSpecs
        .map(
          (yr) => `
            <button type="button" class="hub-chip" data-year="${yr}" aria-pressed="${viewState.archiveYear === yr}">
              <span>${escapeHtml(yr === 'all' ? str(lang, 'archiveAllYears') : yr)}</span>
            </button>
          `
        )
        .join('');

      const baseForMonth = baseForType.filter((it) => viewState.archiveType === 'all' || it.type === viewState.archiveType);
      const monthCounts = new Map();
      baseForMonth.forEach((it) => {
        monthCounts.set(it.month, (monthCounts.get(it.month) || 0) + 1);
      });
      const sortedMonths = Array.from(monthCounts.keys()).sort((a, b) => b.localeCompare(a));

      if (viewState.archiveMonth !== 'all' && !monthCounts.has(viewState.archiveMonth)) {
        viewState.archiveMonth = 'all';
      }

      document.getElementById('archive-month-row').innerHTML = [
        `<button type="button" class="hub-chip" data-month="all" aria-pressed="${viewState.archiveMonth === 'all'}">${escapeHtml(str(lang, 'archiveAllMonths')(baseForMonth.length))}</button>`,
        ...sortedMonths.map(
          (ym) => `
            <button type="button" class="hub-chip" data-month="${escapeHtml(ym)}" aria-pressed="${viewState.archiveMonth === ym}">
              ${escapeHtml(formatMonthChipText(ym, monthCounts.get(ym), lang))}
            </button>
          `
        ),
      ].join('');

      const filtered = viewState.archiveMonth === 'all'
        ? baseForMonth
        : baseForMonth.filter((it) => it.month === viewState.archiveMonth);

      const visible = filtered.slice(0, viewState.archiveLimit);
      const remaining = Math.max(0, filtered.length - visible.length);

      const hasFilter =
        viewState.archiveType !== 'all' ||
        viewState.archiveTour !== 'all' ||
        viewState.archiveYear !== 'all' ||
        viewState.archiveMonth !== 'all' ||
        q.length > 0;

      const activeBar = document.getElementById('archive-active-bar');
      const activeSum = document.getElementById('archive-active-summary');
      if (hasFilter || remaining > 0) {
        activeSum.textContent = str(lang, 'archiveFilteredSummary')(visible.length, filtered.length);
        activeBar.classList.remove('hidden');
      } else {
        activeBar.classList.add('hidden');
      }

      const mount = document.getElementById('archive-results-mount');
      if (!visible.length) {
        mount.innerHTML = `<div class="empty-card">${escapeHtml(str(lang, 'archiveEmpty'))}</div>`;
        return;
      }

      // Group visible items by YYYY-MM
      const byMonth = new Map();
      visible.forEach((it) => {
        if (!byMonth.has(it.month)) byMonth.set(it.month, []);
        byMonth.get(it.month).push(it);
      });

      const sectionsHtml = Array.from(byMonth.keys())
        .sort((a, b) => b.localeCompare(a))
        .map((ym) => {
          const list = byMonth.get(ym);
          const totalInMonth = monthCounts.get(ym) || list.length;
          const badge = lang === 'en' ? `${totalInMonth} items` : `${totalInMonth}건`;
          return `
            <section class="hub-month-sec" data-month-group="${escapeHtml(ym)}">
              <div class="hub-month-head">
                <h2 class="hub-month-title tabular-nums">${escapeHtml(formatMonthHeading(ym, lang))}</h2>
                <span class="hub-count-badge">${escapeHtml(badge)}</span>
              </div>
              <div class="hub-cards-grid">
                ${list.map((it) => renderUnifiedCardHtml(it, lang, ctx)).join('')}
              </div>
            </section>
          `;
        })
        .join('');

      const loadMoreHtml = remaining > 0
        ? `
          <div class="hub-load-more-wrap">
            <button type="button" id="archive-load-more-btn" class="hub-load-more-btn">
              ${escapeHtml(str(lang, 'archiveLoadMore')(remaining))}
            </button>
          </div>
        `
        : '';

      mount.innerHTML = `<div style="display:flex;flex-direction:column;gap:26px;">${sectionsHtml}${loadMoreHtml}</div>`;
      bindCardInteractions(mount, lang, ctx);

      const loadBtn = document.getElementById('archive-load-more-btn');
      if (loadBtn) {
        loadBtn.addEventListener('click', () => {
          viewState.archiveLimit += ARCHIVE_PAGE_SIZE;
          paintArchive();
        });
      }
    }

    // Bind filter events
    const searchInput = document.getElementById('archive-search-input');
    const searchClear = document.getElementById('archive-search-clear');
    searchInput.addEventListener('input', (e) => {
      viewState.archiveSearch = e.target.value || '';
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      searchClear.classList.toggle('hidden', !viewState.archiveSearch);
      paintArchive();
    });
    searchClear.addEventListener('click', () => {
      viewState.archiveSearch = '';
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      searchInput.value = '';
      searchClear.classList.add('hidden');
      paintArchive();
    });

    document.getElementById('archive-type-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-type]');
      if (!btn) return;
      viewState.archiveType = btn.dataset.type;
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      paintArchive();
    });
    document.getElementById('archive-tour-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tour]');
      if (!btn) return;
      viewState.archiveTour = btn.dataset.tour;
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      paintArchive();
    });
    document.getElementById('archive-year-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-year]');
      if (!btn) return;
      viewState.archiveYear = btn.dataset.year;
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      paintArchive();
    });
    document.getElementById('archive-month-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-month]');
      if (!btn) return;
      const ym = btn.dataset.month;
      viewState.archiveMonth = viewState.archiveMonth === ym && ym !== 'all' ? 'all' : ym;
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      paintArchive();
    });
    document.getElementById('archive-reset-btn').addEventListener('click', () => {
      viewState.archiveSearch = '';
      viewState.archiveType = 'all';
      viewState.archiveTour = 'all';
      viewState.archiveYear = 'all';
      viewState.archiveMonth = 'all';
      viewState.archiveLimit = ARCHIVE_PAGE_SIZE;
      searchInput.value = '';
      searchClear.classList.add('hidden');
      paintArchive();
    });

    paintArchive();
    restoreListScrollIfNeeded('#/archive');
  }

  // =========================================================================
  // 3. TGL·WTGL Hub View (#/tgl)
  // =========================================================================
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
        const shortName = shortTeamName(r.team);
        const mobileLabel = r.abbr
          ? `<strong class="tgl-team-abbr">${escapeHtml(r.abbr)}</strong><span class="tgl-team-short">${escapeHtml(shortName)}</span>`
          : `<span class="tgl-team-short">${escapeHtml(shortName)}</span>`;
        return `
          <tr class="${isCutline ? 'cutline-after' : ''}">
            <td><strong>${escapeHtml(r.rank)}</strong></td>
            <td class="team-cell">
              <span class="tgl-team-full">${escapeHtml(r.team)}</span>
              <span class="tgl-team-mobile" title="${escapeHtml(r.team)}">${mobileLabel}</span>
            </td>
            <td class="num">${escapeHtml(r.mp)}</td>
            <td class="num">${escapeHtml(`${r.w}-${r.l}-${r.otl ?? 0}`)}</td>
            <td class="num pts-cell">${escapeHtml(r.pts)}</td>
            <td class="num">${escapeHtml(r.hw ?? '—')}</td>
          </tr>
        `;
      })
      .join('');

    return `
      <div class="tgl-subleague-block">
        <div class="tgl-subleague-head">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="fw-pill fw-pill--${leagueKey.toLowerCase()}">${leagueKey}</span>
            <span class="tgl-table-note">${escapeHtml(lg.note || `${lg.season || ''}`)}</span>
          </div>
          ${lg.official_url ? `<a class="capture-ext-link" href="${escapeHtml(lg.official_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(str(lang, 'sourceShort'))}</a>` : ''}
        </div>
        <div class="tgl-table-scroll">
          <table class="tgl-table tgl-standings-table">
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
        <div class="tgl-table-note">--- ${escapeHtml(str(lang, 'tglPlayoffLine'))}</div>
      </div>
    `;
  }

  function renderScheduleTableHtml(upcomingList, lang) {
    if (!upcomingList.length) {
      return `<div class="tgl-table-note">${escapeHtml(lang === 'en' ? 'No upcoming matches listed.' : '예정된 경기가 없습니다.')}</div>`;
    }
    const visible = viewState.tglShowAllSchedule ? upcomingList : upcomingList.slice(0, 3);

    const cardsHtml = visible
      .map(
        (m) => `
          <div class="tgl-sched-card">
            <div class="tgl-sched-card-top">
              <span class="fw-pill fw-pill--${String(m.league || 'tgl').toLowerCase()}">${escapeHtml(m.league)}</span>
              <span class="tgl-sched-date tabular-nums">${escapeHtml(m.date_kst || m.date_local || '')}</span>
            </div>
            <div class="tgl-sched-card-matchup">
              <span>${escapeHtml(m.home)}</span>
              <span class="tgl-sched-vs">vs</span>
              <span>${escapeHtml(m.away)}</span>
            </div>
            <div class="tgl-sched-card-tv">
              <span class="tgl-sched-tv-label">${escapeHtml(str(lang, 'tglColBroadcast'))}</span>
              <span>${escapeHtml(m.broadcast || '—')}</span>
            </div>
          </div>
        `
      )
      .join('');

    const rowsHtml = visible
      .map(
        (m) => `
          <tr>
            <td><span class="fw-pill fw-pill--${String(m.league || 'tgl').toLowerCase()}">${escapeHtml(m.league)}</span></td>
            <td style="white-space:nowrap;">${escapeHtml(m.date_kst || m.date_local || '')}</td>
            <td class="team-cell">${escapeHtml(`${m.home} vs ${m.away}`)}</td>
            <td style="white-space:nowrap;">${escapeHtml(m.broadcast || '—')}</td>
          </tr>
        `
      )
      .join('');

    const toggleBtn = upcomingList.length > 3
      ? `
        <button type="button" id="tgl-schedule-toggle-btn" class="hub-reset-btn" style="align-self:flex-start;">
          ${escapeHtml(viewState.tglShowAllSchedule ? str(lang, 'tglHideSchedule') : str(lang, 'tglShowAllSchedule')(upcomingList.length))}
        </button>
      `
      : '';

    return `
      <div class="tgl-sched-cards" role="list">
        ${cardsHtml}
      </div>
      <div class="tgl-table-scroll tgl-sched-table-wrap">
        <table class="tgl-table">
          <thead>
            <tr>
              <th>${escapeHtml(lang === 'en' ? 'League' : '리그')}</th>
              <th>${escapeHtml(str(lang, 'tglColDate'))}</th>
              <th>${escapeHtml(str(lang, 'tglColMatchup'))}</th>
              <th>${escapeHtml(str(lang, 'tglColBroadcast'))}</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      ${toggleBtn}
    `;
  }

  function renderDailyHeroCardHtml(item, lang) {
    const titleText = pickText(item.title, lang);
    const dekText = lang === 'en'
      ? (item.dek.en || item.summary.en || item.dek.ko || item.summary.ko)
      : (item.dek.ko || item.summary.ko || item.dek.en || item.summary.en);
    const tKey = tourKey(item.tour);
    const href = buildTglArticleHash(item.rawId);
    const isDaily = item.kind === 'daily';

    // Existing 4-tier image resolver & credit rules
    const resolved = resolveTglMedia(item);
    let mediaHtml = '';
    if (resolved.kind === 'official') {
      mediaHtml = renderOfficialCaptureSlotHtml(resolved.capture, lang, titleText);
    } else if (resolved.kind === 'youtube') {
      mediaHtml = renderYtSlotHtml(resolved.video.youtube_id, resolved.video.title || titleText, resolved.video.channel, lang);
    } else if (resolved.kind === 'press') {
      mediaHtml = renderPressMediaSlotHtml(resolved.mediaImage, resolved.fallbackCapture, lang, titleText);
    }

    return `
      <article class="tgl-daily-hero-card" data-tour="${escapeHtml(item.tour)}">
        ${mediaHtml ? `<div class="tgl-daily-hero-media">${mediaHtml}</div>` : ''}
        <div class="tgl-daily-hero-body">
          <div class="tgl-daily-hero-meta">
            <span class="fw-pill fw-pill--${tKey}">${escapeHtml(item.tour)}</span>
            ${isDaily ? `<span class="tgl-daily-badge">${escapeHtml(str(lang, 'tglDailyBadge'))}</span>` : `<span class="fw-type-pill">${escapeHtml(str(lang, 'tglArticleBadge'))}</span>`}
            <span class="hub-card-date">${escapeHtml(item.date)}</span>
          </div>
          <h2 class="tgl-daily-hero-title">
            <a href="${escapeHtml(href)}" data-tgl-nav="1">${escapeHtml(titleText)}</a>
          </h2>
          ${dekText ? `<p class="tgl-daily-hero-dek">${escapeHtml(dekText)}</p>` : ''}
          <div class="tgl-daily-hero-foot">
            <span class="hub-card-source">${escapeHtml(str(lang, 'tglByline'))}</span>
            <a class="tgl-daily-cta" href="${escapeHtml(href)}" data-tgl-nav="1">${escapeHtml(str(lang, 'tglReadDailyCta'))}</a>
          </div>
        </div>
      </article>
    `;
  }

  function renderCompactEditorialRowHtml(item, lang) {
    const titleText = pickText(item.title, lang);
    const dekText = lang === 'en'
      ? (item.dek.en || item.summary.en || item.dek.ko || item.summary.ko)
      : (item.dek.ko || item.summary.ko || item.dek.en || item.summary.en);
    const tKey = tourKey(item.tour);
    const href = buildTglArticleHash(item.rawId);
    const isDaily = item.kind === 'daily';

    const resolved = resolveTglMedia(item);
    let thumbHtml = '';
    if (resolved.kind === 'youtube') {
      thumbHtml = `<img class="tgl-ed-thumb-img" src="https://i.ytimg.com/vi/${encodeURIComponent(resolved.video.youtube_id)}/hqdefault.jpg" alt="${escapeHtml(titleText)}" loading="lazy" decoding="async" />`;
    } else if (resolved.kind === 'press') {
      const fbPayload = resolved.fallbackCapture && resolved.fallbackCapture.primary
        ? encodeURIComponent(JSON.stringify(resolved.fallbackCapture))
        : '';
      thumbHtml = `<img class="tgl-ed-thumb-img tgl-press-thumb" src="${escapeHtml(resolved.mediaImage.url)}" alt="${escapeHtml(titleText)}" referrerpolicy="no-referrer" loading="lazy" decoding="async" data-fallback-capture-json="${escapeHtml(fbPayload)}" data-lang="${escapeHtml(lang)}" />`;
    } else if (resolved.kind === 'official' && resolved.capture && resolved.capture.primary) {
      thumbHtml = `<img class="tgl-ed-thumb-img" src="${escapeHtml(resolveRel(resolved.capture.primary.path))}" alt="${escapeHtml(titleText)}" loading="lazy" decoding="async" />`;
    }

    return `
      <article class="tgl-editorial-row">
        <a class="tgl-editorial-row-link" href="${escapeHtml(href)}" data-tgl-nav="1">
          ${thumbHtml ? `<div class="tgl-editorial-thumb">${thumbHtml}</div>` : ''}
          <div class="tgl-editorial-info">
            <div class="tgl-editorial-meta">
              <span class="fw-pill fw-pill--${tKey}">${escapeHtml(item.tour)}</span>
              ${isDaily ? `<span class="tgl-daily-badge">${escapeHtml(str(lang, 'tglDailyBadge'))}</span>` : ''}
              <span class="hub-card-date">${escapeHtml(item.date)}</span>
            </div>
            <h3 class="tgl-editorial-title">${escapeHtml(titleText)}</h3>
            ${dekText ? `<p class="tgl-editorial-dek">${escapeHtml(dekText)}</p>` : ''}
          </div>
        </a>
      </article>
    `;
  }

  function renderHorizontalVideoCardHtml(item, lang) {
    const titleText = pickText(item.title, lang);
    const tKey = tourKey(item.tour);
    const hasLink = Boolean(item.sourceUrl && item.sourceUrl !== '#');
    return `
      <article class="tgl-hstrip-card">
        ${item.videoId ? renderYtSlotHtml(item.videoId, titleText, item.channel, lang) : ''}
        <div class="tgl-hstrip-body">
          <div class="tgl-hstrip-meta">
            <span class="fw-pill fw-pill--${tKey}">${escapeHtml(item.tour)}</span>
            <span class="hub-card-date">${escapeHtml(item.date)}</span>
          </div>
          <h3 class="tgl-hstrip-title">${escapeHtml(titleText)}</h3>
          <div class="tgl-hstrip-foot">
            <span class="hub-card-source">${escapeHtml(item.sourceName || '')}</span>
            ${hasLink ? `<a class="hub-card-link" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(str(lang, 'watchYoutube'))}</a>` : ''}
          </div>
        </div>
      </article>
    `;
  }

  function renderPaginationHtml(currentPage, totalPages, lang) {
    if (totalPages <= 1) return '';
    const pages = [];
    for (let p = 1; p <= totalPages; p += 1) {
      if (p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1) {
        pages.push(p);
      } else if (pages[pages.length - 1] !== '...') {
        pages.push('...');
      }
    }
    return `
      <nav class="tgl-pagination" aria-label="페이지 이동">
        <button type="button" class="tgl-page-btn" data-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>
          ${escapeHtml(str(lang, 'tglPagePrev'))}
        </button>
        <div class="tgl-page-nums">
          ${pages
            .map((p) =>
              p === '...'
                ? `<span class="tgl-page-ellipsis">…</span>`
                : `<button type="button" class="tgl-page-btn ${p === currentPage ? 'is-active' : ''}" data-page="${p}" aria-current="${p === currentPage ? 'page' : 'false'}">${p}</button>`
            )
            .join('')}
        </div>
        <button type="button" class="tgl-page-btn" data-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>
          ${escapeHtml(str(lang, 'tglPageNext'))}
        </button>
      </nav>
    `;
  }

  async function renderTglHubView(root, ctx) {
    const lang = ctx.lang;
    root.innerHTML = `<div class="loading-state">${escapeHtml(lang === 'en' ? 'Loading TGL · WTGL data...' : 'TGL · WTGL 데이터를 불러오는 중...')}</div>`;

    await loadTglData(ctx.fetchJson, ctx.unavailableVideoIds);
    const status = tglCache.status;
    const screenshots = tglCache.screenshots;
    const updatedText = formatUpdatedLabel(status?.updated_at);

    // 1. Status cards (WTGL + TGL) — placed BELOW editorial articles per CEO directive
    const statusCardsHtml = ['WTGL', 'TGL']
      .map((lg) => {
        const info = status?.leagues?.[lg];
        if (!info) return '';
        const isMatch = info.state === 'match_day';
        const stateText =
          info.state === 'match_day'
            ? str(lang, 'tglStatusMatchDay')
            : info.state === 'no_match'
              ? str(lang, 'tglStatusNoMatch')
              : str(lang, 'tglStatusOffSeason');
        const msg = lang === 'en' ? (info.message_en || info.message_ko) : (info.message_ko || info.message_en);
        const nm = info.next_match;
        const nextHtml = nm
          ? `
            <div class="tgl-next-box tabular-nums">
              <div>
                <div class="tgl-next-teams">${escapeHtml(nm.home)} vs ${escapeHtml(nm.away)}</div>
                <div class="hub-score-sub">${escapeHtml(str(lang, 'tglNextMatchLabel'))}: ${escapeHtml(nm.date_kst || nm.date_local || '')}</div>
              </div>
              ${
                nm.official_url
                  ? `<a class="hub-card-link" href="${escapeHtml(nm.official_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(str(lang, 'tglOpenOfficial'))}</a>`
                  : ''
              }
            </div>
          `
          : '';
        return `
          <article class="tgl-status-card ${lg === 'WTGL' ? 'tgl-status-card--wtgl' : ''}">
            <div class="tgl-status-head">
              <span class="fw-pill fw-pill--${lg.toLowerCase()}">${lg}</span>
              <span class="tgl-state-pill ${isMatch ? 'is-live' : ''}">${escapeHtml(stateText)}</span>
            </div>
            <p class="tgl-status-msg">${escapeHtml(msg || '')}</p>
            ${nextHtml}
          </article>
        `;
      })
      .join('');

    // 2. Official Site Capture Gallery (compact horizontal strip at bottom)
    const pageNames = str(lang, 'tglPageNames') || {};
    const galleryHtml = screenshots.length
      ? `
        <section class="capture-gallery-sec" aria-label="${escapeHtml(str(lang, 'tglGalleryTitle'))}">
          <div class="hub-month-head">
            <h2 class="hub-month-title">${escapeHtml(str(lang, 'tglGalleryTitle'))}</h2>
            <span class="hub-count-badge">${escapeHtml(str(lang, 'tglGalleryHint'))}</span>
          </div>
          <div class="tgl-hstrip tgl-hstrip--captures" id="tgl-capture-gallery">
            ${screenshots
              .map((shot, idx) => {
                const lg = String(shot.league || 'TGL').toUpperCase();
                const pageLabel = pageNames[shot.page] || shot.page || '';
                const hhmm = extractHHMM(shot.captured_at);
                const credit = str(lang, 'tglCaptureCredit')(lg, hhmm);
                return `
                  <figure class="capture-card tgl-hstrip-capture" style="margin:0;">
                    <button type="button" class="capture-thumb-btn" data-shot-idx="${idx}" aria-label="${escapeHtml(`${lg} ${pageLabel} ${str(lang, 'tglGalleryHint')}`)}">
                      <img src="${escapeHtml(resolveRel(shot.path))}" alt="${escapeHtml(`${lg} ${pageLabel}`)}" loading="lazy" decoding="async" />
                      <span class="capture-zoom-badge">🔍</span>
                    </button>
                    <figcaption class="capture-meta">
                      <div class="capture-meta-top">
                        <span class="fw-pill fw-pill--${lg.toLowerCase()}">${escapeHtml(lg)}</span>
                        <span class="capture-page-name">${escapeHtml(pageLabel)}</span>
                      </div>
                      <div class="capture-credit">${escapeHtml(credit)}</div>
                      ${
                        shot.source_url
                          ? `<a class="capture-ext-link" href="${escapeHtml(shot.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(str(lang, 'tglOpenOfficial'))}</a>`
                          : ''
                      }
                    </figcaption>
                  </figure>
                `;
              })
              .join('')}
          </div>
        </section>
      `
      : '';

    // Compact header so Daily Hero Article appears immediately in the 375px first viewport
    root.innerHTML = `
      <section class="tgl-compact-head" aria-label="${escapeHtml(str(lang, 'tglPageTitle'))}">
        <div class="tgl-compact-head-top">
          <h1 class="tgl-compact-title">${escapeHtml(str(lang, 'tglPageTitle'))}</h1>
          <span class="tgl-compact-updated tabular-nums">${escapeHtml(updatedText || '')}</span>
        </div>
        <div class="hub-chip-row" id="tgl-league-row"></div>
      </section>

      <div id="tgl-top-stories-mount" class="tgl-top-stories-wrap"></div>

      <section class="tgl-status-sec" aria-label="${escapeHtml(str(lang, 'tglStatusHeading'))}">
        <div class="hub-month-head">
          <h2 class="hub-month-title">${escapeHtml(str(lang, 'tglStatusHeading'))}</h2>
        </div>
        <div class="tgl-status-grid">${statusCardsHtml}</div>
        <div id="tgl-tables-mount" class="tgl-tables-grid" aria-label="순위 및 다음 일정"></div>
      </section>

      <div id="tgl-media-mount" style="display:flex;flex-direction:column;gap:24px;"></div>

      ${galleryHtml}
    `;

    // Bind capture gallery click -> Lightbox
    const galleryEl = document.getElementById('tgl-capture-gallery');
    if (galleryEl) {
      galleryEl.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-shot-idx]');
        if (!btn) return;
        const shot = screenshots[Number(btn.dataset.shotIdx)];
        if (shot) openScreenshotLightbox(shot, lang);
      });
    }

    function paintTglBody() {
      const leagueSpecs = [
        { id: 'all', label: str(lang, 'allTours') },
        { id: 'WTGL', label: 'WTGL' },
        { id: 'TGL', label: 'TGL' },
      ];
      document.getElementById('tgl-league-row').innerHTML = leagueSpecs
        .map(
          (sp) => `
            <button type="button" class="hub-chip" data-league="${sp.id}" aria-pressed="${viewState.tglLeague === sp.id}">
              ${escapeHtml(sp.label)}
            </button>
          `
        )
        .join('');

      const filtered = tglCache.tglItems.filter((it) => {
        if (viewState.tglLeague !== 'all' && it.tour !== viewState.tglLeague) return false;
        return true;
      });

      const allArticles = filtered.filter((i) => i.rawType === 'article');
      const editorialArticles = allArticles.filter((i) => Boolean((i.body?.ko || '').trim() || (i.body?.en || '').trim()));
      const externalArticles = allArticles.filter((i) => !((i.body?.ko || '').trim() || (i.body?.en || '').trim()));
      const matches = filtered.filter((i) => i.rawType === 'match');
      const videos = filtered.filter((i) => i.rawType === 'video');

      // 1. Pick latest daily article per league (or fallback to latest editorial article)
      const heroLeagues = viewState.tglLeague === 'all' ? ['WTGL', 'TGL'] : [viewState.tglLeague];
      const heroItems = [];
      heroLeagues.forEach((lg) => {
        const latestDaily = editorialArticles.find((a) => a.tour === lg && a.kind === 'daily');
        if (latestDaily) heroItems.push(latestDaily);
      });
      if (!heroItems.length && editorialArticles.length) {
        heroItems.push(editorialArticles[0]);
      }
      const heroIds = new Set(heroItems.map((h) => h.rawId));

      // 2. Editorial articles list (latest 5 excluding hero cards, + "기사 더 보기")
      const otherEditorial = editorialArticles.filter((a) => !heroIds.has(a.rawId));
      const visibleEditorial = otherEditorial.slice(0, 5);
      const totalEdCount = editorialArticles.length;

      const topStoriesMount = document.getElementById('tgl-top-stories-mount');
      const heroSectionHtml = heroItems.length
        ? `
          <section class="tgl-daily-hero-sec" aria-label="${escapeHtml(str(lang, 'tglDailyBadge'))}">
            <div class="tgl-daily-hero-grid ${heroItems.length > 1 ? 'is-multi' : ''}">
              ${heroItems.map((h) => renderDailyHeroCardHtml(h, lang)).join('')}
            </div>
          </section>
        `
        : '';

      const editorialSectionHtml = visibleEditorial.length
        ? `
          <section class="tgl-editorial-sec" aria-label="${escapeHtml(str(lang, 'tglEditorialHeading'))}">
            <div class="hub-month-head">
              <div style="display:flex;align-items:center;gap:8px;">
                <h2 class="hub-month-title">${escapeHtml(str(lang, 'tglEditorialHeading'))}</h2>
                <span class="hub-count-badge">${escapeHtml(lang === 'en' ? `${totalEdCount}` : `${totalEdCount}편`)}</span>
              </div>
              <a class="tgl-sec-action-link" href="#/tgl/articles">${escapeHtml(str(lang, 'tglMoreArticles'))}</a>
            </div>
            <div class="tgl-editorial-list">
              ${visibleEditorial.map((a) => renderCompactEditorialRowHtml(a, lang)).join('')}
            </div>
            ${
              otherEditorial.length > 5
                ? `
                  <div class="hub-load-more-wrap">
                    <a class="hub-load-more-btn" href="#/tgl/articles" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;">
                      ${escapeHtml(str(lang, 'tglMoreArticles'))} (${totalEdCount})
                    </a>
                  </div>
                `
                : ''
            }
          </section>
        `
        : '';

      topStoriesMount.innerHTML = `${heroSectionHtml}${editorialSectionHtml}`;
      bindCardInteractions(topStoriesMount, lang, ctx);

      // 3. Standings + Upcoming Schedule tables
      const tablesMount = document.getElementById('tgl-tables-mount');
      const leagueOrder = viewState.tglLeague === 'all' ? ['WTGL', 'TGL'] : [viewState.tglLeague];
      const standingsHtml = leagueOrder
        .map((lg) => renderStandingsTableHtml(lg, tglCache.standings, lang))
        .filter(Boolean)
        .join('');

      const rawUpcoming = Array.isArray(tglCache.schedule?.upcoming) ? tglCache.schedule.upcoming : [];
      const filteredUpcoming =
        viewState.tglLeague === 'all'
          ? rawUpcoming
          : rawUpcoming.filter((m) => String(m.league || '').toUpperCase() === viewState.tglLeague);

      tablesMount.innerHTML = `
        <div class="tgl-panel">
          <div class="tgl-panel-head">
            <h2 class="tgl-panel-title">${escapeHtml(str(lang, 'tglStandingsTitle'))}</h2>
          </div>
          ${standingsHtml || `<div class="tgl-table-note">—</div>`}
        </div>
        <div class="tgl-panel">
          <div class="tgl-panel-head">
            <h2 class="tgl-panel-title">${escapeHtml(str(lang, 'tglScheduleTitle'))}</h2>
            <span class="hub-count-badge">${escapeHtml(lang === 'en' ? `${filteredUpcoming.length} matches` : `${filteredUpcoming.length}경기`)}</span>
          </div>
          ${renderScheduleTableHtml(filteredUpcoming, lang)}
        </div>
      `;

      const schedBtn = document.getElementById('tgl-schedule-toggle-btn');
      if (schedBtn) {
        schedBtn.addEventListener('click', () => {
          viewState.tglShowAllSchedule = !viewState.tglShowAllSchedule;
          paintTglBody();
        });
      }

      // 4. Horizontal Video Strip (latest 10 + "영상 전체 보기" -> #/tgl/videos)
      const stripVideos = videos.slice(0, 10);
      const videoStripHtml = stripVideos.length
        ? `
          <section class="tgl-video-strip-sec" aria-label="${escapeHtml(str(lang, 'tglVideosHeading'))}">
            <div class="hub-month-head">
              <div style="display:flex;align-items:center;gap:8px;">
                <h2 class="hub-month-title">${escapeHtml(str(lang, 'tglVideosHeading'))}</h2>
                <span class="hub-count-badge">${escapeHtml(lang === 'en' ? `${videos.length}` : `${videos.length}건`)}</span>
              </div>
              <a class="tgl-sec-action-link" href="#/tgl/videos">${escapeHtml(str(lang, 'tglAllVideosBtn'))}</a>
            </div>
            <div class="tgl-hstrip">
              ${stripVideos.map((v) => renderHorizontalVideoCardHtml(v, lang)).join('')}
              <a class="tgl-hstrip-more-card" href="#/tgl/videos">
                <span class="tgl-hstrip-more-count">${escapeHtml(lang === 'en' ? `${videos.length} Videos` : `전체 ${videos.length}편`)}</span>
                <span class="tgl-hstrip-more-label">${escapeHtml(str(lang, 'tglAllVideosBtn'))}</span>
              </a>
            </div>
          </section>
        `
        : '';

      // 5. Recent Matches (latest 4 + toggle)
      const visibleMatches = viewState.tglShowAllMatches ? matches : matches.slice(0, 4);
      const remMatches = Math.max(0, matches.length - 4);
      const matchesHtml = matches.length
        ? `
          <section class="hub-month-sec" aria-label="${escapeHtml(str(lang, 'tglMatchesHeading'))}">
            <div class="hub-month-head">
              <h2 class="hub-month-title">${escapeHtml(str(lang, 'tglMatchesHeading'))}</h2>
              <span class="hub-count-badge">${escapeHtml(lang === 'en' ? `${matches.length}` : `${matches.length}건`)}</span>
            </div>
            <div class="tgl-hstrip tgl-hstrip--matches">
              ${visibleMatches.map((m) => `<div class="tgl-hstrip-match-slot">${renderUnifiedCardHtml(m, lang, ctx)}</div>`).join('')}
            </div>
            ${
              remMatches > 0
                ? `
                  <div class="hub-load-more-wrap">
                    <button type="button" id="tgl-matches-toggle-btn" class="hub-load-more-btn">
                      ${escapeHtml(viewState.tglShowAllMatches ? str(lang, 'tglMatchesHide') : str(lang, 'tglMatchesMore')(remMatches))}
                    </button>
                  </div>
                `
                : ''
            }
          </section>
        `
        : '';

      // 6. External press links (non-body articles, if any): latest 4 + toggle
      const visibleExt = viewState.tglShowAllExt ? externalArticles : externalArticles.slice(0, 4);
      const remExt = Math.max(0, externalArticles.length - 4);
      const extHtml = externalArticles.length
        ? `
          <section class="hub-month-sec" aria-label="${escapeHtml(str(lang, 'tglExternalLinksHeading'))}">
            <div class="hub-month-head">
              <h2 class="hub-month-title">${escapeHtml(str(lang, 'tglExternalLinksHeading'))}</h2>
              <span class="hub-count-badge">${escapeHtml(lang === 'en' ? `${externalArticles.length}` : `${externalArticles.length}건`)}</span>
            </div>
            <div class="hub-cards-grid">
              ${visibleExt.map((a) => renderUnifiedCardHtml(a, lang, ctx)).join('')}
            </div>
            ${
              remExt > 0
                ? `
                  <div class="hub-load-more-wrap">
                    <button type="button" id="tgl-ext-toggle-btn" class="hub-load-more-btn">
                      ${escapeHtml(viewState.tglShowAllExt ? str(lang, 'tglExternalHide') : str(lang, 'tglExternalMore')(remExt))}
                    </button>
                  </div>
                `
                : ''
            }
          </section>
        `
        : '';

      const mediaMount = document.getElementById('tgl-media-mount');
      mediaMount.innerHTML = [videoStripHtml, matchesHtml, extHtml].join('');
      bindCardInteractions(mediaMount, lang, ctx);

      const matchBtn = document.getElementById('tgl-matches-toggle-btn');
      if (matchBtn) {
        matchBtn.addEventListener('click', () => {
          viewState.tglShowAllMatches = !viewState.tglShowAllMatches;
          paintTglBody();
        });
      }
      const extBtn = document.getElementById('tgl-ext-toggle-btn');
      if (extBtn) {
        extBtn.addEventListener('click', () => {
          viewState.tglShowAllExt = !viewState.tglShowAllExt;
          paintTglBody();
        });
      }
    }

    document.getElementById('tgl-league-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-league]');
      if (!btn) return;
      viewState.tglLeague = btn.dataset.league;
      viewState.tglShowAllMatches = false;
      viewState.tglShowAllExt = false;
      paintTglBody();
    });

    paintTglBody();
    restoreListScrollIfNeeded('#/tgl');
  }

  // =========================================================================
  // 3B. TGL·WTGL Paginated Videos View (#/tgl/videos)
  // =========================================================================
  async function renderTglVideosView(root, ctx) {
    const lang = ctx.lang;
    root.innerHTML = `<div class="loading-state">${escapeHtml(lang === 'en' ? 'Loading videos...' : '영상을 불러오는 중...')}</div>`;
    await loadTglData(ctx.fetchJson, ctx.unavailableVideoIds);

    root.innerHTML = `
      <div class="article-top-nav" style="margin-bottom:12px;">
        <a class="article-back-link" href="#/tgl">${escapeHtml(str(lang, 'tglBackToHub'))}</a>
      </div>
      <section class="hub-banner" aria-label="${escapeHtml(str(lang, 'tglVideosPageTitle'))}">
        <div>
          <p class="hub-kicker">TGL · WTGL VIDEOS</p>
          <h1 class="hub-title">${escapeHtml(str(lang, 'tglVideosPageTitle'))}</h1>
          <p class="hub-desc">${escapeHtml(str(lang, 'tglVideosPageDesc'))}</p>
        </div>
      </section>
      <section class="hub-controls" aria-label="영상 필터 및 검색">
        <div class="hub-search-row">
          <span class="hub-search-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="7" /><line x1="20" y1="20" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input type="search" id="tgl-vid-search" class="hub-search-input" value="${escapeHtml(viewState.tglSearch)}" placeholder="${escapeHtml(str(lang, 'tglSearchPlaceholder'))}" autocomplete="off" />
          <button type="button" id="tgl-vid-search-clear" class="hub-search-clear ${viewState.tglSearch ? '' : 'hidden'}" aria-label="검색어 지우기">×</button>
        </div>
        <div class="hub-chip-row" id="tgl-vid-league-row"></div>
      </section>
      <div id="tgl-videos-page-mount"></div>
    `;

    function paintVideosPage() {
      const leagueSpecs = [
        { id: 'all', label: str(lang, 'allTours') },
        { id: 'WTGL', label: 'WTGL' },
        { id: 'TGL', label: 'TGL' },
      ];
      document.getElementById('tgl-vid-league-row').innerHTML = leagueSpecs
        .map((sp) => `<button type="button" class="hub-chip" data-league="${sp.id}" aria-pressed="${viewState.tglLeague === sp.id}">${escapeHtml(sp.label)}</button>`)
        .join('');

      const q = viewState.tglSearch.trim().toLowerCase();
      const videos = tglCache.tglItems.filter((it) => {
        if (it.rawType !== 'video') return false;
        if (viewState.tglLeague !== 'all' && it.tour !== viewState.tglLeague) return false;
        return itemMatchesQuery(it, q, ctx);
      });

      const mount = document.getElementById('tgl-videos-page-mount');
      if (!videos.length) {
        mount.innerHTML = `<div class="empty-card">${escapeHtml(str(lang, 'tglEmpty'))}</div>`;
        return;
      }

      const totalPages = Math.max(1, Math.ceil(videos.length / TGL_VIDEO_PAGE_SIZE));
      if (viewState.tglVideosPage > totalPages) viewState.tglVideosPage = totalPages;
      if (viewState.tglVideosPage < 1) viewState.tglVideosPage = 1;

      const start = (viewState.tglVideosPage - 1) * TGL_VIDEO_PAGE_SIZE;
      const pageItems = videos.slice(start, start + TGL_VIDEO_PAGE_SIZE);

      mount.innerHTML = `
        <div class="hub-month-head" style="margin-bottom:14px;">
          <span class="hub-count-badge">${escapeHtml(lang === 'en' ? `${videos.length} videos` : `총 ${videos.length}편`)}</span>
          <span class="hub-card-date tabular-nums">${escapeHtml(str(lang, 'tglPageInfo')(viewState.tglVideosPage, totalPages))}</span>
        </div>
        <div class="hub-cards-grid">
          ${pageItems.map((it) => renderUnifiedCardHtml(it, lang, ctx)).join('')}
        </div>
        ${renderPaginationHtml(viewState.tglVideosPage, totalPages, lang)}
      `;
      bindCardInteractions(mount, lang, ctx);

      mount.querySelectorAll('.tgl-page-btn[data-page]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = Number(btn.dataset.page);
          if (Number.isFinite(target) && target >= 1 && target <= totalPages) {
            viewState.tglVideosPage = target;
            paintVideosPage();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        });
      });
    }

    const searchInput = document.getElementById('tgl-vid-search');
    const searchClear = document.getElementById('tgl-vid-search-clear');
    searchInput.addEventListener('input', (e) => {
      viewState.tglSearch = e.target.value || '';
      viewState.tglVideosPage = 1;
      searchClear.classList.toggle('hidden', !viewState.tglSearch);
      paintVideosPage();
    });
    searchClear.addEventListener('click', () => {
      viewState.tglSearch = '';
      viewState.tglVideosPage = 1;
      searchInput.value = '';
      searchClear.classList.add('hidden');
      paintVideosPage();
    });
    document.getElementById('tgl-vid-league-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-league]');
      if (!btn) return;
      viewState.tglLeague = btn.dataset.league;
      viewState.tglVideosPage = 1;
      paintVideosPage();
    });

    paintVideosPage();
  }

  // =========================================================================
  // 3C. TGL·WTGL Paginated Editorial Articles View (#/tgl/articles)
  // =========================================================================
  async function renderTglArticlesView(root, ctx) {
    const lang = ctx.lang;
    root.innerHTML = `<div class="loading-state">${escapeHtml(lang === 'en' ? 'Loading stories...' : '기사를 불러오는 중...')}</div>`;
    await loadTglData(ctx.fetchJson, ctx.unavailableVideoIds);

    root.innerHTML = `
      <div class="article-top-nav" style="margin-bottom:12px;">
        <a class="article-back-link" href="#/tgl">${escapeHtml(str(lang, 'tglBackToHub'))}</a>
      </div>
      <section class="hub-banner" aria-label="${escapeHtml(str(lang, 'tglArticlesPageTitle'))}">
        <div>
          <p class="hub-kicker">FAIRWAY EDITORS · TGL &amp; WTGL</p>
          <h1 class="hub-title">${escapeHtml(str(lang, 'tglArticlesPageTitle'))}</h1>
          <p class="hub-desc">${escapeHtml(str(lang, 'tglArticlesPageDesc'))}</p>
        </div>
      </section>
      <section class="hub-controls" aria-label="기사 필터 및 검색">
        <div class="hub-search-row">
          <span class="hub-search-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="7" /><line x1="20" y1="20" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input type="search" id="tgl-art-search" class="hub-search-input" value="${escapeHtml(viewState.tglSearch)}" placeholder="${escapeHtml(str(lang, 'tglSearchPlaceholder'))}" autocomplete="off" />
          <button type="button" id="tgl-art-search-clear" class="hub-search-clear ${viewState.tglSearch ? '' : 'hidden'}" aria-label="검색어 지우기">×</button>
        </div>
        <div class="hub-chip-row" id="tgl-art-league-row"></div>
      </section>
      <div id="tgl-articles-page-mount"></div>
    `;

    function paintArticlesPage() {
      const leagueSpecs = [
        { id: 'all', label: str(lang, 'allTours') },
        { id: 'WTGL', label: 'WTGL' },
        { id: 'TGL', label: 'TGL' },
      ];
      document.getElementById('tgl-art-league-row').innerHTML = leagueSpecs
        .map((sp) => `<button type="button" class="hub-chip" data-league="${sp.id}" aria-pressed="${viewState.tglLeague === sp.id}">${escapeHtml(sp.label)}</button>`)
        .join('');

      const q = viewState.tglSearch.trim().toLowerCase();
      const articles = tglCache.tglItems.filter((it) => {
        if (it.rawType !== 'article') return false;
        if (!((it.body?.ko || '').trim() || (it.body?.en || '').trim())) return false;
        if (viewState.tglLeague !== 'all' && it.tour !== viewState.tglLeague) return false;
        return itemMatchesQuery(it, q, ctx);
      });

      const mount = document.getElementById('tgl-articles-page-mount');
      if (!articles.length) {
        mount.innerHTML = `<div class="empty-card">${escapeHtml(str(lang, 'tglEmpty'))}</div>`;
        return;
      }

      const totalPages = Math.max(1, Math.ceil(articles.length / TGL_VIDEO_PAGE_SIZE));
      if (viewState.tglArticlesPage > totalPages) viewState.tglArticlesPage = totalPages;
      if (viewState.tglArticlesPage < 1) viewState.tglArticlesPage = 1;

      const start = (viewState.tglArticlesPage - 1) * TGL_VIDEO_PAGE_SIZE;
      const pageItems = articles.slice(start, start + TGL_VIDEO_PAGE_SIZE);

      mount.innerHTML = `
        <div class="hub-month-head" style="margin-bottom:14px;">
          <span class="hub-count-badge">${escapeHtml(lang === 'en' ? `${articles.length} stories` : `총 ${articles.length}편`)}</span>
          <span class="hub-card-date tabular-nums">${escapeHtml(str(lang, 'tglPageInfo')(viewState.tglArticlesPage, totalPages))}</span>
        </div>
        <div class="tgl-editorial-list">
          ${pageItems.map((it) => renderCompactEditorialRowHtml(it, lang)).join('')}
        </div>
        ${renderPaginationHtml(viewState.tglArticlesPage, totalPages, lang)}
      `;
      bindCardInteractions(mount, lang, ctx);

      mount.querySelectorAll('.tgl-page-btn[data-page]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = Number(btn.dataset.page);
          if (Number.isFinite(target) && target >= 1 && target <= totalPages) {
            viewState.tglArticlesPage = target;
            paintArticlesPage();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        });
      });
    }

    const searchInput = document.getElementById('tgl-art-search');
    const searchClear = document.getElementById('tgl-art-search-clear');
    searchInput.addEventListener('input', (e) => {
      viewState.tglSearch = e.target.value || '';
      viewState.tglArticlesPage = 1;
      searchClear.classList.toggle('hidden', !viewState.tglSearch);
      paintArticlesPage();
    });
    searchClear.addEventListener('click', () => {
      viewState.tglSearch = '';
      viewState.tglArticlesPage = 1;
      searchInput.value = '';
      searchClear.classList.add('hidden');
      paintArticlesPage();
    });
    document.getElementById('tgl-art-league-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-league]');
      if (!btn) return;
      viewState.tglLeague = btn.dataset.league;
      viewState.tglArticlesPage = 1;
      paintArticlesPage();
    });

    paintArticlesPage();
    restoreListScrollIfNeeded('#/tgl/articles');
  }

  // =========================================================================
  // 4. TGL·WTGL Magazine Article Detail View (#/tgl/article/<id>)
  // =========================================================================
  async function renderTglArticleView(root, articleId, ctx) {
    const lang = ctx.lang;
    root.innerHTML = `<div class="loading-state">${escapeHtml(lang === 'en' ? 'Loading story...' : '기사를 불러오는 중...')}</div>`;

    await loadTglData(ctx.fetchJson, ctx.unavailableVideoIds);

    const tglArticles = tglCache.tglItems.filter((it) => it.rawType === 'article');
    const currentIndex = tglArticles.findIndex((a) => a.rawId === articleId || a.id === articleId);
    const article = currentIndex >= 0 ? tglArticles[currentIndex] : null;

    const backHash = viewState.lastListHash && (viewState.lastListHash.startsWith('#/archive') || viewState.lastListHash.startsWith('#/tgl'))
      ? viewState.lastListHash
      : '#/tgl';
    const backLabel = backHash.startsWith('#/archive')
      ? str(lang, 'tglBackToArchive')
      : backHash.startsWith('#/tgl/articles')
        ? str(lang, 'tglBackToArticles')
        : str(lang, 'tglBackToHub');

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

    // Hero Media (4-Tier Image Priority: 1. <=3d official capture -> 2. YT highlight -> 3. Press media_image -> 4. Closest official capture)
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

    // Vocab panel in EN mode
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

    // Magazine body (or pending notice + summary)
    const bodyHtml = hasFullBody
      ? `<div class="article-body">${ctx.renderSafeMarkdown(bodyMd)}</div>`
      : `
        <div class="tgl-article-pending-banner">${escapeHtml(str(lang, 'tglArticlePending'))}</div>
        ${fallbackSummary ? `<div class="article-body"><p>${escapeHtml(fallbackSummary)}</p></div>` : ''}
      `;

    // Related Match Scoreboard (if match_ref exists)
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

    // Related Videos (1~3 videos with same match_ref)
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

    // Bottom Sources Box + Conditional Read Original Button (ONLY if read_url exists & not blocked)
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

    // Prev / Next TGL articles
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
            <h1 class="article-title">${escapeHtml(title)}</h1>
            ${
              lang === 'ko' && article.hasKoHeadline && article.originalTitle
                ? `<p class="tgl-article-orig-title">원제: ${escapeHtml(article.originalTitle)}</p>`
                : ''
            }
            ${dek ? `<p class="article-dek">${escapeHtml(dek)}</p>` : ''}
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

    // Safe external links inside rendered markdown body
    root.querySelectorAll('.article-body a[href]').forEach((a) => {
      if (/^https?:/i.test(a.getAttribute('href') || '')) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    });

    // Back button sets scroll restore target
    const backBtn = document.getElementById('tgl-article-back-link');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        viewState.pendingRestoreHash = backHash.startsWith('#/archive')
          ? '#/archive'
          : backHash.startsWith('#/tgl/articles')
            ? '#/tgl/articles'
            : '#/tgl';
      });
    }

    bindCardInteractions(root, lang, ctx);
  }

  global.FairwayTglArchive = {
    loadTglData,
    renderHomeTglStrip,
    renderArchiveView,
    renderTglHubView,
    renderTglVideosView,
    renderTglArticlesView,
    renderTglArticleView,
    restoreListScrollIfNeeded,
  };
})(window);
