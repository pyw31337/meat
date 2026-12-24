import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BEEF_COLOR,
  PORK_COLOR,
  chartSeries,
  dateRange,
  formatChartLabel,
  formatDate,
  ksDate,
  getProductSeries,
  latestDate,
  parseObservations,
  productStats,
  recentRecords,
  shortName,
} from './lib/priceData';
import { whenMotion } from './lib/motion';
import { PUSH_CONFIG } from './pushConfig';

const RANGE_OPTIONS = [
  { label: '30일', value: 30 },
  { label: '90일', value: 90 },
  { label: '전체', value: 0 },
];

const CATEGORY_OPTIONS = [['all', '전체'], ['beef', '한우'], ['pork', '삼겹살']];

const UNIT_OPTIONS = [
  { label: '일별', value: 'day' },
  { label: '월별', value: 'month' },
  { label: '분기별', value: 'quarter' },
];

const number = new Intl.NumberFormat('ko-KR');
const BEEF_SERIES_COLORS = ['#c53f31', '#da6554', '#9b5545', '#e28a73'];
const PORK_SERIES_COLORS = ['#1f6fae', '#3689c7', '#639fd0', '#4d759d', '#78add6', '#315d88'];
const BEEF_CARD_ORDER = ['beef-grade-1pp', 'beef-grade-1p', 'beef-grade-1', 'beef-grade-1-1kg'];
const ALERT_THRESHOLDS = { pork: 1700, beef: 7000 };
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function weekdayFor(date) {
  return WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
}

function tooltipPlacement(anchorX, anchorY, width, height, variant = 'main') {
  const halfWidth = variant === 'mini' ? 44 : 86;
  const topThreshold = variant === 'mini' ? 34 : 70;
  if (anchorX < halfWidth) return 'left';
  if (anchorX > width - halfWidth) return 'right';
  if (anchorY < topThreshold) return 'below';
  return 'above';
}

function MeatIcon({ className = '' }) {
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M8.82 14c1.18 0 1.73-.48 2.43-.97.76-.53 1.89-.91 2.75-.51.38.17 1.54.51 2 .51 1 0 2.12-.89 1.99-2.29C17.74 8.09 15.15 6 12 6s-5.68 2.04-5.98 4.66c-.18 1.59.95 3.34 2.8 3.34m.68-5c.83 0 1.5.67 1.5 1.5S10.33 12 9.5 12 8 11.33 8 10.5 8.67 9 9.5 9" />
    <path d="M21.97 12.01c.02-.27.02-.55 0-.82C21.55 6.04 17.18 2 12 2s-9.45 3.88-9.95 9.02c-.04.44-.04.87 0 1.3v2.7c-.33 3.41 1.89 6.45 5.05 6.91a6 6 0 0 0 4.71-1.28c.8-.66 1.89-.75 2.84-.24.72.39 1.54.59 2.36.59h.01c1.27 0 2.48-.56 3.41-1.56 1.1-1.2 1.68-2.89 1.55-4.43l.03-3h-.03Zm-17.93-.8C4.44 7.1 7.86 4 12 4s7.64 3.23 7.97 7.35c.08 1-.26 2.02-.91 2.72-.39.42-1.06.93-2.06.93-.5 0-.98-.12-1.42-.36-1.67-.9-3.61-.72-5.05.45-.88.72-2 1.03-3.14.86-2.11-.31-3.58-2.39-3.35-4.74" />
  </svg>;
}

function ExternalIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M19 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" /></svg>;
}

function UserIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>;
}

function ShareIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="m8.2 10.8 7.5-4.5M8.2 13.2l7.5 4.5" /></svg>;
}

function BellIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>;
}

function CloseIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>;
}

function dealsAtThreshold(products) {
  return products.filter((product) => productStats(product).latest.price <= ALERT_THRESHOLDS[product.category]);
}

/* LDS §32-5 숫자 굴리기 — React 가 자식 노드를 직접 관리하지 않도록 빈 span 에 두고
   값이 바뀔 때마다 공용 SDK 의 LDSMotion.rollNumber 로 굴린다. */
function RollNumber({ value }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const text = String(value);
    if (!el.textContent) el.textContent = text;
    if (window.LDSMotion) {
      window.LDSMotion.rollNumber(el, text);
      return undefined;
    }
    if (el.textContent !== text) el.textContent = text;
    const cancel = whenMotion((motion) => motion.rollNumber(el, text));
    return () => { if (typeof cancel === 'function') cancel(); };
  }, [value]);
  return <span ref={ref} className="lds-roll-num" data-lds-roll />;
}

/* LDS §32-6 뼈대 먼저 보이기 — 데이터 로딩 중 실제 레이아웃과 닮은 스켈레톤 */
function LoadingSkeleton() {
  const bar = (style) => <span className="lds-skeleton" aria-hidden="true" style={style} />;
  return (
    <main className="page-shell" role="status" aria-busy="true" aria-label="가격 기록을 불러오는 중입니다">
      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap', margin: -1 }}>가격 기록을 불러오는 중입니다</span>
      <header className="masthead">
        <span className="brand" aria-hidden="true">
          <span className="brand-mark"><MeatIcon /></span>
          <span><small>한우·삼겹살 가격 기록</small><strong>Let's Meat</strong></span>
        </span>
      </header>
      <section className="page-intro" aria-hidden="true">
        <div>
          {bar({ width: 96, height: 12 })}
          {bar({ width: 'min(440px, 88%)', height: 44, marginTop: 14, borderRadius: 10 })}
        </div>
      </section>
      <section className="overview-grid" aria-hidden="true">
        {[0, 1, 2, 3].map((key) => (
          <article key={key}>
            {bar({ width: '48%', height: 12 })}
            {bar({ width: '62%', height: 28, marginTop: 10, borderRadius: 8 })}
            {bar({ width: '84%', height: 12, marginTop: 8 })}
          </article>
        ))}
      </section>
      <section className="hero-chart card-surface" aria-hidden="true">
        {bar({ width: '38%', height: 22 })}
        {bar({ width: '100%', height: 300, marginTop: 18, borderRadius: 12 })}
      </section>
      <section className="product-section" aria-hidden="true">
        {bar({ width: '30%', height: 22 })}
        <div className="product-grid">
          {[0, 1, 2, 3].map((key) => (
            <article className="product-card" key={key}>
              <div style={{ padding: 16 }}>
                {bar({ width: '36%', height: 12 })}
                {bar({ width: '74%', height: 18, marginTop: 10 })}
                {bar({ width: '58%', height: 30, marginTop: 10, borderRadius: 8 })}
                {bar({ width: '100%', height: 84, marginTop: 14, borderRadius: 8 })}
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}

function pushConfig() {
  return PUSH_CONFIG;
}

function vapidKeyBytes(key) {
  const normalized = `${key}${'='.repeat((4 - key.length % 4) % 4)}`.replace(/-/g, '+').replace(/_/g, '/');
  const binary = window.atob(normalized);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function seriesColor(product, products) {
  const family = products.filter((item) => item.category === product.category);
  const index = family.findIndex((item) => item.productId === product.productId);
  const colors = product.category === 'pork' ? PORK_SERIES_COLORS : BEEF_SERIES_COLORS;
  return colors[index % colors.length];
}

function lineSegments(values, width, height, pad, dates = []) {
  const numeric = values.filter(Number.isFinite);
  if (!numeric.length) return { segments: [], min: 0, max: 1 };
  const inset = typeof pad === 'number' ? { top: pad, right: pad, bottom: pad, left: pad } : pad;
  const min = Math.min(...numeric);
  const max = Math.max(...numeric);
  const range = max - min || Math.max(100, Math.round(max * 0.04));
  const xFor = (index) => inset.left + (index / Math.max(values.length - 1, 1)) * (width - inset.left - inset.right);
  const yFor = (value) => height - inset.bottom - ((value - min) / range) * (height - inset.top - inset.bottom);
  const segments = [];
  let segment = [];

  values.forEach((value, index) => {
    if (!Number.isFinite(value)) {
      if (segment.length) segments.push(segment);
      segment = [];
      return;
    }
    if (segment.length && dates[index] && dates[index - 1]) {
      const previous = new Date(`${dates[index - 1]}T12:00:00Z`);
      const current = new Date(`${dates[index]}T12:00:00Z`);
      if ((current - previous) / 86_400_000 > 1) {
        segments.push(segment);
        segment = [];
      }
    }
    segment.push([xFor(index), yFor(value), value, index]);
  });
  if (segment.length) segments.push(segment);
  return { segments, min, max, xFor, yFor };
}

function pathFor(points) {
  return points.map(([x, y], index) => `${index ? 'L' : 'M'} ${x.toFixed(2)} ${y.toFixed(2)}`).join(' ');
}

const SPARK_HEIGHT = 84;
const SPARK_INSET = { top: 10, right: 8, bottom: 22, left: 46 };

function Sparkline({ product }) {
  const [activePoint, setActivePoint] = useState(null);
  const wrapRef = useRef(null);
  // The viewBox width follows the card's real width (1:1 CSS px) so the line
  // fills the card and the 12px axis labels never get scaled below 12px.
  const [chartWidth, setChartWidth] = useState(240);
  const records = recentRecords(product);
  const values = records.map((record) => record.price);
  const dates = records.map((record) => record.date);
  const plotBottom = SPARK_HEIGHT - SPARK_INSET.bottom;
  const plotRight = chartWidth - SPARK_INSET.right;
  const geometry = lineSegments(values, chartWidth, SPARK_HEIGHT, SPARK_INSET, dates);
  const { segments, min, max, xFor, yFor } = geometry;
  const color = product.category === 'pork' ? PORK_COLOR : BEEF_COLOR;
  const singleRecord = records.length === 1;
  const average = values.filter(Number.isFinite).reduce((sum, value) => sum + value, 0) / Math.max(values.filter(Number.isFinite).length, 1);
  const points = segments.flat();

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return undefined;
    const update = () => {
      const next = Math.round(node.clientWidth);
      if (next > 0) setChartWidth((current) => (Math.abs(current - next) < 1 ? current : next));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const showPoint = (event, point) => {
    event.stopPropagation();
    const [, , value, index] = point;
    const svg = event.currentTarget.ownerSVGElement;
    const wrap = event.currentTarget.closest('.spark-wrap').getBoundingClientRect();
    const svgRect = svg.getBoundingClientRect();
    const pointerX = Number.isFinite(event.clientX) && event.clientX > 0 ? event.clientX : svgRect.left + (point[0] / chartWidth) * svgRect.width;
    const pointerY = Number.isFinite(event.clientY) && event.clientY > 0 ? event.clientY : svgRect.top + (point[1] / SPARK_HEIGHT) * svgRect.height;
    const anchorX = pointerX - wrap.left;
    const anchorY = pointerY - wrap.top;
    setActivePoint({ value, date: dates[index], anchorX, anchorY, placement: tooltipPlacement(anchorX, anchorY, wrap.width, wrap.height, 'mini') });
  };

  return (
    <div className="spark-wrap" ref={wrapRef} aria-label={`${shortName(product.name)} 최근 ${records.length}회 수집 가격 그래프`}>
      <svg className="sparkline" viewBox={`0 0 ${chartWidth} ${SPARK_HEIGHT}`} width={chartWidth} height={SPARK_HEIGHT} role="img" onPointerLeave={() => setActivePoint(null)}>
        <defs>
          <linearGradient id={`fill-${product.productId.replace(/[^a-zA-Z0-9]/g, '')}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.3" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <line className="spark-axis" x1={SPARK_INSET.left} x2={SPARK_INSET.left} y1={SPARK_INSET.top} y2={plotBottom} />
        <line className="spark-baseline" x1={SPARK_INSET.left} x2={plotRight} y1={plotBottom} y2={plotBottom} />
        <line className="spark-average" x1={SPARK_INSET.left} x2={plotRight} y1={yFor(average)} y2={yFor(average)} />
        <text className="spark-axis-label" x={SPARK_INSET.left - 4} y={SPARK_INSET.top + 4} textAnchor="end">{number.format(Math.round(max))}</text>
        <text className="spark-axis-label" x={SPARK_INSET.left - 4} y={plotBottom} textAnchor="end">{number.format(Math.round(min))}</text>
        {dates.map((date, index) => {
          const x = xFor(index);
          return <line key={date} className="spark-guide" x1={x} x2={x} y1={plotBottom - 3} y2={plotBottom + 3} />;
        })}
        {singleRecord ? <><line x1={SPARK_INSET.left} x2={plotRight} y1={yFor(values[0])} y2={yFor(values[0])} className="spark-single-line" stroke={color} /><circle cx={xFor(0)} cy={yFor(values[0])} r="4" fill={color} className="spark-dot spark-point" onPointerDown={(event) => showPoint(event, [xFor(0), yFor(values[0]), values[0], 0])} onFocus={(event) => showPoint(event, [xFor(0), yFor(values[0]), values[0], 0])} tabIndex="0" /></> : <>{segments.map((segment, index) => (
          <path key={index} className="spark-path" d={pathFor(segment)} stroke={color} />
        ))}{points.map((point) => <circle key={point[3]} cx={point[0]} cy={point[1]} r="5" fill={color} className="spark-dot spark-point" onPointerEnter={(event) => showPoint(event, point)} onPointerDown={(event) => showPoint(event, point)} onFocus={(event) => showPoint(event, point)} onBlur={() => setActivePoint(null)} tabIndex="0" />)}</>}
      </svg>
      <div className={`spark-dates ${singleRecord ? 'is-single' : ''}`} style={!singleRecord ? { gridTemplateColumns: `repeat(${Math.max(dates.length, 1)}, minmax(0, 1fr))` } : undefined}>
        {singleRecord ? <span>{`${Number(dates[0].slice(5, 7))}.${Number(dates[0].slice(8, 10))} ${weekdayFor(dates[0])}`}</span> : dates.map((date, index) => {
          const previous = dates[index - 1];
          const newMonth = !previous || previous.slice(5, 7) !== date.slice(5, 7);
          return <span key={date}><b>{newMonth ? `${Number(date.slice(5, 7))}.${Number(date.slice(8, 10))}` : Number(date.slice(8, 10))}</b><i>{weekdayFor(date)}</i></span>;
        })}
      </div>
      {activePoint && <div className={`spark-tooltip is-${activePoint.placement}`} role="status" style={{ left: activePoint.anchorX, top: activePoint.anchorY }}><strong>{number.format(activePoint.value)}원</strong><span>{ksDate(activePoint.date)}</span></div>}
    </div>
  );
}

function ProductCard({ product, dataEndDate, isActive = false, onSelect, isSupplementary = false }) {
  const stats = productStats(product, dataEndDate);
  const color = product.category === 'pork' ? PORK_COLOR : BEEF_COLOR;
  const priceUrl = stats.latest.sourceProductId ? `https://www.megamart.com/product/${stats.latest.sourceProductId}` : null;
  const records = recentRecords(product);
  const changeLabel = stats.change === null
    ? isSupplementary ? '추세 데이터 수집 중' : '7회 비교 데이터 없음'
    : `${stats.change > 0 ? '+' : ''}${number.format(stats.change)}원 · ${stats.changePercent > 0 ? '+' : ''}${stats.changePercent}%`;

  const cardContents = <>
    <div className="product-summary">
      <div className="product-identity">
        <div className="product-topline">
          <span className="product-type">{isSupplementary ? `추가 · ${product.category === 'pork' ? '삼겹살' : '한우'}` : product.category === 'pork' ? '삼겹살' : '한우'}</span>
          {stats.staleDays > 0 && <span className="stale-badge">{stats.staleDays}일 전</span>}
        </div>
        <h3 title={product.name}>{shortName(product.name)}</h3>
      </div>
      <div className="product-price-row">
        <div className="product-price"><strong><RollNumber value={number.format(stats.latest.price)} /></strong><span className="product-won">원</span></div>
        <p className="product-unit-change" title={stats.change === null ? undefined : '최근 7회 수집 중 첫 기록 대비 변동'}><span className="product-unit">/ 100g</span><span className="product-unit-sep" aria-hidden="true"> · </span><span className={`product-change ${stats.change > 0 ? 'up' : stats.change < 0 ? 'down' : ''}`}>{changeLabel}</span></p>
      </div>
    </div>
    <Sparkline product={product} />
    <div className="record-meta"><span>{records.length === 1 ? '첫 수집 기록' : `최근 ${records.length}회 수집 기록`}</span><span>마지막 {ksDate(stats.latest.date)}</span></div>
    <dl className="product-stats">
      <div><dt>최저</dt><dd>{number.format(stats.minimum)}원</dd></div>
      <div><dt>최고</dt><dd>{number.format(stats.maximum)}원</dd></div>
      <div><dt>평균</dt><dd>{number.format(stats.average)}원</dd></div>
      <div><dt>기록</dt><dd>{product.observations.length}회</dd></div>
    </dl>
  </>;

  return (
    <article className={`product-card ${isActive ? 'is-active' : ''} ${stats.staleDays ? 'is-stale' : ''}`} style={{ '--product-color': color }}>
      {onSelect ? <button
        type="button"
        className="product-focus"
        aria-pressed={isActive}
        data-lds-heart="true"
        data-lds-burst-size="104"
        aria-label={`${shortName(product.name)} ${isActive ? '선택 해제' : '그래프에 선택'}`}
        onClick={(event) => {
          const button = event.currentTarget;
          /* LDS §32-1 하트 터뜨리기 — 새로 선택할 때만 카드 위에서 1회.
             React 가 aria-pressed 를 동기 반영하면 끄기 클릭에서 SDK 자동 훅이
             터뜨릴 수 있으므로, 이벤트 전파를 막고 여기서만 직접 부른다. */
          event.stopPropagation();
          if (!isActive) {
            button.setAttribute('aria-pressed', 'true');
            whenMotion((motion) => motion.heartBurst(button, { size: 104 }));
          }
          onSelect();
        }}
      >{cardContents}</button> : <div className="product-focus product-static">{cardContents}</div>}
      {priceUrl && <a href={priceUrl} target="_blank" rel="noreferrer" className="buy-link">상품 보기 <span aria-hidden="true">↗</span></a>}
    </article>
  );
}

function PriceChart({ series, selectedProduct, onPoint }) {
  const scrollRef = useRef(null);
  const canvasRef = useRef(null);
  const height = 410;
  const [width, setWidth] = useState(980);
  // The coordinates use the *same* aspect ratio as the rendered canvas.
  // That fills the card while preserving circular data points as circles.
  // 2026-12-19: 축 라벨을 플롯 바깥 여백(64px)에 두어 데이터 선이 글자를 가로지르지 않게 한다.
  const pad = { top: 34, right: 64, bottom: 42, left: 64 };
  const plotRight = width - pad.right; 
  const allValues = series.products.flatMap((product) => product.values).filter(Number.isFinite);
  const min = Math.min(...allValues);
  const max = Math.max(...allValues);
  const range = max - min || 100;
  const yMin = Math.max(0, Math.floor((min - range * 0.12) / 100) * 100);
  const yMax = Math.ceil((max + range * 0.12) / 100) * 100;
  const yRange = yMax - yMin || 100;
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const xFor = (index) => pad.left + (index / Math.max(series.keys.length - 1, 1)) * innerWidth;
  const yFor = (value) => pad.top + (1 - (value - yMin) / yRange) * innerHeight;
  const yTicks = Array.from({ length: 5 }, (_, index) => yMin + (yRange * index) / 4);
  const labelStep = Math.max(1, Math.ceil(series.keys.length / 6));
  const reportPoint = (event, product, value, key, x, y, index) => {
    event.stopPropagation();
    const svg = event.currentTarget.ownerSVGElement;
    const container = svg.closest('.hero-chart').getBoundingClientRect();
    const svgRect = svg.getBoundingClientRect();
    const pointerX = Number.isFinite(event.clientX) && event.clientX > 0 ? event.clientX : svgRect.left + (x / width) * svgRect.width;
    const pointerY = Number.isFinite(event.clientY) && event.clientY > 0 ? event.clientY : svgRect.top + (y / height) * svgRect.height;
    const anchorX = pointerX - container.left;
    const anchorY = pointerY - container.top;
    onPoint({ product, value, key, index, anchorX, anchorY, placement: tooltipPlacement(anchorX, anchorY, container.width, container.height) });
  };

  const reportNearestPoint = (event, product, points) => {
    const svg = event.currentTarget.ownerSVGElement;
    const svgRect = svg.getBoundingClientRect();
    const pointerX = Number.isFinite(event.clientX) && event.clientX > 0 ? ((event.clientX - svgRect.left) / svgRect.width) * width : points[0][0];
    const pointerY = Number.isFinite(event.clientY) && event.clientY > 0 ? ((event.clientY - svgRect.top) / svgRect.height) * height : points[0][1];
    const nearest = points.reduce((best, point) => {
      const distance = Math.hypot(point[0] - pointerX, point[1] - pointerY);
      return distance < best.distance ? { point, distance } : best;
    }, { point: points[0], distance: Infinity }).point;
    reportPoint(event, product, nearest[2], series.keys[nearest[3]], nearest[0], nearest[1], nearest[3]);
  };

  useEffect(() => {
    const scrollNode = scrollRef.current;
    if (!scrollNode || !window.matchMedia('(max-width: 780px)').matches) return undefined;
    const frame = requestAnimationFrame(() => { scrollNode.scrollLeft = scrollNode.scrollWidth - scrollNode.clientWidth; });
    return () => cancelAnimationFrame(frame);
  }, [series.keys.length, series.unit]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const updateViewBox = () => {
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      const nextWidth = Math.round((canvas.clientWidth / canvas.clientHeight) * height);
      setWidth((currentWidth) => (Math.abs(currentWidth - nextWidth) < 1 ? currentWidth : nextWidth));
    };

    updateViewBox();
    const observer = new ResizeObserver(updateViewBox);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="chart-shell">
      <p className="mobile-chart-hint" aria-hidden="true">최근 기간부터 표시 중 · 좌우로 밀어 전체 기간 보기</p>
      <div className="chart-scroll" ref={scrollRef} tabIndex="0" aria-label="가격 추이 그래프. 모바일에서는 좌우로 밀어 전체 기간을 볼 수 있습니다.">
      <div className="chart-canvas" ref={canvasRef}>
      <svg className="main-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="선택한 기간의 상품별 100g당 가격 추이" onPointerLeave={() => onPoint(null)}>
        <defs>
          <filter id="glow" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="4" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        {yTicks.map((tick) => {
          const y = yFor(tick);
          return <line key={`grid-${tick}`} x1={pad.left} x2={plotRight} y1={y} y2={y} className="grid-line" />;
        })}
        {series.products.map((product) => {
          const color = seriesColor(product, series.products);
          const dimmed = selectedProduct && product.productId !== selectedProduct;
          const points = product.values.map((value, index) => (Number.isFinite(value) ? [xFor(index), yFor(value), value, index] : null));
          const segments = [];
          let segment = [];
          points.forEach((point) => { if (point) segment.push(point); else if (segment.length) { segments.push(segment); segment = []; } });
          if (segment.length) segments.push(segment);
          return <g key={product.productId} className={dimmed ? 'chart-line is-dimmed' : 'chart-line'}>
            {segments.map((points, index) => <path key={`line-${index}`} d={pathFor(points)} stroke={color} filter={selectedProduct === product.productId ? 'url(#glow)' : undefined} />)}
            {segments.map((points, index) => <path key={`hit-${index}`} className="chart-hit-line" d={pathFor(points)} onPointerEnter={(event) => reportNearestPoint(event, product, points)} onPointerMove={(event) => reportNearestPoint(event, product, points)} />)}
            {points.filter(Boolean).map(([x, y, value, index]) => <circle key={index} className="chart-hit-point" cx={x} cy={y} r="8" fill="transparent" onPointerEnter={(event) => reportPoint(event, product, value, series.keys[index], x, y, index)} onPointerDown={(event) => reportPoint(event, product, value, series.keys[index], x, y, index)} onFocus={(event) => reportPoint(event, product, value, series.keys[index], x, y, index)} onBlur={() => onPoint(null)} tabIndex="0"><title>{`${shortName(product.name)} · ${formatChartLabel(series.keys[index], series.unit)} · ${number.format(value)}원`}</title></circle>)}
          </g>;
        })}
        {/* 축 라벨은 데이터 선 위에 마지막으로 그린다 — 선이 라벨을 가로지르지 않게(§20) */}
        {yTicks.map((tick) => {
          const y = yFor(tick);
          return <g key={tick}><text x={pad.left - 10} y={y + 4} textAnchor="end" className="axis-label">{number.format(Math.round(tick))}</text><text x={plotRight + 10} y={y + 4} textAnchor="start" className="axis-label axis-label-mobile">{number.format(Math.round(tick))}</text></g>;
        })}
        {series.keys.map((key, index) => (index % labelStep === 0 || index === series.keys.length - 1) && (
          <text key={key} x={xFor(index)} y={height - 15} textAnchor={index === 0 ? 'start' : index === series.keys.length - 1 ? 'end' : 'middle'} className="axis-label">{formatChartLabel(key, series.unit)}</text>
        ))}
      </svg>
      </div>
      </div>
    </div>
  );
}

function ChangeAnalysis({ products, dataEndDate }) {
  const rows = products
    .map((product) => ({ product, stats: productStats(product, dataEndDate) }))
    .filter(({ stats }) => stats.change !== null)
    .sort((a, b) => Math.abs(b.stats.changePercent) - Math.abs(a.stats.changePercent));
  const maxPercent = Math.max(...rows.map(({ stats }) => Math.abs(stats.changePercent)), 1);

  return (
    <section className="analysis-card card-surface" aria-labelledby="change-analysis-title">
      <div className="analysis-heading">
        <div><p className="section-kicker">변동</p><h2 id="change-analysis-title">최근 7회 기준 변동<span className="heading-tip"><Tip text="마지막 가격과 7번째 이전 수집 가격을 비교합니다." label="변동 기준" /></span></h2></div>
      </div>
      <div className="change-list">
        {rows.map(({ product, stats }) => {
          const positive = stats.change > 0;
          const width = `${Math.max(8, Math.round((Math.abs(stats.changePercent) / maxPercent) * 100))}%`;
          return <div className="change-row" key={product.productId}>
            <span title={product.name}>{shortName(product.name)}</span>
            <div className="change-track" aria-hidden="true"><i className={positive ? 'up' : 'down'} style={{ '--bar-width': width }} /></div>
            <strong className={positive ? 'up' : 'down'}>{positive ? '+' : ''}{stats.changePercent}%</strong>
          </div>;
        })}
      </div>
    </section>
  );
}

function CollectionTimeline({ observations, dataEndDate }) {
  const dates = dateRange(dataEndDate, 14);
  const counts = new Map();
  observations.forEach((item) => counts.set(item.date, (counts.get(item.date) ?? 0) + 1));

  return (
    <section className="collection-card card-surface" aria-labelledby="collection-title">
      <div className="analysis-heading">
        <div><p className="section-kicker">수집 현황</p><h2 id="collection-title">최근 14일 수집 현황<span className="heading-tip"><Tip text="칸의 숫자는 해당 날짜에 기록된 가격군 수입니다." label="수집 현황 기준" /></span></h2></div>
      </div>
      <div className="collection-days">
        {dates.map((date) => {
          const count = counts.get(date) ?? 0;
          return <div className={count ? 'collection-day is-recorded' : 'collection-day'} key={date} title={`${date.slice(0, 4)}.${date.slice(5, 7)}.${date.slice(8, 10)} (${weekdayFor(date)}): ${count}개 기록`}>
            <time dateTime={date}>{date.slice(5, 7)}.{date.slice(8, 10)}</time>
            <strong>{count || '–'}</strong>
          </div>;
        })}
      </div>
      <p className="collection-note"><i />기록된 날 <b>{dates.filter((date) => counts.has(date)).length}일</b> <span>·</span> <i className="empty" />기록 없음</p>
    </section>
  );
}

function SupplementaryProducts({ products, dataEndDate }) {
  if (!products.length) return null;
  return (
    <section className="supplementary-section" aria-labelledby="supplementary-title">
      <div className="section-heading"><div><p className="section-kicker">추가 상품</p><h2 id="supplementary-title">추가 구성 상품<span className="heading-tip"><Tip text="기존 가격군과 동일 상품으로 단정할 수 없는 구성은 별도 카드로 수집합니다. 7회 이상의 이력이 쌓이면 변동 분석에도 포함합니다." label="추가 상품 기준" /></span></h2></div></div>
      <div className="product-grid supplementary-grid">
        {products.sort((a, b) => productStats(a, dataEndDate).latest.price - productStats(b, dataEndDate).latest.price).map((product) => <ProductCard key={product.productId} product={product} dataEndDate={dataEndDate} isSupplementary />)}
      </div>
    </section>
  );
}

function NotificationDialog({ products, onClose }) {
  const [status, setStatus] = useState('');
  const [isWorking, setIsWorking] = useState(false);
  const config = pushConfig();
  const hasPushServer = Boolean(config.subscribeUrl && config.vapidPublicKey);
  const matchingProducts = dealsAtThreshold(products);

  const enableNotifications = async (button) => {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setStatus('이 브라우저에서는 웹 알림을 지원하지 않습니다. 최신 Safari, Chrome, 삼성 인터넷 또는 Whale에서 다시 시도해 주세요.');
      whenMotion((motion) => motion.shake(button));
      return;
    }

    setIsWorking(true);
    whenMotion((motion) => motion.setButtonLoading(button, true));
    let succeeded = false;
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatus('알림 권한이 허용되지 않았습니다. 브라우저 또는 앱 설정에서 이 사이트의 알림을 허용해 주세요.');
        whenMotion((motion) => motion.shake(button));
        return;
      }

      let registration = await navigator.serviceWorker.getRegistration();
      if (!registration) registration = await navigator.serviceWorker.register('./service-worker.js');
      registration = await navigator.serviceWorker.ready;
      localStorage.setItem('meat-price-alerts', JSON.stringify({ ...ALERT_THRESHOLDS, enabledAt: new Date().toISOString() }));

      if (matchingProducts.length) {
        const item = matchingProducts[0];
        await registration.showNotification('렛츠미트 가격 조건 충족', {
          body: `${shortName(item.name)} ${number.format(productStats(item).latest.price)}원 / 100g`,
          icon: './pwa-192.png',
          badge: './favicon-object.png',
          tag: 'meat-price-alert-preview',
          data: { url: './' },
        });
      }

      if (!hasPushServer) {
        setStatus('이 기기의 알림 권한을 허용했습니다. 다만 앱이 닫힌 뒤 모든 기기에 가격 알림을 보내려면 푸시 발송 서버 연결이 필요합니다.');
        succeeded = true;
        return;
      }

      const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidKeyBytes(config.vapidPublicKey),
      });
      const response = await fetch(config.subscribeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: subscription.toJSON(),
          preferences: { porkAtOrBelow: ALERT_THRESHOLDS.pork, beefAtOrBelow: ALERT_THRESHOLDS.beef },
        }),
      });
      if (!response.ok) throw new Error('구독 정보를 저장하지 못했습니다.');
      setStatus('이 기기를 가격 알림 대상에 등록했습니다. 조건 충족 시 설치된 앱으로 알림을 보냅니다.');
      succeeded = true;
    } catch (notificationError) {
      setStatus(notificationError.message || '알림 설정 중 오류가 발생했습니다.');
      whenMotion((motion) => motion.shake(button));
    } finally {
      setIsWorking(false);
      whenMotion((motion) => {
        motion.setButtonLoading(button, false);
        if (succeeded) motion.setButtonDone(button, { resetAfter: 1600 });
      });
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="notification-dialog" role="dialog" aria-modal="true" aria-labelledby="notification-title">
        <button type="button" className="dialog-close" onClick={onClose} aria-label="알림 설정 닫기"><CloseIcon /></button>
        <div className="dialog-icon"><BellIcon /></div>
        <p className="section-kicker">가격 알림</p>
        <h2 id="notification-title">가격 알림 설정</h2>
        <p>삼겹살은 <strong>100g당 1,700원 이하</strong>, 한우는 <strong>100g당 7,000원 이하</strong>일 때 알림을 받습니다.</p>
        <div className="notification-status"><span>{hasPushServer ? '발송 서버 연결됨' : '발송 서버 연결 필요'}</span><b>{matchingProducts.length ? `현재 ${matchingProducts.length}개 상품이 조건을 충족했습니다.` : '현재 조건을 충족한 상품이 없습니다. 아직 목표 가격에 도달한 상품이 없어요. 알림을 설정해 두면 조건에 맞을 때 알려드려요.'}</b></div>
        <button type="button" className="notification-enable" onClick={(event) => enableNotifications(event.currentTarget)} disabled={isWorking}>이 기기 알림 설정</button>
        <p className="notification-help">iPhone/iPad에서는 Safari에서 ‘홈 화면에 추가’로 설치한 뒤 앱 안에서 알림을 설정할 수 있습니다.</p>
        {status && <p className="notification-message" role="status" aria-live="polite">{status}</p>}
      </section>
    </div>
  );
}

/* 모바일(≤767px) 전용 — 1줄 접힘 필터 버튼이 여는 백드롭 바텀시트.
   항목을 누르면 즉시 적용하고 닫으며, 백드롭 클릭·Esc·닫기 버튼으로도 닫힌다. */
function MobileFilterSheet({ title, options, value, onSelect, onClose }) {
  const sheetRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const onKey = (event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const selected = sheetRef.current && sheetRef.current.querySelector('[aria-checked="true"]');
    if (selected) selected.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      if (previous && typeof previous.focus === 'function') previous.focus();
    };
  }, [onClose]);
  return (
    <div className="filter-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }} onTouchStart={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="filter-sheet" role="dialog" aria-modal="true" aria-label={title} ref={sheetRef}>
        <div className="filter-sheet-handle" aria-hidden="true" />
        <div className="filter-sheet-head">
          <h2>{title}</h2>
          <button type="button" className="filter-sheet-close" onClick={onClose} aria-label={`${title} 닫기`}><CloseIcon /></button>
        </div>
        <div className="filter-sheet-options" role="radiogroup" aria-label={title}>
          {options.map((option) => {
            const active = option.value === value;
            return <button key={String(option.value)} type="button" role="radio" aria-checked={active} className={`filter-sheet-option${active ? ' is-selected' : ''}${option.tone ? ` tone-${option.tone}` : ''}`} onClick={() => { onSelect(option.value); onClose(); }}>
              <span className="filter-sheet-option-label">{option.label}</span>
              <span className="filter-sheet-option-right">
                {option.count != null && option.count !== '' && <span className="filter-sheet-option-count">{option.count}</span>}
                {active && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>}
              </span>
            </button>;
          })}
        </div>
      </section>
    </div>
  );
}

function ChevronIcon() {
  return <svg className="filter-trigger-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;
}

/* ⓘ — 상시 출처·설명·수집일자 문구 대신 누르면 열리는 정보.
   데스크톱 롤오버, 키보드 포커스, 손가락 탭 모두 동작한다. */
function Tip({ text, label = '자세히 보기', align = '' }) {
  return (
    <button type="button" className={`lds-i${align ? ` tip-${align}` : ''}`} aria-label={label} aria-expanded="false" data-tip={text}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><circle cx="12" cy="7.7" r=".9" fill="currentColor" stroke="none" /></svg>
    </button>
  );
}


/* ⓘ 말풍선 — body에 붙는 position:fixed 요소로 그려 고정 헤더·하단 메뉴에 가리지 않고,
   화면 아래 공간이 모자라면 위로 뒤집힌다(js/lds-tip.js와 같은 규칙). */
function useTooltips() {
  useEffect(() => {
    const Z = 2147483000, MARGIN = 10, GAP = 9;
    const bubble = document.createElement('div');
    bubble.className = 'lds-tip-bubble';
    bubble.setAttribute('role', 'tooltip');
    document.body.appendChild(bubble);
    let openFor = null;
    const place = (el) => {
      const tip = el.getAttribute('data-tip') || '';
      if (!tip) return hide();
      bubble.textContent = tip;
      bubble.classList.add('on');
      const r = el.getBoundingClientRect();
      const vw = window.innerWidth, vh = window.innerHeight;
      const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
      const below = r.top < bh + GAP + MARGIN;
      let top = below ? r.bottom + GAP : r.top - GAP - bh;
      let left = r.left + r.width / 2 - bw / 2;
      left = Math.max(MARGIN, Math.min(left, vw - bw - MARGIN));
      if (top + bh > vh - MARGIN) top = Math.max(MARGIN, vh - MARGIN - bh);
      if (top < MARGIN) top = MARGIN;
      bubble.style.left = `${Math.round(left)}px`;
      bubble.style.top = `${Math.round(top)}px`;
      bubble.style.zIndex = String(Z);
      openFor = el;
      el.setAttribute('aria-expanded', 'true');
    };
    const hide = () => { bubble.classList.remove('on'); if (openFor) { openFor.setAttribute('aria-expanded', 'false'); openFor = null; } };
    const target = (e) => (e.target && e.target.closest ? e.target.closest('.lds-i') : null);
    const onClick = (e) => {
      const t = target(e);
      if (!t) { if (openFor) { openFor.classList.remove('open'); hide(); } return; }
      e.preventDefault();
      const wasOpen = t.classList.contains('open');
      if (openFor) openFor.classList.remove('open');
      if (wasOpen) { hide(); return; }
      t.classList.add('open');
      place(t);
    };
    const onOver = (e) => { const t = target(e); if (t) place(t); };
    const onOut = (e) => { const t = target(e); if (t && !t.classList.contains('open')) hide(); };
    const onFocusIn = (e) => { const t = target(e); if (t) place(t); };
    const onFocusOut = (e) => { const t = target(e); if (t && !t.classList.contains('open')) hide(); };
    const onKey = (e) => { if (e.key === 'Escape' && openFor) { const t = openFor; t.classList.remove('open'); hide(); t.focus(); } };
    const onScroll = () => { if (openFor) place(openFor); };
    document.addEventListener('click', onClick, true);
    document.addEventListener('mouseover', onOver);
    document.addEventListener('mouseout', onOut);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('mouseover', onOver);
      document.removeEventListener('mouseout', onOut);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      bubble.remove();
    };
  }, []);
}

export default function App() {
  useTooltips();
  const [observations, setObservations] = useState([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [rangeDays, setRangeDays] = useState(90);
  const [unit, setUnit] = useState('day');
  const [category, setCategory] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [hoveredPoint, setHoveredPoint] = useState(null);
  const [isNotificationDialogOpen, setIsNotificationDialogOpen] = useState(false);
  const [shareMessage, setShareMessage] = useState('');
  const [mobileSheet, setMobileSheet] = useState(null);
  const pageContentRef = useRef(null);
  const closeMobileSheet = useCallback(() => setMobileSheet(null), []);
  /* 시트가 열린 채 화면이 데스크톱 폭(≥768px)으로 넓어지면 닫아 스크롤 잠금을 푼다 */
  useEffect(() => {
    if (!mobileSheet) return undefined;
    const query = window.matchMedia('(min-width: 768px)');
    const onChange = () => { if (query.matches) setMobileSheet(null); };
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [mobileSheet]);

  /* LDS §32-7 당기면 늘어나기 — 맨 위에서 아래로 당기면 가격 기록을 다시 불러온다.
     html(documentElement)의 scrollTop 을 SDK 가 확인하므로 창 스크롤에서도 안전하다. */
  useEffect(() => {
    if (!loaded || !observations.length) return undefined;
    const content = pageContentRef.current;
    if (!content) return undefined;
    const cancel = whenMotion((motion) => {
      /* DOMContentLoaded 의 자동 훅은 html.firstElementChild(head)를 내용으로 잡으므로,
         속성은 직접 바인드하기 직전에 붙인다. */
      document.documentElement.setAttribute('data-lds-pull', '64');
      motion.bindPull(document.documentElement, {
        content,
        threshold: 64,
        onRefresh: () => setReloadKey((key) => key + 1),
      });
    });
    return () => { if (typeof cancel === 'function') cancel(); };
  }, [loaded, observations.length]);

  useEffect(() => {
    let cancelled = false;
    // 15초 제한: 응답이 없으면 끝나지 않는 로딩 대신 오류 화면(다시 시도)으로 넘어간다.
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 15000) : 0;
    setError('');
    setLoaded(false);
    fetch('./history/prices.csv', { cache: 'no-store', signal: controller ? controller.signal : undefined })
      .then((response) => {
        if (!response.ok) throw Object.assign(new Error('http'), { kind: 'http' });
        return response.text();
      })
      .then((text) => {
        if (cancelled) return;
        const rows = parseObservations(text);
        setObservations(rows);
        setLoaded(true);
        const last = latestDate(rows);
        if (last) { try { localStorage.setItem('meat.lastData', String(last)); } catch { /* ignore */ } }
      })
      .catch((loadError) => {
        if (cancelled) return;
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        setError(offline ? '인터넷 연결이 끊겨 있습니다. 연결을 확인한 뒤 다시 시도해 주세요.'
          : loadError?.name === 'AbortError' ? '응답이 너무 늦어 불러오기를 멈췄습니다. 잠시 후 다시 시도해 주세요.'
          : '일시적인 네트워크 문제일 수 있습니다. 잠시 후 다시 시도해 주세요.');
      })
      .finally(() => clearTimeout(timer));
    return () => { cancelled = true; clearTimeout(timer); };
  }, [reloadKey]);

  const dataEndDate = useMemo(() => latestDate(observations), [observations]);
  // 저장소 자체 SLA가 없어 7일을 오래됨 기준으로 쓴다. 기준일은 history/prices.csv의 마지막 날짜(dataEndDate)다.
  const DATA_STALE_AFTER_DAYS = 7;
  const dataAgeDays = useMemo(() => (dataEndDate ? Math.max(0, Math.round((Date.now() - new Date(`${dataEndDate}T12:00:00Z`).getTime()) / 86_400_000)) : 0), [dataEndDate]);
  const products = useMemo(() => getProductSeries(observations), [observations]);
  // A card is a current store listing, not an archive entry.  Products that
  // disappeared from the newest collection run stay in the CSV history but
  // are excluded from the dashboard, chart, and analysis.
  const currentProducts = useMemo(() => products.filter((product) => product.observations.at(-1)?.date === dataEndDate), [dataEndDate, products]);
  const coreProducts = useMemo(() => currentProducts.filter((product) => product.isCore), [currentProducts]);
  const supplementaryProducts = useMemo(() => currentProducts.filter((product) => !product.isCore), [currentProducts]);
  const visibleProducts = useMemo(() => coreProducts
    .filter((product) => category === 'all' || product.category === category)
    .sort((a, b) => {
      if (a.category !== b.category) return a.category === 'beef' ? -1 : 1;
      if (a.category === 'beef') return BEEF_CARD_ORDER.indexOf(a.productId) - BEEF_CARD_ORDER.indexOf(b.productId);
      return productStats(a, dataEndDate).latest.price - productStats(b, dataEndDate).latest.price;
    }), [coreProducts, category, dataEndDate]);
  const currentSeries = useMemo(() => ({ ...chartSeries(visibleProducts, unit, rangeDays, dataEndDate), unit }), [visibleProducts, unit, rangeDays, dataEndDate]);
  const windowDates = useMemo(() => dateRange(dataEndDate, 7), [dataEndDate]);
  const overview = useMemo(() => {
    const latestObservations = observations.filter((item) => item.date === dataEndDate);
    const recordedDays = windowDates.filter((date) => observations.some((item) => item.date === date)).length;
    const changes = visibleProducts.map((product) => productStats(product, dataEndDate).change).filter((change) => change !== null);
    return {
      latestCount: latestObservations.length,
      recordedDays,
      beefCount: coreProducts.filter((product) => product.category === 'beef').length,
      porkCount: coreProducts.filter((product) => product.category === 'pork').length,
      rising: changes.filter((change) => change > 0).length,
      falling: changes.filter((change) => change < 0).length,
      supplementaryCount: supplementaryProducts.length,
    };
  }, [coreProducts, dataEndDate, observations, supplementaryProducts, visibleProducts, windowDates]);

  useEffect(() => { setSelectedProduct(null); setHoveredPoint(null); }, [category, rangeDays, unit]);
  useEffect(() => {
    if (!shareMessage) return undefined;
    const timeout = window.setTimeout(() => setShareMessage(''), 3200);
    return () => window.clearTimeout(timeout);
  }, [shareMessage]);

  const shareDashboard = async (button) => {
    const markDone = () => whenMotion((motion) => motion.setButtonDone(button, { resetAfter: 1600 }));
    const shareData = {
      title: '렛츠미트',
      text: '한우 등심과 삼겹살의 100g당 가격 추이를 확인하세요.',
      url: window.location.href,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        setShareMessage('공유 메뉴를 열었습니다. 카카오톡을 선택하면 미리보기 이미지와 설명이 함께 표시됩니다.');
        markDone();
      } catch (shareError) {
        if (shareError.name !== 'AbortError') {
          setShareMessage('공유 메뉴를 열지 못했습니다. URL을 복사해 공유해 주세요.');
          whenMotion((motion) => motion.shake(button));
        }
      }
      return;
    }

    try {
      await navigator.clipboard.writeText(window.location.href);
      setShareMessage('공유 링크를 복사했습니다. 카카오톡 대화창에 붙여넣어 공유할 수 있습니다.');
      markDone();
    } catch {
      setShareMessage('이 브라우저에서는 자동 복사를 지원하지 않습니다. 주소창의 URL을 복사해 주세요.');
      whenMotion((motion) => motion.shake(button));
    }
  };

  /* LDS §32-2 그 자리에서 펩치기 — 알림 설정 모달을 누른 버튼 자리에서 펩쳐 낸다 */
  const openNotifications = (event) => {
    const source = event.currentTarget;
    const open = () => new Promise((resolve) => {
      setIsNotificationDialogOpen(true);
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
    const motion = typeof window !== 'undefined' ? window.LDSMotion : null;
    if (motion && typeof motion.expandInPlace === 'function') motion.expandInPlace(source, open, { target: '.notification-dialog' });
    else open();
  };

  if (error) {
    let lastSeen = '';
    try { lastSeen = localStorage.getItem('meat.lastData') || ''; } catch { /* ignore */ }
    return (
      <main className="state-screen" role="alert">
        <p>가격 기록을 불러오지 못했습니다</p>
        <span>{error}</span>
        {lastSeen && <span>마지막으로 확인된 가격 기록: {/^\d{4}-\d{2}-\d{2}$/.test(lastSeen) ? ksDate(lastSeen) : lastSeen}</span>}
        <button type="button" className="state-retry" onClick={(event) => { const button = event.currentTarget; whenMotion((motion) => motion.setButtonLoading(button, true)); setReloadKey((k) => k + 1); }}>다시 시도</button>
      </main>
    );
  }
  if (!loaded) return <LoadingSkeleton />;
  if (!observations.length) return <main className="state-screen"><p>아직 쌓인 가격 기록이 없습니다</p><span>수집이 시작되면 이 화면에 상품별 가격이 표시됩니다.</span></main>;

  return (
    <main className="page-shell">
      <div className="page-content" ref={pageContentRef}>
      <header className="masthead">
        <a className="brand" href="./" aria-label="Let's Meat 첫 화면">
          <span className="brand-mark"><MeatIcon /></span>
          <span><small>한우·삼겹살 가격 기록</small><strong>Let's Meat</strong></span>
        </a>
        <div className="header-utilities">
          <div className="data-status"><span className="live-dot" /><Tip text={`메가마트 공개 판매가를 매일 수집합니다 · 마지막 수집 ${ksDate(dataEndDate)} · 상품별 1일 1개 가격을 100g 단위로 환산`} label="자료 기준과 수집일" align="r" /></div>
          <div className="header-actions" aria-label="서비스 도구">
            <button type="button" className="header-action share-action" onClick={(event) => shareDashboard(event.currentTarget)} aria-label="공유"><ShareIcon /><span className="header-action-label">공유</span></button>
            <button type="button" className="header-action alert-action" onClick={openNotifications} aria-label="알림 설정"><BellIcon /><span className="header-action-label">알림 설정</span></button>
            <a className="header-action megamart-action" href="https://www.megamart.com/" target="_blank" rel="noreferrer" aria-label="메가마트 가기"><ExternalIcon /><span className="header-action-label label-full">메가마트 가기</span><span className="header-action-label label-short" aria-hidden="true">메가마트</span></a>
            <a className="header-action me-action" href="./me.html" aria-label="마이페이지"><UserIcon /><span className="header-action-label">마이페이지</span></a>
          </div>
        </div>
      </header>
      {dataAgeDays > DATA_STALE_AFTER_DAYS && (
        <p role="status" style={{ margin: '0 0 4px', padding: '10px 14px', borderRadius: 10, border: '1px solid #f0d9a0', background: '#fff8e6', color: '#7a5b12', fontSize: 13, lineHeight: 1.5 }}>
          오래된 데이터입니다. 메가마트에서 직접 가격을 확인해 주세요. <Tip text={`7일 넘게 갱신이 없으면 오래된 데이터로 표시합니다. 마지막 수집 ${ksDate(dataEndDate)} 기준입니다.`} label="오래된 데이터 기준" />
        </p>
      )}
      {shareMessage && <div className="share-toast" role="status">{shareMessage}</div>}

      <section className="page-intro">
        <div>
          <p className="eyebrow">100g 단가 기록</p>
          <h1>한우·삼겹살 가격 추이<span className="title-tip"><Tip text={'메가마트 공개 판매가를 상품별로 분리해 100g 단가로 환산한 일별 기록입니다. 기록 기준은 상품별 1일 1개 가격, 표시 단위는 원/100g이고, 그래프의 공백은 수집 기록이 없는 날짜입니다.'} label="기록 기준과 단위" /></span></h1>
        </div>
      </section>

      <section className="overview-grid" aria-label="가격 기록 요약">
        <article><span>비교 상품군</span><strong><RollNumber value={coreProducts.length} /><small>개</small></strong><p>한우 {overview.beefCount}개 · 삼겹살 {overview.porkCount}개 {overview.supplementaryCount ? `· 추가 ${overview.supplementaryCount}개` : ''}</p></article>
        <article><span>최근 관측 가격군</span><strong><RollNumber value={overview.latestCount} /><small>개</small></strong></article>
        <article><span>최근 7일 기록</span><strong><RollNumber value={overview.recordedDays} /><small> / 7일</small></strong></article>
        <article><span>최근 7회 가격 변동</span><strong className="movement"><b>↑ <RollNumber value={overview.rising} /></b><b>↓ <RollNumber value={overview.falling} /></b></strong><p>비교 가능한 상품 기준</p></article>
      </section>

      <section className="control-deck" aria-label="그래프 필터">
        <div className="segmented" role="group" aria-label="상품군">
          {CATEGORY_OPTIONS.map(([value, label]) => <button key={value} type="button" className={category === value ? `is-selected ${value}` : ''} onClick={() => setCategory(value)} aria-pressed={category === value}>{label}</button>)}
        </div>
        <div className="control-groups">
          <div className="segmented" role="group" aria-label="기간">{RANGE_OPTIONS.map((option) => <button key={option.value} type="button" className={rangeDays === option.value ? 'is-selected' : ''} onClick={() => setRangeDays(option.value)} aria-pressed={rangeDays === option.value}>{option.label}</button>)}</div>
          <div className="segmented subtle" role="group" aria-label="집계 단위">{UNIT_OPTIONS.map((option) => <button key={option.value} type="button" className={unit === option.value ? 'is-selected' : ''} onClick={() => setUnit(option.value)} aria-pressed={unit === option.value}>{option.label}</button>)}</div>
        </div>
        <div className="mobile-filter-row" role="group" aria-label="그래프 필터 선택">
          {[
            { key: 'category', title: '상품군', label: CATEGORY_OPTIONS.find(([value]) => value === category)?.[1] ?? '전체', active: category !== 'all', tone: category },
            { key: 'range', title: '기간', label: RANGE_OPTIONS.find((option) => option.value === rangeDays)?.label ?? '90일', active: rangeDays !== 90 },
            { key: 'unit', title: '집계 단위', label: UNIT_OPTIONS.find((option) => option.value === unit)?.label ?? '일별', active: unit !== 'day' },
          ].map((item) => <button key={item.key} type="button" className={`filter-trigger${item.active ? ' is-active' : ''}${item.tone && item.tone !== 'all' ? ` tone-${item.tone}` : ''}`} aria-haspopup="dialog" aria-expanded={mobileSheet === item.key} onClick={() => setMobileSheet(item.key)}>
            <span className="filter-trigger-label"><small>{item.title}</small><b>{item.label}</b></span><ChevronIcon />
          </button>)}
        </div>
      </section>

      <section className="hero-chart card-surface">
        <div className="chart-heading">
          <div><p className="section-kicker">가격 추이</p><h2 className="chart-title">{category === 'all' ? '전체 상품 흐름' : category === 'beef' ? '한우 등심 흐름' : '국내산 삼겹살 흐름'}<span className="heading-tip chart-title-tip"><Tip text="가격 단위는 원/100g이고, 기록이 없는 날짜는 선으로 연결하지 않습니다. 상품을 누르면 그 상품이 강조됩니다." label="그래프 읽는 법" /></span></h2></div>
          <div className="legend" aria-label="그래프 범례"><span><i className="legend-dot beef" />한우</span><span><i className="legend-dot pork" />삼겹살</span></div>
        </div>
        <PriceChart series={currentSeries} selectedProduct={selectedProduct} onPoint={setHoveredPoint} />
        <div className="chart-footnote"><span className="chart-footnote-tip"><Tip text="가격 단위는 원/100g이고, 기록이 없는 날짜는 선으로 연결하지 않습니다. 상품을 누르면 그 상품이 강조됩니다." label="그래프 읽는 법" align="r" /></span><span><RollNumber value={currentSeries.keys.length} />개 기간</span></div>
        {hoveredPoint && <div className={`chart-tooltip is-${hoveredPoint.placement}`} style={{ left: hoveredPoint.anchorX, top: hoveredPoint.anchorY }}><strong>{shortName(hoveredPoint.product.name)}</strong><span>{formatChartLabel(hoveredPoint.key, unit)} · {number.format(hoveredPoint.value)}원</span></div>}
      </section>

      <section className="overview-strip" aria-label="가격 기록 요약">
        <span>비교<span className="strip-long"> 상품군</span> <b>{coreProducts.length}</b>개</span>
        <span><span className="strip-long">최근 </span>관측 <b>{overview.latestCount}</b>개</span>
        <span>7일 기록 <b>{overview.recordedDays}</b>/7일</span>
        <span>7회 변동 <b className="up">↑{overview.rising}</b> <b className="down">↓{overview.falling}</b></span>
      </section>

      <section className="product-section">
        <div className="section-heading"><div><p className="section-kicker">최근 기록</p><h2>상품별 가격 기록</h2></div></div>
        <div className="product-grid">
          {visibleProducts.map((product) => <ProductCard key={product.productId} product={product} dataEndDate={dataEndDate} isActive={selectedProduct === product.productId} onSelect={() => setSelectedProduct((active) => active === product.productId ? null : product.productId)} />)}
        </div>
      </section>

      {(category === 'all' || category === 'beef') && <SupplementaryProducts products={supplementaryProducts} dataEndDate={dataEndDate} />}

      <section className="analysis-grid">
        <ChangeAnalysis products={visibleProducts} dataEndDate={dataEndDate} />
        <CollectionTimeline observations={observations} dataEndDate={dataEndDate} />
      </section>

      <footer><span>렛츠미트</span><div className="footer-links"><a href="https://github.com/pyw31337/meat" target="_blank" rel="noreferrer">데이터와 수집 방식 보기 ↗</a></div></footer>
      </div>
      {isNotificationDialogOpen && <NotificationDialog products={coreProducts} onClose={() => setIsNotificationDialogOpen(false)} />}
      {mobileSheet === 'category' && <MobileFilterSheet title="상품군" options={CATEGORY_OPTIONS.map(([value, label]) => ({ value, label, tone: value, count: number.format(value === 'all' ? coreProducts.length : value === 'beef' ? overview.beefCount : overview.porkCount) + '품목' }))} value={category} onSelect={setCategory} onClose={closeMobileSheet} />}
      {mobileSheet === 'range' && <MobileFilterSheet title="기간" options={RANGE_OPTIONS.map((option) => ({ ...option, count: number.format(chartSeries(visibleProducts, 'day', option.value, dataEndDate).keys.length) + '일' }))} value={rangeDays} onSelect={setRangeDays} onClose={closeMobileSheet} />}
      {mobileSheet === 'unit' && <MobileFilterSheet title="집계 단위" options={UNIT_OPTIONS.map((option) => { const n = chartSeries(visibleProducts, option.value, rangeDays, dataEndDate).keys.length; const suffix = option.value === 'day' ? '일' : option.value === 'month' ? '개월' : '분기'; return { ...option, count: number.format(n) + suffix }; })} value={unit} onSelect={setUnit} onClose={closeMobileSheet} />}
    </main>
  );
}
