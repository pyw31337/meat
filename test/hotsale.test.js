import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildMeatData } from '../src/lib/meatDataBuilder.js';
import { latestDate, parseObservations } from '../src/lib/priceData.js';

const readJson = (relative) => JSON.parse(fs.readFileSync(new URL(relative, import.meta.url), 'utf8'));
const pricesCsv = fs.readFileSync(new URL('../history/prices.csv', import.meta.url), 'utf8');
const analytics = readJson('../data/integrated_meat_analytics.json');
const kamis = readJson('../data/kamis_benchmark.json');
const hotsaleLatest = readJson('../data/hotsale_latest.json');
const hotsaleCoupang = readJson('../data/hotsale_coupang.json');
const hotsalePricesCsv = fs.readFileSync(new URL('../history/hotsale_prices.csv', import.meta.url), 'utf8');

function build(today) {
  return buildMeatData({
    pricesCsv, analytics, kamis, hotsaleLatest, hotsalePricesCsv, hotsaleCoupang, today,
  });
}

test('retired samgyeopsal families are gone from the meat board but history rows remain', () => {
  const end = latestDate(parseObservations(pricesCsv));
  const data = build(end);
  const names = data.products.map((product) => product.name).join('|');
  assert.ok(!/꽃 삼겹살|포크밸리|흑돼지|제주/.test(names));
  assert.ok(data.products.every((product) => product.productId !== 'pork-flower-600g' && product.productId !== 'pork-porkvalley-100g' && product.productId !== 'pork-black-100g' && product.productId !== 'pork-jeju-100g'));
  assert.equal(data.activeCountByCategory.beef + data.activeCountByCategory.pork, data.meta.latestProducts);
  for (const sku of ['14144899', '05637010', '09003415', '03312834']) {
    assert.ok(pricesCsv.includes(`,${sku},`));
  }
});

test('hotsale data is merged with unit prices, coupang comparison and price history', () => {
  const end = latestDate(parseObservations(pricesCsv));
  const data = build(end);
  assert.ok(data.hotsale);
  const { meta, products } = data.hotsale;
  assert.equal(meta.total, hotsaleLatest.total);
  assert.equal(meta.total, products.length);
  assert.equal(meta.verifiedCount, Object.keys(hotsaleCoupang.items).length);
  assert.equal(meta.pendingCount, meta.total - meta.verifiedCount);
  assert.equal(meta.eventStart, '2026-12-23');
  assert.equal(meta.eventEnd, '2026-12-31');
  assert.ok(meta.historyDays >= 1);

  const pork = products.find((product) => product.productCode === '13757212');
  assert.equal(pork.unitLabel, '100g당');
  assert.equal(pork.unitPrice, 1996);
  assert.equal(pork.unitPrice10, 199.6);
  assert.ok(pork.coupang);
  assert.equal(pork.coupang.unitPrice, 2700);
  assert.equal(pork.vsCoupangPct, -26.1);
  // The hotsale series comes from hotsale_prices.csv, which is collected on its own
  // schedule and can lag behind the daily meat prices.csv, so use the hotsale history date.
  const hotsaleEnd = hotsalePricesCsv.trim().split('\n').slice(1).map((line) => line.split(',')[0]).sort().at(-1);
  assert.ok(pork.series.some(([date, price]) => date === hotsaleEnd && price === 1996));

  // Every verified comparison carries its source URL; every other item has no invented price.
  for (const product of products) {
    if (product.coupang) {
      assert.ok(product.coupang.url.startsWith('https://'));
      assert.ok(product.coupang.source);
      assert.ok(Number.isFinite(product.coupang.unitPrice));
    } else {
      assert.equal(product.coupang, null);
      assert.equal(product.vsCoupangPct, null);
    }
    if (product.unitPrice !== null) assert.ok(product.unitPrice > 0);
  }
  // Count / volume units get their own labels instead of a 100g price.
  const abalone = products.find((product) => product.productCode === '13026929');
  assert.equal(abalone.unitKind, 'count');
  assert.equal(abalone.unitLabel, '1마리당');
  assert.equal(abalone.unitPrice, 2360);
  assert.equal(abalone.unitPrice10, null);
});
