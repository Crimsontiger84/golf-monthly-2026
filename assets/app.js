/**
 * Fairway 2026 — 골프 월간 매거진 메인 애플리케이션 (REV-009)
 * - 상대경로 기반 (GitHub Pages 하위 경로 /golf-monthly-2026/ 완벽 호환)
 * - data/index.json → data/2026/MM.json + data/2026/MM.articles.json + data/players.json 로드
 * - index.json 부재 시 _sample.json + 메모리 상수 샘플 기사로 폴백
 * - 해시 라우팅: #/2026-04, #/2026-04?tour=KLPGA, #/2026-04/article/<id>, #/player/<id>
 */
(() => {
  'use strict';

  const {
    STRINGS,
    pickText,
    formatMoney,
    formatDateRange,
    formatSingleDate,
    formatCountry,
    hostLabel,
  } = window.FairwayI18n;

  const LANG_KEY = 'fairway2026_lang';
  const THEME_KEY = 'fairway2026_theme';
  const VALID_TOURS = ['PGA', 'LPGA', 'KPGA', 'KLPGA'];
  const TOC_SECTION_ORDER = ['editor', 'tour', 'industry', 'player', 'numbers'];
  const CHART_COLORS = ['#1b4332', '#b45309', '#1e40af', '#be185d'];
  const SVG_FONT = 'Pretendard Variable, Pretendard, -apple-system, BlinkMacSystemFont, system-ui, sans-serif';

  function getBuildVersion() {
    const meta = document.querySelector('meta[name="build"]');
    const val = meta ? (meta.getAttribute('content') || '').trim() : '';
    return val || 'dev';
  }
  const BUILD_VERSION = getBuildVersion();

  // 실제 MM.articles.json이 없는 샘플 폴백 환경에서만 사용하는 메모리 상수
  const FALLBACK_SAMPLE_ARTICLES = {
    year: 2026,
    month: 4,
    articles: [
      {
        id: 'sample-cover',
        section: 'cover',
        order: 1,
        tour: 'PGA',
        title: {
          ko: '샘플 커버 스토리: 봄의 메이저 개막전',
          en: 'Sample Cover Story: Spring Major Opener',
        },
        dek: {
          ko: '실제 월간 기사 데이터(MM.articles.json)가 연결되기 전 화면 레이아웃 확인용 메모리 샘플 기사입니다.',
          en: 'In-memory fallback article displayed when real monthly article data is unavailable.',
        },
        byline: {
          ko: '페어웨이 편집부 · 샘플',
          en: 'Fairway Editors · Sample',
        },
        date: '2026-04-30',
        read_min: 3,
        hero: {
          src: '',
          alt: { ko: '샘플 커버 일러스트 플레이스홀더', en: 'Sample cover illustration placeholder' },
          credit: { ko: '샘플 플레이스홀더', en: 'Sample placeholder' },
        },
        body: {
          ko: '샘플 기사 본문의 첫 문단입니다. 첫 글자 드롭캡과 680px 가독성 본문 폭을 점검합니다.\n\n## 샘플 소제목\n\n이 영역에는 마크다운으로 작성된 매거진 본문, 인용구, 인라인 SVG 차트, 관련 대회 결과 박스가 표시됩니다.',
          en: 'This is the opening paragraph of the fallback sample story, verifying the drop cap and 680px editorial column.\n\n## Sample Subheading\n\nReal issues render full markdown stories, pull quotes, inline SVG charts, and verified tournament result boxes here.',
        },
        pull_quote: {
          ko: '봄의 페어웨이 위에서 새로운 시즌의 이야기가 시작됩니다.',
          en: 'A new season begins across the spring fairways.',
          by: { ko: '페어웨이 편집부', en: 'Fairway Editors' },
        },
        event_ids: [],
        player_ids: [],
        charts: [],
        sources: [],
      },
      {
        id: 'sample-editor',
        section: 'editor',
        order: 2,
        title: {
          ko: '에디터 노트: 페어웨이 2026 안내',
          en: "Editor's Note: Welcome to Fairway 2026",
        },
        dek: {
          ko: '4대 투어 경기 결과와 심층 기사를 함께 읽는 월간 골프 웹진입니다.',
          en: 'A monthly golf webzine pairing verified tournament records with editorial stories.',
        },
        byline: {
          ko: '페어웨이 편집부 · 샘플',
          en: 'Fairway Editors · Sample',
        },
        date: '2026-04-30',
        read_min: 1,
        hero: {
          src: '',
          alt: { ko: '에디터 노트 플레이스홀더', en: "Editor's note placeholder" },
          credit: { ko: '샘플 플레이스홀더', en: 'Sample placeholder' },
        },
        body: {
          ko: '페어웨이 2026은 매월 주요 투어 리포트, 산업 이슈, 이달의 선수, 핵심 숫자를 한 권의 호로 묶어 전합니다.',
          en: 'Each monthly issue of Fairway 2026 gathers tour reports, industry briefs, Player of the Month, and key statistics.',
        },
        event_ids: [],
        player_ids: [],
        charts: [],
        sources: [],
      },
    ],
  };

  const state = {
    lang: loadSavedLang(),
    usingSample: false,
    index: null,            // { year, months: [{month, status}] }
    players: [],            // players.json
    playerMap: {},          // id -> player
    monthCache: {},         // "YYYY-MM" -> MM.json
    articlesCache: {},      // "YYYY-MM" -> MM.articles.json | null
    allMonthsLoaded: false,
    unavailableVideoIds: new Set(),
    route: { type: 'month', year: 2026, month: 4, tour: 'ALL', articleId: null, playerId: null },
    lastMonthHash: null,
    resultsOpen: false,
  };

  function loadSavedLang() {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (saved === 'ko' || saved === 'en') return saved;
    } catch (_) {
      // ignore storage errors
    }
    return 'ko';
  }

  function saveLang(lang) {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch (_) {
      // ignore
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function t(key) {
    return STRINGS[state.lang][key];
  }

  function normalizeSearch(s) {
    return String(s || '').toLowerCase().replace(/\s+/g, '');
  }

  function resolveAssetPath(src) {
    if (!src) return '';
    if (/^(https?:|data:|\/|\.\.?\/)/i.test(src)) return src;
    return `./${src}`;
  }

  // =========================================================================
  // 데이터 로딩 (상대경로, ?v=<meta build> 캐시 무효화, index.json 없을 때만 _sample.json 폴백)
  // =========================================================================
  async function fetchJson(relPath) {
    const sep = relPath.includes('?') ? '&' : '?';
    const url = `${relPath}${sep}v=${encodeURIComponent(BUILD_VERSION)}`;
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status} (${relPath})`);
    return res.json();
  }

  function isUnavailableVideoId(vid) {
    if (!vid || typeof vid !== 'string') return false;
    return state.unavailableVideoIds.has(vid.trim());
  }

  function extractYoutubeIdFromUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const m = url.match(/(?:i\.ytimg\.com|img\.youtube\.com)\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\//i);
    return m ? m[1] : '';
  }

  async function loadUnavailableVideos() {
    try {
      const data = await fetchJson('./data/tgl/unavailable.json');
      const ids = Array.isArray(data?.video_ids) ? data.video_ids : [];
      state.unavailableVideoIds = new Set(
        ids.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim())
      );
    } catch (_) {
      state.unavailableVideoIds = new Set();
    }
  }

  async function initData() {
    const unavailablePromise = loadUnavailableVideos();
    try {
      const indexData = await fetchJson('./data/index.json');
      state.index = indexData;
      state.usingSample = false;

      try {
        const playersData = await fetchJson('./data/players.json');
        setPlayers(Array.isArray(playersData) ? playersData : []);
      } catch (_) {
        setPlayers([]);
      }
    } catch (_) {
      // index.json이 없을 때만 개발용 _sample.json + 메모리 샘플 기사 폴백
      const sample = await fetchJson('./data/_sample.json');
      state.usingSample = true;
      const year = sample.year || 2026;
      const month = sample.month || 4;
      const key = `${year}-${String(month).padStart(2, '0')}`;
      state.index = {
        year,
        months: Array.from({ length: 12 }, (_, idx) => ({
          month: idx + 1,
          status: idx + 1 === month ? (sample.status || 'published') : 'planned',
        })),
      };
      state.monthCache[key] = sample;
      state.articlesCache[key] = FALLBACK_SAMPLE_ARTICLES;
      setPlayers(Array.isArray(sample._players) ? sample._players : []);
      state.allMonthsLoaded = true;
    }
    await unavailablePromise;
  }

  function setPlayers(list) {
    state.players = list;
    state.playerMap = Object.fromEntries(list.map((p) => [p.id, p]));
  }

  function getDefaultMonth() {
    const months = state.index?.months || [];
    const published = months.filter((m) => m.status === 'published');
    if (published.length > 0) {
      return published[published.length - 1].month;
    }
    const inProg = months.find((m) => m.status === 'in_progress');
    return inProg ? inProg.month : 4;
  }

  async function loadMonthData(year, month) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (state.monthCache[key]) return state.monthCache[key];
    const data = await fetchJson(`./data/${year}/${String(month).padStart(2, '0')}.json`);
    state.monthCache[key] = data;
    return data;
  }

  async function loadArticlesData(year, month) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (Object.prototype.hasOwnProperty.call(state.articlesCache, key)) {
      return state.articlesCache[key];
    }
    try {
      const data = await fetchJson(`./data/${year}/${String(month).padStart(2, '0')}.articles.json`);
      state.articlesCache[key] = data;
      return data;
    } catch (_) {
      const fallback = state.usingSample ? FALLBACK_SAMPLE_ARTICLES : null;
      state.articlesCache[key] = fallback;
      return fallback;
    }
  }

  async function ensureAllPublishedMonthsLoaded() {
    if (state.allMonthsLoaded || !state.index) return;
    const year = state.index.year || 2026;
    const targets = (state.index.months || []).filter(
      (m) => m.status === 'published' || m.status === 'in_progress'
    );
    await Promise.all(
      targets.map(async (m) => {
        await Promise.all([
          loadMonthData(year, m.month).catch(() => null),
          loadArticlesData(year, m.month).catch(() => null),
        ]);
      })
    );
    state.allMonthsLoaded = true;
  }

  // =========================================================================
  // 해시 라우팅 (#/2026-04?tour=KLPGA, #/2026-04/article/<id>, #/player/<id>)
  // =========================================================================
  function parseHash() {
    let raw = (window.location.hash || '').replace(/^#\/?/, '');
    if (!raw && window.location.search) {
      const sp = new URLSearchParams(window.location.search);
      const qView = (sp.get('view') || '').toLowerCase();
      const qIssue = (sp.get('issue') || '').trim();
      if (qView === 'archive' || qView === 'tgl' || qView === 'magazine') {
        raw = qView;
      } else if (/^\d{4}-\d{1,2}$/.test(qIssue)) {
        raw = qIssue;
      }
    }
    const [pathPart, queryPart] = raw.split('?');
    const params = new URLSearchParams(queryPart || '');
    const cleanPath = (pathPart || '').replace(/\/+$/, '').toLowerCase();

    if (!cleanPath || cleanPath === 'archive') {
      return { type: 'archive', preset: null };
    }
    const leadMatch = pathPart.match(/^lead\/([^/]+)$/i);
    if (leadMatch) {
      return {
        type: 'lead',
        leadId: decodeURIComponent(leadMatch[1]),
      };
    }
    const tglArtMatch = pathPart.match(/^tgl\/article\/([^/]+)$/i);
    if (tglArtMatch) {
      return {
        type: 'tgl-article',
        articleId: decodeURIComponent(tglArtMatch[1]),
      };
    }
    if (cleanPath === 'tgl/videos') {
      return { type: 'archive', preset: { tour: 'TGL', type: 'video' } };
    }
    if (cleanPath === 'tgl/articles') {
      return { type: 'archive', preset: { tour: 'TGL', type: 'article' } };
    }
    if (cleanPath === 'tgl') {
      return { type: 'archive', preset: { tour: 'TGL', type: 'all' } };
    }
    if (cleanPath === 'magazine') {
      const defYear = state.index?.year || 2026;
      const defMonth = getDefaultMonth();
      const tourRaw = (params.get('tour') || 'ALL').toUpperCase();
      const tour = VALID_TOURS.includes(tourRaw) ? tourRaw : 'ALL';
      return { type: 'month', year: defYear, month: defMonth, tour };
    }

    const articleMatch = pathPart.match(/^(\d{4})-(\d{1,2})\/article\/([^/]+)$/);
    if (articleMatch) {
      return {
        type: 'article',
        year: Number(articleMatch[1]),
        month: Number(articleMatch[2]),
        articleId: decodeURIComponent(articleMatch[3]),
      };
    }

    const playerMatch = pathPart.match(/^player\/([^/]+)$/);
    if (playerMatch) {
      return {
        type: 'player',
        playerId: decodeURIComponent(playerMatch[1]),
      };
    }

    const monthMatch = pathPart.match(/^(\d{4})-(\d{1,2})$/);
    if (monthMatch) {
      const year = Number(monthMatch[1]);
      const month = Number(monthMatch[2]);
      const tourRaw = (params.get('tour') || 'ALL').toUpperCase();
      const tour = VALID_TOURS.includes(tourRaw) ? tourRaw : 'ALL';
      const entry = (state.index?.months || []).find((m) => m.month === month);
      if (entry && entry.status !== 'planned') {
        return { type: 'month', year, month, tour };
      }
    }

    return { type: 'archive', preset: null };
  }

  function buildMonthHash(year, month, tour = 'ALL') {
    const mm = String(month).padStart(2, '0');
    return tour && tour !== 'ALL' ? `#/${year}-${mm}?tour=${tour}` : `#/${year}-${mm}`;
  }

  function buildArticleHash(year, month, articleId) {
    const mm = String(month).padStart(2, '0');
    return `#/${year}-${mm}/article/${encodeURIComponent(articleId)}`;
  }

  function navigateTo(hash) {
    if (window.location.hash === hash) {
      handleRoute();
    } else {
      window.location.hash = hash;
    }
  }

  // =========================================================================
  // 상단 기사 읽기 진행 바
  // =========================================================================
  function setReadProgressVisible(visible) {
    const track = document.getElementById('read-progress-track');
    const fill = document.getElementById('read-progress-fill');
    if (!track || !fill) return;
    if (visible) {
      track.classList.remove('hidden');
      updateReadProgress();
    } else {
      track.classList.add('hidden');
      fill.style.width = '0%';
    }
  }

  function updateReadProgress() {
    if (state.route.type !== 'article' && state.route.type !== 'tgl-article' && state.route.type !== 'lead') return;
    const fill = document.getElementById('read-progress-fill');
    if (!fill) return;
    const docEl = document.documentElement;
    const scrollTop = window.scrollY || docEl.scrollTop || 0;
    const maxScroll = Math.max(1, docEl.scrollHeight - window.innerHeight);
    const pct = Math.min(100, Math.max(0, (scrollTop / maxScroll) * 100));
    fill.style.width = `${pct.toFixed(1)}%`;
  }

  // =========================================================================
  // 이미지 선택 규칙(REV-013): 한 곳에서 화면별 정책 관리
  // - 'article-hero': 원문 실제 사진(hero_photo) 우선, 없거나 실패 시 AI 일러스트(hero)
  // - 'home-cover' | 'toc' | 'player' | 'more-articles': 항상 AI 일러스트(hero)만 사용
  // =========================================================================
  function getValidPhoto(photoObj) {
    if (!photoObj || typeof photoObj.src !== 'string') return null;
    const src = photoObj.src.trim();
    if (!/^https:\/\//i.test(src)) return null;
    const ytId = extractYoutubeIdFromUrl(src);
    if (ytId && isUnavailableVideoId(ytId)) return null;
    return {
      src,
      outlet: photoObj.outlet || hostLabel(photoObj.url || src),
      url: typeof photoObj.url === 'string' && /^https?:\/\//i.test(photoObj.url.trim()) ? photoObj.url.trim() : '',
    };
  }

  function pickImage(article, context) {
    const title = pickText(article?.title, state.lang) || 'Fairway 2026';
    const illustSrc = resolveAssetPath(article?.hero?.src || '');
    const illustAlt = pickText(article?.hero?.alt, state.lang) || title;
    const illustCredit = pickText(article?.hero?.credit, state.lang) || t('aiIllustCredit');

    if (context === 'article-hero') {
      const validPhoto = getValidPhoto(article?.hero_photo);
      if (validPhoto) {
        return {
          isPhoto: true,
          src: validPhoto.src,
          alt: `${title} (${validPhoto.outlet})`,
          outlet: validPhoto.outlet,
          url: validPhoto.url,
          fallbackSrc: illustSrc,
          fallbackAlt: illustAlt,
          fallbackCredit: illustCredit,
        };
      }
    }

    return {
      isPhoto: false,
      src: illustSrc,
      alt: illustAlt,
      outlet: '',
      url: '',
      fallbackSrc: '',
      fallbackAlt: illustAlt,
      fallbackCredit: illustCredit,
    };
  }

  function buildMobileWebpSrc(src) {
    if (!src || !/assets\/img\/.*\.webp(\?.*)?$/i.test(src) || /-800\.webp(\?.*)?$/i.test(src)) {
      return '';
    }
    return src.replace(/\.webp(\?.*)?$/i, '-800.webp$1');
  }

  function renderMediaFrameHtml(article, context, eager = false) {
    const picked = pickImage(article, context);
    const placeholderHtml = `
      <div class="art-media-placeholder" aria-hidden="true">
        <div class="placeholder-emblem">
          <svg width="38" height="38" viewBox="0 0 24 24" fill="none">
            <path d="M8 20V4l9 4.2L8 12.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
            <ellipse cx="9" cy="20.5" rx="4.5" ry="1.3" fill="currentColor" opacity="0.35" />
          </svg>
          <span class="placeholder-label">FAIRWAY 2026</span>
        </div>
      </div>
    `;

    if (!picked.src) {
      return `<div class="art-media-frame is-placeholder">${placeholderHtml}</div>`;
    }

    const mobileWebp = !picked.isPhoto ? buildMobileWebpSrc(picked.src) : '';
    const imgHtml = `
      <img
        class="art-hero-img"
        src="${escapeHtml(picked.src)}"
        ${mobileWebp ? `srcset="${escapeHtml(mobileWebp)} 800w, ${escapeHtml(picked.src)} 1600w" sizes="(max-width: 768px) 100vw, 1200px"` : ''}
        alt="${escapeHtml(picked.alt)}"
        loading="${eager ? 'eager' : 'lazy'}"
        ${eager ? 'fetchpriority="high"' : ''}
        decoding="async"
        ${picked.isPhoto ? 'data-is-photo="1"' : ''}
        ${picked.isPhoto && picked.fallbackSrc ? `data-fallback-illust="${escapeHtml(picked.fallbackSrc)}"` : ''}
        ${picked.isPhoto ? `data-fallback-credit="${escapeHtml(picked.fallbackCredit)}"` : ''}
        ${picked.isPhoto ? `data-fallback-alt="${escapeHtml(picked.fallbackAlt)}"` : ''}
      />`;

    return `
      <div class="art-media-frame ${picked.isPhoto ? 'is-photo' : ''}">
        ${
          mobileWebp
            ? `<picture><source media="(max-width: 768px)" srcset="${escapeHtml(mobileWebp)}" type="image/webp" />${imgHtml}</picture>`
            : imgHtml
        }
        ${placeholderHtml}
      </div>
    `;
  }

  function bindMediaFallbacks(root) {
    if (!root) return;
    root.querySelectorAll('img.art-hero-img').forEach((img) => {
      const handleErr = () => {
        const currentSrc = img.getAttribute('src') || '';
        const frame = img.closest('.art-media-frame');

        // 1단계: 원문 실제 사진(hero_photo) 로딩 실패 → AI 일러스트로 자동 대체
        if (img.dataset.isPhoto === '1' && !img.dataset.triedIllust) {
          img.dataset.triedIllust = '1';
          if (frame) {
            frame.classList.remove('is-photo');
            const badge = frame.querySelector('.thumb-credit-badge');
            if (badge) badge.remove();
          }
          // 기사 페이지 히어로 캡션도 AI 일러스트 크레딧으로 자동 전환
          const fig = img.closest('figure.article-hero-figure');
          if (fig) {
            const cap = fig.querySelector('.article-hero-caption');
            if (cap) {
              cap.textContent = img.dataset.fallbackCredit || t('aiIllustCredit');
            }
          }
          if (img.dataset.fallbackAlt) {
            img.setAttribute('alt', img.dataset.fallbackAlt);
          }
          const illustSrc = img.dataset.fallbackIllust || '';
          if (illustSrc) {
            const mobileIllust = buildMobileWebpSrc(illustSrc);
            if (mobileIllust) {
              img.setAttribute('srcset', `${mobileIllust} 800w, ${illustSrc} 1600w`);
              img.setAttribute('sizes', '(max-width: 768px) 100vw, 1200px');
            }
            img.setAttribute('src', illustSrc);
            return;
          }
          if (frame) frame.classList.add('is-placeholder');
          return;
        }

        // 2단계: 일러스트 .webp/.png 실패 → 같은 이름 .svg 시도
        if (!img.dataset.triedSvg && /\.(webp|png)(\?.*)?$/i.test(currentSrc)) {
          img.dataset.triedSvg = '1';
          const pic = img.closest('picture');
          if (pic) pic.querySelectorAll('source').forEach((s) => s.remove());
          img.removeAttribute('srcset');
          img.removeAttribute('sizes');
          img.setAttribute('src', currentSrc.replace(/(-800)?\.(webp|png)(\?.*)?$/i, '.svg$3'));
          return;
        }

        // 3단계: 모두 실패 → 그라데이션 플레이스홀더
        if (frame) frame.classList.add('is-placeholder');
      };

      img.addEventListener('error', handleErr);
      if (img.complete && img.naturalWidth === 0) {
        handleErr();
      }
    });

    // 대회 카드(결과 박스·이달의 결과) 외부 사진: 로딩 실패 시 사진 영역 숨기고 기존 카드로 유지
    root.querySelectorAll('img.event-photo-img').forEach((img) => {
      const hideEventPhoto = () => {
        const wrap = img.closest('.event-photo-wrap');
        if (wrap) wrap.remove();
      };
      img.addEventListener('error', hideEventPhoto, { once: true });
      if (img.complete && img.naturalWidth === 0) {
        hideEventPhoto();
      }
    });

    // 참고 기사 링크 미리보기 외부 이미지: 로딩 실패 시 이미지 영역 숨기고 글자 카드로 자동 전환
    root.querySelectorAll('img.source-ref-img').forEach((img) => {
      const collapseToTextCard = () => {
        const card = img.closest('.source-ref-card');
        const media = img.closest('.source-ref-media');
        if (media) media.remove();
        if (card) card.classList.remove('has-image');
      };
      img.addEventListener('error', collapseToTextCard, { once: true });
      if (img.complete && img.naturalWidth === 0) {
        collapseToTextCard();
      }
    });
  }

  // =========================================================================
  // 마크다운 안전 렌더러 (CDN marked + DOMPurify, 오프라인 자체 파서 폴백)
  // =========================================================================
  function simpleMarkdownToHtml(md) {
    const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let inUl = false;
    let paraBuf = [];

    const flushPara = () => {
      if (!paraBuf.length) return;
      const text = paraBuf.join(' ').trim();
      if (text) out.push(`<p>${inlineFormat(text)}</p>`);
      paraBuf = [];
    };
    const closeUl = () => {
      if (inUl) {
        out.push('</ul>');
        inUl = false;
      }
    };
    const inlineFormat = (txt) => {
      let s = escapeHtml(txt);
      s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      s = s.replace(/\*(.+?)\*/g, '<em>$1</em>');
      return s;
    };

    lines.forEach((rawLine) => {
      const line = rawLine.trim();
      if (!line) {
        flushPara();
        closeUl();
        return;
      }
      if (line.startsWith('### ')) {
        flushPara();
        closeUl();
        out.push(`<h3>${inlineFormat(line.slice(4))}</h3>`);
        return;
      }
      if (line.startsWith('## ')) {
        flushPara();
        closeUl();
        out.push(`<h2>${inlineFormat(line.slice(3))}</h2>`);
        return;
      }
      if (line.startsWith('- ') || line.startsWith('* ')) {
        flushPara();
        if (!inUl) {
          out.push('<ul>');
          inUl = true;
        }
        out.push(`<li>${inlineFormat(line.slice(2))}</li>`);
        return;
      }
      closeUl();
      paraBuf.push(line);
    });
    flushPara();
    closeUl();
    return out.join('\n');
  }

  function renderSafeMarkdown(mdText) {
    const raw = String(mdText || '');
    if (!raw.trim()) return '';
    if (window.marked && typeof window.marked.parse === 'function') {
      const parsed = window.marked.parse(raw, { gfm: true, breaks: false });
      if (window.DOMPurify && typeof window.DOMPurify.sanitize === 'function') {
        return window.DOMPurify.sanitize(parsed, {
          ALLOWED_TAGS: ['p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'em', 'a', 'blockquote', 'code', 'hr', 'br'],
          ALLOWED_ATTR: ['href', 'target', 'rel'],
        });
      }
    }
    return simpleMarkdownToHtml(raw);
  }

  // =========================================================================
  // 인라인 SVG 차트 렌더러 (line / bar, ko/en 라벨, 음수 언더파 스코어 완벽 대응)
  // =========================================================================
  function formatChartNum(val) {
    if (typeof val !== 'number' || Number.isNaN(val)) return String(val ?? '');
    if (val === 0) return '0';
    return Number.isInteger(val) ? String(val) : String(+val.toFixed(1));
  }

  function renderLineChartSvg(chart) {
    const labels = (chart.labels || []).map((l) => pickText(l, state.lang));
    const series = Array.isArray(chart.series) ? chart.series : [];
    if (!labels.length || !series.length) return '';

    const allVals = series.flatMap((s) => (s.values || []).filter((v) => typeof v === 'number'));
    if (!allVals.length) return '';

    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const allNonPos = rawMax <= 0;
    const minY = Math.floor(rawMin - Math.max(1, (rawMax - rawMin) * 0.14));
    const maxY = allNonPos ? Math.max(0, rawMax) : Math.ceil(rawMax + Math.max(1, (rawMax - rawMin) * 0.14));
    const spanY = Math.max(1, maxY - minY);

    const W = 640;
    const H = 270;
    const padL = 46;
    const padR = 30;
    const padT = 26;
    const padB = 40;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xAt = (idx) =>
      labels.length === 1 ? padL + plotW / 2 : padL + (idx / (labels.length - 1)) * plotW;
    const yAt = (v) => padT + ((maxY - v) / spanY) * plotH;

    // 눈금 4~5개 생성
    const tickCount = 4;
    const gridLines = [];
    for (let i = 0; i <= tickCount; i += 1) {
      const val = Math.round(maxY - (spanY * i) / tickCount);
      const y = yAt(val);
      const isZero = val === 0;
      gridLines.push(`
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"
              stroke="${isZero ? '#94a3b8' : '#e2e8f0'}" stroke-width="${isZero ? '1.3' : '1'}"
              ${isZero ? '' : 'stroke-dasharray="4 4"'} />
        <text x="${padL - 9}" y="${(y + 4).toFixed(1)}" text-anchor="end"
              fill="#64748b" font-family="${SVG_FONT}" font-size="11.5" font-weight="600">${escapeHtml(formatChartNum(val))}</text>
      `);
    }

    // X축 라벨
    const xLabelsSvg = labels
      .map((lbl, idx) => {
        const x = xAt(idx);
        return `
          <text x="${x.toFixed(1)}" y="${H - 12}" text-anchor="middle"
                fill="#475569" font-family="${SVG_FONT}" font-size="12.5" font-weight="700">${escapeHtml(lbl)}</text>
        `;
      })
      .join('');

    // 시리즈 선 + 점 + 값 라벨 (겹침 방지 오프셋)
    const seriesSvg = series
      .map((s, sIdx) => {
        const color = CHART_COLORS[sIdx % CHART_COLORS.length];
        const vals = s.values || [];
        const pts = vals.map((v, i) => ({ x: xAt(i), y: yAt(v), v }));
        const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

        const dotsAndLabels = pts
          .map((p, i) => {
            // 다른 시리즈의 같은 인덱스 값과 가까우면 위/아래로 분리
            let dy = -11;
            if (series.length > 1) {
              const otherVal = series[sIdx === 0 ? 1 : 0]?.values?.[i];
              if (typeof otherVal === 'number') {
                if (p.v < otherVal) dy = 18;
                else if (p.v === otherVal) dy = sIdx === 0 ? -11 : 18;
              }
            }
            const labelY = Math.min(H - padB + 4, Math.max(padT - 6, p.y + dy));
            return `
              <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" fill="${color}" stroke="#ffffff" stroke-width="2" />
              <text x="${p.x.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle"
                    fill="${color}" font-family="${SVG_FONT}" font-size="12" font-weight="800">${escapeHtml(formatChartNum(p.v))}</text>
            `;
          })
          .join('');

        return `
          <polyline fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${poly}" />
          ${dotsAndLabels}
        `;
      })
      .join('');

    return `
      <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeHtml(pickText(chart.title, state.lang))}">
        ${gridLines.join('')}
        ${xLabelsSvg}
        ${seriesSvg}
      </svg>
    `;
  }

  function renderBarChartSvg(chart, tourHint) {
    const labels = (chart.labels || []).map((l) => pickText(l, state.lang));
    const series = Array.isArray(chart.series) ? chart.series : [];
    if (!labels.length || !series.length) return '';

    const tourColorMap = { PGA: '#1e40af', LPGA: '#be185d', KPGA: '#047857', KLPGA: '#b45309' };
    const primaryColor = tourColorMap[tourHint] || CHART_COLORS[0];

    const allVals = series.flatMap((s) => (s.values || []).filter((v) => typeof v === 'number'));
    if (!allVals.length) return '';

    const allNegative = allVals.every((v) => v <= 0);
    const maxMag = Math.max(1, ...allVals.map((v) => Math.abs(v)));

    const W = 640;
    const labelW = 148;
    const rightPad = 56;
    const barAreaW = W - labelW - rightPad;
    const seriesPerRow = series.length;
    const barH = seriesPerRow === 1 ? 26 : 16;
    const barGap = 4;
    const rowStep = seriesPerRow === 1 ? 48 : seriesPerRow * (barH + barGap) + 22;
    const topPad = 14;
    const botPad = 24;
    const H = topPad + labels.length * rowStep + botPad;

    // 0 ~ maxMag 보조선
    const guides = [0, 0.25, 0.5, 0.75, 1]
      .map((ratio) => {
        const x = labelW + ratio * barAreaW;
        const tickVal = Math.round(maxMag * ratio);
        const tickText = allNegative && tickVal > 0 ? `-${tickVal}` : String(tickVal);
        return `
          <line x1="${x.toFixed(1)}" y1="${topPad - 4}" x2="${x.toFixed(1)}" y2="${H - botPad}"
                stroke="${ratio === 0 ? '#94a3b8' : '#e2e8f0'}" stroke-width="1"
                ${ratio === 0 ? '' : 'stroke-dasharray="3 3"'} />
          <text x="${x.toFixed(1)}" y="${H - 6}" text-anchor="middle"
                fill="#64748b" font-family="${SVG_FONT}" font-size="11" font-weight="600">${escapeHtml(tickText)}</text>
        `;
      })
      .join('');

    const rowsSvg = labels
      .map((lbl, rIdx) => {
        const rowY = topPad + rIdx * rowStep;
        const midY = rowY + (seriesPerRow === 1 ? barH / 2 + 4 : (seriesPerRow * (barH + barGap)) / 2 + 2);
        const bars = series
          .map((s, sIdx) => {
            const v = s.values?.[rIdx] ?? 0;
            const mag = Math.abs(v);
            const bw = Math.max(4, (mag / maxMag) * barAreaW);
            const by = rowY + sIdx * (barH + barGap);
            const color = seriesPerRow === 1 ? primaryColor : CHART_COLORS[sIdx % CHART_COLORS.length];
            return `
              <rect x="${labelW}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${barH}" rx="6" fill="${color}" opacity="0.9" />
              <text x="${(labelW + bw + 8).toFixed(1)}" y="${(by + barH / 2 + 4.5).toFixed(1)}"
                    fill="#0f172a" font-family="${SVG_FONT}" font-size="13" font-weight="800">${escapeHtml(formatChartNum(v))}</text>
            `;
          })
          .join('');

        return `
          <text x="${labelW - 12}" y="${midY.toFixed(1)}" text-anchor="end"
                fill="#1e293b" font-family="${SVG_FONT}" font-size="13" font-weight="700">${escapeHtml(lbl)}</text>
          ${bars}
        `;
      })
      .join('');

    return `
      <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeHtml(pickText(chart.title, state.lang))}">
        ${guides}
        ${rowsSvg}
      </svg>
    `;
  }

  function renderChartCardHtml(chart, tourHint) {
    const title = pickText(chart.title, state.lang);
    const unit = pickText(chart.unit, state.lang);
    const series = Array.isArray(chart.series) ? chart.series : [];
    const svgHtml = chart.type === 'line' ? renderLineChartSvg(chart) : renderBarChartSvg(chart, tourHint);
    if (!svgHtml) return '';

    const showLegend = series.length > 1 || (series.length === 1 && pickText(series[0].name, state.lang));
    const tourColorMap = { PGA: '#1e40af', LPGA: '#be185d', KPGA: '#047857', KLPGA: '#b45309' };

    const legendHtml = showLegend
      ? `
        <div class="chart-legend">
          ${series
            .map((s, idx) => {
              const color =
                chart.type === 'bar' && series.length === 1
                  ? tourColorMap[tourHint] || CHART_COLORS[0]
                  : CHART_COLORS[idx % CHART_COLORS.length];
              return `
                <span class="chart-legend-item">
                  <span class="chart-legend-swatch" style="background:${color}"></span>
                  <span>${escapeHtml(pickText(s.name, state.lang))}</span>
                </span>
              `;
            })
            .join('')}
        </div>
      `
      : '';

    return `
      <div class="article-chart-card">
        <div class="chart-head">
          <h3 class="chart-title">${escapeHtml(title)}</h3>
          ${unit ? `<span class="chart-unit-badge">${escapeHtml(unit)}</span>` : ''}
        </div>
        ${legendHtml}
        <div class="chart-svg-wrap">${svgHtml}</div>
      </div>
    `;
  }

  // =========================================================================
  // 공통 카드 헬퍼 (우승자 & co_winner_ids, 대회 카드, 기사 카드)
  // =========================================================================
  function getEventWinnerIds(ev) {
    const ids = [];
    if (ev.winner_id) ids.push(ev.winner_id);
    if (Array.isArray(ev.co_winner_ids)) {
      ev.co_winner_ids.forEach((cid) => {
        if (cid && !ids.includes(cid)) ids.push(cid);
      });
    }
    return ids;
  }

  function renderWinnerLinksHtml(ev, linkClass = 'winner-link') {
    const ids = getEventWinnerIds(ev);
    return ids
      .map((pid) => {
        const pl = state.playerMap[pid];
        const label = pl ? pickText(pl.name, state.lang) : pid;
        return `<a class="${linkClass}" href="#/player/${encodeURIComponent(pid)}">${escapeHtml(label)}</a>`;
      })
      .join('<span class="winner-amp"> &amp; </span>');
  }

  function renderSourcesHtml(sources) {
    if (!Array.isArray(sources) || sources.length === 0) return '';
    return sources
      .map((url) => {
        const host = hostLabel(url);
        return `<a class="source-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(host)} ↗</a>`;
      })
      .join('');
  }

  function renderEventCardHtml(ev, opts = {}) {
    const { showPhoto = false, showVideo = false, seenVideoIds = null } = opts;
    const title = pickText(ev.name, state.lang);
    const venue = pickText(ev.venue, state.lang);
    const loc = pickText(ev.location, state.lang);
    const notes = pickText(ev.notes, state.lang);
    const dateRange = formatDateRange(ev.start, ev.end, state.lang);
    const purseText = formatMoney(ev.purse, state.lang);
    const prizeText = formatMoney(ev.winner_prize, state.lang);

    const validPhoto = showPhoto ? getValidPhoto(ev.photo) : null;
    const eventPhotoHtml = validPhoto
      ? `
        <div class="event-photo-wrap">
          <div class="event-photo-frame">
            <img
              class="event-photo-img"
              src="${escapeHtml(validPhoto.src)}"
              alt="${escapeHtml(title)} (${escapeHtml(validPhoto.outlet)})"
              loading="lazy"
              decoding="async"
            />
          </div>
          <div class="event-photo-credit">
            ${
              validPhoto.url
                ? `<a class="event-photo-credit-link" href="${escapeHtml(validPhoto.url)}" target="_blank" rel="noopener">${escapeHtml(t('photoCredit')(validPhoto.outlet))} ↗</a>`
                : `<span>${escapeHtml(t('photoCredit')(validPhoto.outlet))}</span>`
            }
          </div>
        </div>
      `
      : '';

    const eventVideoHtml = showVideo ? renderEventVideoHtml(ev, seenVideoIds) : '';

    return `
      <article class="event-card" id="event-${escapeHtml(ev.id)}" data-tour="${escapeHtml(ev.tour)}">
        ${eventPhotoHtml}
        <div class="card-top-badges">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="tour-badge ${escapeHtml(ev.tour)}">${escapeHtml(ev.tour)}</span>
            ${ev.major ? `<span class="major-badge">★ ${escapeHtml(t('majorBadge'))}</span>` : ''}
          </div>
          <span class="event-date">${escapeHtml(dateRange)}</span>
        </div>

        <div>
          <h3 class="event-title">${escapeHtml(title)}</h3>
          <div class="event-venue">${escapeHtml(venue)}${loc ? ` · ${escapeHtml(loc)}` : ''}</div>
        </div>

        <div class="winner-strip">
          <div class="winner-links">
            ${renderWinnerLinksHtml(ev, 'winner-link')}
          </div>
          <span class="score-pill">${escapeHtml(ev.score || '—')}</span>
        </div>

        ${notes ? `<p class="event-notes">${escapeHtml(notes)}</p>` : ''}

        <div class="event-money-row">
          <span class="money-pair">${escapeHtml(t('purseLabel'))} <strong>${escapeHtml(purseText)}</strong></span>
          <span class="money-pair">${escapeHtml(t('prizeLabel'))} <strong>${escapeHtml(prizeText)}</strong></span>
        </div>

        ${eventVideoHtml}

        <div class="card-sources">
          <span style="color:var(--ink-muted);font-weight:600;">${escapeHtml(t('sourcesPrefix'))}</span>
          ${renderSourcesHtml(ev.sources)}
        </div>
      </article>
    `;
  }

  // =========================================================================
  // 유튜브 공식 하이라이트 라이트 임베드(facade) — 기사 페이지 결과 박스 전용 (REV-014)
  // =========================================================================
  function getValidVideo(videoObj) {
    if (!videoObj || typeof videoObj.youtube_id !== 'string') return null;
    const vid = videoObj.youtube_id.trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return null;
    if (isUnavailableVideoId(vid)) return null;
    return {
      youtube_id: vid,
      title: typeof videoObj.title === 'string' ? videoObj.title.trim() : '',
      channel: typeof videoObj.channel === 'string' && videoObj.channel.trim() ? videoObj.channel.trim() : 'YouTube',
      kind: typeof videoObj.kind === 'string' ? videoObj.kind.trim() : '',
      url: typeof videoObj.url === 'string' ? videoObj.url.trim() : `https://www.youtube.com/watch?v=${vid}`,
    };
  }

  function renderYtFacadeInnerHtml(video) {
    const labelText = video.title || video.channel;
    return `
      <button
        type="button"
        class="yt-lite-btn"
        aria-label="${escapeHtml(t('videoPlayLabel')(labelText))}"
      >
        <img
          class="yt-lite-thumb"
          src="https://i.ytimg.com/vi/${escapeHtml(video.youtube_id)}/hqdefault.jpg"
          alt="${escapeHtml(labelText)}"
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
    `;
  }

  function renderEventVideoHtml(ev, seenVideoIds) {
    const valid = getValidVideo(ev.video);
    if (!valid) return '';
    if (seenVideoIds) {
      if (seenVideoIds.has(valid.youtube_id)) return '';
      seenVideoIds.add(valid.youtube_id);
    }

    return `
      <div class="event-video-wrap">
        <div class="event-video-head">
          <span class="event-video-label">${escapeHtml(t('videoHeader')(valid.channel))}</span>
        </div>
        <div
          class="yt-lite-player"
          data-yt-id="${escapeHtml(valid.youtube_id)}"
          data-yt-title="${escapeHtml(valid.title || valid.channel)}"
          data-yt-channel="${escapeHtml(valid.channel)}"
        >
          ${renderYtFacadeInnerHtml(valid)}
        </div>
        ${valid.title ? `<div class="event-video-title" title="${escapeHtml(valid.title)}">${escapeHtml(valid.title)}</div>` : ''}
      </div>
    `;
  }

  function bindYtThumbFallback(playerEl) {
    if (!playerEl) return;
    const img = playerEl.querySelector('img.yt-lite-thumb');
    if (!img) return;
    const onThumbErr = () => {
      playerEl.classList.add('is-thumb-error');
      img.remove();
    };
    img.addEventListener('error', onThumbErr, { once: true });
    if (img.complete && img.naturalWidth === 0) {
      onThumbErr();
    }
  }

  function restoreYtPlayerFacade(playerEl) {
    if (!playerEl) return;
    const vid = playerEl.dataset.ytId || '';
    const vTitle = playerEl.dataset.ytTitle || '';
    const vChannel = playerEl.dataset.ytChannel || 'YouTube';
    if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return;
    playerEl.classList.remove('is-playing', 'is-thumb-error');
    playerEl.innerHTML = renderYtFacadeInnerHtml({
      youtube_id: vid,
      title: vTitle,
      channel: vChannel,
    });
    bindYtThumbFallback(playerEl);
  }

  function bindYoutubePlayers(root) {
    if (!root) return;
    root.querySelectorAll('.yt-lite-player').forEach((playerEl) => {
      if (playerEl.dataset.ytBound === '1') return;
      playerEl.dataset.ytBound = '1';
      bindYtThumbFallback(playerEl);
      playerEl.addEventListener('click', (e) => {
        const btn = e.target.closest('.yt-lite-btn');
        if (!btn || playerEl.classList.contains('is-playing')) return;

        const vid = playerEl.dataset.ytId || '';
        if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return;
        const vTitle = playerEl.dataset.ytTitle || 'YouTube Highlights';

        // 동시에 두 영상이 재생되지 않도록 기존 재생 중인 iframe을 썸네일 상태로 복원
        document.querySelectorAll('.yt-lite-player.is-playing').forEach((other) => {
          if (other !== playerEl) {
            restoreYtPlayerFacade(other);
          }
        });

        playerEl.classList.add('is-playing');
        playerEl.classList.remove('is-thumb-error');
        playerEl.innerHTML = `
          <iframe
            class="yt-lite-iframe"
            src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(vid)}?autoplay=1&rel=0&playsinline=1"
            title="${escapeHtml(vTitle)}"
            frameborder="0"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowfullscreen
          ></iframe>
        `;
      });
    });
  }

  function getSectionBadgeText(section, month) {
    if (section === 'numbers' && month) {
      return STRINGS[state.lang].sectionGroupTitle('numbers', month);
    }
    return STRINGS[state.lang].sections[section] || section;
  }

  function renderArticleCardHtml(art, year, month, opts = {}) {
    const { horizontal = false, showIssueBadge = false, context = 'toc' } = opts;
    const href = buildArticleHash(year, month, art.id);
    const title = pickText(art.title, state.lang);
    const dek = pickText(art.dek, state.lang);
    const secLabel = getSectionBadgeText(art.section, month);
    const readMinText = art.read_min ? t('readMin')(art.read_min) : '';

    return `
      <a class="article-card ${horizontal ? 'horizontal' : ''}" href="${href}">
        ${renderMediaFrameHtml(art, context, false)}
        <div class="article-card-body">
          <div class="article-card-badges">
            ${showIssueBadge ? `<span class="win-month-pill">${escapeHtml(t('monthIssue')(year, month))}</span>` : ''}
            <span class="section-pill ${art.section === 'cover' ? 'cover' : ''}">${escapeHtml(secLabel)}</span>
            ${art.tour ? `<span class="tour-badge ${escapeHtml(art.tour)}">${escapeHtml(art.tour)}</span>` : ''}
          </div>
          <h3 class="article-card-title">${escapeHtml(title)}</h3>
          <p class="article-card-dek">${escapeHtml(dek)}</p>
          <div class="article-card-meta">
            <span>${escapeHtml(readMinText)}</span>
            <span class="article-card-arrow" aria-hidden="true">→</span>
          </div>
        </div>
      </a>
    `;
  }

  function renderFallbackCoverSvg(coverEvent, monthData) {
    const tour = escapeHtml(coverEvent?.tour || 'PGA');
    const score = escapeHtml(coverEvent?.score || '');
    const issueLabel = escapeHtml(`${monthData.year}.${String(monthData.month).padStart(2, '0')}`);
    return `
      <svg viewBox="0 0 640 420" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Fairway 2026 cover illustration">
        <defs>
          <linearGradient id="fwSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0f291e" />
            <stop offset="60%" stop-color="#1b4332" />
            <stop offset="100%" stop-color="#2d6a4f" />
          </linearGradient>
        </defs>
        <rect width="640" height="420" fill="url(#fwSky)" />
        <circle cx="505" cy="105" r="28" fill="#f3e8c8" opacity="0.88" />
        <path d="M0 288 Q170 220 355 268 T640 244 L640 420 L0 420 Z" fill="#143627" />
        <path d="M0 328 Q210 272 425 316 T640 288 L640 420 L0 420 Z" fill="#21533d" />
        <ellipse cx="428" cy="322" rx="126" ry="26" fill="#40916c" />
        <line x1="428" y1="138" x2="428" y2="322" stroke="#fbf9f3" stroke-width="3.2" stroke-linecap="round" />
        <polygon points="428,140 502,165 428,190" fill="#e9c46a" />
        <text x="34" y="54" fill="#e9d8a6" font-family="${SVG_FONT}" font-size="13.5" font-weight="700" letter-spacing="1.6">FAIRWAY ${issueLabel}</text>
        <text x="34" y="384" fill="#fbf9f3" font-family="${SVG_FONT}" font-size="22" font-weight="800" letter-spacing="-0.4" opacity="0.92">${tour} · ${score}</text>
      </svg>
    `;
  }

  // =========================================================================
  // 1. 호 표지 / 월간 홈 화면 (#/YYYY-MM)
  // =========================================================================
  async function renderMonthView(year, month, activeTour) {
    setReadProgressVisible(false);
    const root = document.getElementById('app-root');

    let monthData;
    let articlesData;
    try {
      [monthData, articlesData] = await Promise.all([
        loadMonthData(year, month),
        loadArticlesData(year, month),
      ]);
    } catch (_) {
      root.innerHTML = `<div class="empty-card">${escapeHtml(t('loadError'))}</div>`;
      return;
    }

    state.lastMonthHash = buildMonthHash(year, month, activeTour);

    const verifiedEvents = (monthData.events || []).filter((e) => e.verified === true);
    const filteredEvents =
      activeTour === 'ALL'
        ? verifiedEvents
        : verifiedEvents.filter((e) => e.tour === activeTour);

    const allArticles = Array.isArray(articlesData?.articles)
      ? [...articlesData.articles].sort((a, b) => (a.order || 999) - (b.order || 999))
      : [];

    // 리그 칩 HTML
    const leagueSpecs = [
      { id: 'ALL', label: t('allTours'), color: 'var(--ink)' },
      { id: 'PGA', label: 'PGA', color: 'var(--pga)' },
      { id: 'LPGA', label: 'LPGA', color: 'var(--lpga)' },
      { id: 'KPGA', label: 'KPGA', color: 'var(--kpga)' },
      { id: 'KLPGA', label: 'KLPGA', color: 'var(--klpga)' },
    ];
    const leagueChipsHtml = leagueSpecs
      .map(
        (lg) => `
          <button
            type="button"
            class="league-chip ${activeTour === lg.id ? 'active' : ''}"
            data-tour="${lg.id}"
          >
            <span class="lg-dot" style="background:${activeTour === lg.id ? '#fff' : lg.color}"></span>
            <span>${escapeHtml(lg.label)}</span>
          </button>
        `
      )
      .join('');

    // 월 칩 (1~12월) HTML
    const monthsMap = Object.fromEntries((state.index?.months || []).map((m) => [m.month, m.status]));
    const monthChipsHtml = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const st = monthsMap[m] || 'planned';
      const isDisabled = st === 'planned';
      const isActive = m === month;
      const liveBadge = st === 'in_progress' ? `<span class="month-live-badge">${escapeHtml(t('inProgress'))}</span>` : '';
      return `
        <button
          type="button"
          class="month-chip ${isActive ? 'active' : ''}"
          data-month="${m}"
          ${isDisabled ? `disabled title="${escapeHtml(t('plannedTooltip'))}"` : ''}
        >
          <span>${escapeHtml(t('monthChip')(m))}</span>
          ${liveBadge}
        </button>
      `;
    }).join('');

    // 커버 스토리 대형 히어로 (커버는 리그 필터와 무관하게 항상 표시)
    const coverArticle = allArticles.find((a) => a.section === 'cover') || null;
    let coverHtml = '';
    if (coverArticle) {
      const coverHref = buildArticleHash(year, month, coverArticle.id);
      const coverTitle = pickText(coverArticle.title, state.lang);
      const coverDek = pickText(coverArticle.dek, state.lang);
      const coverByline = pickText(coverArticle.byline, state.lang);
      const coverReadMin = coverArticle.read_min ? t('readMin')(coverArticle.read_min) : '';
      coverHtml = `
        <a class="cover-hero-card" href="${coverHref}" aria-label="${escapeHtml(coverTitle)}">
          <div class="cover-hero-media">
            ${renderMediaFrameHtml(coverArticle, 'home-cover', true)}
          </div>
          <div class="cover-hero-body">
            <div class="cover-kicker-row">
              <span class="section-pill cover">${escapeHtml(t('coverKicker'))}</span>
              ${coverArticle.tour ? `<span class="tour-badge ${escapeHtml(coverArticle.tour)}">${escapeHtml(coverArticle.tour)}</span>` : ''}
            </div>
            <h1 class="cover-title">${escapeHtml(coverTitle)}</h1>
            <p class="cover-dek">${escapeHtml(coverDek)}</p>
            <div class="cover-meta-row">
              <span>${escapeHtml(coverByline)}</span>
              ${coverReadMin ? `<span class="meta-sep">·</span><span>${escapeHtml(coverReadMin)}</span>` : ''}
            </div>
            <span class="cover-cta">${escapeHtml(t('readStoryCta'))}</span>
          </div>
        </a>
      `;
    } else {
      // 기사 파일이 없는 월의 안전한 폴백 표지
      const coverObj = monthData.cover || {};
      const coverEvent = verifiedEvents.find((e) => e.id === coverObj.event_id) || verifiedEvents[0] || null;
      if (coverEvent) {
        coverHtml = `
          <section class="cover-story-card" aria-label="${escapeHtml(t('coverKicker'))}">
            <div class="cover-artwork">${renderFallbackCoverSvg(coverEvent, monthData)}</div>
            <div class="cover-body">
              <div class="cover-kicker-row">
                <span class="tour-badge ${escapeHtml(coverEvent.tour)}">${escapeHtml(coverEvent.tour)}</span>
                <span class="section-pill cover">${escapeHtml(t('coverKicker'))}</span>
              </div>
              <h1 class="cover-title">${escapeHtml(pickText(coverEvent.name, state.lang))}</h1>
              <p class="cover-dek">${escapeHtml(pickText(coverObj.story, state.lang))}</p>
            </div>
          </section>
        `;
      }
    }

    // 월간 한 줄 요약 배너
    const summaryText = pickText(monthData.summary, state.lang);
    const issueStatus = monthData.status === 'in_progress' ? ` · ${t('inProgress')}` : '';

    // 이번 호 목차 (섹션별 그룹 + 리그 칩 필터: tour 일치 또는 tour 없는 기사만)
    const tocArticles = allArticles.filter((a) => {
      if (a.section === 'cover') return false;
      if (activeTour === 'ALL') return true;
      return !a.tour || a.tour === activeTour;
    });

    let tocHtml = '';
    if (allArticles.length > 0) {
      const groupsHtml = TOC_SECTION_ORDER.map((sec) => {
        const items = tocArticles.filter((a) => a.section === sec);
        if (!items.length) return '';
        const groupTitle = STRINGS[state.lang].sectionGroupTitle(sec, month);
        const isSingle = items.length === 1;
        return `
          <div class="toc-group" data-section="${sec}">
            <div class="toc-group-head">
              <h3 class="toc-group-title">${escapeHtml(groupTitle)}</h3>
              <span class="toc-group-count">${escapeHtml(t('articlesCount')(items.length))}</span>
            </div>
            <div class="toc-grid ${isSingle ? 'single' : 'multi'}">
              ${items
                .map((art) => renderArticleCardHtml(art, year, month, { horizontal: isSingle }))
                .join('')}
            </div>
          </div>
        `;
      })
        .filter(Boolean)
        .join('');

      const totalVisible = tocArticles.length + (coverArticle ? 1 : 0);
      tocHtml = `
        <section class="section-block" aria-label="${escapeHtml(t('tocTitle'))}">
          <div class="toc-section-header">
            <h2 class="section-title">${escapeHtml(t('tocTitle'))}</h2>
            <span class="section-count">${escapeHtml(t('articlesCount')(totalVisible))}</span>
          </div>
          ${
            groupsHtml
              ? `<div class="toc-groups">${groupsHtml}</div>`
              : `<div class="empty-card">${escapeHtml(t('noArticlesFilter'))}</div>`
          }
        </section>
      `;
    }

    // 이달의 결과 (접이식 아코디언)
    const resultsHtml = `
      <details class="results-accordion" id="monthly-results-accordion" ${state.resultsOpen ? 'open' : ''}>
        <summary class="results-accordion-summary">
          <div class="results-summary-left">
            <h2 class="section-title">${escapeHtml(t('resultsTitle'))}</h2>
            <span class="toc-group-count">${escapeHtml(t('eventsCount')(filteredEvents.length))}</span>
          </div>
          <span class="results-summary-right">
            <span class="results-toggle-open">${escapeHtml(t('resultsExpand'))}</span>
            <span class="results-toggle-close">${escapeHtml(t('resultsCollapse'))}</span>
            <span class="results-chevron" aria-hidden="true">▾</span>
          </span>
        </summary>
        <div class="results-accordion-body">
          ${
            filteredEvents.length
              ? `<div class="event-grid">${filteredEvents.map((ev) => renderEventCardHtml(ev, { showPhoto: false })).join('')}</div>`
              : `<div class="empty-card">${escapeHtml(t('noEvents'))}</div>`
          }
        </div>
      </details>
    `;

    // 산업 이슈 요약은 인더스트리 기사로 대체 (인더스트리 기사가 전혀 없는 월에서만 폴백 표시)
    const hasIndustryArticles = allArticles.some((a) => a.section === 'industry');
    let legacyIssuesHtml = '';
    if (!hasIndustryArticles && Array.isArray(monthData.issues) && monthData.issues.length > 0) {
      legacyIssuesHtml = `
        <section class="section-block" aria-label="${escapeHtml(t('issuesTitle'))}">
          <div class="section-head">
            <h2 class="section-title">${escapeHtml(t('issuesTitle'))}</h2>
            <span class="section-count">${monthData.issues.length}</span>
          </div>
          <div class="event-grid">
            ${monthData.issues
              .map((it) => {
                const catLabel = STRINGS[state.lang].categories[it.category] || it.category;
                return `
                  <article class="event-card">
                    <div class="card-top-badges">
                      <span class="cat-badge">${escapeHtml(catLabel)}</span>
                      <span class="event-date">${escapeHtml(it.date || '')}</span>
                    </div>
                    <h3 class="event-title">${escapeHtml(pickText(it.title, state.lang))}</h3>
                    <p class="event-notes">${escapeHtml(pickText(it.summary, state.lang))}</p>
                    <div class="card-sources">
                      <span style="color:var(--ink-muted);font-weight:600;">${escapeHtml(t('sourcesPrefix'))}</span>
                      ${renderSourcesHtml(it.sources)}
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        </section>
      `;
    }

    root.innerHTML = `
      <section class="filter-card" aria-label="투어 및 월 선택">
        <div class="chip-row" id="league-chips" role="tablist">${leagueChipsHtml}</div>
        <div class="chip-row" id="month-chips" role="tablist">${monthChipsHtml}</div>
      </section>

      ${coverHtml}

      <section class="summary-banner" aria-label="월간 요약">
        <div>
          <div class="summary-month-tag">${escapeHtml(t('monthIssue')(year, month))}${escapeHtml(issueStatus)}</div>
          <p class="summary-headline">${escapeHtml(summaryText)}</p>
        </div>
      </section>

      ${tocHtml}

      ${resultsHtml}

      ${legacyIssuesHtml}
    `;

    bindMediaFallbacks(root);

    document.getElementById('league-chips').addEventListener('click', (e) => {
      const btn = e.target.closest('.league-chip');
      if (!btn) return;
      navigateTo(buildMonthHash(year, month, btn.dataset.tour));
    });

    document.getElementById('month-chips').addEventListener('click', (e) => {
      const btn = e.target.closest('.month-chip');
      if (!btn || btn.disabled) return;
      navigateTo(buildMonthHash(year, Number(btn.dataset.month), activeTour));
    });

    const acc = document.getElementById('monthly-results-accordion');
    if (acc) {
      acc.addEventListener('toggle', () => {
        state.resultsOpen = acc.open;
      });
    }
  }

  // =========================================================================
  // 2. 기사 페이지 (#/YYYY-MM/article/<id>)
  // =========================================================================
  async function renderArticleView(year, month, articleId) {
    const root = document.getElementById('app-root');
    const issueHref = buildMonthHash(year, month, 'ALL');

    let monthData;
    let articlesData;
    try {
      [monthData, articlesData] = await Promise.all([
        loadMonthData(year, month).catch(() => null),
        loadArticlesData(year, month),
      ]);
    } catch (_) {
      setReadProgressVisible(false);
      root.innerHTML = `
        <a class="article-back-link" href="${issueHref}">${escapeHtml(t('backToIssue')(year, month))}</a>
        <div class="empty-card">${escapeHtml(t('loadError'))}</div>
      `;
      return;
    }

    const allArticles = Array.isArray(articlesData?.articles)
      ? [...articlesData.articles].sort((a, b) => (a.order || 999) - (b.order || 999))
      : [];
    const currentIndex = allArticles.findIndex((a) => a.id === articleId);
    const article = currentIndex >= 0 ? allArticles[currentIndex] : null;

    if (!article) {
      setReadProgressVisible(false);
      root.innerHTML = `
        <a class="article-back-link" href="${issueHref}">${escapeHtml(t('backToIssue')(year, month))}</a>
        <div class="empty-card">${escapeHtml(t('articleNotFound'))}</div>
      `;
      return;
    }

    const title = pickText(article.title, state.lang);
    const dek = pickText(article.dek, state.lang);
    const byline = pickText(article.byline, state.lang);
    const dateText = formatSingleDate(article.date, state.lang);
    const readMinText = article.read_min ? t('readMin')(article.read_min) : '';
    const secLabel = getSectionBadgeText(article.section, month);
    const heroPicked = pickImage(article, 'article-hero');
    const heroCreditHtml = heroPicked.isPhoto
      ? heroPicked.url
        ? `${escapeHtml(t('photoCredit')(heroPicked.outlet))} · <a class="hero-caption-link" href="${escapeHtml(heroPicked.url)}" target="_blank" rel="noopener">${escapeHtml(t('readOriginalArticle'))}</a>`
        : escapeHtml(t('photoCredit')(heroPicked.outlet))
      : escapeHtml(heroPicked.fallbackCredit);

    document.title = `${title} — ${t('brandTitle')}`;

    // 숫자 그리드 (numbers 섹션 또는 stats 보유 시: 2열 모바일 / 4열 데스크톱)
    const stats = Array.isArray(article.stats) ? article.stats : [];
    const statsHtml = stats.length
      ? `
        <section class="article-stats-section" aria-label="${escapeHtml(t('statsSectionTitle'))}">
          <h2 class="stats-heading">${escapeHtml(t('statsSectionTitle'))}</h2>
          <div class="stats-grid">
            ${stats
              .map(
                (st) => `
                  <div class="stat-tile">
                    <div class="stat-value">${escapeHtml(st.value || '—')}</div>
                    <div class="stat-label">${escapeHtml(pickText(st.label, state.lang))}</div>
                  </div>
                `
              )
              .join('')}
          </div>
        </section>
      `
      : '';

    // 본문 마크다운 (XSS 방지)
    const bodyHtml = renderSafeMarkdown(pickText(article.body, state.lang));

    // 풀쿼트
    const pqText = pickText(article.pull_quote, state.lang);
    const pqBy = pickText(article.pull_quote?.by, state.lang);
    const pullQuoteHtml = pqText
      ? `
        <blockquote class="article-pullquote">
          <p class="pullquote-text">“${escapeHtml(pqText)}”</p>
          ${pqBy ? `<cite class="pullquote-by">— ${escapeHtml(pqBy)}</cite>` : ''}
        </blockquote>
      `
      : '';

    // 차트 (인라인 SVG)
    const charts = Array.isArray(article.charts) ? article.charts : [];
    const chartsInner = charts.map((ch) => renderChartCardHtml(ch, article.tour)).filter(Boolean).join('');
    const chartsHtml = chartsInner ? `<section class="article-charts-wrap">${chartsInner}</section>` : '';

    // 결과 박스 (event_ids → MM.json verified events)
    const verifiedMap = Object.fromEntries(
      ((monthData?.events) || []).filter((e) => e.verified === true).map((e) => [e.id, e])
    );
    const linkedEvents = (Array.isArray(article.event_ids) ? article.event_ids : [])
      .map((eid) => verifiedMap[eid])
      .filter(Boolean);
    const seenVideoIds = new Set();
    const resultsBoxHtml = linkedEvents.length
      ? `
        <section class="article-subblock" aria-label="${escapeHtml(t('resultsBoxTitle'))}">
          <h2 class="article-subblock-title">${escapeHtml(t('resultsBoxTitle'))}</h2>
          <div class="article-results-grid ${linkedEvents.length === 1 ? 'single' : ''}">
            ${linkedEvents.map((ev) => renderEventCardHtml(ev, { showPhoto: true, showVideo: true, seenVideoIds })).join('')}
          </div>
        </section>
      `
      : '';

    // 관련 선수 링크 필
    const linkedPlayers = (Array.isArray(article.player_ids) ? article.player_ids : [])
      .map((pid) => state.playerMap[pid])
      .filter(Boolean);
    const playersStripHtml = linkedPlayers.length
      ? `
        <section class="article-subblock" aria-label="${escapeHtml(t('relatedPlayersTitle'))}">
          <h2 class="article-subblock-title">${escapeHtml(t('relatedPlayersTitle'))}</h2>
          <div class="article-players-pills">
            ${linkedPlayers
              .map((pl) => {
                const tourTag = (pl.tours || [])[0] || '';
                return `
                  <a class="player-pill-link" href="#/player/${encodeURIComponent(pl.id)}">
                    ${tourTag ? `<span class="tour-badge ${escapeHtml(tourTag)}">${escapeHtml(tourTag)}</span>` : ''}
                    <span>${escapeHtml(pickText(pl.name, state.lang))}</span>
                  </a>
                `;
              })
              .join('')}
          </div>
        </section>
      `
      : '';

    // 참고 기사 카드 (og:image 있으면 링크 미리보기 이미지 카드, 없거나 로딩 실패 시 글자 카드)
    const sources = Array.isArray(article.sources) ? article.sources : [];
    const sourcesCardsHtml = sources.length
      ? `
        <section class="article-subblock" aria-label="${escapeHtml(t('sourcesCardTitle'))}">
          <h2 class="article-subblock-title">${escapeHtml(t('sourcesCardTitle'))}</h2>
          <div class="source-cards-grid">
            ${sources
              .map((src) => {
                const outlet = src.outlet || hostLabel(src.url);
                const rawImgUrl = typeof src.image === 'string' && /^https:\/\//i.test(src.image.trim())
                  ? src.image.trim()
                  : '';
                const imgYtId = extractYoutubeIdFromUrl(rawImgUrl);
                const imgUrl = imgYtId && isUnavailableVideoId(imgYtId) ? '' : rawImgUrl;
                const mediaHtml = imgUrl
                  ? `
                    <div class="source-ref-media">
                      <div class="source-ref-thumb">
                        <img
                          class="source-ref-img"
                          src="${escapeHtml(imgUrl)}"
                          alt="${escapeHtml(src.title || outlet)}"
                          loading="lazy"
                          decoding="async"
                        />
                      </div>
                      <div class="source-ref-credit">${escapeHtml(t('sourceImageCredit')(outlet))}</div>
                    </div>
                  `
                  : '';
                return `
                  <a class="source-ref-card ${imgUrl ? 'has-image' : ''}" href="${escapeHtml(src.url)}" target="_blank" rel="noopener">
                    ${mediaHtml}
                    <div class="source-ref-body">
                      <div class="source-ref-top">
                        <span class="source-outlet-badge">${escapeHtml(outlet)}</span>
                        <span class="source-ref-date">${escapeHtml(formatSingleDate(src.date, state.lang))}</span>
                      </div>
                      <div class="source-ref-title">${escapeHtml(src.title || src.url)}</div>
                      <div class="source-ref-footer">
                        <span class="source-ref-host">${escapeHtml(hostLabel(src.url))}</span>
                        <span class="source-ref-cta">${escapeHtml(t('viewOriginal'))}</span>
                      </div>
                    </div>
                  </a>
                `;
              })
              .join('')}
          </div>
        </section>
      `
      : '';

    // "이번 호 다른 기사" 3개 (현재 기사 제외, 인접·다양한 섹션 우선)
    const others = [];
    const total = allArticles.length;
    if (total > 1) {
      for (let step = 1; step < total && others.length < 3; step += 1) {
        const cand = allArticles[(currentIndex + step) % total];
        if (cand && cand.id !== article.id && !others.some((o) => o.id === cand.id)) {
          others.push(cand);
        }
      }
    }
    const moreHtml = others.length
      ? `
        <section class="section-block" aria-label="${escapeHtml(t('moreArticlesTitle'))}">
          <div class="section-head">
            <h2 class="section-title">${escapeHtml(t('moreArticlesTitle'))}</h2>
          </div>
          <div class="more-articles-grid">
            ${others.map((o) => renderArticleCardHtml(o, year, month, { context: 'more-articles' })).join('')}
          </div>
        </section>
      `
      : '';

    // 이전 / 다음 기사
    const prevArt = currentIndex > 0 ? allArticles[currentIndex - 1] : null;
    const nextArt = currentIndex < total - 1 ? allArticles[currentIndex + 1] : null;
    const pagerHtml =
      prevArt || nextArt
        ? `
          <nav class="article-pager" aria-label="이전 및 다음 기사">
            ${
              prevArt
                ? `
                  <a class="pager-card prev" href="${buildArticleHash(year, month, prevArt.id)}">
                    <span class="pager-dir">← ${escapeHtml(t('prevArticle'))}</span>
                    <span class="pager-title">${escapeHtml(pickText(prevArt.title, state.lang))}</span>
                  </a>
                `
                : `<div class="pager-card empty" aria-hidden="true"></div>`
            }
            ${
              nextArt
                ? `
                  <a class="pager-card next" href="${buildArticleHash(year, month, nextArt.id)}">
                    <span class="pager-dir">${escapeHtml(t('nextArticle'))} →</span>
                    <span class="pager-title">${escapeHtml(pickText(nextArt.title, state.lang))}</span>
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
          <a class="article-back-link" href="${issueHref}">${escapeHtml(t('backToIssue')(year, month))}</a>
          <span class="win-month-pill">${escapeHtml(t('monthIssue')(year, month))}</span>
        </div>

        <article class="article-sheet">
          <header class="article-header">
            <div class="article-badges-row">
              <span class="section-pill ${article.section === 'cover' ? 'cover' : ''}">${escapeHtml(secLabel)}</span>
              ${article.tour ? `<span class="tour-badge ${escapeHtml(article.tour)}">${escapeHtml(article.tour)}</span>` : ''}
            </div>
            <h1 class="article-title">${escapeHtml(title)}</h1>
            <p class="article-dek">${escapeHtml(dek)}</p>
            <div class="article-meta-bar">
              <span>${escapeHtml(byline)}</span>
              ${dateText ? `<span class="meta-sep">·</span><span>${escapeHtml(dateText)}</span>` : ''}
              ${readMinText ? `<span class="meta-sep">·</span><span>${escapeHtml(readMinText)}</span>` : ''}
            </div>
          </header>

          <figure class="article-hero-figure">
            ${renderMediaFrameHtml(article, 'article-hero', true)}
            ${heroCreditHtml ? `<figcaption class="article-hero-caption">${heroCreditHtml}</figcaption>` : ''}
          </figure>

          ${statsHtml}

          <div class="article-body">${bodyHtml}</div>

          ${pullQuoteHtml}

          ${chartsHtml}

          ${resultsBoxHtml}

          ${playersStripHtml}

          ${sourcesCardsHtml}
        </article>

        ${moreHtml}

        ${pagerHtml}
      </div>
    `;

    // 외부 링크 안전 속성 부여
    root.querySelectorAll('.article-body a[href]').forEach((a) => {
      if (/^https?:/i.test(a.getAttribute('href') || '')) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    });

    bindMediaFallbacks(root);
    bindYoutubePlayers(root);
    setReadProgressVisible(true);
  }

  // =========================================================================
  // 3. 선수 페이지 (#/player/<id>) — 우승 기록 + 관련 기사 목록
  // =========================================================================
  async function renderPlayerView(playerId) {
    setReadProgressVisible(false);
    const root = document.getElementById('app-root');
    await ensureAllPublishedMonthsLoaded();

    const player = state.playerMap[playerId];
    if (!player) {
      root.innerHTML = `
        <button type="button" class="player-back-btn" id="player-back-btn">${escapeHtml(t('backBtn'))}</button>
        <div class="empty-card">${escapeHtml(t('playerNotFound'))}</div>
      `;
      bindPlayerBackBtn();
      return;
    }

    // 공개된 모든 월에서 우승 수집
    const wins = [];
    Object.values(state.monthCache).forEach((mo) => {
      if (!mo || mo.status === 'planned') return;
      (mo.events || []).forEach((ev) => {
        if (ev.verified !== true) return;
        const wIds = getEventWinnerIds(ev);
        if (wIds.includes(playerId)) {
          wins.push({ year: mo.year, month: mo.month, event: ev, isCoWin: wIds.length > 1 });
        }
      });
    });
    wins.sort((a, b) => (a.event.end || '').localeCompare(b.event.end || ''));

    // 공개된 모든 월에서 player_ids로 연결된 관련 기사 수집
    const relatedArticles = [];
    Object.values(state.articlesCache).forEach((artDoc) => {
      if (!artDoc || !Array.isArray(artDoc.articles)) return;
      artDoc.articles.forEach((art) => {
        if (Array.isArray(art.player_ids) && art.player_ids.includes(playerId)) {
          relatedArticles.push({
            year: artDoc.year,
            month: artDoc.month,
            article: art,
          });
        }
      });
    });
    relatedArticles.sort((a, b) => {
      if (b.year !== a.year) return b.year - a.year;
      if (b.month !== a.month) return b.month - a.month;
      return (a.article.order || 999) - (b.article.order || 999);
    });

    const primaryName = state.lang === 'ko' ? player.name.ko : player.name.en;
    const secondaryName = state.lang === 'ko' ? player.name.en : player.name.ko;
    const aliases = Array.isArray(player.aliases) && player.aliases.length ? player.aliases.join(', ') : '';

    document.title = `${primaryName} — ${t('brandTitle')}`;

    root.innerHTML = `
      <button type="button" class="player-back-btn" id="player-back-btn">${escapeHtml(t('backBtn'))}</button>

      <section class="player-hero-card">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${(player.tours || []).map((tr) => `<span class="tour-badge ${escapeHtml(tr)}">${escapeHtml(tr)}</span>`).join('')}
          <span class="score-pill">${escapeHtml(t('winsCount')(wins.length))}</span>
        </div>
        <div>
          <h1 class="player-name-primary">${escapeHtml(primaryName)}</h1>
          <div class="player-name-secondary">${escapeHtml(secondaryName)}</div>
        </div>
        <div class="player-info-grid">
          <span>${escapeHtml(t('playerCountryLabel'))}: <strong>${escapeHtml(formatCountry(player.country, state.lang))}</strong></span>
          <span>${escapeHtml(t('playerToursLabel'))}: <strong>${escapeHtml((player.tours || []).join(', ') || '—')}</strong></span>
          ${aliases ? `<span>${escapeHtml(t('playerAliasesLabel'))}: <strong>${escapeHtml(aliases)}</strong></span>` : ''}
        </div>
      </section>

      <section class="section-block" aria-label="${escapeHtml(t('playerRelatedArticles'))}">
        <div class="section-head">
          <h2 class="section-title">${escapeHtml(t('playerRelatedArticles'))}</h2>
          <span class="section-count">${escapeHtml(t('articlesCount')(relatedArticles.length))}</span>
        </div>
        ${
          relatedArticles.length
            ? `
              <div class="toc-grid ${relatedArticles.length === 1 ? 'single' : 'multi'}">
                ${relatedArticles
                  .map(({ year, month, article }) =>
                    renderArticleCardHtml(article, year, month, {
                      horizontal: relatedArticles.length === 1,
                      showIssueBadge: true,
                      context: 'player',
                    })
                  )
                  .join('')}
              </div>
            `
            : `<div class="empty-card">${escapeHtml(t('playerNoArticles'))}</div>`
        }
      </section>

      <section class="section-block">
        <div class="section-head">
          <h2 class="section-title">${escapeHtml(t('playerWinsTitle'))}</h2>
          <span class="section-count">${escapeHtml(t('winsCount')(wins.length))}</span>
        </div>
        ${
          wins.length
            ? `
              <div class="wins-summary-list">
                ${wins
                  .map(({ year, month, event, isCoWin }) => {
                    const monthLink = buildMonthHash(year, month, event.tour);
                    return `
                      <div class="win-summary-row">
                        <div class="win-row-left">
                          <span class="win-month-pill">${escapeHtml(t('monthIssue')(year, month))}</span>
                          <span class="tour-badge ${escapeHtml(event.tour)}">${escapeHtml(event.tour)}</span>
                          ${event.major ? `<span class="major-badge">★ ${escapeHtml(t('majorBadge'))}</span>` : ''}
                          ${isCoWin ? `<span class="cat-badge">${escapeHtml(t('coWinTag'))}</span>` : ''}
                          <a class="win-event-link" href="${monthLink}">${escapeHtml(pickText(event.name, state.lang))}</a>
                        </div>
                        <div style="display:flex;align-items:center;gap:10px;">
                          <span class="score-pill">${escapeHtml(event.score || '—')}</span>
                          <a class="go-month-link" href="${monthLink}">${escapeHtml(t('goMonthLink'))}</a>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
            : `<div class="empty-card">${escapeHtml(t('playerNoWins'))}</div>`
        }
      </section>

      ${
        wins.length
          ? `
            <section class="section-block">
              <div class="section-head">
                <h2 class="section-title">${escapeHtml(t('relatedEventsTitle'))}</h2>
              </div>
              <div class="event-grid">${wins.map((w) => renderEventCardHtml(w.event, { showPhoto: false })).join('')}</div>
            </section>
          `
          : ''
      }
    `;

    bindMediaFallbacks(root);
    bindPlayerBackBtn();
  }

  function bindPlayerBackBtn() {
    const btn = document.getElementById('player-back-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        const y = state.index?.year || 2026;
        navigateTo(state.lastMonthHash || buildMonthHash(y, getDefaultMonth(), 'ALL'));
      }
    });
  }

  // =========================================================================
  // 전체 화면 선수 검색 오버레이 (최대 8개, 대소문자·공백 무시)
  // =========================================================================
  function openSearchOverlay() {
    const overlay = document.getElementById('search-overlay');
    const input = document.getElementById('overlay-search-input');
    overlay.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    input.value = '';
    renderSearchResults('');
    setTimeout(() => input.focus(), 40);
  }

  function closeSearchOverlay() {
    const overlay = document.getElementById('search-overlay');
    overlay.classList.add('hidden');
    document.body.style.overflow = '';
  }

  function renderSearchResults(rawQuery) {
    const container = document.getElementById('search-results');
    const q = normalizeSearch(rawQuery);

    if (!q) {
      const preview = state.players.slice(0, 8);
      if (preview.length === 0) {
        container.innerHTML = `<div class="search-hint">${escapeHtml(t('searchEmptyPrompt'))}</div>`;
        return;
      }
      container.innerHTML = `
        <div class="search-hint" style="padding:8px 12px 10px;text-align:left;font-size:12.5px;">${escapeHtml(t('searchEmptyPrompt'))}</div>
        ${preview.map(renderSearchRowHtml).join('')}
      `;
      return;
    }

    const matches = state.players
      .filter((p) => {
        const haystack = [
          p.name?.ko || '',
          p.name?.en || '',
          ...(Array.isArray(p.aliases) ? p.aliases : []),
        ].map(normalizeSearch);
        return haystack.some((h) => h.includes(q));
      })
      .slice(0, 8);

    if (matches.length === 0) {
      container.innerHTML = `<div class="search-hint">${escapeHtml(t('searchNoMatch'))}</div>`;
      return;
    }
    container.innerHTML = matches.map(renderSearchRowHtml).join('');
  }

  function renderSearchRowHtml(p) {
    const primary = state.lang === 'ko' ? p.name.ko : p.name.en;
    const secondary = state.lang === 'ko' ? p.name.en : p.name.ko;
    const tours = (p.tours || [])
      .map((tr) => `<span class="tour-badge ${escapeHtml(tr)}">${escapeHtml(tr)}</span>`)
      .join('');
    return `
      <button type="button" class="search-result-btn" role="option" data-player-id="${escapeHtml(p.id)}">
        <div>
          <div class="search-result-name">${escapeHtml(primary)}</div>
          <div class="search-result-sub">${escapeHtml(secondary)} · ${escapeHtml(formatCountry(p.country, state.lang))}</div>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;">${tours}</div>
      </button>
    `;
  }

  // =========================================================================
  // 정적 헤더/푸터 i18n 동기화 & 라우트 디스패치
  // =========================================================================
  function makeTglCtx() {
    return {
      lang: state.lang,
      fetchJson,
      monthCache: state.monthCache,
      articlesCache: state.articlesCache,
      playerMap: state.playerMap,
      ensureAllPublishedMonthsLoaded,
      bindYoutubePlayers,
      renderSafeMarkdown,
      unavailableVideoIds: state.unavailableVideoIds,
    };
  }

  function syncThemeUi() {
    const isDark = document.documentElement.classList.contains('dark');
    const btn = document.getElementById('theme-toggle-btn');
    const icon = document.getElementById('theme-toggle-icon');
    if (icon) icon.textContent = isDark ? '☀' : '☾';
    if (btn) {
      const label = isDark ? t('themeLight') : t('themeDark');
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
  }

  function updateChromeText() {
    document.documentElement.lang = state.lang;
    document.title = t('pageTitle');
    document.getElementById('brand-title').textContent = t('brandTitle');
    document.getElementById('brand-sub').textContent = t('brandSub');
    document.getElementById('search-btn-label').textContent = t('searchBtn');
    document.getElementById('open-search-btn').setAttribute('aria-label', t('searchTitle'));
    document.getElementById('lang-toggle-btn').textContent = t('langToggle');
    document.getElementById('search-overlay-title').textContent = t('searchTitle');
    document.getElementById('overlay-search-input').placeholder = t('searchPlaceholder');
    document.getElementById('footer-disclaimer').textContent = t('footer');
    const sisterEl = document.getElementById('footer-sister-link');
    if (sisterEl) {
      sisterEl.textContent = t('sisterLink');
    }
    const buildEl = document.getElementById('footer-build');
    if (buildEl) {
      buildEl.textContent = `build ${BUILD_VERSION}`;
    }

    const banner = document.getElementById('sample-banner');
    if (state.usingSample) {
      document.getElementById('sample-banner-text').textContent = t('sampleNotice');
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }

    document.getElementById('brand-link').href = '#/';

    const navArchive = document.getElementById('nav-archive-link');
    const navMagazine = document.getElementById('nav-magazine-link');
    const isArchiveNav = ['archive', 'tgl-article', 'lead'].includes(state.route.type);
    if (navArchive) {
      navArchive.textContent = t('navArchive');
      navArchive.href = '#/';
      navArchive.classList.toggle('is-active', isArchiveNav);
      if (isArchiveNav) navArchive.setAttribute('aria-current', 'page');
      else navArchive.removeAttribute('aria-current');
    }
    if (navMagazine) {
      navMagazine.textContent = t('navMagazine');
      navMagazine.href = '#/magazine';
      navMagazine.classList.toggle('is-active', !isArchiveNav);
      if (!isArchiveNav) navMagazine.setAttribute('aria-current', 'page');
      else navMagazine.removeAttribute('aria-current');
    }

    syncThemeUi();
  }

  async function handleRoute() {
    const parsed = parseHash();
    const prevType = state.route?.type;
    state.route = parsed;
    updateChromeText();

    let restoredScroll = false;
    if (parsed.type === 'archive' && window.FairwayTglArchive) {
      setReadProgressVisible(false);
      document.title = `${t('navArchive')} — ${t('brandTitle')}`;
      const returningFromDetail = prevType === 'tgl-article' || prevType === 'lead' || prevType === 'article';
      await window.FairwayTglArchive.renderArchiveView(
        document.getElementById('app-root'),
        makeTglCtx(),
        returningFromDetail ? null : parsed.preset
      );
      restoredScroll = returningFromDetail;
    } else if (parsed.type === 'lead' && window.FairwayTglArchive) {
      await window.FairwayTglArchive.renderLeadArticleView(
        document.getElementById('app-root'),
        parsed.leadId,
        makeTglCtx()
      );
      setReadProgressVisible(true);
    } else if (parsed.type === 'tgl-article' && window.FairwayTglArchive) {
      await window.FairwayTglArchive.renderTglArticleView(
        document.getElementById('app-root'),
        parsed.articleId,
        makeTglCtx()
      );
      setReadProgressVisible(true);
    } else if (parsed.type === 'article') {
      await renderArticleView(parsed.year, parsed.month, parsed.articleId);
    } else if (parsed.type === 'player') {
      await renderPlayerView(parsed.playerId);
    } else {
      await renderMonthView(parsed.year, parsed.month, parsed.tour);
    }
    if (!restoredScroll) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    updateReadProgress();
  }

  function bindGlobalEvents() {
    window.addEventListener('hashchange', handleRoute);
    window.addEventListener('scroll', updateReadProgress, { passive: true });
    window.addEventListener('resize', updateReadProgress, { passive: true });

    document.getElementById('lang-toggle-btn').addEventListener('click', () => {
      state.lang = state.lang === 'ko' ? 'en' : 'ko';
      saveLang(state.lang);
      handleRoute();
      if (!document.getElementById('search-overlay').classList.contains('hidden')) {
        renderSearchResults(document.getElementById('overlay-search-input').value);
      }
    });

    const themeBtn = document.getElementById('theme-toggle-btn');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const nextDark = !document.documentElement.classList.contains('dark');
        document.documentElement.classList.toggle('dark', nextDark);
        try {
          localStorage.setItem(THEME_KEY, nextDark ? 'dark' : 'light');
        } catch (_) {}
        syncThemeUi();
      });
    }

    document.getElementById('open-search-btn').addEventListener('click', openSearchOverlay);
    document.getElementById('close-search-btn').addEventListener('click', closeSearchOverlay);
    document.getElementById('search-overlay-backdrop').addEventListener('click', closeSearchOverlay);

    // Logo or Archive nav link resets all archive filters and shows Today's Lead from top
    ['brand-link', 'nav-archive-link'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', (e) => {
        if (window.FairwayTglArchive && typeof window.FairwayTglArchive.resetArchiveFilters === 'function') {
          window.FairwayTglArchive.resetArchiveFilters();
        }
        const cur = (window.location.hash || '').replace(/^#\/?/, '').toLowerCase();
        if (!cur || cur === 'archive') {
          e.preventDefault();
          if (window.location.hash !== '#/') {
            window.location.hash = '#/';
          } else {
            handleRoute();
          }
          window.scrollTo({ top: 0, behavior: 'instant' });
        }
      });
    });

    document.getElementById('overlay-search-input').addEventListener('input', (e) => {
      renderSearchResults(e.target.value);
    });

    document.getElementById('search-results').addEventListener('click', (e) => {
      const btn = e.target.closest('.search-result-btn');
      if (!btn) return;
      const pid = btn.dataset.playerId;
      closeSearchOverlay();
      navigateTo(`#/player/${encodeURIComponent(pid)}`);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !document.getElementById('search-overlay').classList.contains('hidden')) {
        closeSearchOverlay();
      }
    });
  }

  async function bootstrap() {
    bindGlobalEvents();
    try {
      await initData();
      await handleRoute();
    } catch (err) {
      document.getElementById('app-root').innerHTML = `
        <div class="empty-card">${escapeHtml(t('loadError'))} (${escapeHtml(err.message)})</div>
      `;
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
