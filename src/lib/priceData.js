const DAY_MS = 24 * 60 * 60 * 1000;

// Price-contamination guard (shared rule): a per-100g price outside
// 0.35x-3.0x of its product family's median is a parsing error (for
// example a 1kg pack read as 100g, giving 1,264원 for Hanwoo sirloin),
// not a sale. A half-price event (~0.5x of the median) stays visible.
export const PRICE_GUARD_MIN_RATIO = 0.35;
export const PRICE_GUARD_MAX_RATIO = 3.0;

export function medianPrice(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function isPlausiblePrice(price, median) {
  return median > 0
    && price >= median * PRICE_GUARD_MIN_RATIO
    && price <= median * PRICE_GUARD_MAX_RATIO;
}

export function filterPriceOutliers(observations) {
  const byProduct = new Map();
  for (const item of observations) {
    const group = byProduct.get(item.productId) ?? [];
    group.push(item.price);
    byProduct.set(item.productId, group);
  }
  const medians = new Map(
    [...byProduct].map(([productId, values]) => [productId, medianPrice(values)]),
  );
  return observations.filter((item) => isPlausiblePrice(item.price, medians.get(item.productId)));
}

export const BEEF_COLOR = '#d94734';
export const PORK_COLOR = '#2874c7';

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(value);
      value = '';
    } else if (char === '\n') {
      row.push(value.replace(/\r$/, ''));
      if (row.some(Boolean)) rows.push(row);
      row = [];
      value = '';
    } else {
      value += char;
    }
  }

  row.push(value.replace(/\r$/, ''));
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export function categoryFor(name) {
  return name.includes('삼겹살') ? 'pork' : 'beef';
}

function coreProduct(productId, name, category) {
  return { productId, name, category, isCore: true };
}

function supplementaryName(name) {
  /* 표시용 통일: [1++등급] → 1++등급, (1kg팩)·(100g) → 1kg·100g (LDS 표시 표준 §5 축산물). */
  return name
    .replace(/^\[([^\]]*등급)\]\s*/, '$1 ')
    .replace(/^\[[^\]]+\]\s*/, '')
    .replace(/\s*구이용\s*/g, ' ')
    .replace(/\s*\(국내산\)\s*/g, ' ')
    .replace(/\s*\((\d+(?:\.\d+)?)\s*(kg|g)\s*(?:팩|박스|개|개입)?\)\s*/gi, ' $1$2 ')
    .replace(/\s+/g, ' ')
    .trim();
}

// 2026-12-28 사용자 지시로 화면·수집 계약·신규 수집에서 제외한 4종 삼겹살.
// history/prices.csv의 과거 행은 보존하며, 표시·집계 단계에서만 걸러낸다.
// (SKU ID는 실측값: 꽃삼겹살 14144899 · 포크밸리 05637010 · 흑돼지 09003415 · 제주 03312834)
export const EXCLUDED_PORK_FAMILIES = [
  { productId: 'pork-flower-600g', skuId: '14144899', label: '꽃 삼겹살', test: (name) => /꽃\s*삼겹살/.test(name) },
  { productId: 'pork-porkvalley-100g', skuId: '05637010', label: '포크밸리 삼겹살', test: (name) => name.includes('포크밸리') && name.includes('삼겹살') },
  { productId: 'pork-black-100g', skuId: '09003415', label: '흑돼지 삼겹살', test: (name) => (name.includes('흑돼지') || name.includes('흑삼겹살')) && name.includes('삼겹살') },
  { productId: 'pork-jeju-100g', skuId: '03312834', label: '제주 삼겹살', test: (name) => name.includes('제주') && name.includes('삼겹살') },
];

export function isExcludedProduct(rawProductId, name) {
  const id = String(rawProductId || '').trim();
  return EXCLUDED_PORK_FAMILIES.some((family) => (
    id === family.skuId || id === `legacy:${family.productId}` || family.test(String(name || ''))
  ));
}

// The historical file used stable, shopper-facing product families while the
// current collector stores the real SKU name.  Mapping known equivalents here
// keeps one continuous series instead of showing two cards for the same item.
export function productIdentity(rawProductId, name) {
  if (isExcludedProduct(rawProductId, name)) return null;
  if (name.includes('삼겹살') && name.includes('1kg')) return coreProduct('pork-belly-1kg', '삼겹살 1kg', 'pork');
  if (name.includes('삼겹살')) return coreProduct('pork-belly-100g', '삼겹살 100g', 'pork');

  if (name.includes('1kg') && name.includes('한우') && name.includes('등심')) return coreProduct('beef-grade-1-1kg', '1등급 한우 등심 1kg', 'beef');
  if (name.includes('1++등급') && name.includes('등심') && !name.includes('갈비살') && !name.includes('특수부위')) return coreProduct('beef-grade-1pp', '1++등급 한우 등심', 'beef');
  if (name.includes('1+등급') && name.includes('등심')) return coreProduct('beef-grade-1p', '1+등급 한우 등심', 'beef');
  if (name.includes('1등급') && name.includes('한우') && name.includes('등심')) return coreProduct('beef-grade-1', '1등급 한우 등심', 'beef');

  return {
    productId: `sku:${rawProductId}`,
    name: supplementaryName(name),
    category: categoryFor(name),
    isCore: false,
  };
}

export function shortName(name) {
  return name
    .replace(/\s*\(국내산\)\s*/g, ' ')
    .replace(/한우\s*등심\s*/g, '')
    .replace(/돼지\s*/g, '')
    .replace(/구이용/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseObservations(csvText) {
  const [header = [], ...rows] = parseCsv(csvText);
  const headerIndex = new Map(header.map((field, index) => [field.trim(), index]));
  const dateIndex = headerIndex.get('date');
  const nameIndex = headerIndex.get('product_name');
  const priceIndex = headerIndex.get('price');
  const idIndex = headerIndex.get('product_id');

  if ([dateIndex, nameIndex, priceIndex].some((index) => index === undefined)) {
    throw new Error('가격 데이터 열 구성이 올바르지 않습니다.');
  }

  const daily = new Map();
  for (const row of rows) {
    const date = row[dateIndex]?.trim();
    const name = row[nameIndex]?.trim();
    const price = Number(row[priceIndex]);
    const rawProductId = row[idIndex]?.trim() || `legacy:${name}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !name || !Number.isFinite(price) || price <= 0) continue;

    const identity = productIdentity(rawProductId, name);
    if (!identity) continue;
    const sourceProductId = /^\d+$/.test(rawProductId) ? rawProductId : null;
    const key = `${date}\u0000${identity.productId}`;
    const previous = daily.get(key);
    const current = {
      date,
      ...identity,
      price,
      sourceProductId,
      sourceName: name,
    };

    // A current direct-product SKU is more useful than a legacy entry or a
    // steak variant when two rows describe the same canonical family.
    const priority = (item) => (item.sourceProductId ? (item.sourceName.includes('스테이크') ? 1 : 2) : 0);
    if (!previous || priority(current) > priority(previous) || (priority(current) === priority(previous) && price < previous.price)) {
      daily.set(key, current);
    }
  }

  return filterPriceOutliers([...daily.values()]).sort((a, b) => (
    a.date.localeCompare(b.date) || a.name.localeCompare(b.name) || a.productId.localeCompare(b.productId)
  ));
}

export function latestDate(observations) {
  return observations.reduce((latest, item) => (item.date > latest ? item.date : latest), '');
}

export function shiftDate(isoDate, amount) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function dateRange(endDate, days) {
  if (!endDate || days <= 0) return [];
  return Array.from({ length: days }, (_, index) => shiftDate(endDate, index - days + 1));
}

export function groupKey(date, unit) {
  if (unit === 'month') return date.slice(0, 7);
  if (unit === 'quarter') {
    const month = Number(date.slice(5, 7));
    return `${date.slice(0, 4)}-Q${Math.ceil(month / 3)}`;
  }
  return date;
}

export function formatDate(isoDate, options = { month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', ...options })
    .format(new Date(`${isoDate}T12:00:00Z`));
}

/* LDS §27 — 화면 날짜는 `YY.MM.DD (요일)` (좁은 자리 축약형). 요일은 실제 날짜에서 계산한다. */
const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
export function ksDate(isoDate) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(isoDate || '');
  const p = (n) => String(n).padStart(2, '0');
  return `${String(d.getUTCFullYear()).slice(2)}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} (${WEEKDAY_KO[d.getUTCDay()]})`;
}

export function formatChartLabel(key, unit) {
  /* §27-5: 차트 축은 좁은 자리라 `MM.DD` 두 자리까지만 줄인다 */
  if (unit === 'day') return `${key.slice(5, 7)}.${key.slice(8, 10)}`;
  if (unit === 'month') return `${key.slice(2, 4)}.${key.slice(5, 7)}`;
  return `${key.slice(2, 4)} ${key.slice(5)}`;
}

export function getProductSeries(observations) {
  const products = new Map();
  for (const item of observations) {
    if (!products.has(item.productId)) products.set(item.productId, { ...item, observations: [] });
    products.get(item.productId).observations.push(item);
  }
  return [...products.values()].map((product) => ({
    ...product,
    observations: product.observations.sort((a, b) => a.date.localeCompare(b.date)),
  }));
}

export function recentRecords(product, count = 7) {
  return product.observations.slice(-count);
}

export function productStats(product, dataEndDate) {
  const values = product.observations.map((item) => item.price);
  const latest = product.observations.at(-1);
  const baseline = product.observations.length >= 7 ? product.observations.at(-7) : null;
  const change = baseline ? latest.price - baseline.price : null;

  return {
    latest,
    minimum: Math.min(...values),
    maximum: Math.max(...values),
    average: Math.round(values.reduce((total, value) => total + value, 0) / values.length),
    change,
    changePercent: baseline ? Math.round((change / baseline.price) * 100) : null,
    staleDays: dataEndDate ? Math.max(0, Math.round((new Date(`${dataEndDate}T12:00:00Z`) - new Date(`${latest.date}T12:00:00Z`)) / DAY_MS)) : 0,
  };
}

export function valuesForDates(product, dates) {
  const byDate = new Map(product.observations.map((item) => [item.date, item.price]));
  return dates.map((date) => byDate.get(date) ?? null);
}

export function chartSeries(products, unit, rangeDays, dataEndDate) {
  if (!dataEndDate || !products.length) return { keys: [], products: [] };
  const startDate = rangeDays ? shiftDate(dataEndDate, -rangeDays + 1) : '';
  const filtered = products.map((product) => ({
    ...product,
    observations: product.observations.filter((item) => !startDate || item.date >= startDate),
  })).filter((product) => product.observations.length);

  const firstObservedDate = filtered.flatMap((product) => product.observations.map((item) => item.date)).sort()[0];
  const firstDate = startDate || firstObservedDate;
  const dayCount = Math.round((new Date(`${dataEndDate}T12:00:00Z`) - new Date(`${firstDate}T12:00:00Z`)) / DAY_MS) + 1;
  const keys = unit === 'day'
    ? Array.from({ length: dayCount }, (_, index) => shiftDate(firstDate, index))
    : [...new Set(filtered.flatMap((product) => product.observations.map((item) => groupKey(item.date, unit))))].sort();
  return {
    keys,
    products: filtered.map((product) => {
      const grouped = new Map();
      for (const item of product.observations) {
        const key = groupKey(item.date, unit);
        const values = grouped.get(key) ?? [];
        values.push(item.price);
        grouped.set(key, values);
      }
      return {
        ...product,
        values: keys.map((key) => {
          const values = grouped.get(key);
          return values ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
        }),
      };
    }),
  };
}
