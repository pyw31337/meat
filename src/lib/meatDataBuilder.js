// Build-time data assembly for the Letsmeat research board.
//
// The live data files are the source of truth:
//   history/prices.csv
//   data/integrated_meat_analytics.json
//   data/kamis_benchmark.json
//   data/observability/latest.json
//   history/notification_status.json
//   data/observability/collection_contract_status.json
//
// `parseObservations` from priceData.js keeps the exact product-family mapping,
// daily dedupe rule and 0.35x~3.0x price guard used by the collector so this
// module never invents or rounds away a price.

import { getProductSeries, latestDate, parseCsv, parseObservations } from './priceData.js';

export const ALERT_THRESHOLDS = Object.freeze({ pork: 1700, beef: 7000 });
export const DATA_STALE_AFTER_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

// Same-grade KAMIS comparison. The analytics JSON's spread_vs_kamis_pct mixes
// Hanwoo grades (1++ / 1+ / 1 all compared with 소/등심 1등급), so the board
// recomputes the spread against the matching grade instead.
export const KAMIS_GRADE_MAP = Object.freeze({
  'beef-grade-1pp': '소/등심(1++등급)',
  'beef-grade-1p': '소/등심(1+등급)',
  'beef-grade-1': '소/등심(1등급)',
  'beef-grade-1-1kg': '소/등심(1등급)',
  'pork-belly-100g': '돼지/삼겹살',
  'pork-belly-1kg': '돼지/삼겹살',
});

export const PRODUCT_PHOTOS = Object.freeze({
  'beef-grade-1pp': 'hero-hanwoo.jpg',
  'beef-grade-1p': 'beef-ribeye-case.jpg',
  'beef-grade-1': 'steak-perfect.jpg',
  'beef-grade-1-1kg': 'hanwoo-cattle.jpg',
  'pork-belly-100g': 'hero-samgyeopsal.jpg',
  'pork-belly-1kg': 'pork-belly-mesh.jpg',
});

const CORE_ORDER = [
  'beef-grade-1pp',
  'beef-grade-1p',
  'beef-grade-1',
  'beef-grade-1-1kg',
  'pork-belly-100g',
  'pork-belly-1kg',
];

const PRICE_BANDS = [
  { label: '~2천원', lo: 0, hi: 2000 },
  { label: '2~4천원', lo: 2000, hi: 4000 },
  { label: '4~6천원', lo: 4000, hi: 6000 },
  { label: '6~1만원', lo: 6000, hi: 10000 },
  { label: '1~1.5만원', lo: 10000, hi: 15000 },
  { label: '1.5만원~', lo: 15000, hi: null },
];

const round = (value, digits = 1) => {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const isoDayDiff = (a, b) => Math.round((new Date(`${a}T12:00:00Z`) - new Date(`${b}T12:00:00Z`)) / DAY_MS);

function shortDateText(iso) {
  return `${iso.slice(5, 7)}.${iso.slice(8, 10)}`;
}

function productSubText(product, globalLastDate) {
  if (product.lastDate !== globalLastDate) {
    return `관측 중단 · 마지막 ${shortDateText(product.lastDate)}`;
  }
  const ids = product.sourceIds;
  if (ids.length === 1) return `SKU ${ids[0]}`;
  if (ids.length > 1) return `${ids.length}개 SKU · ${ids[ids.length - 1]}`;
  return '이력 기록';
}

function productPhoto(product) {
  if (PRODUCT_PHOTOS[product.productId]) return PRODUCT_PHOTOS[product.productId];
  return product.category === 'beef' ? 'hero-hanwoo.jpg' : 'hero-samgyeopsal.jpg';
}

/**
 * @param {object} input
 * @param {string} input.pricesCsv
 * @param {object} input.analytics
 * @param {object} input.kamis
 * @param {object} [input.observability]
 * @param {object} [input.notificationStatus]
 * @param {object} [input.contractStatus]
 * @param {string} input.today YYYY-MM-DD (Asia/Seoul)
 */
function histDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function buildHotsale(hotsaleLatest, hotsaleCsv, hotsaleCoupang) {
  if (!hotsaleLatest || !Array.isArray(hotsaleLatest.products)) return null;
  const rows = hotsaleCsv ? parseCsv(hotsaleCsv) : [];
  const [header = [], ...body] = rows;
  const index = Object.fromEntries(header.map((field, i) => [field.trim(), i]));
  const seriesByCode = new Map();
  for (const row of body) {
    const date = histDate(String(row[index.date] || '').trim());
    const code = String(row[index.product_code] || '').trim();
    const price = Number(row[index.price]);
    const unitPrice = row[index.unit_price] === undefined || row[index.unit_price] === ''
      ? null
      : Number(row[index.unit_price]);
    if (!date || !code || !Number.isFinite(price) || price <= 0) continue;
    const entry = seriesByCode.get(code) || { price: new Map(), unitPrice: new Map() };
    entry.price.set(date, price);
    if (unitPrice !== null && Number.isFinite(unitPrice) && unitPrice > 0) entry.unitPrice.set(date, unitPrice);
    seriesByCode.set(code, entry);
  }

  const coupangItems = hotsaleCoupang?.items || {};
  const products = hotsaleLatest.products.map((item) => {
    const history = seriesByCode.get(item.productCode);
    const series = history ? [...history.price.entries()].sort((a, b) => a[0].localeCompare(b[0])) : [[hotsaleLatest.collectedDate, item.price]];
    const unitSeries = history ? [...history.unitPrice.entries()].sort((a, b) => a[0].localeCompare(b[0])) : [];
    const c = coupangItems[item.productCode];
    let coupang = null;
    let vsCoupangPct = null;
    if (c && Number.isFinite(Number(c.coupang_unit_price)) && c.coupang_unit_price > 0) {
      // Compare like with like: both sides must use the same 100g / 100ml label.
      const comparable = item.unitPrice !== null && item.unitLabel && c.coupang_unit_label === item.unitLabel;
      if (comparable) vsCoupangPct = round((item.unitPrice / c.coupang_unit_price - 1) * 100, 1);
      coupang = {
        name: c.coupang_name,
        price: c.coupang_price,
        qty: c.coupang_qty,
        unitPrice: c.coupang_unit_price,
        unitPrice10: c.coupang_unit_price_10 ?? null,
        unitLabel: c.coupang_unit_label,
        url: c.url,
        source: c.source,
        indexedAt: c.indexed_at || null,
        match: c.match || null,
        note: c.note || null,
      };
    }
    return {
      ...item,
      series,
      unitSeries,
      historyDays: series.length,
      coupang,
      vsCoupangPct,
    };
  });

  const dates = [...new Set(products.flatMap((p) => p.series.map(([date]) => date)))].sort();
  const verified = products.filter((p) => p.coupang).length;
  const last = dates.at(-1) || hotsaleLatest.collectedDate || null;
  return {
    meta: {
      source: hotsaleLatest.source || null,
      exhibitionId: hotsaleLatest.exhibitionId || null,
      exhibitionName: hotsaleLatest.exhibitionName || null,
      eventStart: hotsaleLatest.eventStart || null,
      eventEnd: hotsaleLatest.eventEnd || null,
      collectedAt: hotsaleLatest.collectedAt || null,
      collectedDate: hotsaleLatest.collectedDate || last,
      lastDate: last,
      firstDate: dates[0] || null,
      historyDays: dates.length,
      total: products.length,
      verifiedCount: verified,
      pendingCount: products.length - verified,
      coupangCheckedAt: hotsaleCoupang?.checked_at || null,
      coupangMethodNote: hotsaleCoupang?.method_note || null,
    },
    categories: hotsaleLatest.categories || [],
    products,
  };
}

export function buildMeatData({
  pricesCsv,
  analytics,
  kamis,
  observability = null,
  notificationStatus = null,
  contractStatus = null,
  hotsaleLatest = null,
  hotsalePricesCsv = null,
  hotsaleCoupang = null,
  today,
}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today || '')) {
    throw new Error('buildMeatData: today must be YYYY-MM-DD');
  }
  const rawRows = Math.max(0, parseCsv(pricesCsv).length - 1);
  const observations = parseObservations(pricesCsv);
  if (!observations.length) throw new Error('buildMeatData: history/prices.csv has no plottable rows');

  const end = latestDate(observations);
  const first = observations[0].date;
  const distinctDates = new Set(observations.map((o) => o.date)).size;
  const grouped = getProductSeries(observations);
  const livestock = [...(kamis?.livestock_benchmarks || [])].sort((a, b) => b.price_latest - a.price_latest);
  const produce = kamis?.produce_benchmarks || [];
  const kamisByName = new Map(livestock.map((row) => [row.product_name, row]));

  const products = grouped.map((group) => {
    const series = group.observations.map((o) => [o.date, o.price]);
    const values = series.map(([, price]) => price);
    const lastObs = group.observations[group.observations.length - 1];
    const firstObs = group.observations[0];
    const sourceIds = [...new Set(group.observations.map((o) => o.sourceProductId).filter(Boolean))].sort();
    const sourceNames = [...new Set(group.observations.map((o) => o.sourceName).filter(Boolean))].sort();
    const product = {
      productId: group.productId,
      name: group.name,
      category: group.category,
      isCore: Boolean(group.isCore),
      sourceIds,
      sourceNames,
      skuList: sourceIds,
      firstDate: firstObs.date,
      lastDate: lastObs.date,
      observations: group.observations.length,
      latest: lastObs.price,
      min: Math.min(...values),
      max: Math.max(...values),
      avg: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
      series,
    };

    // Trailing 30 days / 7 days relative to this product's latest record.
    const referenceDate = product.lastDate;
    const inWindow = (days) => group.observations.filter((o) => {
      const diff = isoDayDiff(referenceDate, o.date);
      return diff >= 0 && diff <= days - 1;
    });
    const w7 = inWindow(7);
    const w30 = inWindow(30);
    product.avg7 = w7.length ? round(w7.reduce((sum, o) => sum + o.price, 0) / w7.length, 1) : null;
    product.avg30 = w30.length ? round(w30.reduce((sum, o) => sum + o.price, 0) / w30.length, 1) : null;
    product.vs30Pct = product.avg30 ? round((product.latest / product.avg30 - 1) * 100, 1) : null;

    if (product.lastDate !== end) {
      product.signal = '관측 중단';
      product.signalKey = 'none';
    } else if (product.vs30Pct !== null && product.vs30Pct <= -10) {
      product.signal = '지금이 기회';
      product.signalKey = 'buy';
    } else if (product.vs30Pct !== null && product.vs30Pct >= 10) {
      product.signal = '조금 비싸요';
      product.signalKey = 'high';
    } else {
      product.signal = '적정 가격';
      product.signalKey = 'fair';
    }

    const kamisName = KAMIS_GRADE_MAP[product.productId] || (product.category === 'beef' ? '소/등심(1등급)' : '돼지/삼겹살');
    const kb = kamisByName.get(kamisName);
    product.kamisName = kamisName;
    product.kamisPrice = kb ? kb.price_latest : null;
    product.kamisDate = kb ? kb.latest_date : null;
    product.vsKamisPct = kb && product.kamisPrice ? round((product.latest / kb.price_latest - 1) * 100, 1) : null;

    product.sub = productSubText(product, end);
    product.photo = productPhoto(product);
    return product;
  });

  products.sort((a, b) => {
    const ai = CORE_ORDER.indexOf(a.productId);
    const bi = CORE_ORDER.indexOf(b.productId);
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    }
    return a.latest - b.latest || a.productId.localeCompare(b.productId);
  });

  const active = products.filter((p) => p.lastDate === end);
  const stale = products.filter((p) => p.lastDate !== end);
  const activeByPrice = [...active].sort((a, b) => a.latest - b.latest || a.productId.localeCompare(b.productId));

  const signals = {
    buy: active.filter((p) => p.signalKey === 'buy').map((p) => p.productId),
    fair: active.filter((p) => p.signalKey === 'fair').map((p) => p.productId),
    high: active.filter((p) => p.signalKey === 'high').map((p) => p.productId),
  };

  const valueRank = [...active]
    .filter((p) => p.vsKamisPct !== null)
    .sort((a, b) => a.vsKamisPct - b.vsKamisPct)
    .map((p) => p.productId);

  const histogram = PRICE_BANDS.map((band) => {
    const items = active.filter((p) => p.latest >= band.lo && (band.hi === null || p.latest < band.hi));
    return { ...band, count: items.length, names: items.map((p) => p.name) };
  });

  const deals = active
    .filter((p) => p.latest <= ALERT_THRESHOLDS[p.category])
    .map((p) => p.productId);

  const dayCounts = {};
  for (const o of observations) dayCounts[o.date] = (dayCounts[o.date] || 0) + 1;

  const meta = {
    today,
    lastDate: end,
    firstDate: first,
    dataAgeDays: Math.max(0, isoDayDiff(today, end)),
    distinctDates,
    historyRows: observations.length,
    rawCsvRows: rawRows,
    productFamilies: products.length,
    latestProducts: active.length,
    staleProducts: stale.length,
    activeProducts: active.length,
    analyticsGeneratedAt: analytics?.generated_at || null,
    analyticsSummary: analytics?.summary || null,
    kamisGeneratedAt: kamis?.generated_at || null,
    kamisLivestockDate: livestock[0]?.latest_date || null,
    kamisProduceDate: produce[0]?.latest_date || null,
    kamisLivestockCount: livestock.length,
    kamisProduceCount: produce.length,
    kamisRetailRows: kamis?.counts?.kamis_retail_rows ?? null,
    kamisTotalRows: kamis?.counts?.kamis_total_rows ?? null,
    kamisAgeDays: livestock[0]?.latest_date ? Math.max(0, isoDayDiff(today, livestock[0].latest_date)) : null,
    thresholds: { ...ALERT_THRESHOLDS },
    dealsAtThreshold: deals.length,
    kamisMatchedProducts: analytics?.summary?.kamis_matched_products ?? null,
    observability: observability
      ? {
        observed_at: observability.observed_at || null,
        run_id: observability.run_id || null,
        stages: observability.stages || null,
        counts: observability.counts || null,
      }
      : null,
    notificationStatus: notificationStatus || null,
    contractStatus: contractStatus
      ? {
        checked_at: contractStatus.checked_at || null,
        date: contractStatus.date || null,
        decision: contractStatus.decision || null,
        collection_outcome: contractStatus.collection_outcome || null,
        violations: contractStatus.violations || [],
        warnings: contractStatus.warnings || [],
        holds: contractStatus.holds || [],
        expected_product_count: contractStatus.expected_product_count ?? null,
        expected_product_count_min: contractStatus.expected_product_count_min ?? contractStatus.expected_product_count ?? null,
        expected_product_count_max: contractStatus.expected_product_count_max ?? contractStatus.expected_product_count ?? null,
        actual_product_count: contractStatus.actual_product_count ?? null,
        missing_required: contractStatus.missing_required || [],
        stock_dependent_missing: contractStatus.stock_dependent_missing || [],
        untracked_product_ids: contractStatus.untracked_product_ids || [],
        price_guard: contractStatus.price_guard || null,
      }
      : null,
  };

  return {
    meta,
    products,
    activeIds: active.map((p) => p.productId),
    activeByPrice: activeByPrice.map((p) => p.productId),
    signals,
    valueRank,
    deals,
    histogram,
    kamisLivestock: livestock,
    kamisProduce: produce,
    dayCounts,
    // Keep a small helper map so consumers can resolve a product without scanning.
    activeCountByCategory: {
      beef: active.filter((p) => p.category === 'beef').length,
      pork: active.filter((p) => p.category === 'pork').length,
    },
    hotsale: buildHotsale(hotsaleLatest, hotsalePricesCsv, hotsaleCoupang),
  };
}
