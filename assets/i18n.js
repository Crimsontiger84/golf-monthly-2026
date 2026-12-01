/**
 * Fairway 2026 — 다국어 고정 문구(ko/en) 및 포맷 유틸리티
 */
(function (global) {
  'use strict';

  const STRINGS = {
    ko: {
      pageTitle: '페어웨이 2026 — 골프 월간 웹진',
      brandTitle: '페어웨이 2026',
      brandSub: 'PGA · LPGA · KPGA · KLPGA',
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
      coverKicker: '이달의 표지 스토리',
      majorBadge: '메이저',
      eventsTitle: '이달의 대회 및 우승자',
      issuesTitle: '이달의 골프 산업 이슈',
      noEvents: '선택한 투어에 해당하는 검증된 대회가 없습니다.',
      noIssues: '등록된 산업 이슈가 없습니다.',
      scoreLabel: '우승 스코어',
      purseLabel: '총상금',
      prizeLabel: '우승 상금',
      venueLabel: '코스',
      sourceLabel: '출처',
      sourcesPrefix: '출처',
      eventsCount: (n) => `${n}개 대회`,
      monthIssue: (y, m) => `${y}년 ${m}월호`,
      monthChip: (m) => `${m}월`,
      backBtn: '← 뒤로가기',
      playerNotFound: '해당 선수 정보를 찾을 수 없습니다.',
      playerWinsTitle: '2026 시즌 우승 기록',
      playerNoWins: '공개된 2026년 월간호 기준 우승 기록이 없습니다.',
      playerToursLabel: '활동 투어',
      playerCountryLabel: '국적',
      playerAliasesLabel: '다른 표기',
      relatedEventsTitle: '우승 대회 상세',
      goMonthLink: '해당 월간호에서 보기 →',
      winsCount: (n) => `${n}승`,
      coWinTag: '팀 공동 우승',
      footer: '비공식 팬 웹진 · 기록 출처는 각 카드의 링크 참조 · 선수 사진·투어 로고 미사용',
      loadError: '데이터를 불러오는 중 오류가 발생했습니다.',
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
      brandSub: 'PGA · LPGA · KPGA · KLPGA',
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
      coverKicker: 'Cover Story of the Month',
      majorBadge: 'MAJOR',
      eventsTitle: 'Tournaments & Winners',
      issuesTitle: 'Golf Industry Issues',
      noEvents: 'No verified tournaments match the selected tour.',
      noIssues: 'No industry issues published for this month.',
      scoreLabel: 'Score',
      purseLabel: 'Purse',
      prizeLabel: 'Winner Prize',
      venueLabel: 'Venue',
      sourceLabel: 'Source',
      sourcesPrefix: 'Source',
      eventsCount: (n) => `${n} Event${n === 1 ? '' : 's'}`,
      monthIssue: (y, m) => `${MONTH_LONG_EN[m - 1]} ${y}`,
      monthChip: (m) => MONTH_SHORT_EN[m - 1],
      backBtn: '← Back',
      playerNotFound: 'Player profile not found.',
      playerWinsTitle: '2026 Season Wins',
      playerNoWins: 'No wins recorded in published 2026 issues yet.',
      playerToursLabel: 'Tours',
      playerCountryLabel: 'Country',
      playerAliasesLabel: 'Also listed as',
      relatedEventsTitle: 'Winning Tournaments',
      goMonthLink: 'View in Monthly Issue →',
      winsCount: (n) => `${n} Win${n === 1 ? '' : 's'}`,
      coWinTag: 'Team Co-Win',
      footer: 'Unofficial fan webzine · See card links for official record sources · No player photos or tour logos used',
      loadError: 'Failed to load webzine data.',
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

  const MONTH_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_LONG_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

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
      // EN: ₩360M style per REV-007 spec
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
    formatCountry,
    hostLabel,
  };
})(window);
