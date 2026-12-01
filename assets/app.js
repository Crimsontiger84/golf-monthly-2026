/**
 * Fairway 2026 — 골프 월간 웹진 메인 애플리케이션
 * - 상대경로 기반 (GitHub Pages 하위 경로 /golf-monthly-2026/ 완벽 호환)
 * - data/index.json → data/2026/MM.json + data/players.json 로드 (index.json 부재 시 _sample.json 폴백)
 * - 해시 라우팅: #/2026-04, #/2026-04?tour=KLPGA, #/player/<id>
 */
(() => {
  'use strict';

  const { STRINGS, pickText, formatMoney, formatDateRange, formatCountry, hostLabel } = window.FairwayI18n;
  const LANG_KEY = 'fairway2026_lang';
  const VALID_TOURS = ['PGA', 'LPGA', 'KPGA', 'KLPGA'];

  const state = {
    lang: loadSavedLang(),
    usingSample: false,
    index: null,          // { year, months: [{month, status}] }
    players: [],          // players.json
    playerMap: {},        // id -> player
    monthCache: {},       // "YYYY-MM" -> month json
    allMonthsLoaded: false,
    route: { type: 'month', year: 2026, month: 4, tour: 'ALL', playerId: null },
    lastMonthHash: null,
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

  // =========================================================================
  // 데이터 로딩 (상대경로, index.json 없을 때만 _sample.json 폴백)
  // =========================================================================
  async function fetchJson(relPath) {
    const res = await fetch(relPath, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status} (${relPath})`);
    return res.json();
  }

  async function initData() {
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
      // index.json이 없을 때만 개발용 _sample.json 폴백
      const sample = await fetchJson('./data/_sample.json');
      state.usingSample = true;
      const year = sample.year || 2026;
      const month = sample.month || 4;
      state.index = {
        year,
        months: Array.from({ length: 12 }, (_, idx) => ({
          month: idx + 1,
          status: idx + 1 === month ? (sample.status || 'published') : 'planned',
        })),
      };
      state.monthCache[`${year}-${String(month).padStart(2, '0')}`] = sample;
      setPlayers(Array.isArray(sample._players) ? sample._players : []);
      state.allMonthsLoaded = true;
    }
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

  async function ensureAllPublishedMonthsLoaded() {
    if (state.allMonthsLoaded || !state.index) return;
    const year = state.index.year || 2026;
    const targets = (state.index.months || []).filter(
      (m) => m.status === 'published' || m.status === 'in_progress'
    );
    await Promise.all(
      targets.map((m) => loadMonthData(year, m.month).catch(() => null))
    );
    state.allMonthsLoaded = true;
  }

  // =========================================================================
  // 해시 라우팅 (#/2026-04?tour=KLPGA, #/player/<id>)
  // =========================================================================
  function parseHash() {
    const raw = (window.location.hash || '').replace(/^#\/?/, '');
    const [pathPart, queryPart] = raw.split('?');
    const params = new URLSearchParams(queryPart || '');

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

    const defYear = state.index?.year || 2026;
    const defMonth = getDefaultMonth();
    const tourRaw = (params.get('tour') || 'ALL').toUpperCase();
    const tour = VALID_TOURS.includes(tourRaw) ? tourRaw : 'ALL';
    return { type: 'month', year: defYear, month: defMonth, tour };
  }

  function buildMonthHash(year, month, tour = 'ALL') {
    const mm = String(month).padStart(2, '0');
    return tour && tour !== 'ALL' ? `#/${year}-${mm}?tour=${tour}` : `#/${year}-${mm}`;
  }

  function navigateTo(hash) {
    if (window.location.hash === hash) {
      handleRoute();
    } else {
      window.location.hash = hash;
    }
  }

  // =========================================================================
  // 공통 렌더링 헬퍼 (우승자 & co_winner_ids, 출처 링크, 표지 SVG)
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

  function renderCoverSvg(coverEvent, monthData) {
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
          <radialGradient id="fwSun" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#f3e8c8" stop-opacity="0.9" />
            <stop offset="100%" stop-color="#f3e8c8" stop-opacity="0" />
          </radialGradient>
        </defs>
        <rect width="640" height="420" fill="url(#fwSky)" />
        <circle cx="505" cy="105" r="76" fill="url(#fwSun)" opacity="0.5" />
        <circle cx="505" cy="105" r="28" fill="#f3e8c8" opacity="0.88" />
        <path d="M0 288 Q170 220 355 268 T640 244 L640 420 L0 420 Z" fill="#143627" />
        <path d="M0 328 Q210 272 425 316 T640 288 L640 420 L0 420 Z" fill="#21533d" />
        <ellipse cx="428" cy="322" rx="126" ry="26" fill="#40916c" />
        <ellipse cx="428" cy="322" rx="8" ry="2.6" fill="#0f291e" />
        <line x1="428" y1="138" x2="428" y2="322" stroke="#fbf9f3" stroke-width="3.2" stroke-linecap="round" />
        <polygon points="428,140 502,165 428,190" fill="#e9c46a" />
        <text x="34" y="54" fill="#e9d8a6" font-family="Pretendard Variable, Pretendard, -apple-system, BlinkMacSystemFont, system-ui, sans-serif" font-size="13.5" font-weight="700" letter-spacing="1.6">FAIRWAY ${issueLabel}</text>
        <text x="34" y="384" fill="#fbf9f3" font-family="Pretendard Variable, Pretendard, -apple-system, BlinkMacSystemFont, system-ui, sans-serif" font-size="22" font-weight="800" letter-spacing="-0.4" opacity="0.92">${tour} · ${score}</text>
      </svg>
    `;
  }

  function renderEventCardHtml(ev) {
    const title = pickText(ev.name, state.lang);
    const venue = pickText(ev.venue, state.lang);
    const loc = pickText(ev.location, state.lang);
    const notes = pickText(ev.notes, state.lang);
    const dateRange = formatDateRange(ev.start, ev.end, state.lang);
    const purseText = formatMoney(ev.purse, state.lang);
    const prizeText = formatMoney(ev.winner_prize, state.lang);

    return `
      <article class="event-card" id="event-${escapeHtml(ev.id)}" data-tour="${escapeHtml(ev.tour)}">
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

        <div class="card-sources">
          <span style="color:var(--ink-muted);font-weight:600;">${escapeHtml(t('sourcesPrefix'))}</span>
          ${renderSourcesHtml(ev.sources)}
        </div>
      </article>
    `;
  }

  // =========================================================================
  // 월간 화면 렌더링
  // =========================================================================
  async function renderMonthView(year, month, activeTour) {
    const root = document.getElementById('app-root');
    let monthData;
    try {
      monthData = await loadMonthData(year, month);
    } catch (_) {
      root.innerHTML = `<div class="empty-card">${escapeHtml(t('loadError'))}</div>`;
      return;
    }

    state.lastMonthHash = buildMonthHash(year, month, activeTour);

    // verified === true 인 대회만 노출
    const verifiedEvents = (monthData.events || []).filter((e) => e.verified === true);
    const filteredEvents =
      activeTour === 'ALL'
        ? verifiedEvents
        : verifiedEvents.filter((e) => e.tour === activeTour);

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

    // 표지 스토리 (Option A 스타일)
    const coverObj = monthData.cover || {};
    const coverEvent = verifiedEvents.find((e) => e.id === coverObj.event_id) || verifiedEvents[0] || null;
    let coverHtml = '';
    if (coverEvent) {
      const coverStory = pickText(coverObj.story, state.lang);
      coverHtml = `
        <section class="cover-story-card" aria-label="${escapeHtml(t('coverKicker'))}">
          <div class="cover-artwork">
            ${renderCoverSvg(coverEvent, monthData)}
          </div>
          <div class="cover-body">
            <div class="cover-kicker-row">
              <span class="tour-badge ${escapeHtml(coverEvent.tour)}">${escapeHtml(coverEvent.tour)}</span>
              ${coverEvent.major ? `<span class="major-badge">★ ${escapeHtml(t('majorBadge'))}</span>` : ''}
              <span class="cover-kicker">${escapeHtml(t('coverKicker'))}</span>
            </div>
            <h1 class="cover-title">${escapeHtml(pickText(coverEvent.name, state.lang))}</h1>
            <div class="cover-winner-row">
              ${renderWinnerLinksHtml(coverEvent, 'cover-winner-link')}
            </div>
            <p class="cover-story-text">${escapeHtml(coverStory)}</p>
            <div class="cover-stats">
              <div>
                <div class="cover-stat-k">${escapeHtml(t('scoreLabel'))}</div>
                <div class="cover-stat-v">${escapeHtml(coverEvent.score || '—')}</div>
              </div>
              <div>
                <div class="cover-stat-k">${escapeHtml(t('purseLabel'))}</div>
                <div class="cover-stat-v">${escapeHtml(formatMoney(coverEvent.purse, state.lang))}</div>
              </div>
              <div>
                <div class="cover-stat-k">${escapeHtml(t('prizeLabel'))}</div>
                <div class="cover-stat-v">${escapeHtml(formatMoney(coverEvent.winner_prize, state.lang))}</div>
              </div>
            </div>
            <div class="cover-sources">
              <span style="color:var(--ink-muted);font-weight:600;">${escapeHtml(t('venueLabel'))}: ${escapeHtml(pickText(coverEvent.venue, state.lang))}</span>
              ${renderSourcesHtml(coverEvent.sources)}
            </div>
          </div>
        </section>
      `;
    }

    // 한 줄 요약
    const summaryText = pickText(monthData.summary, state.lang);
    const issueStatus = monthData.status === 'in_progress' ? ` · ${t('inProgress')}` : '';

    // 산업 이슈
    const issues = Array.isArray(monthData.issues) ? monthData.issues : [];
    const issuesHtml = issues.length
      ? issues
          .map((it) => {
            const catLabel = STRINGS[state.lang].categories[it.category] || it.category;
            const tourBadges = (it.tours || [])
              .map((tr) => `<span class="tour-badge ${escapeHtml(tr)}">${escapeHtml(tr)}</span>`)
              .join('');
            return `
              <article class="issue-card" id="issue-${escapeHtml(it.id)}">
                <div class="issue-meta-row">
                  <div class="issue-tags">
                    <span class="cat-badge">${escapeHtml(catLabel)}</span>
                    ${tourBadges}
                  </div>
                  <span class="issue-date">${escapeHtml(it.date || '')}</span>
                </div>
                <h3 class="issue-title">${escapeHtml(pickText(it.title, state.lang))}</h3>
                <p class="issue-summary">${escapeHtml(pickText(it.summary, state.lang))}</p>
                <div class="card-sources">
                  <span style="color:var(--ink-muted);font-weight:600;">${escapeHtml(t('sourcesPrefix'))}</span>
                  ${renderSourcesHtml(it.sources)}
                </div>
              </article>
            `;
          })
          .join('')
      : `<div class="empty-card">${escapeHtml(t('noIssues'))}</div>`;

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

      <section class="section-block" aria-label="${escapeHtml(t('eventsTitle'))}">
        <div class="section-head">
          <h2 class="section-title">${escapeHtml(t('eventsTitle'))}</h2>
          <span class="section-count">${escapeHtml(t('eventsCount')(filteredEvents.length))}</span>
        </div>
        ${
          filteredEvents.length
            ? `<div class="event-grid">${filteredEvents.map(renderEventCardHtml).join('')}</div>`
            : `<div class="empty-card">${escapeHtml(t('noEvents'))}</div>`
        }
      </section>

      <section class="section-block" aria-label="${escapeHtml(t('issuesTitle'))}">
        <div class="section-head">
          <h2 class="section-title">${escapeHtml(t('issuesTitle'))}</h2>
          <span class="section-count">${issues.length}</span>
        </div>
        <div class="issue-grid">${issuesHtml}</div>
      </section>
    `;

    // 리그 & 월 클릭 이벤트 바인딩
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
  }

  // =========================================================================
  // 선수 페이지 (#/player/<id>)
  // =========================================================================
  async function renderPlayerView(playerId) {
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

    // 공개된 모든 월에서 해당 선수의 우승(단독 + co_winner_ids) 수집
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

    const primaryName = state.lang === 'ko' ? player.name.ko : player.name.en;
    const secondaryName = state.lang === 'ko' ? player.name.en : player.name.ko;
    const aliases = Array.isArray(player.aliases) && player.aliases.length ? player.aliases.join(', ') : '';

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
              <div class="event-grid">${wins.map((w) => renderEventCardHtml(w.event)).join('')}</div>
            </section>
          `
          : ''
      }
    `;

    bindPlayerBackBtn();
  }

  function bindPlayerBackBtn() {
    const btn = document.getElementById('player-back-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (window.history.length > 1 && state.lastMonthHash) {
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
      // 빈 검색어일 때도 대표 선수 최대 8명 미리보기 제공 + 안내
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

    const banner = document.getElementById('sample-banner');
    if (state.usingSample) {
      document.getElementById('sample-banner-text').textContent = t('sampleNotice');
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }

    const defHash = buildMonthHash(state.index?.year || 2026, getDefaultMonth(), 'ALL');
    document.getElementById('brand-link').href = defHash;
  }

  async function handleRoute() {
    const parsed = parseHash();
    state.route = parsed;
    updateChromeText();

    if (parsed.type === 'player') {
      await renderPlayerView(parsed.playerId);
    } else {
      const canonicalHash = buildMonthHash(parsed.year, parsed.month, parsed.tour);
      if (!window.location.hash || window.location.hash === '#' || window.location.hash === '#/') {
        history.replaceState(null, '', canonicalHash);
      }
      await renderMonthView(parsed.year, parsed.month, parsed.tour);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function bindGlobalEvents() {
    window.addEventListener('hashchange', handleRoute);

    document.getElementById('lang-toggle-btn').addEventListener('click', () => {
      state.lang = state.lang === 'ko' ? 'en' : 'ko';
      saveLang(state.lang);
      handleRoute();
      if (!document.getElementById('search-overlay').classList.contains('hidden')) {
        renderSearchResults(document.getElementById('overlay-search-input').value);
      }
    });

    document.getElementById('open-search-btn').addEventListener('click', openSearchOverlay);
    document.getElementById('close-search-btn').addEventListener('click', closeSearchOverlay);
    document.getElementById('search-overlay-backdrop').addEventListener('click', closeSearchOverlay);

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
