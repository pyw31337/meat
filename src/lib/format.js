export const DAY_MS = 24 * 60 * 60 * 1000;
const nf = new Intl.NumberFormat('ko-KR');
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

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

export const dateShort = (iso) => (iso ? `${iso.slice(5, 7)}.${iso.slice(8, 10)}` : '–');

export const dateDot = (iso) => (iso ? iso.replaceAll('-', '.') : '–');

export const dateKo = (iso) => {
  if (!iso) return '–';
  return `${iso.slice(5, 7)}.${iso.slice(8, 10)} (${WEEKDAYS[parseIso(iso).getUTCDay()]})`;
};

export const dateFull = (iso) => {
  if (!iso) return '–';
  return `${iso.slice(0, 4)}.${iso.slice(5, 7)}.${iso.slice(8, 10)} (${WEEKDAYS[parseIso(iso).getUTCDay()]})`;
};

export const dateDotFull = (iso) => (iso ? `${iso.slice(0, 4)}.${iso.slice(5, 7)}.${iso.slice(8, 10)}` : '–');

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
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value || '';
  return `${get('month')}.${get('day')} ${get('hour')}:${get('minute')}`;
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
    '꽃 삼겹살 (600g)': '꽃 삼겹살',
    '포크밸리 삼겹살 (100g)': '포크밸리',
    '제주 삼겹살 (100g)': '제주',
    '흑돼지 삼겹살 (100g)': '흑돼지',
    '1등급 한우 등심': '1등급 등심',
    '1+등급 한우 등심': '1+ 등심',
    '1++등급 한우 등심': '1++ 등심',
    '1등급 한우 등심 (1kg)': '1등급 등심 1kg',
  };
  return map[product.name] || product.name;
};
