export const DAY_MS = 24 * 60 * 60 * 1000;
const nf = new Intl.NumberFormat('ko-KR');
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/* 날짜 표기 — LDS §27 · docs/DATE_FORMAT.md (렛츠 공통)
 *   dateFull / dateDot / dateDotFull : 2026.12.30 (수)   — 긴 날짜(요일 포함)
 *   dateKo                           : 26.12.30 (수)      — 약식 날짜
 *   dateShort                        : 26.12.30          — 좁은 자리(요일 생략)
 *   dateTick                         : 12.30             — 차트 축
 *   formatDateTimeKst                : 26.12.30 (수) 15:50 — 약식 일시
 * 데이터 값(YYYY-MM-DD)은 그대로 두고 화면 문구만 이 함수들로 만든다.
 */

export const num = (value) => (
  value === null || value === undefined || Number.isNaN(Number(value))
    ? '–'
    : nf.format(Math.round(Number(value)))
);

export const won = (value) => (value === null || value === undefined ? '–' : `${num(value)}원`);

export const pct = (value, digits = 1) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '–';
  const n = Number(value);
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`;
};

export const pctClass = (value) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return 'flat';
  const n = Number(value);
  return n < 0 ? 'down' : n > 0 ? 'up' : 'flat';
};

export const parseIso = (iso) => new Date(`${iso}T12:00:00Z`);

export const shiftDate = (iso, days) => {
  const date = parseIso(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const diffDays = (a, b) => Math.round((parseIso(a) - parseIso(b)) / DAY_MS);

export const dateShort = (iso) => (iso ? `${iso.slice(2, 4)}.${iso.slice(5, 7)}.${iso.slice(8, 10)}` : '–');
/* 차트 축처럼 폭이 매우 좁은 자리만 월.일 (LDS §27-5) */
export const dateTick = (iso) => (iso ? `${iso.slice(5, 7)}.${iso.slice(8, 10)}` : '');

export const dateDot = (iso) => dateFull(iso);

export const dateKo = (iso) => {
  if (!iso) return '–';
  return `${iso.slice(2, 4)}.${iso.slice(5, 7)}.${iso.slice(8, 10)} (${WEEKDAYS[parseIso(iso).getUTCDay()]})`;
};

export const dateFull = (iso) => {
  if (!iso) return '–';
  return `${iso.slice(0, 4)}.${iso.slice(5, 7)}.${iso.slice(8, 10)} (${WEEKDAYS[parseIso(iso).getUTCDay()]})`;
};

export const dateDotFull = (iso) => dateFull(iso);

export const dateRange = (endIso, days) => (
  Array.from({ length: days }, (_, index) => shiftDate(endIso, index - days + 1))
);

export const todayKstIso = (now = new Date()) => (
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(now)
);

export const ageText = (days) => (days <= 0 ? '오늘 수집' : `${days}일 경과`);

export const formatDateTimeKst = (iso) => {
  if (!iso) return '–';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '–';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value || '';
  const dow = { Sun: '일', Mon: '월', Tue: '화', Wed: '수', Thu: '목', Fri: '금', Sat: '토' }[get('weekday')] || '';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year').slice(2)}.${get('month')}.${get('day')} (${dow}) ${hour}:${get('minute')}`;
};

export const catLabel = (product) => (product.category === 'beef' ? '한우' : '삼겹살');

export const signalClass = (product) => ({
  buy: 'tag-buy',
  fair: 'tag-fair',
  high: 'tag-high',
  none: 'tag-none',
}[product.signalKey] || 'tag-fair');

export const shortSignalName = (product) => {
  const map = {
    '삼겹살 (100g)': '삼겹살',
    '삼겹살 (1kg팩)': '1kg팩',
    '1등급 한우 등심': '1등급 등심',
    '1+등급 한우 등심': '1+ 등심',
    '1++등급 한우 등심': '1++ 등심',
    '1등급 한우 등심 (1kg)': '1등급 등심 1kg',
  };
  return map[product.name] || product.name;
};
