/**
 * Fairway 2026 — Unified Archive (#/archive), TGL·WTGL Hub (#/tgl),
 * Home TGL·WTGL Strip, Official Capture Gallery & Lightbox
 * - Uses relative paths (./data/tgl/...) compatible with GitHub Pages subpaths
 * - Strict TGL image rule: ZERO AI illustrations on TGL/WTGL cards (YouTube thumbs or official captures only)
 * - In-place youtube-nocookie lite-embed (single active player across entire page)
 */
(function (global) {
  'use strict';

  const { STRINGS, pickText, formatMoney } = global.FairwayI18n;
  const ARCHIVE_PAGE_SIZE = 24;
  const TGL_VIDEO_PAGE_SIZE = 12;

  const tglCache = {
    loaded: false,
    loadingPromise: null,
    status: null,
    index: null,
    standings: null,
    schedule: null,
    archiveRaw: [],       // { ym, items }
    tglItems: [],         // normalized TGL/WTGL items
    matchHighlightMap: new Map(), // matchId -> { video_id, title, channel }
    screenshots: [],      // from status.json
  };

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
    tglVideoLimit: TGL_VIDEO_PAGE_SIZE,
  };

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
  async function loadTglData(fetchJson) {
    if (tglCache.loaded) return tglCache;
    if (tglCache.loadingPromise) return tglCache.loadingPromise;

    tglCache.loadingPromise = (async () => {
      const safe = (p) => fetchJson(p).catch(() => null);
      const [status, index, standings, schedule] = await Promise.all([
        safe('./data/tgl/status.json'),
        safe('./data/tgl/index.json'),
        safe('./data/tgl/standings.json'),
        safe('./data/tgl/schedule.json'),
      ]);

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

      // Build match_ref -> best highlight video map
      const highlightMap = new Map();
      const allRawItems = [];
      fetched.forEach(({ ym, items }) => {
        items.forEach((it) => {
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
        });
      });
      tglCache.matchHighlightMap = highlightMap;

      // Normalize TGL items
      const normalized = allRawItems.map(({ ym, it }) => {
        const league = String(it.league || 'TGL').toUpperCase();
        const dateStr = formatDateOnly(it.published_at) || `${ym}-01`;
        const year = dateStr.slice(0, 4) || ym.slice(0, 4);
        const mappedType = it.type === 'match' ? 'event' : (it.type === 'video' ? 'video' : 'article');
        return {
          id: `tgl-${it.id}`,
          rawId: it.id,
          origin: 'tgl',
          rawType: it.type,
          type: mappedType,
          tour: league,
          year,
          month: ym,
          date: dateStr,
          publishedAt: it.published_at || `${dateStr}T00:00:00+09:00`,
          title: { ko: it.title || '', en: it.title || '' },
          summary: {
            ko: it.summary_ko || '',
            en: it.summary_en || '',
          },
          vocab: Array.isArray(it.vocab) && it.vocab.length ? it.vocab : null,
          videoId: it.video_id || null,
          channel: it.source_name || league,
          matchRef: it.match_ref || null,
          matchData: it.match || null,
          sourceName: it.source_name || league,
          sourceUrl: it.source_url || it.match?.official_url || '#',
          isInternalLink: false,
        };
      });

      normalized.sort((a, b) => String(b.publishedAt || b.date).localeCompare(String(a.publishedAt || a.date)));
      tglCache.tglItems = normalized;
      tglCache.loaded = true;
      return tglCache;
    })();

    return tglCache.loadingPromise;
  }

  /**
   * Official Screenshot Picker (Strict TGL Image Rule #4):
   * - Match without linked video: closest capture of league (prefer results/schedule, then home)
   * - Article: closest capture of league (prefer home)
   * - Fallback if file missing (e.g. >30d deleted): latest capture of that league
   */
  function pickOfficialCapture(league, targetIso, preferredPages) {
    const shots = tglCache.screenshots.filter(
      (s) => s && s.path && String(s.league || '').toUpperCase() === String(league || '').toUpperCase()
    );
    if (!shots.length) return { primary: null, fallback: null };

    const targetTs = parseTs(targetIso);
    const byLatest = [...shots].sort((a, b) => parseTs(b.captured_at) - parseTs(a.captured_at));
    const latest = byLatest[0];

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

  // =========================================================================
  // Shared Card Renderer (Fairway + TGL/WTGL)
  // =========================================================================
  function renderYtSlotHtml(videoId, titleText, channelLabel, lang) {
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

    // Top Media Slot (Strict TGL Image Rule #4: ZERO AI illustrations on TGL/WTGL cards!)
    let mediaHtml = '';
    if (item.type === 'video' && item.videoId) {
      mediaHtml = renderYtSlotHtml(item.videoId, titleText, item.channel, lang);
    } else if (item.origin === 'tgl' && item.rawType === 'match') {
      const linkedHl = tglCache.matchHighlightMap.get(item.rawId);
      if (linkedHl && linkedHl.youtube_id) {
        mediaHtml = renderYtSlotHtml(linkedHl.youtube_id, linkedHl.title || titleText, linkedHl.channel, lang);
      } else {
        const cap = pickOfficialCapture(item.tour, item.publishedAt, ['results', 'schedule', 'home']);
        mediaHtml = renderOfficialCaptureSlotHtml(cap, lang, titleText);
      }
    } else if (item.origin === 'tgl' && item.rawType === 'article') {
      const cap = pickOfficialCapture(item.tour, item.publishedAt, ['home', 'results', 'schedule']);
      mediaHtml = renderOfficialCaptureSlotHtml(cap, lang, titleText);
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

    const linkLabel = item.type === 'video'
      ? str(lang, 'watchYoutube')
      : item.isInternalLink
        ? str(lang, 'readStoryShort')
        : str(lang, 'sourceShort');
    const linkAttrs = item.isInternalLink ? '' : 'target="_blank" rel="noopener noreferrer"';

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
          <h3 class="hub-card-title">${escapeHtml(titleText)}</h3>
          ${scoreboardHtml}
          ${eventBoxHtml}
          ${summaryText ? `<p class="hub-card-summary">${escapeHtml(summaryText)}</p>` : ''}
          ${vocabHtml}
        </div>
        <div class="hub-card-foot">
          <span class="hub-card-source">${escapeHtml(item.sourceName || '')}</span>
          <a class="hub-card-link" href="${escapeHtml(item.sourceUrl || '#')}" ${linkAttrs}>${escapeHtml(linkLabel)}</a>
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
    root.querySelectorAll('img.tgl-official-thumb').forEach((img) => {
      img.addEventListener('error', () => {
        const fb = img.dataset.fallbackCapture || '';
        if (fb && !img.dataset.triedFallback) {
          img.dataset.triedFallback = '1';
          img.src = fb;
          return;
        }
        const slot = img.closest('.hub-media-slot');
        if (slot) slot.remove();
      });
      img.addEventListener('click', () => {
        try {
          const shot = JSON.parse(decodeURIComponent(img.dataset.shot || ''));
          if (shot && shot.path) openScreenshotLightbox(shot, lang);
        } catch (_) {}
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
      await loadTglData(ctx.fetchJson);
    } catch (_) {
      return;
    }
    const status = tglCache.status;
    if (!status || !status.leagues) return;

    const latestVideo =
      tglCache.tglItems.find((i) => i.rawType === 'video' && i.videoId && /highlight/i.test(i.title.en || '')) ||
      tglCache.tglItems.find((i) => i.rawType === 'video' && i.videoId) ||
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

          if (ev.video && ev.video.youtube_id && !seenVideos.has(ev.video.youtube_id)) {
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
      loadTglData(ctx.fetchJson),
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
  }

  // =========================================================================
  // 3. TGL·WTGL Hub View (#/tgl)
  // =========================================================================
  function renderStandingsTableHtml(leagueKey, standingsData, lang) {
    const lg = standingsData?.leagues?.[leagueKey];
    if (!lg || !Array.isArray(lg.rows)) return '';
    const playoffSpots = lg.playoff_spots || 4;
    const rowsHtml = lg.rows
      .map((r, idx) => {
        const isCutline = idx + 1 === playoffSpots && idx + 1 < lg.rows.length;
        return `
          <tr class="${isCutline ? 'cutline-after' : ''}">
            <td><strong>${escapeHtml(r.rank)}</strong></td>
            <td class="team-cell">${escapeHtml(r.team)}</td>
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
          <table class="tgl-table">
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
    const visible = viewState.tglShowAllSchedule ? upcomingList : upcomingList.slice(0, 6);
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

    const toggleBtn = upcomingList.length > 6
      ? `
        <button type="button" id="tgl-schedule-toggle-btn" class="hub-reset-btn" style="align-self:flex-start;">
          ${escapeHtml(viewState.tglShowAllSchedule ? str(lang, 'tglHideSchedule') : str(lang, 'tglShowAllSchedule')(upcomingList.length))}
        </button>
      `
      : '';

    return `
      <div class="tgl-table-scroll">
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

  async function renderTglHubView(root, ctx) {
    const lang = ctx.lang;
    root.innerHTML = `<div class="loading-state">${escapeHtml(lang === 'en' ? 'Loading TGL · WTGL data...' : 'TGL · WTGL 데이터를 불러오는 중...')}</div>`;

    await loadTglData(ctx.fetchJson);
    const status = tglCache.status;
    const screenshots = tglCache.screenshots;
    const updatedText = formatUpdatedLabel(status?.updated_at);

    // 1. Status cards (WTGL + TGL)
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

    // 2. Today's Official Site Capture Gallery
    const pageNames = str(lang, 'tglPageNames') || {};
    const galleryHtml = screenshots.length
      ? `
        <section class="capture-gallery-sec" aria-label="${escapeHtml(str(lang, 'tglGalleryTitle'))}">
          <div class="hub-month-head">
            <h2 class="hub-month-title">${escapeHtml(str(lang, 'tglGalleryTitle'))}</h2>
            <span class="hub-count-badge">${escapeHtml(str(lang, 'tglGalleryHint'))}</span>
          </div>
          <div class="capture-gallery-grid" id="tgl-capture-gallery">
            ${screenshots
              .map((shot, idx) => {
                const lg = String(shot.league || 'TGL').toUpperCase();
                const pageLabel = pageNames[shot.page] || shot.page || '';
                const hhmm = extractHHMM(shot.captured_at);
                const credit = str(lang, 'tglCaptureCredit')(lg, hhmm);
                return `
                  <figure class="capture-card" style="margin:0;">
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

    root.innerHTML = `
      <section class="hub-banner" aria-label="${escapeHtml(str(lang, 'tglPageTitle'))}">
        <div>
          <p class="hub-kicker">INDOOR GOLF LEAGUE · DAILY</p>
          <h1 class="hub-title">${escapeHtml(str(lang, 'tglPageTitle'))}</h1>
          <p class="hub-desc">${escapeHtml(str(lang, 'tglPageDesc'))}</p>
        </div>
        <div class="hub-stats tabular-nums">
          <span class="hub-stat-chip">${escapeHtml(str(lang, 'tglUpdatedAt'))}<strong>${escapeHtml(updatedText || '—')}</strong></span>
          <span class="hub-stat-chip">${escapeHtml(lang === 'en' ? 'Items' : '누적 기록')}<strong>${tglCache.tglItems.length}</strong></span>
        </div>
      </section>

      <section class="tgl-status-grid" aria-label="오늘의 리그 상태">
        ${statusCardsHtml}
      </section>

      ${galleryHtml}

      <section class="hub-controls" aria-label="TGL·WTGL 필터 및 검색">
        <div class="hub-search-row">
          <span class="hub-search-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="7" /><line x1="20" y1="20" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input
            type="search"
            id="tgl-search-input"
            class="hub-search-input"
            value="${escapeHtml(viewState.tglSearch)}"
            placeholder="${escapeHtml(str(lang, 'tglSearchPlaceholder'))}"
            autocomplete="off"
          />
          <button type="button" id="tgl-search-clear" class="hub-search-clear ${viewState.tglSearch ? '' : 'hidden'}" aria-label="검색어 지우기">×</button>
        </div>
        <div class="hub-chip-row" id="tgl-league-row"></div>
      </section>

      <section id="tgl-tables-mount" class="tgl-tables-grid" aria-label="순위 및 다음 일정"></section>

      <div id="tgl-content-mount" style="display:flex;flex-direction:column;gap:28px;"></div>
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

      // Standings + Upcoming Schedule tables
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

      // Filter matches / videos / articles
      const q = viewState.tglSearch.trim().toLowerCase();
      const filtered = tglCache.tglItems.filter((it) => {
        if (viewState.tglLeague !== 'all' && it.tour !== viewState.tglLeague) return false;
        return itemMatchesQuery(it, q, ctx);
      });

      const matches = filtered.filter((i) => i.rawType === 'match');
      const videos = filtered.filter((i) => i.rawType === 'video');
      const articles = filtered.filter((i) => i.rawType === 'article');

      const contentMount = document.getElementById('tgl-content-mount');
      if (!filtered.length) {
        contentMount.innerHTML = `<div class="empty-card">${escapeHtml(str(lang, 'tglEmpty'))}</div>`;
        return;
      }

      const visibleVideos = videos.slice(0, viewState.tglVideoLimit);
      const remVideos = Math.max(0, videos.length - visibleVideos.length);

      const renderBlock = (heading, items, totalCnt, extraHtml = '') => {
        if (!items.length) return '';
        const cntLabel = lang === 'en' ? `${totalCnt}` : `${totalCnt}건`;
        return `
          <section class="hub-month-sec">
            <div class="hub-month-head">
              <h2 class="hub-month-title">${escapeHtml(heading)}</h2>
              <span class="hub-count-badge">${escapeHtml(cntLabel)}</span>
            </div>
            <div class="hub-cards-grid">
              ${items.map((it) => renderUnifiedCardHtml(it, lang, ctx)).join('')}
            </div>
            ${extraHtml}
          </section>
        `;
      };

      const videoMoreHtml = remVideos > 0
        ? `
          <div class="hub-load-more-wrap">
            <button type="button" id="tgl-videos-more-btn" class="hub-load-more-btn">
              ${escapeHtml(str(lang, 'archiveLoadMore')(remVideos))}
            </button>
          </div>
        `
        : '';

      contentMount.innerHTML = [
        renderBlock(str(lang, 'tglMatchesHeading'), matches, matches.length),
        renderBlock(str(lang, 'tglVideosHeading'), visibleVideos, videos.length, videoMoreHtml),
        renderBlock(str(lang, 'tglArticlesHeading'), articles, articles.length),
      ].join('');

      bindCardInteractions(contentMount, lang, ctx);

      const vidMoreBtn = document.getElementById('tgl-videos-more-btn');
      if (vidMoreBtn) {
        vidMoreBtn.addEventListener('click', () => {
          viewState.tglVideoLimit += TGL_VIDEO_PAGE_SIZE;
          paintTglBody();
        });
      }
    }

    const searchInput = document.getElementById('tgl-search-input');
    const searchClear = document.getElementById('tgl-search-clear');
    searchInput.addEventListener('input', (e) => {
      viewState.tglSearch = e.target.value || '';
      viewState.tglVideoLimit = TGL_VIDEO_PAGE_SIZE;
      searchClear.classList.toggle('hidden', !viewState.tglSearch);
      paintTglBody();
    });
    searchClear.addEventListener('click', () => {
      viewState.tglSearch = '';
      viewState.tglVideoLimit = TGL_VIDEO_PAGE_SIZE;
      searchInput.value = '';
      searchClear.classList.add('hidden');
      paintTglBody();
    });

    document.getElementById('tgl-league-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-league]');
      if (!btn) return;
      viewState.tglLeague = btn.dataset.league;
      viewState.tglVideoLimit = TGL_VIDEO_PAGE_SIZE;
      paintTglBody();
    });

    paintTglBody();
  }

  global.FairwayTglArchive = {
    loadTglData,
    renderHomeTglStrip,
    renderArchiveView,
    renderTglHubView,
  };
})(window);
