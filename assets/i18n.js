/**
 * Fairway 2026 — 다국어 고정 문구(ko/en) 및 포맷 유틸리티
 */
(function (global) {
  'use strict';

  const MONTH_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_LONG_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const STRINGS = {
    ko: {
      pageTitle: '페어웨이 2026 — 골프 월간 웹진',
      brandTitle: '페어웨이 2026',
      brandSub: 'PGA · LPGA · KPGA · KLPGA · TGL',
      navIssue: '매거진',
      navMagazine: '매거진',
      navArchive: '아카이브',
      leadReadMore: '전문 읽기',
      leadCollapse: '접기',
      leadRelatedTitle: '이 글이 엮은 기사',
      leadBadge: '핵심',
      filterBtn: '필터',
      filterType: '유형',
      filterYear: '연도',
      filterMonth: '월',
      filterAll: '전체',
      videoStripHeading: '영상',
      archiveListHeading: '최신 아카이브',
      backToArchive: '← 아카이브로',
      themeDark: '다크 모드 전환',
      themeLight: '라이트 모드 전환',
      tglHomeStripKicker: '실내 골프 리그 데일리 브리프',
      tglHomeStripTitle: 'TGL · WTGL 소식',
      tglHomeStripLink: 'TGL·WTGL 보기 →',
      tglHomeLatestClip: '최신 하이라이트',
      archiveTitle: '통합 아카이브',
      archiveDesc: '4대 투어 월간 기사·대회·하이라이트와 TGL·WTGL 실내 리그 기록을 한곳에서 검색하고 바로 재생합니다.',
      archiveSearchPlaceholder: '대회명, 기사 제목, 선수, 팀 검색...',
      archiveTypeAll: '전체',
      archiveTypeArticle: '기사',
      archiveTypeEvent: '대회·경기',
      archiveTypeVideo: '영상',
      archiveAllYears: '전체 연도',
      archiveAllMonths: (n) => `전체 월 · ${n}`,
      archiveLoadMore: (rem) => `더 보기 (남은 ${rem}건)`,
      archiveResetFilters: '필터 초기화',
      archiveFilteredSummary: (shown, total) => `${total}건 중 ${shown}건 표시`,
      archiveEmpty: '조건에 맞는 아카이브 항목이 없습니다.',
      tglPageTitle: 'TGL · WTGL',
      tglPageDesc: '공식 일정·순위·경기 스코어보드·하이라이트 영상·기사를 매일 자동으로 모아 정리합니다.',
      tglUpdatedAt: '최종 갱신',
      tglStatusMatchDay: '경기 진행 · 종료',
      tglStatusNoMatch: '오늘 경기 없음',
      tglStatusOffSeason: '오프시즌 · 개막 예정',
      tglNextMatchLabel: '다음 경기',
      tglGalleryTitle: '오늘의 공식 사이트 캡처',
      tglGalleryHint: '탭하면 크게 보기',
      tglCaptureCredit: (league, hhmm) => `출처: ${league} 공식 사이트 · 캡처 시각 ${hhmm} KST`,
      tglOpenOfficial: '공식 사이트 열기 ↗',
      tglStandingsTitle: '리그 순위',
      tglScheduleTitle: '다음 경기 일정',
      tglShowAllSchedule: (n) => `전체 일정 보기 (${n}경기)`,
      tglHideSchedule: '일정 접기',
      tglMatchesHeading: '최근 경기 스코어보드',
      tglVideosHeading: '하이라이트 영상',
      tglArticlesHeading: '관련 기사',
      tglSearchPlaceholder: '팀명, 경기, 영상, 기사 검색...',
      tglVocabHeading: '오늘의 단어',
      tglEmpty: '조건에 맞는 TGL·WTGL 항목이 없습니다.',
      tglColRank: '순위',
      tglColTeam: '팀',
      tglColMp: '경기',
      tglColRecord: '승-패-연',
      tglColPts: '승점',
      tglColHw: '홀승',
      tglColDate: '일시 (KST)',
      tglColMatchup: '대진',
      tglColBroadcast: '중계',
      tglPlayoffLine: '플레이오프 진출권 (상위 4팀)',
      tglPageNames: { home: '홈', results: '결과', standings: '순위', schedule: '일정' },
      editorialTour: '에디토리얼',
      readStoryShort: '기사 읽기 →',
      watchYoutube: '유튜브 ↗',
      sourceShort: '원문 ↗',
      tglByline: '페어웨이 편집부 · AI 작성',
      tglArticleBadge: '매거진',
      tglArticlePending: '전문 준비 중입니다. 먼저 핵심 요약을 확인해 보세요.',
      tglRelatedMatchTitle: '관련 경기 스코어보드',
      tglRelatedVideosTitle: '관련 하이라이트 영상',
      tglOriginalSourceText: (name) => `원 출처: ${name}`,
      tglReadOriginalBtn: '원문 보기 ↗',
      tglBackToHub: '← 아카이브로',
      tglBackToArchive: '← 아카이브로',
      tglBackToArticles: '← 아카이브로',
      tglDailyBadge: '데일리 종합',
      tglReadDailyCta: '기사 전문 읽기 →',
      tglEditorialHeading: '편집부 기사',
      tglMoreArticles: '기사 더 보기 →',
      tglAllVideosBtn: '영상 전체 보기 →',
      tglVideosPageTitle: 'TGL · WTGL 하이라이트 영상',
      tglVideosPageDesc: '공식 하이라이트와 주요 샷 클립을 페이지별로 모아 봅니다.',
      tglArticlesPageTitle: 'TGL · WTGL 편집부 기사',
      tglArticlesPageDesc: '페어웨이 편집부가 작성한 데일리 종합 기사와 경기 리뷰 전체 목록입니다.',
      tglStatusHeading: '리그 현황 · 순위 · 일정',
      tglMatchesMore: (n) => `경기 기록 더 보기 (+${n})`,
      tglMatchesHide: '경기 기록 접기',
      tglExternalLinksHeading: '언론 원문 · 기타 링크',
      tglExternalMore: (n) => `링크 더 보기 (+${n})`,
      tglExternalHide: '링크 접기',
      tglPagePrev: '← 이전',
      tglPageNext: '다음 →',
      tglPageInfo: (p, total) => `${p} / ${total} 페이지`,
      searchBtn: '선수 검색',
      searchTitle: '선수 검색',
      searchPlaceholder: '이름(한글·영문) 또는 별칭 입력...',
      searchEmptyPrompt: '우승 선수 이름을 입력하면 최대 8명까지 자동완성됩니다.',
      searchNoMatch: '일치하는 선수가 없습니다.',
      langToggle: 'EN',
      sampleNotice: '실제 월간 발행 데이터(data/index.json)가 없어 개발용 샘플 데이터를 표시합니다.',
      allTours: '전체',
      inProgress: '진행 중',
      plannedTooltip: '발행 예정',
      coverKicker: '커버 스토리',
      majorBadge: '메이저',
      eventsTitle: '이달의 대회 및 우승자',
      resultsTitle: '이달의 결과',
      resultsExpand: '펼쳐 보기',
      resultsCollapse: '접기',
      issuesTitle: '이달의 골프 산업 이슈',
      tocTitle: '이번 호 목차',
      noEvents: '선택한 투어에 해당하는 검증된 대회가 없습니다.',
      noIssues: '등록된 산업 이슈가 없습니다.',
      noArticlesFilter: '선택한 투어 조건에 해당하는 목차 기사가 없습니다.',
      scoreLabel: '우승 스코어',
      purseLabel: '총상금',
      prizeLabel: '우승 상금',
      venueLabel: '코스',
      sourceLabel: '출처',
      sourcesPrefix: '출처',
      eventsCount: (n) => `${n}개 대회`,
      articlesCount: (n) => `${n}편`,
      readMin: (n) => `${n}분 읽기`,
      readStoryCta: '커버 스토리 읽기 →',
      monthIssue: (y, m) => `${y}년 ${m}월호`,
      monthChip: (m) => `${m}월`,
      backBtn: '← 뒤로가기',
      backToIssue: (y, m) => `← ${y}년 ${m}월호 목차`,
      articleNotFound: '해당 기사를 찾을 수 없습니다.',
      resultsBoxTitle: '관련 대회 결과',
      relatedPlayersTitle: '기사 속 주요 선수',
      sourcesCardTitle: '참고 기사 및 공식 출처',
      viewOriginal: '원문 보기 ↗',
      readOriginalArticle: '원문 기사 보기 ↗',
      photoCredit: (outlet) => `사진: ${outlet}`,
      aiIllustCredit: 'AI 생성 일러스트',
      sourceImageCredit: (outlet) => `사진·이미지: ${outlet}`,
      videoHeader: (channel) => `▶ 하이라이트 · ${channel}`,
      videoPlayLabel: (title) => `하이라이트 재생: ${title}`,
      moreArticlesTitle: '이번 호 다른 기사',
      prevArticle: '이전 기사',
      nextArticle: '다음 기사',
      statsSectionTitle: '이달의 핵심 숫자',
      playerNotFound: '해당 선수 정보를 찾을 수 없습니다.',
      playerWinsTitle: '2026 시즌 우승 기록',
      playerNoWins: '공개된 2026년 월간호 기준 우승 기록이 없습니다.',
      playerRelatedArticles: '관련 기사',
      playerNoArticles: '연결된 매거진 기사가 아직 없습니다.',
      playerToursLabel: '활동 투어',
      playerCountryLabel: '국적',
      playerAliasesLabel: '다른 표기',
      relatedEventsTitle: '우승 대회 상세',
      goMonthLink: '해당 월간호에서 보기 →',
      winsCount: (n) => `${n}승`,
      coWinTag: '팀 공동 우승',
      footer: '비공식 팬 웹진 · 기록 출처는 각 카드의 링크 참조 · 선수 사진·투어 로고 미사용',
      sisterLink: '자매 브리핑: 데일리 브리프 (매일 아침 골프테크·AI·거시경제) ↗',
      loadError: '데이터를 불러오는 중 오류가 발생했습니다.',
      sections: {
        cover: '커버 스토리',
        editor: '에디터 노트',
        tour: '투어 리포트',
        industry: '인더스트리',
        player: '이달의 선수',
        numbers: '숫자로 보는 이달',
      },
      sectionGroupTitle: (sec, month) => {
        if (sec === 'numbers') return `숫자로 보는 ${month}월`;
        return STRINGS.ko.sections[sec] || sec;
      },
      categories: {
        equipment: '용품',
        media: '중계',
        sponsorship: '스폰서',
        screen_tech: '스크린골프·테크',
        course_travel: '골프장·여행',
        policy: '정책·규칙',
      },
      countries: {
        KOR: '대한민국',
        USA: '미국',
        GBR: '영국',
        AUS: '호주',
        JPN: '일본',
        CAN: '캐나다',
        IRL: '아일랜드',
        SWE: '스웨덴',
        FRA: '프랑스',
        THA: '태국',
        NZL: '뉴질랜드',
        CHN: '중국',
        TWN: '대만',
        ESP: '스페인',
        NOR: '노르웨이',
        ZAF: '남아프리카공화국',
        ENG: '잉글랜드',
        SCO: '스코틀랜드',
        NIR: '북아일랜드',
      },
    },
    en: {
      pageTitle: 'Fairway 2026 — Monthly Golf Webzine',
      brandTitle: 'Fairway 2026',
      brandSub: 'PGA · LPGA · KPGA · KLPGA · TGL',
      navIssue: 'Magazine',
      navMagazine: 'Magazine',
      navArchive: 'Archive',
      leadReadMore: 'Read Full Story',
      leadCollapse: 'Collapse',
      leadRelatedTitle: 'Stories in This Brief',
      leadBadge: 'Lead',
      filterBtn: 'Filter',
      filterType: 'Type',
      filterYear: 'Year',
      filterMonth: 'Month',
      filterAll: 'All',
      videoStripHeading: 'Videos',
      archiveListHeading: 'Latest Archive',
      backToArchive: '← Back to Archive',
      themeDark: 'Switch to dark mode',
      themeLight: 'Switch to light mode',
      tglHomeStripKicker: 'Indoor Golf Daily Brief',
      tglHomeStripTitle: 'TGL · WTGL Updates',
      tglHomeStripLink: 'Open TGL·WTGL →',
      tglHomeLatestClip: 'Latest Highlight',
      archiveTitle: 'Unified Archive',
      archiveDesc: 'Browse and play monthly stories, tournaments, and highlights across PGA, LPGA, KPGA, KLPGA, TGL, and WTGL.',
      archiveSearchPlaceholder: 'Search events, stories, players, teams...',
      archiveTypeAll: 'All',
      archiveTypeArticle: 'Stories',
      archiveTypeEvent: 'Events',
      archiveTypeVideo: 'Videos',
      archiveAllYears: 'All Years',
      archiveAllMonths: (n) => `All Months · ${n}`,
      archiveLoadMore: (rem) => `Load more (${rem} remaining)`,
      archiveResetFilters: 'Reset Filters',
      archiveFilteredSummary: (shown, total) => `Showing ${shown} of ${total} items`,
      archiveEmpty: 'No archive items match your filters.',
      tglPageTitle: 'TGL · WTGL',
      tglPageDesc: 'Official standings, upcoming schedule, match scoreboards, highlights, and daily articles updated automatically.',
      tglUpdatedAt: 'Updated',
      tglStatusMatchDay: 'MATCH DAY',
      tglStatusNoMatch: 'NO MATCH TODAY',
      tglStatusOffSeason: 'OFF-SEASON',
      tglNextMatchLabel: 'Next Match',
      tglGalleryTitle: "Today's Official Site Captures",
      tglGalleryHint: 'Tap to enlarge',
      tglCaptureCredit: (league, hhmm) => `Source: ${league} Official Site · Captured ${hhmm} KST`,
      tglOpenOfficial: 'Open Official Site ↗',
      tglStandingsTitle: 'Standings',
      tglScheduleTitle: 'Upcoming Schedule',
      tglShowAllSchedule: (n) => `Show all schedule (${n})`,
      tglHideSchedule: 'Show fewer',
      tglMatchesHeading: 'Recent Match Scoreboards',
      tglVideosHeading: 'Highlight Videos',
      tglArticlesHeading: 'Articles & Briefs',
      tglSearchPlaceholder: 'Search teams, matches, videos, articles...',
      tglVocabHeading: 'Words to Know',
      tglEmpty: 'No TGL or WTGL items match your filters.',
      tglColRank: '#',
      tglColTeam: 'Team',
      tglColMp: 'MP',
      tglColRecord: 'W-L-OTL',
      tglColPts: 'PTS',
      tglColHw: 'HW',
      tglColDate: 'Date (KST)',
      tglColMatchup: 'Matchup',
      tglColBroadcast: 'TV',
      tglPlayoffLine: 'Playoffs Cut Line (Top 4)',
      tglPageNames: { home: 'Home', results: 'Results', standings: 'Standings', schedule: 'Schedule' },
      editorialTour: 'Editorial',
      readStoryShort: 'Read Story →',
      watchYoutube: 'YouTube ↗',
      sourceShort: 'Source ↗',
      tglByline: 'Fairway Editors · AI-assisted',
      tglArticleBadge: 'Magazine',
      tglArticlePending: 'Full magazine story coming soon. Read the quick summary below.',
      tglRelatedMatchTitle: 'Related Match Scoreboard',
      tglRelatedVideosTitle: 'Related Highlight Videos',
      tglOriginalSourceText: (name) => `Original source: ${name}`,
      tglReadOriginalBtn: 'Read Original ↗',
      tglBackToHub: '← Back to Archive',
      tglBackToArchive: '← Back to Archive',
      tglBackToArticles: '← Back to Archive',
      tglDailyBadge: 'DAILY',
      tglReadDailyCta: 'Read Full Story →',
      tglEditorialHeading: 'Editorial Stories',
      tglMoreArticles: 'All Stories →',
      tglAllVideosBtn: 'All Videos →',
      tglVideosPageTitle: 'TGL · WTGL Highlight Videos',
      tglVideosPageDesc: 'Browse official match highlights and shot clips page by page.',
      tglArticlesPageTitle: 'TGL · WTGL Editorial Stories',
      tglArticlesPageDesc: 'All daily roundups and match reviews written by Fairway Editors.',
      tglStatusHeading: 'League Status · Standings · Schedule',
      tglMatchesMore: (n) => `Show more matches (+${n})`,
      tglMatchesHide: 'Show fewer matches',
      tglExternalLinksHeading: 'Press Links & Briefs',
      tglExternalMore: (n) => `Show more links (+${n})`,
      tglExternalHide: 'Show fewer links',
      tglPagePrev: '← Prev',
      tglPageNext: 'Next →',
      tglPageInfo: (p, total) => `Page ${p} of ${total}`,
      searchBtn: 'Search',
      searchTitle: 'Search Players',
      searchPlaceholder: 'Type Korean/English name or alias...',
      searchEmptyPrompt: 'Type a player name to see up to 8 matching suggestions.',
      searchNoMatch: 'No matching players found.',
      langToggle: '한국어',
      sampleNotice: 'Showing fallback sample data because data/index.json was not found.',
      allTours: 'All',
      inProgress: 'In Progress',
      plannedTooltip: 'Planned',
      coverKicker: 'Cover Story',
      majorBadge: 'MAJOR',
      eventsTitle: 'Tournaments & Winners',
      resultsTitle: 'Monthly Results',
      resultsExpand: 'Show Results',
      resultsCollapse: 'Hide',
      issuesTitle: 'Golf Industry Issues',
      tocTitle: 'In This Issue',
      noEvents: 'No verified tournaments match the selected tour.',
      noIssues: 'No industry issues published for this month.',
      noArticlesFilter: 'No stories in the table of contents match this tour filter.',
      scoreLabel: 'Score',
      purseLabel: 'Purse',
      prizeLabel: 'Winner Prize',
      venueLabel: 'Venue',
      sourceLabel: 'Source',
      sourcesPrefix: 'Source',
      eventsCount: (n) => `${n} Event${n === 1 ? '' : 's'}`,
      articlesCount: (n) => `${n} Stor${n === 1 ? 'y' : 'ies'}`,
      readMin: (n) => `${n} min read`,
      readStoryCta: 'Read Cover Story →',
      monthIssue: (y, m) => `${MONTH_LONG_EN[m - 1]} ${y}`,
      monthChip: (m) => MONTH_SHORT_EN[m - 1],
      backBtn: '← Back',
      backToIssue: (y, m) => `← ${MONTH_LONG_EN[m - 1]} ${y} Issue`,
      articleNotFound: 'Article not found.',
      resultsBoxTitle: 'Tournament Results',
      relatedPlayersTitle: 'Featured Players',
      sourcesCardTitle: 'Reference Articles & Official Sources',
      viewOriginal: 'Read Original ↗',
      readOriginalArticle: 'Read original ↗',
      photoCredit: (outlet) => `Photo: ${outlet}`,
      aiIllustCredit: 'AI-generated illustration',
      sourceImageCredit: (outlet) => `Image: ${outlet}`,
      videoHeader: (channel) => `▶ Highlights · ${channel}`,
      videoPlayLabel: (title) => `Play highlights: ${title}`,
      moreArticlesTitle: 'More in This Issue',
      prevArticle: 'Previous Story',
      nextArticle: 'Next Story',
      statsSectionTitle: 'Key Figures of the Month',
      playerNotFound: 'Player profile not found.',
      playerWinsTitle: '2026 Season Wins',
      playerNoWins: 'No wins recorded in published 2026 issues yet.',
      playerRelatedArticles: 'Related Articles',
      playerNoArticles: 'No linked magazine articles yet.',
      playerToursLabel: 'Tours',
      playerCountryLabel: 'Country',
      playerAliasesLabel: 'Also listed as',
      relatedEventsTitle: 'Winning Tournaments',
      goMonthLink: 'View in Monthly Issue →',
      winsCount: (n) => `${n} Win${n === 1 ? '' : 's'}`,
      coWinTag: 'Team Co-Win',
      footer: 'Unofficial fan webzine · See card links for official record sources · No player photos or tour logos used',
      sisterLink: 'Sister Briefing: The Daily Brief (Daily Golf Tech, AI & Macro) ↗',
      loadError: 'Failed to load webzine data.',
      sections: {
        cover: 'Cover Story',
        editor: "Editor's Note",
        tour: 'Tour Reports',
        industry: 'Industry',
        player: 'Player of the Month',
        numbers: 'By the Numbers',
      },
      sectionGroupTitle: (sec, month) => {
        if (sec === 'numbers') return `${MONTH_LONG_EN[month - 1] || 'Month'} by the Numbers`;
        return STRINGS.en.sections[sec] || sec;
      },
      categories: {
        equipment: 'Equipment',
        media: 'Broadcast',
        sponsorship: 'Sponsorship',
        screen_tech: 'Screen & Tech',
        course_travel: 'Course & Travel',
        policy: 'Policy & Rules',
      },
      countries: {
        KOR: 'South Korea',
        USA: 'United States',
        GBR: 'United Kingdom',
        AUS: 'Australia',
        JPN: 'Japan',
        CAN: 'Canada',
        IRL: 'Ireland',
        SWE: 'Sweden',
        FRA: 'France',
        THA: 'Thailand',
        NZL: 'New Zealand',
        CHN: 'China',
        TWN: 'Taiwan',
        ESP: 'Spain',
        NOR: 'Norway',
        ZAF: 'South Africa',
        ENG: 'England',
        SCO: 'Scotland',
        NIR: 'Northern Ireland',
      },
    },
  };

  function pickText(obj, lang) {
    if (!obj) return '';
    if (typeof obj === 'string') return obj;
    return obj[lang] || obj.ko || obj.en || '';
  }

  function formatMoney(money, lang) {
    if (!money || typeof money.amount !== 'number') return '—';
    const { amount, currency } = money;

    if (currency === 'USD') {
      if (amount >= 1_000_000) {
        const val = +(amount / 1_000_000).toFixed(2);
        return `$${val}M`;
      }
      if (amount >= 1_000) {
        const val = +(amount / 1_000).toFixed(1);
        return `$${val}K`;
      }
      return `$${amount.toLocaleString('en-US')}`;
    }

    if (currency === 'KRW') {
      if (lang === 'ko') {
        if (amount >= 100_000_000) {
          const val = +(amount / 100_000_000).toFixed(2);
          return `${val}억 원`;
        }
        if (amount >= 10_000) {
          return `${Math.round(amount / 10_000).toLocaleString('ko-KR')}만 원`;
        }
        return `${amount.toLocaleString('ko-KR')}원`;
      }
      if (amount >= 1_000_000) {
        const val = +(amount / 1_000_000).toFixed(1);
        return `₩${val.toLocaleString('en-US')}M`;
      }
      return `₩${amount.toLocaleString('en-US')}`;
    }

    return `${currency} ${amount.toLocaleString('en-US')}`;
  }

  function formatDateRange(start, end, lang) {
    if (!start || !end) return start || end || '';
    const [sy, sm, sd] = start.split('-').map(Number);
    const [ey, em, ed] = end.split('-').map(Number);
    if (lang === 'ko') {
      if (sy === ey && sm === em) {
        return `${sy}.${String(sm).padStart(2, '0')}.${String(sd).padStart(2, '0')} – ${String(ed).padStart(2, '0')}`;
      }
      return `${sy}.${String(sm).padStart(2, '0')}.${String(sd).padStart(2, '0')} – ${String(em).padStart(2, '0')}.${String(ed).padStart(2, '0')}`;
    }
    const smName = MONTH_SHORT_EN[sm - 1] || '';
    const emName = MONTH_SHORT_EN[em - 1] || '';
    if (sy === ey && sm === em) {
      return `${smName} ${sd}–${ed}, ${sy}`;
    }
    return `${smName} ${sd} – ${emName} ${ed}, ${ey}`;
  }

  function formatSingleDate(dateStr, lang) {
    if (!dateStr) return '';
    const parts = String(dateStr).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
    const [y, m, d] = parts;
    if (lang === 'ko') {
      return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;
    }
    return `${MONTH_SHORT_EN[m - 1] || ''} ${d}, ${y}`;
  }

  function formatCountry(code, lang) {
    if (!code) return '—';
    const name = STRINGS[lang].countries[code];
    return name ? `${name} (${code})` : code;
  }

  function hostLabel(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch (_) {
      return 'link';
    }
  }

  global.FairwayI18n = {
    STRINGS,
    pickText,
    formatMoney,
    formatDateRange,
    formatSingleDate,
    formatCountry,
    hostLabel,
  };
})(window);
