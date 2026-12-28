#!/usr/bin/env node
// Generates src/generated/meat-data.json from the repository's live data files.
// Runs automatically before `vite` (dev) and `vite build` (prebuild), so the
// dashboard always reflects the newest history/prices.csv and KAMIS benchmark.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMeatData } from '../src/lib/meatDataBuilder.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

function readText(relativePath) {
  return readFileSync(join(root, relativePath), 'utf8');
}

function readJson(relativePath, optional = false) {
  const full = join(root, relativePath);
  if (!existsSync(full)) {
    if (optional) return null;
    throw new Error(`Missing data file: ${relativePath}`);
  }
  return JSON.parse(readFileSync(full, 'utf8'));
}

function todayKst() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
}

export function generateMeatData({ today = todayKst() } = {}) {
  const data = buildMeatData({
    pricesCsv: readText('history/prices.csv'),
    analytics: readJson('data/integrated_meat_analytics.json'),
    kamis: readJson('data/kamis_benchmark.json'),
    observability: readJson('data/observability/latest.json', true),
    notificationStatus: readJson('history/notification_status.json', true),
    contractStatus: readJson('data/observability/collection_contract_status.json', true),
    hotsaleLatest: readJson('data/hotsale_latest.json', true),
    hotsalePricesCsv: existsSync(join(root, 'history', 'hotsale_prices.csv'))
      ? readText('history/hotsale_prices.csv')
      : null,
    hotsaleCoupang: readJson('data/hotsale_coupang.json', true),
    today,
  });

  const outDir = join(root, 'src', 'generated');
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, 'meat-data.json');
  writeFileSync(outFile, `${JSON.stringify(data)}\n`, 'utf8');
  return data;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = generateMeatData();
  const { meta } = data;
  console.log(
    `[meat-data] lastDate=${meta.lastDate} today=${meta.today} age=${meta.dataAgeDays}d ` +
    `rows=${meta.rawCsvRows} (guarded ${meta.historyRows}) dates=${meta.distinctDates} ` +
    `active=${meta.latestProducts} stale=${meta.staleProducts} kamis=${meta.kamisLivestockCount} ` +
    `dealsAtThreshold=${meta.dealsAtThreshold} signals=${data.signals.buy.length}/${data.signals.fair.length}/${data.signals.high.length}` +
    (data.hotsale
      ? ` hotsale=${data.hotsale.meta.total}(verified ${data.hotsale.meta.verifiedCount}/pending ${data.hotsale.meta.pendingCount}, history ${data.hotsale.meta.historyDays}d)`
      : ' hotsale=none'),
  );
}
