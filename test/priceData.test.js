import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dateRange, getProductSeries, isExcludedProduct, parseCsv, parseObservations, productStats, shiftDate } from '../src/lib/priceData.js';

test('CSV parser accepts quoted commas', () => {
  assert.deepEqual(parseCsv('date,product_name,price\n2026-01-01,"한우, 등심",7000\n'), [
    ['date', 'product_name', 'price'],
    ['2026-01-01', '한우, 등심', '7000'],
  ]);
});

test('legacy duplicate observations reduce to the daily lowest price', () => {
  const observations = parseObservations([
    'date,product_name,price',
    '2026-11-11,한우 등심 1++등급 구이용 (국내산) 100g,20950',
    '2026-11-11,한우 등심 1++등급 구이용 (국내산) 100g,9300',
  ].join('\n'));
  assert.equal(observations.length, 1);
  assert.equal(observations[0].price, 9300);
});

test('legacy grades remain separate products', () => {
  const observations = parseObservations([
    'date,product_name,price',
    '2026-11-11,한우 등심 1+등급 구이용 (국내산) 100g,15800',
    '2026-11-11,한우 등심 1++등급 구이용 (국내산) 100g,9300',
  ].join('\n'));
  assert.equal(observations.length, 2);
});

test('a current SKU continues its matching legacy product family', () => {
  const observations = parseObservations([
    'date,product_id,product_name,price',
    '2026-11-11,legacy:돼지-삼겹살-1kg팩,돼지 삼겹살 (1kg팩),2480',
    '2026-11-12,13882167,한돈 냉장 삼겹살 구이용 (국내산) 1kg,2480',
  ].join('\n'));
  const [product] = getProductSeries(observations);
  assert.equal(product.productId, 'pork-belly-1kg');
  assert.equal(product.name, '삼겹살 (1kg팩)');
  assert.equal(product.observations.length, 2);
  assert.equal(product.observations.at(-1).sourceProductId, '13882167');
});

test('the four retired samgyeopsal families are excluded from the board but kept in history', () => {
  const csv = fs.readFileSync(new URL('../history/prices.csv', import.meta.url), 'utf8');
  // Raw rows are preserved (never deleted) for the retired SKUs.
  for (const sku of ['14144899', '05637010', '09003415', '03312834']) {
    assert.ok(csv.includes(`,${sku},`), `raw history row missing for ${sku}`);
  }
  for (const name of ['국내산 한돈 꽃 삼겹살(구이) (국내산) 600g', '포크밸리 돼지 삼겹살 (국내산) 100g', '지리산 흑돼지 삼겹살 (국내산) 100g', '제주돼지 삼겹살 (국내산) 100g', '꽃 삼겹살 (600g)', '포크밸리 삼겹살 (100g)', '제주 삼겹살 (100g)', '흑돼지 삼겹살 (100g)']) {
    assert.ok(isExcludedProduct('', name), `should be excluded: ${name}`);
  }
  const observations = parseObservations(csv);
  const names = observations.map((item) => `${item.name} ${item.sourceName}`);
  assert.ok(!names.some((text) => /꽃\s*삼겹살|포크밸리|흑돼지|제주|흑삼겹살/.test(text)));
  assert.ok(!observations.some((item) => ['14144899', '05637010', '09003415', '03312834'].includes(item.sourceProductId)));
});

test('date range is stable and timezone-independent', () => {
  assert.deepEqual(dateRange('2026-11-11', 3), ['2026-11-09', '2026-11-10', '2026-11-11']);
  assert.equal(shiftDate('2026-01-01', -1), '2025-12-31');
});

test('price change compares the latest value with the seventh-most-recent observation', () => {
  const product = { observations: [
    { date: '2026-11-01', price: 1000 }, { date: '2026-11-02', price: 1100 }, { date: '2026-11-03', price: 1200 },
    { date: '2026-11-04', price: 1300 }, { date: '2026-11-05', price: 1400 }, { date: '2026-11-06', price: 1500 },
    { date: '2026-11-08', price: 1600 },
  ] };
  assert.equal(productStats(product, '2026-11-08').change, 600);
});

test('repository history is SKU-aware and has no duplicate daily observation', () => {
  const rows = parseCsv(fs.readFileSync(new URL('../history/prices.csv', import.meta.url), 'utf8'));
  const [header, ...data] = rows;
  assert.deepEqual(header, ['date', 'product_id', 'product_name', 'price']);
  const keys = new Set();
  for (const [date, productId, name, price] of data) {
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(productId);
    assert.ok(name);
    assert.match(price, /^[1-9]\d*$/);
    const key = `${date}\u0000${productId}`;
    assert.ok(!keys.has(key), `duplicate observation: ${key}`);
    keys.add(key);
  }
});

test('repository data keeps historical product families continuous across current SKUs', () => {
  const csv = fs.readFileSync(new URL('../history/prices.csv', import.meta.url), 'utf8');
  const observations = parseObservations(csv);
  const products = getProductSeries(observations);
  const coreProducts = products.filter((product) => product.isCore);
  assert.equal(coreProducts.length, 6);
  assert.ok(!products.some((product) => /꽃 삼겹살|포크밸리|흑돼지|제주/.test(product.name)));
  const porkBelly = products.find((product) => product.productId === 'pork-belly-1kg');
  assert.equal(porkBelly.observations.at(-1).date, observations.at(-1).date);
});

test('price guard drops median outliers but keeps a half-price event', () => {
  const observations = parseObservations([
    'date,product_name,price',
    '2026-01-01,한우 등심 1+등급 구이용 (국내산) 100g,10000',
    '2026-01-02,한우 등심 1+등급 구이용 (국내산) 100g,10200',
    '2026-01-03,한우 등심 1+등급 구이용 (국내산) 100g,9800',
    '2026-01-04,한우 등심 1+등급 구이용 (국내산) 100g,5000',
    '2026-01-05,한우 등심 1+등급 구이용 (국내산) 100g,1264',
    '2026-01-06,한우 등심 1+등급 구이용 (국내산) 100g,35000',
  ].join('\n'));
  assert.deepEqual(observations.map((item) => item.price), [10000, 10200, 9800, 5000]);
});

test('repository history has no compound-weight or known contaminated rows', () => {
  const csv = fs.readFileSync(new URL('../history/prices.csv', import.meta.url), 'utf8');
  assert.ok(!/\d+g\+\d+g/.test(csv));
  assert.ok(!csv.includes(',1264\n'));
});
