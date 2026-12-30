// src/lib/format.js 날짜 표기 시험 — LDS §27 · docs/DATE_FORMAT.md
// 실행: node --test tests/format.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { dateFull, dateKo, dateShort, dateTick, dateDot, dateDotFull, formatDateTimeKst, shiftDate } from '../src/lib/format.js';

test('긴 날짜 — 2026.12.30 (수)', () => {
  for (const f of [dateFull, dateDot, dateDotFull]) {
    assert.equal(f('2026-12-30'), '2026.12.30 (수)');
    assert.equal(f('2026-01-04'), '2026.01.04 (일)');
    assert.equal(f(''), '–');
  }
});

test('약식 날짜 — 26.12.30 (수)', () => {
  assert.equal(dateKo('2026-12-30'), '26.12.30 (수)');
  assert.equal(dateKo('2027-03-02'), '27.03.02 (화)');
  assert.equal(dateKo(''), '–');
});

test('좁은 자리 — 26.12.30 (연·월·일 두 자리, 구분자 마침표)', () => {
  assert.equal(dateShort('2026-12-30'), '26.12.30');
  assert.ok(!dateShort('2026-12-30').includes('-'));
  assert.equal(dateShort(''), '–');
});

test('차트 축 — 12.30 (월.일, §27-5 좁은 자리)', () => {
  assert.equal(dateTick('2026-12-30'), '12.30');
  assert.equal(dateTick(''), '');
});

test('일시 — 26.12.30 (수) 15:50 (KST, 24시간제)', () => {
  assert.equal(formatDateTimeKst('2026-12-30T06:50:59Z'), '26.12.30 (수) 15:50');
  assert.equal(formatDateTimeKst('2026-12-30T15:05:00Z'), '26.12.31 (목) 00:05'); // KST 자정 넘김
  assert.equal(formatDateTimeKst(''), '–');
  assert.equal(formatDateTimeKst('nope'), '–');
});

test('요일은 실제 날짜에서 계산한다 — 연도 경계 포함', () => {
  const expect = { '2026-12-27': '일', '2026-12-31': '목', '2027-01-01': '금', '2027-01-02': '토' };
  for (const [iso, dow] of Object.entries(expect)) {
    assert.ok(dateFull(iso).endsWith(`(${dow})`), `${iso} → ${dateFull(iso)}`);
  }
});

test('날짜 이동 함수는 ISO 값을 그대로 돌려준다(기계용 값 불변)', () => {
  assert.equal(shiftDate('2026-12-30', 1), '2026-12-31');
  assert.equal(shiftDate('2027-01-01', -1), '2026-12-31');
});
