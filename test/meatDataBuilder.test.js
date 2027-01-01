import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildMeatData, ALERT_THRESHOLDS } from '../src/lib/meatDataBuilder.js';
import { latestDate, parseObservations } from '../src/lib/priceData.js';

const readJson = (relative) => JSON.parse(fs.readFileSync(new URL(relative, import.meta.url), 'utf8'));
const pricesCsv = fs.readFileSync(new URL('../history/prices.csv', import.meta.url), 'utf8');
const analytics = readJson('../data/integrated_meat_analytics.json');
const kamis = readJson('../data/kamis_benchmark.json');
const notificationStatus = readJson('../history/notification_status.json');

function buildRepositoryData(today) {
  return buildMeatData({
    pricesCsv,
    analytics,
    kamis,
    observability: readJson('../data/observability/latest.json'),
    notificationStatus,
    contractStatus: readJson('../data/observability/collection_contract_status.json'),
    today,
  });
}

test('build-time data follows the newest prices.csv date and guards raw rows', () => {
  const observations = parseObservations(pricesCsv);
  const end = latestDate(observations);
  const data = buildRepositoryData(end);

  assert.equal(data.meta.lastDate, end);
  assert.equal(data.meta.today, end);
  assert.equal(data.meta.dataAgeDays, 0);
  assert.equal(data.meta.firstDate, observations[0].date);
  assert.equal(data.meta.historyRows, observations.length);
  assert.ok(data.meta.rawCsvRows >= data.meta.historyRows);
  assert.equal(data.meta.distinctDates, new Set(observations.map((o) => o.date)).size);
  assert.equal(Object.values(data.dayCounts).reduce((sum, count) => sum + count, 0), data.meta.historyRows);

  const aged = buildRepositoryData('2099-01-02');
  assert.ok(aged.meta.dataAgeDays > 7);
});

test('KAMIS comparison uses the same grade instead of mixing Hanwoo grades', () => {
  const end = latestDate(parseObservations(pricesCsv));
  const data = buildRepositoryData(end);
  const byId = Object.fromEntries(data.products.map((product) => [product.productId, product]));
  const kamisPrice = Object.fromEntries(kamis.livestock_benchmarks.map((row) => [row.product_name, row.price_latest]));

  assert.equal(byId['beef-grade-1pp'].kamisName, '소/등심(1++등급)');
  assert.equal(byId['beef-grade-1p'].kamisName, '소/등심(1+등급)');
  assert.equal(byId['beef-grade-1'].kamisName, '소/등심(1등급)');
  assert.equal(byId['pork-belly-100g'].kamisName, '돼지/삼겹살');

  for (const product of data.products) {
    if (!product.kamisPrice) continue;
    assert.equal(product.kamisPrice, kamisPrice[product.kamisName]);
    const expected = Math.round((product.latest / product.kamisPrice - 1) * 1000) / 10;
    assert.equal(product.vsKamisPct, expected);
  }
  assert.notEqual(byId['beef-grade-1pp'].kamisPrice, byId['beef-grade-1'].kamisPrice);
});

test('synthetic same-grade comparison gives each beef grade its own benchmark spread', () => {
  const csv = [
    'date,product_id,product_name,price',
    '2026-01-10,02945378,한우 등심 1++등급 구이용 (국내산) 100g,20000',
    '2026-01-10,09002746,한우 등심 1+등급 구이용 (국내산) 100g,15000',
    '2026-01-10,01794939,한우 등심 1등급 구이용 (국내산) 100g,10000',
  ].join('\n');
  const syntheticKamis = {
    generated_at: '2026-01-01T00:00:00+09:00',
    counts: { kamis_total_rows: 3, kamis_retail_rows: 3, kamis_livestock_rows: 3 },
    livestock_benchmarks: [
      { product_name: '소/등심(1++등급)', price_latest: 16000, price_day_ago: 16000, latest_date: '2026-01-09', unit: '100g' },
      { product_name: '소/등심(1+등급)', price_latest: 14000, price_day_ago: 14000, latest_date: '2026-01-09', unit: '100g' },
      { product_name: '소/등심(1등급)', price_latest: 12000, price_day_ago: 12000, latest_date: '2026-01-09', unit: '100g' },
    ],
    produce_benchmarks: [],
  };
  const data = buildMeatData({ pricesCsv: csv, analytics: { generated_at: '', summary: {} }, kamis: syntheticKamis, today: '2026-01-10' });
  const byId = Object.fromEntries(data.products.map((product) => [product.productId, product]));
  assert.equal(byId['beef-grade-1pp'].vsKamisPct, 25);
  assert.equal(byId['beef-grade-1p'].vsKamisPct, 7.1);
  assert.equal(byId['beef-grade-1'].vsKamisPct, -16.7);
});

test('signals, histogram, deals and rankings are derived from active products only', () => {
  const end = latestDate(parseObservations(pricesCsv));
  const data = buildRepositoryData(end);
  const active = data.activeIds.map((id) => data.products.find((product) => product.productId === id));
  assert.equal(active.length, data.meta.latestProducts);
  assert.ok(active.every((product) => product.lastDate === end));
  assert.equal(data.products.length, data.meta.latestProducts + data.meta.staleProducts);

  const signalTotal = data.signals.buy.length + data.signals.fair.length + data.signals.high.length;
  assert.equal(signalTotal, active.length);
  for (const product of data.products) {
    if (product.lastDate !== end) {
      assert.equal(product.signalKey, 'none');
      continue;
    }
    if (product.vs30Pct <= -10) assert.equal(product.signalKey, 'buy');
    else if (product.vs30Pct >= 10) assert.equal(product.signalKey, 'high');
    else assert.equal(product.signalKey, 'fair');
  }

  assert.equal(data.histogram.reduce((sum, band) => sum + band.count, 0), active.length);

  for (const id of data.deals) {
    const product = data.products.find((item) => item.productId === id);
    assert.ok(product.latest <= ALERT_THRESHOLDS[product.category]);
  }
  for (const product of active) {
    const shouldDeal = product.latest <= ALERT_THRESHOLDS[product.category];
    assert.equal(data.deals.includes(product.productId), shouldDeal);
  }

  const prices = data.activeByPrice.map((id) => data.products.find((item) => item.productId === id).latest);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));

  const valueSpreads = data.valueRank.map((id) => data.products.find((item) => item.productId === id).vsKamisPct);
  assert.deepEqual(valueSpreads, [...valueSpreads].sort((a, b) => a - b));
});

test('meta records data provenance without inventing mart prices', () => {
  const end = latestDate(parseObservations(pricesCsv));
  const data = buildRepositoryData(end);
  assert.equal(data.meta.kamisLivestockCount, kamis.livestock_benchmarks.length);
  assert.equal(data.meta.kamisRetailRows, kamis.counts.kamis_retail_rows);
  assert.equal(data.meta.observability.stages.collect.status, 'success');
  // 알림 상태는 수집기가 기록한 파일을 그대로 옮긴다(하루 중 조건 충족 여부에 따라 값이 바뀐다)
  assert.deepEqual(data.meta.notificationStatus, notificationStatus);
  assert.ok(['not_eligible', 'already_sent', 'delivered', 'failed'].includes(data.meta.notificationStatus.status));
  assert.ok(data.kamisLivestock.every((row) => row.source === 'kamis.or.kr'));
  assert.ok(data.products.every((product) => product.photo && product.sub));
});
