import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import meatData from './generated/meat-data.json';
import MyPage from './MyPage.jsx';
import LineChart from './components/LineChart.jsx';
import ProductDetail from './components/ProductDetail.jsx';
import Photo from './components/Photo.jsx';
import HotsaleDetail from './components/HotsaleDetail.jsx';
import photosCredits from './data/photos-credits.json';
import { useStoredState } from './lib/useStoredState.js';
import {
  ageText,
  catLabel,
  dateDot,
  dateDotFull,
  dateFull,
  dateKo,
  dateShort,
  diffDays,
  num,
  pct,
  pctClass,
  shiftDate,
  shortSignalName,
  todayKstIso,
  won,
} from './lib/format.js';
import {
  BellIcon,
  CloseIcon,
  DealsTabIcon,
  FlowTabIcon,
  HeartIcon,
  HotTabIcon,
  MeatMarkIcon,
  MenuIcon,
  MyPageTabIcon,
  PartsTabIcon,
  SearchIcon,
} from './components/icons.jsx';

const D = meatData;
const META = D.meta;

const byId = Object.fromEntries(D.products.map((product) => [product.productId, product]));
const active = D.activeIds.map((id) => byId[id]);
const byPrice = D.activeByPrice.map((id) => byId[id]);
const stale = D.products.filter((product) => product.lastDate !== META.lastDate);
const priceRank = Object.fromEntries(byPrice.map((product, index) => [product.productId, index + 1]));
const activeCount = active.length;
const beefCount = D.activeCountByCategory.beef;
const porkCount = D.activeCountByCategory.pork;
const cheapestByCategory = (category) => [...active]
  .filter((product) => product.category === category)
  .sort((a, b) => a.latest - b.latest)[0];

const HS = D.hotsale || null;
const HS_META = HS?.meta || null;
const HS_PRODUCTS = HS?.products || [];
const HS_CATS = HS ? [{ name: '전체', count: HS.meta.total }, ...HS.categories] : [];

const NAV = [
  { id: 'deals', label: '마트 특가' },
  { id: 'hotsale', label: '핫세일' },
  { id: 'flow', label: '가격 흐름' },
  { id: 'parts', label: '부위별 비교' },
];

const TABS = [
  { id: 'deals', label: '마트 특가', Icon: DealsTabIcon },
  { id: 'hotsale', label: '핫세일', Icon: HotTabIcon },
  { id: 'flow', label: '가격 흐름', Icon: FlowTabIcon },
  { id: 'parts', label: '부위 비교', Icon: PartsTabIcon },
  { id: 'mypage', label: '알림·찜', Icon: MyPageTabIcon },
];

const SERIES_DEFS = [
  { id: 'beef-grade-1pp', color: '#7A1F2B' },
  { id: 'beef-grade-1p', color: '#C2261E' },
  { id: 'beef-grade-1', color: '#D98A3D' },
  { id: 'pork-belly-100g', color: '#3E6E8E' },
  { id: 'pork-belly-1kg', color: '#7FA8BF' },
];

const CARD_SORTS = {
  value: (product) => product.latest,
  kamis: (product) => product.vsKamisPct,
  change: (product) => product.vs30Pct,
};

const KAMIS_GROUPS = {
  beef: D.kamisLivestock.filter((row) => row.product_name.startsWith('소/')),
  pork: D.kamisLivestock.filter((row) => row.product_name.startsWith('돼지/')),
  other: D.kamisLivestock.filter((row) => !row.product_name.startsWith('소/') && !row.product_name.startsWith('돼지/')),
};
const KAMIS_MAX = Math.max(...D.kamisLivestock.map((row) => row.price_latest), 1);
const KAMIS_NOTES = (() => {
  const beef = KAMIS_GROUPS.beef;
  const maxRow = beef.reduce((a, b) => (b.price_latest > a.price_latest ? b : a), beef[0]);
  const minRow = beef.reduce((a, b) => (b.price_latest < a.price_latest ? b : a), beef[0]);
  return {
    beef: `소고기 ${beef.length}종 = 안심·등심·설도·양지·갈비 × 1++ / 1+ / 1등급. 최고가는 ${maxRow.product_name.replace('소/', '')} ${num(maxRow.price_latest)}원, 최저가는 ${minRow.product_name.replace('소/', '')} ${num(minRow.price_latest)}원입니다. (100g, ${dateDot(META.kamisLivestockDate)} 기준)`,
    pork: `돼지고기 ${KAMIS_GROUPS.pork.length}종: ${KAMIS_GROUPS.pork.map((row) => `${row.product_name.replace('돼지/', '')} ${num(row.price_latest)}원`).join(' · ')} (100g, ${dateDot(META.kamisLivestockDate)}).`,
    other: '수입 소고기 갈비·갈비살(미국·호주), 수입 돼지고기 삼겹살, 닭 육계(kg), 계란(10·30구), 우유. 원문 단위가 kg·구인 항목은 그대로 표기했습니다.',
  };
})();

const SEARCH_ITEMS = (() => {
  const items = [];
  [...byPrice, ...stale].forEach((product) => {
    items.push({
      kind: product.signalKey === 'none' ? '중단' : catLabel(product),
      name: product.name,
      sub: `${won(product.latest)}/100g · ${product.signal} · ${product.sub}`,
      price: won(product.latest),
      target: 'deals',
      hay: [product.name, product.sub, catLabel(product), product.category, product.kamisName, ...product.sourceNames]
        .join(' ')
        .toLowerCase(),
    });
  });
  HS_PRODUCTS.forEach((item) => {
    items.push({
      kind: '핫세일',
      name: item.name,
      sub: `${item.unitLabel ? `${num(item.unitPrice)}원/${item.unitLabel.replace('당', '')}` : item.unit || '단가 미제공'} · ${won(item.price)}${item.coupang ? ` · 쿠팡 ${num(item.coupang.unitPrice)}원 비교` : ' · 쿠팡 비교 대기'}`,
      price: won(item.price),
      target: 'hotsale',
      hay: [item.name, item.category, item.categoryPath, item.productCode, item.origin, item.brand].join(' ').toLowerCase(),
    });
  });
  D.kamisLivestock.forEach((row) => {
    items.push({
      kind: '부위',
      name: row.product_name,
      sub: `KAMIS 전국 소매 ${won(row.price_latest)}/${row.unit} · ${dateShort(row.latest_date)} 기준`,
      price: won(row.price_latest),
      target: 'parts',
      hay: [row.product_name, 'kamis', row.product_name.replace(/\//g, ' ')].join(' ').toLowerCase(),
    });
  });
  return items;
})();

const CAL_DAYS = 30;
const CAL_DATA = Array.from({ length: CAL_DAYS }, (_, index) => {
  const date = shiftDate(META.lastDate, index - (CAL_DAYS - 1));
  return { date, count: D.dayCounts[date] || 0 };
});
const CAL_MAX = Math.max(...CAL_DATA.map((day) => day.count), 1);
const CAL_FULL = CAL_DATA.filter((day) => day.count === CAL_MAX);
const CAL_LOW = CAL_DATA.filter((day) => day.count < CAL_MAX);

const USED_PHOTO_FILES = new Set(D.products.map((product) => product.photo));
const USED_CREDITS = Object.values(photosCredits).filter((credit) => (
  USED_PHOTO_FILES.has(String(credit.file || '').split('/').pop())
));

function Sparkline({ series, regularPrice }) {
  const values = series.map(([, value]) => value);
  if (!values.length) return null;
  const W = 120;
  const H = 30;
  const P = 5;
  const flat = [...values, ...(regularPrice ? [regularPrice] : [])];
  const min = Math.min(...flat);
  const max = Math.max(...flat);
  const span = max - min || (max * 0.1) || 1;
  const y = (value) => P + (1 - (value - min) / span) * (H - P * 2);
  const x = (index) => (values.length === 1 ? W - P : P + (index / (values.length - 1)) * (W - P * 2));
  const coords = values.map((value, index) => [x(index), y(value)]);
  const path = coords.map(([px, py], index) => `${index === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  return (
    <svg className="hc-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {regularPrice && regularPrice !== values.at(-1) ? (
        <line x1={P} x2={W - P} y1={y(regularPrice)} y2={y(regularPrice)} stroke="#CFC7B9" strokeWidth="1" strokeDasharray="3 3" />
      ) : null}
      {values.length > 1 ? <path d={path} fill="none" stroke="#7A1F2B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /> : null}
      <circle cx={coords.at(-1)[0]} cy={coords.at(-1)[1]} r="2.6" fill="#7A1F2B" stroke="#fff" strokeWidth="1" />
    </svg>
  );
}

const HOT_SORTS = {
  recommend: (a, b) => a.rank - b.rank,
  discount: (a, b) => b.discountRate - a.discountRate || a.rank - b.rank,
  price: (a, b) => a.price - b.price || a.rank - b.rank,
};

function HomePage({
  dataAgeDays,
  favs,
  toggleFav,
  alertToggles,
  toggleAlert,
  saveAlerts,
  navigateTo,
  showToast,
  openDetail,
  openHotsale,
}) {
  const [boardCat, setBoardCat] = useState('all');
  const [cardCat, setCardCat] = useState('all');
  const [cardSort, setCardSort] = useState('value');
  const [kamisTab, setKamisTab] = useState('beef');
  const [rangeDays, setRangeDays] = useState(30);
  const [onSeries, setOnSeries] = useState(['beef-grade-1pp', 'pork-belly-100g']);
  const [hotCat, setHotCat] = useState('all');
  const [hotSort, setHotSort] = useState('recommend');
  const [hotLimit, setHotLimit] = useState(12);

  const boardList = byPrice.filter((product) => boardCat === 'all' || product.category === boardCat);
  const boardMax = Math.max(...boardList.flatMap((product) => [product.latest, product.kamisPrice || 0]), 1);
  const histMax = Math.max(...D.histogram.map((band) => band.count), 1);

  const cardList = byPrice
    .filter((product) => cardCat === 'all' || product.category === cardCat)
    .sort((a, b) => CARD_SORTS[cardSort](a) - CARD_SORTS[cardSort](b));

  const toggleSeries = (id) => {
    if (onSeries.includes(id)) {
      if (onSeries.length === 1) {
        showToast('최소 1개 시리즈는 켜 두세요');
        return;
      }
      setOnSeries(onSeries.filter((item) => item !== id));
    } else {
      setOnSeries([...onSeries, id]);
    }
  };

  const chartSeries = SERIES_DEFS
    .filter((series) => onSeries.includes(series.id))
    .map((series) => ({ ...series, name: byId[series.id].name, product: byId[series.id] }));

  const signalSub = (key) => {
    const items = D.signals[key].map((id) => byId[id]);
    if (!items.length) return key === 'buy' ? '−10% 이하 상품 없음' : '해당 상품 없음';
    if (key === 'high') return items.map((product) => `${shortSignalName(product)} ${num(product.latest)}원`).join(' · ');
    if (key === 'buy') return items.map((product) => `${shortSignalName(product)} ${num(product.latest)}원 (${pct(product.vs30Pct)})`).join(' · ');
    return items.map((product) => shortSignalName(product)).join('·');
  };

  const signalRows = [
    { key: 'buy', label: '지금이 기회' },
    { key: 'fair', label: '적정 가격' },
    { key: 'high', label: '조금 비싸요' },
  ];

  const dealProducts = D.deals.map((id) => byId[id]);
  const porkMin = cheapestByCategory('pork');
  const beefMin = cheapestByCategory('beef');
  const ctaStatusText = dealProducts.length
    ? `지금은 ${dealProducts.map((product) => `${product.name}(${num(product.latest)}원)`).join(', ')}이 목표가에 도달했습니다.`
    : `오늘(${dateShort(META.lastDate)}) 기준 목표가 도달 상품은 없습니다. 삼겹살 최저 ${num(porkMin?.latest)}원, 한우 최저 ${num(beefMin?.latest)}원입니다.`;

  const hotList = HS_PRODUCTS
    .filter((product) => hotCat === 'all' || product.category === hotCat)
    .sort(HOT_SORTS[hotSort] || HOT_SORTS.recommend);
  const hotVisible = hotList.slice(0, hotLimit);

  return (
    <main id="main">
      {/* 01. 마트 특가 — 마트·상품별 100g 최저가 사진 카드 */}
      <section className="section" id="deals" data-block="lowest" aria-labelledby="lowestTitle">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <p className="eyebrow">01 · 마트 특가</p>
              <h2 id="lowestTitle">마트·상품별 100g 최저가 순위</h2>
              <p className="sub">
                오늘 관측된 {activeCount}개 상품을 사진과 함께 100g 단가 순으로 정렬했습니다.
                순번·신호·가격은 모두 {dateDotFull(META.lastDate)} 실측 기준입니다.
              </p>
            </div>
            <div className="sec-tools">
              <div className="seg" id="cardCatSeg" role="group" aria-label="상품군">
                <button type="button" data-cat="all" className={cardCat === 'all' ? 'is-on' : ''} onClick={() => setCardCat('all')}>전체</button>
                <button type="button" data-cat="beef" className={cardCat === 'beef' ? 'is-on' : ''} onClick={() => setCardCat('beef')}>한우</button>
                <button type="button" data-cat="pork" className={cardCat === 'pork' ? 'is-on' : ''} onClick={() => setCardCat('pork')}>삼겹살</button>
              </div>
              <div className="seg" id="cardSortSeg" role="group" aria-label="정렬">
                <button type="button" data-sort="value" className={cardSort === 'value' ? 'is-on' : ''} onClick={() => setCardSort('value')}>100g 최저가순</button>
                <button type="button" data-sort="kamis" className={cardSort === 'kamis' ? 'is-on' : ''} onClick={() => setCardSort('kamis')}>KAMIS 대비</button>
                <button type="button" data-sort="change" className={cardSort === 'change' ? 'is-on' : ''} onClick={() => setCardSort('change')}>30일 변동</button>
              </div>
            </div>
          </div>
          <div className="lowest-grid" id="lowestGrid">
            {cardList.map((product) => {
              const ratio = Math.min(100, (product.latest / product.kamisPrice) * 100);
              const above = product.latest > product.kamisPrice;
              const isFav = favs.includes(product.productId);
              return (
                <article className="lcard" data-id={product.productId} key={product.productId}>
                  <div className="lc-photo">
                    <Photo file={product.photo} variant="card" alt={product.name} />
                    <span className="lc-rank">{String(priceRank[product.productId]).padStart(2, '0')}</span>
                    <span className={`lc-sig ${product.signalKey}`}>{product.signal}</span>
                    <button
                      className="fav"
                      type="button"
                      aria-pressed={isFav}
                      data-name={product.name}
                      aria-label={`${isFav ? '찜 해제: ' : '찜하기: '}${product.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleFav(product.productId);
                      }}
                    >
                      <HeartIcon />
                    </button>
                  </div>
                  <div className="lc-body">
                    <div className="lc-cat">{catLabel(product)} · {product.sub} · {dateKo(product.lastDate)}</div>
                    <h3>{product.name}</h3>
                    <div className="lc-price">
                      <strong>{num(product.latest)}</strong>
                      <span>원 / 100g</span>
                      <em className={`delta ${pctClass(product.vsKamisPct)}`}>{pct(product.vsKamisPct)} vs KAMIS</em>
                    </div>
                    <div className="lc-meta">
                      <span>30일 평균 {won(product.avg30)} ({pct(product.vs30Pct)})</span>
                      <span>KAMIS {product.kamisName} {won(product.kamisPrice)} ({dateShort(product.kamisDate)} 기준)</span>
                    </div>
                    <div className={`lc-rel${above ? ' above' : ''}`}>
                      <i style={{ width: `${ratio.toFixed(1)}%` }} />
                    </div>
                    <div className="lc-rel-note">
                      <span>메가마트 {num(product.latest)}원</span>
                      <span>KAMIS {num(product.kamisPrice)}원</span>
                    </div>
                    <button type="button" className="lc-more" onClick={() => openDetail(product.productId)}>
                      자세히 보기 →
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="market-strip">
            <b>수집 마트</b>
            <span className="market-chip on">메가마트 <small>수집 중 · {activeCount}개 상품</small></span>
            <span className="market-chip">이마트 <small>확장 예정</small></span>
            <span className="market-chip">홈플러스 <small>확장 예정</small></span>
            <span className="market-chip">컬리 <small>확장 예정</small></span>
            <span className="market-chip">코스트코 <small>확장 예정</small></span>
            <span className="mnote">현재 실측 데이터는 메가마트 1곳뿐입니다. 다른 마트 가격은 넣지 않았습니다.</span>
          </div>
        </div>
      </section>

      {/* 02. 핫세일 — 고기 보드와 다른 분류: 메가마트 HOT 세일 × 쿠팡 단가 비교 × 가격 추이 */}
      {HS && HS_META ? (
        <section className="section" id="hotsale" data-block="hotsale" aria-labelledby="hotsaleTitle">
          <div className="wrap">
            <div className="sec-head">
              <div>
                <p className="eyebrow">02 · 핫세일 <span>고기 외</span></p>
                <h2 id="hotsaleTitle">메가마트 HOT 세일 <span className="hs-count">{num(HS_META.total)}개</span></h2>
                <p className="sub">
                  메가마트 HOT 세일 행사 상품({dateDotFull(HS_META.eventStart)} ~ {dateDotFull(HS_META.eventEnd)})을 고기 단가 보드와 다른 분류로 모았습니다.
                  상품의 중량·용량에 맞춰 100g·10g 또는 1개 단가로 맞추고, 확인된 쿠팡 가격과 비교합니다.
                  {' '}마지막 수집 {dateDotFull(HS_META.lastDate)}.
                </p>
              </div>
              <div className="sec-tools">
                <div className="seg" id="hotSortSeg" role="group" aria-label="핫세일 정렬">
                  <button type="button" data-sort="recommend" className={hotSort === 'recommend' ? 'is-on' : ''} onClick={() => { setHotSort('recommend'); setHotLimit(12); }}>추천순</button>
                  <button type="button" data-sort="discount" className={hotSort === 'discount' ? 'is-on' : ''} onClick={() => { setHotSort('discount'); setHotLimit(12); }}>할인율순</button>
                  <button type="button" data-sort="price" className={hotSort === 'price' ? 'is-on' : ''} onClick={() => { setHotSort('price'); setHotLimit(12); }}>가격순</button>
                </div>
              </div>
            </div>

            <div className="hot-summary" data-block="hot-summary">
              <span><b>{num(HS_META.total)}</b>개 핫세일 상품</span>
              <span><b>{num(HS_META.verifiedCount)}</b>개 쿠팡 가격 확인</span>
              <span>쿠팡 비교 대기 <b>{num(HS_META.pendingCount)}</b>개</span>
              <span>가격 이력 <b>{HS_META.historyDays}일</b>{HS_META.historyDays < 2 ? ' · 매일 누적' : ''}</span>
            </div>
            <p className="sig-note hs-note">
              {HS_META.coupangMethodNote || '확인된 쿠팡 가격만 표시하고, 확인하지 못한 상품은 추측 없이 쿠팡 비교 대기로 둡니다.'}
            </p>

            <div className="hot-cats" id="hotCats" role="group" aria-label="핫세일 분류">
              {HS_CATS.map((cat) => {
                const value = cat.name === '전체' ? 'all' : cat.name;
                return (
                  <button
                    type="button"
                    key={cat.name}
                    data-cat={value}
                    className={hotCat === value ? 'is-on' : ''}
                    aria-pressed={hotCat === value}
                    onClick={() => { setHotCat(value); setHotLimit(12); }}
                  >
                    {cat.name} <small>{num(cat.count)}</small>
                  </button>
                );
              })}
            </div>

            <div className="hot-grid" id="hotGrid">
              {hotVisible.map((product) => {
                const c = product.coupang;
                const cheaper = c && product.vsCoupangPct !== null && product.vsCoupangPct <= 0;
                return (
                  <article className="hcard" data-code={product.productCode} data-cat={product.category} key={product.productCode}>
                    <button type="button" className="hc-open" onClick={() => openHotsale(product.productCode)} aria-label={`${product.name} 상세 보기`}>
                      <div className="hc-photo">
                        <img src={product.image} alt={product.name} loading="lazy" />
                        {product.discountRate > 0 ? <span className="hc-sale">{product.discountRate}%</span> : null}
                        <span className="hc-cat">{product.category}</span>
                      </div>
                      <div className="hc-body">
                        <div className="hc-meta">{product.category} · {product.unit || '단위 미제공'}</div>
                        <h3>{product.name}</h3>
                        <div className="hc-price">
                          <strong>{num(product.price)}</strong><span>원</span>
                          {product.regularPrice > product.price ? <s>{num(product.regularPrice)}</s> : null}
                        </div>
                        <div className="hc-unit">
                          {product.unitLabel && product.unitPrice !== null ? (
                            <>
                              {product.unitLabel} <b>{num(product.unitPrice)}원</b>
                              {product.unitKind !== 'count' && product.unitPrice10 !== null ? (
                                <span> · 10{product.unitKind === 'volume' ? 'ml' : 'g'}당 {num(product.unitPrice10)}원</span>
                              ) : null}
                            </>
                          ) : (
                            <span>단가 계산 불가 ({product.unit || '판매 단위 미제공'})</span>
                          )}
                        </div>
                        <div className={`hc-compare${c ? (cheaper ? ' win' : ' lose') : ' wait'}`}>
                          {c ? (
                            <>
                              <span>쿠팡 {num(c.unitPrice)}원/{c.unitLabel.replace('당', '')}</span>
                              <b>{product.vsCoupangPct === null ? '단가 비교 불가' : product.vsCoupangPct <= 0 ? `${Math.abs(product.vsCoupangPct).toFixed(1)}% 저렴` : `${product.vsCoupangPct.toFixed(1)}% 비쌈`}</b>
                            </>
                          ) : (
                            <>
                              <span>쿠팡 비교 대기</span>
                              <b>—</b>
                            </>
                          )}
                        </div>
                        <div className="hc-trend">
                          <Sparkline series={product.series} regularPrice={product.regularPrice} />
                          <span>가격 추이 · {product.historyDays}일 기록</span>
                        </div>
                      </div>
                    </button>
                  </article>
                );
              })}
            </div>
            {hotList.length === 0 ? <p className="sm-empty">이 분류에는 핫세일 상품이 없습니다.</p> : null}
            {hotList.length > hotLimit ? (
              <div className="hot-more-wrap">
                <button type="button" className="btn btn-ghost" id="hotMore" onClick={() => setHotLimit(hotLimit + 24)}>
                  더 보기 ({num(hotVisible.length)} / {num(hotList.length)})
                </button>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* 03. 가격 흐름 + 수집 달력 */}
      <section className="section" id="flow" data-block="history" aria-labelledby="flowTitle">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <p className="eyebrow">03 · 가격 흐름</p>
              <h2 id="flowTitle">{META.distinctDates}일 기록과 수집 달력</h2>
              <p className="sub">
                {dateDot(META.firstDate)} ~ {dateDot(META.lastDate)} · {num(META.rawCsvRows)}행 · {META.distinctDates}개 관측일.
                시리즈를 눌러 켜고 끌 수 있습니다.
              </p>
            </div>
            <div className="sec-tools">
              <div className="seg" id="rangeSeg" role="group" aria-label="기간">
                {[{ label: '30일', days: 30 }, { label: '90일', days: 90 }, { label: '전체', days: 0 }].map((option) => (
                  <button
                    type="button"
                    key={option.days}
                    data-days={option.days}
                    className={rangeDays === option.days ? 'is-on' : ''}
                    onClick={() => {
                      setRangeDays(option.days);
                      showToast(option.days ? `최근 ${option.days}일 흐름으로 바꿨습니다` : '전체 기간 흐름으로 바꿨습니다');
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="hist-panel">
            <div className="chart-tools" id="seriesChips">
              {SERIES_DEFS.map((series) => {
                const product = byId[series.id];
                const isOn = onSeries.includes(series.id);
                return (
                  <button
                    type="button"
                    key={series.id}
                    className={`chip-toggle${isOn ? ' is-on' : ''}`}
                    data-id={series.id}
                    aria-pressed={isOn}
                    onClick={() => toggleSeries(series.id)}
                  >
                    <i style={{ background: series.color }} />
                    {product.name} <b style={{ fontVariantNumeric: 'tabular-nums' }}>{won(product.latest)}</b>
                  </button>
                );
              })}
            </div>
            <div id="trendChart">
              <LineChart series={chartSeries} days={rangeDays} endDate={META.lastDate} firstDate={META.firstDate} />
            </div>
            <div className="chart-foot" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 12, color: 'var(--muted)', fontWeight: 600, marginTop: 8 }}>
              <span>단위: 원/100g · 기록이 없는 날은 선을 잇지 않습니다</span>
              <span id="trendMeta">마지막 수집 {dateFull(META.lastDate)} · {dataAgeDays === 0 ? '오늘 수집' : `오늘 기준 ${dataAgeDays}일 경과`}</span>
            </div>
            <hr className="hr" style={{ margin: '16px 0 4px' }} />
            <p className="panel-kicker" style={{ marginTop: 10 }}>
              수집 달력 · 최근 30일 ({dateShort(CAL_DATA[0].date)} ~ {dateShort(CAL_DATA[CAL_DATA.length - 1].date)})
            </p>
            <div className="cal-strip" id="calStrip">
              {CAL_DATA.map((day) => (
                <div
                  className={`cal-day${day.count < CAL_MAX ? ' low' : ''}`}
                  title={`${dateKo(day.date)} · ${day.count}개 계열`}
                  key={day.date}
                >
                  <i />
                  <em>{Number(day.date.slice(8, 10))}</em>
                </div>
              ))}
            </div>
            <div className="cal-legend">
              <span><i />{CAL_MAX}개 계열 관측 · {CAL_FULL.length}일</span>
              {CAL_LOW.length > 0 && (
                <span>
                  <i className="low" />
                  {Math.min(...CAL_LOW.map((day) => day.count))}개 계열 관측 · {CAL_LOW.length}일
                  {' '}({dateShort(CAL_LOW[0].date)}{CAL_LOW.length > 1 ? ` ~ ${dateShort(CAL_LOW[CAL_LOW.length - 1].date)}` : ''})
                </span>
              )}
              <span>칸 숫자는 그날 관측된 상품 계열 수(100g 단가 기준)</span>
            </div>
          </div>
        </div>
      </section>

      {/* 04. 부위별 비교 — 실측 vs KAMIS 100g 단가 보드 + KAMIS 전국 소매 */}
      <section className="section" id="parts" data-block="compare" aria-labelledby="kamisTitle">
        {/* 실측 시세 vs KAMIS 100g 단가 비교 보드 */}
        <div className="wrap" data-block="board">
          <div className="board">
            <div className="panel">
              <div className="panel-head">
                <div>
                  <p className="panel-kicker">04 · 부위별 비교 · 실측 시세 vs KAMIS</p>
                  <h2>부위·등급별 100g 단가 <span>— 메가마트 vs 전국 소매</span></h2>
                  <p>짙은 막대 = 메가마트 실측({dateDotFull(META.lastDate)}) · 회색 막대 = KAMIS 전국 소매({dateDotFull(META.kamisLivestockDate)})</p>
                </div>
                <div className="seg" id="boardSeg" role="group" aria-label="시세 분류">
                  <button type="button" data-cat="all" className={boardCat === 'all' ? 'is-on' : ''} onClick={() => setBoardCat('all')}>전체 {activeCount}</button>
                  <button type="button" data-cat="beef" className={boardCat === 'beef' ? 'is-on' : ''} onClick={() => setBoardCat('beef')}>한우 {beefCount}</button>
                  <button type="button" data-cat="pork" className={boardCat === 'pork' ? 'is-on' : ''} onClick={() => setBoardCat('pork')}>삼겹살 {porkCount}</button>
                </div>
              </div>
              <div className="pbar-list" id="boardBars">
                {boardList.map((product) => {
                  const widthM = (product.latest / boardMax) * 100;
                  const widthK = product.kamisPrice ? (product.kamisPrice / boardMax) * 100 : 0;
                  return (
                    <div className="pbar-row" data-id={product.productId} key={product.productId}>
                      <div className="pbar-lbl">
                        <b>{product.name}</b>
                        <small>vs {product.kamisName}</small>
                      </div>
                      <div className="pbar-wrap">
                        <div className="pbar-track">
                          <div className="pbar mm" style={{ width: `${widthM.toFixed(1)}%` }} />
                          <div className="pbar km" style={{ width: `${widthK.toFixed(1)}%` }} />
                        </div>
                      </div>
                      <div className="pbar-val">
                        <b>{num(product.latest)}</b>
                        <small>KAMIS {num(product.kamisPrice)}</small>
                        <em className={`delta ${pctClass(product.vsKamisPct)}`}>{pct(product.vsKamisPct)}</em>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="pbar-legend">
                <span><i style={{ background: '#7A1F2B' }} />메가마트 실측 100g</span>
                <span><i style={{ background: '#CFC7B9' }} />KAMIS 동일 등급 전국 소매</span>
                <span style={{ marginLeft: 'auto' }}>비교: {dateShort(META.lastDate)} vs {dateShort(META.kamisLivestockDate)}</span>
              </div>
            </div>

            <div className="side-col">
              <div className="panel">
                <div className="panel-head">
                  <div>
                    <p className="panel-kicker">100g 최저가 순위</p>
                    <h2>오늘 싼 순서 <span>TOP 5</span></h2>
                  </div>
                </div>
                <div className="rank-list" id="rankList">
                  {byPrice.slice(0, 5).map((product, index) => (
                    <button
                      type="button"
                      className="rank-row"
                      data-id={product.productId}
                      key={product.productId}
                      onClick={() => {
                        navigateTo('deals');
                        showToast(`‘${product.name}’ 최저가 순위에서 확인하세요`);
                      }}
                    >
                      <span className="rno">0{index + 1}</span>
                      <Photo file={product.photo} variant="thumb" alt={product.name} />
                      <span className="rn">
                        <b>{product.name}</b>
                        <small>KAMIS {num(product.kamisPrice)} · {product.signal}</small>
                      </span>
                      <span className="rp">
                        <b>{won(product.latest)}</b>
                        <small className={`delta ${pctClass(product.vsKamisPct)}`}>{pct(product.vsKamisPct)}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="side-duo">
                <div className="panel">
                  <div className="panel-head">
                    <div>
                      <p className="panel-kicker">가격대 분포</p>
                      <h2>{activeCount}개 상품 100g 가격대</h2>
                    </div>
                  </div>
                  <div className="hist" id="histChart">
                    {D.histogram.map((band) => (
                      <div
                        className={`hb${band.count ? '' : ' zero'}`}
                        title={`${band.label} · ${band.count}개`}
                        key={band.label}
                      >
                        <em>{band.count}</em>
                        <i style={{ height: band.count ? `${Math.max(10, (band.count / histMax) * 74)}px` : '4px' }} />
                      </div>
                    ))}
                  </div>
                  <div className="hist-lbls" id="histLabels">
                    {D.histogram.map((band) => <span key={band.label}>{band.label}</span>)}
                  </div>
                </div>
                <div className="panel">
                  <div className="panel-head">
                    <div>
                      <p className="panel-kicker">구매 타이밍 신호등</p>
                      <h2>지금 사도 될까?</h2>
                    </div>
                  </div>
                  <div className="sig-list" id="sigList">
                    {signalRows.map((row) => (
                      <div className="sig-row" key={row.key}>
                        <span className={`sig-dot ${row.key}`} />
                        <span className="st">{row.label}<small>{signalSub(row.key)}</small></span>
                        <span className="sc">{D.signals[row.key].length}</span>
                      </div>
                    ))}
                  </div>
                  <p className="sig-note">기준: 최신 100g 단가 vs 30일 평균. −10% 이하 ‘지금이 기회’ · +10% 이상 ‘조금 비싸요’.</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="wrap sub-block" data-block="kamis">
          <div className="sec-head">
            <div>
              <p className="eyebrow">05 · KAMIS 전국 소매</p>
              <h2 id="kamisTitle">KAMIS 전국 소매 시세 {META.kamisLivestockCount}종</h2>
              <p className="sub">
                aT KAMIS 축산물 소매가 · 기준일 {dateDotFull(META.kamisLivestockDate)}{META.kamisAgeDays > 4 ? ` (${META.kamisAgeDays}일 전 ⚠노후)` : ''} · 전일 대비 포함.
                막대는 {META.kamisLivestockCount}종 전체 최댓값({D.kamisLivestock[0]?.product_name} {num(D.kamisLivestock[0]?.price_latest)}원) 기준.
              </p>
              {META.kamisAgeDays > 4 && (
                <p className="age-warning" role="note">
                  ⚠ KAMIS 기준일이 {META.kamisAgeDays}일 전입니다 — 지금 시세와 다를 수 있습니다.
                </p>
              )}
            </div>
            <div className="sec-tools">
              <div className="seg" id="kamisSeg" role="group" aria-label="KAMIS 분류">
                <button type="button" data-k="beef" className={kamisTab === 'beef' ? 'is-on' : ''} onClick={() => setKamisTab('beef')}>소고기 {KAMIS_GROUPS.beef.length}</button>
                <button type="button" data-k="pork" className={kamisTab === 'pork' ? 'is-on' : ''} onClick={() => setKamisTab('pork')}>돼지고기 {KAMIS_GROUPS.pork.length}</button>
                <button type="button" data-k="other" className={kamisTab === 'other' ? 'is-on' : ''} onClick={() => setKamisTab('other')}>수입·기타 {KAMIS_GROUPS.other.length}</button>
              </div>
            </div>
          </div>
          <div className="panel">
            <div className="kamis-cols" id="kamisGrid">
              {KAMIS_GROUPS[kamisTab].map((row) => {
                const diff = row.price_day_ago > 0
                  ? ((row.price_latest - row.price_day_ago) / row.price_day_ago) * 100
                  : null;
                const cls = row.product_name.startsWith('소/') ? 'beef' : row.product_name.startsWith('돼지/') ? 'pork' : 'other';
                const unitSuffix = row.unit && row.unit !== '100g' ? ` / ${row.unit}` : '';
                return (
                  <div className={`krow ${cls}`} key={row.source_id || row.product_name}>
                    <span className="kn">{row.product_name}</span>
                    <div className="ktrack">
                      <i style={{ width: `${((row.price_latest / KAMIS_MAX) * 100).toFixed(1)}%` }} />
                    </div>
                    <span className="kp">
                      <b>{num(row.price_latest)}원{unitSuffix}</b>
                      <small className={`delta ${pctClass(diff)}`}>{pct(diff, 2)}</small>
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="sig-note" id="kamisNote" style={{ marginTop: 12 }}>
              {KAMIS_NOTES[kamisTab]} (전일 대비는 KAMIS 직전 거래일 대비)
            </p>
          </div>
        </div>
      </section>

      {/* 05. 목표가 알림 CTA */}
      <section className="section" id="alerts-cta" data-block="cta" aria-labelledby="ctaTitle">
        <div className="wrap">
          <div className="cta-band">
            <div>
              <h2 id="ctaTitle">목표가 아래로 내려오면 알려드립니다.</h2>
              <p>
                내 알림·찜 전용 마이페이지에서 찜한 상품의 목표가·최근 본 상품·알림 기록을 한 화면에 봅니다. {ctaStatusText}{' '}
                알림 스위치는 처음에 꺼져 있으며, 켠 뒤 ‘알림 설정 저장’을 누르면 이 기기에 저장됩니다.
              </p>
            </div>
            <div className="cbtns">
              <span className="cta-sw">
                <button
                  className="sw"
                  type="button"
                  role="switch"
                  aria-checked={alertToggles.pork}
                  aria-label={`삼겹살 ${num(META.thresholds.pork)}원 이하 알림`}
                  onClick={() => toggleAlert('pork')}
                />
                삼겹살 {num(META.thresholds.pork)}원
              </span>
              <span className="cta-sw">
                <button
                  className="sw"
                  type="button"
                  role="switch"
                  aria-checked={alertToggles.beef}
                  aria-label={`한우 ${num(META.thresholds.beef)}원 이하 알림`}
                  onClick={() => toggleAlert('beef')}
                />
                한우 {num(META.thresholds.beef)}원
              </span>
              <button className="btn btn-primary" type="button" id="ctaStart" onClick={saveAlerts}>알림 설정 저장</button>
              <a className="btn btn-ghost" href="#mypage">내 알림·찜 열기</a>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function SearchModal({ query, setQuery, onClose, onPick }) {
  const inputRef = useRef(null);
  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    return () => clearTimeout(timer);
  }, []);

  const q = query.trim().toLowerCase();
  const results = q
    ? SEARCH_ITEMS.filter((item) => item.hay.includes(q) || item.name.toLowerCase().includes(q)).slice(0, 14)
    : SEARCH_ITEMS.filter((item) => item.kind !== '부위').slice(0, 8);

  return (
    <div
      id="searchModal"
      className="search-modal on"
      role="dialog"
      aria-modal="true"
      aria-label="검색"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="sm-box">
        <div className="sm-head">
          <SearchIcon />
          <input
            id="searchInput"
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && results.length) {
                event.preventDefault();
                onPick(results[0]);
              }
            }}
            placeholder="상품·부위 검색 (예: 삼겹살, 등심)"
            autoComplete="off"
            aria-label="상품·부위 검색"
          />
          <button className="sm-close" type="button" aria-label="검색 닫기" onClick={onClose}>✕</button>
        </div>
        <div className="sm-hint">
          빠른 검색
          {['삼겹살', '등심', '목심', '갈비', '안심'].map((word) => (
            <button type="button" key={word} data-q={word} onClick={() => { setQuery(word); inputRef.current?.focus(); }}>{word}</button>
          ))}
        </div>
        <div className="sm-res" id="searchResults">
          {results.length === 0 ? (
            <p className="sm-empty">
              ‘{query.trim()}’ 검색 결과가 없습니다. ‘삼겹살’, ‘등심’, ‘목심’으로 다시 찾아보세요.
            </p>
          ) : results.map((item) => (
            <button
              type="button"
              className="ax-res-row"
              key={`${item.kind}-${item.name}`}
              data-target={`#${item.target}`}
              data-name={item.name}
              onClick={() => onPick(item)}
            >
              <span className="rk">{item.kind}</span>
              <span className="rt"><b>{item.name}</b><small>{item.sub}</small></span>
              <span className="rp">{item.price}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [route, setRoute] = useState(() => (
    typeof window !== 'undefined' && window.location.hash === '#mypage' ? 'mypage' : 'home'
  ));
  const [activeSection, setActiveSection] = useState('deals');
  const [pendingScroll, setPendingScroll] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [detailId, setDetailId] = useState(null);
  const [hotsaleDetailCode, setHotsaleDetailCode] = useState(null);
  const [toast, setToast] = useState({ msg: '', on: false });
  const toastTimer = useRef(null);

  const [favs, setFavs] = useStoredState('meat-favorites', []);
  const [targets, setTargets] = useStoredState('meat-targets', {});
  const [recent, setRecent] = useStoredState('meat-recent', []);
  const [alertToggles, setAlertToggles] = useStoredState('meat-alert-toggles', { pork: false, beef: false });

  const todayIso = useMemo(() => todayKstIso(), []);
  const dataAgeDays = Math.max(0, diffDays(todayIso, META.lastDate));

  const safeFavs = useMemo(() => (Array.isArray(favs) ? favs : []).filter((id) => byId[id]), [favs]);
  const safeTargets = useMemo(() => {
    const out = {};
    if (targets && typeof targets === 'object') {
      Object.entries(targets).forEach(([id, price]) => {
        const value = Number(price);
        if (byId[id] && Number.isFinite(value) && value > 0) out[id] = Math.round(value);
      });
    }
    return out;
  }, [targets]);
  const safeToggles = useMemo(() => ({
    pork: alertToggles?.pork === true,
    beef: alertToggles?.beef === true,
  }), [alertToggles]);

  const showToast = useCallback((message) => {
    setToast({ msg: message, on: true });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast((current) => ({ ...current, on: false })), 2400);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const toggleFav = useCallback((productId) => {
    const product = byId[productId];
    if (!product) return;
    const has = safeFavs.includes(productId);
    setFavs((previous) => {
      const list = Array.isArray(previous) ? previous.filter((id) => byId[id]) : [];
      return has
        ? list.filter((id) => id !== productId)
        : [productId, ...list.filter((id) => id !== productId)];
    });
    showToast(has ? `‘${product.name}’ 찜을 해제했습니다` : `‘${product.name}’을 내 알림/찜에 담았습니다`);
  }, [safeFavs, setFavs, showToast]);

  const saveTarget = useCallback((productId, price) => {
    const product = byId[productId];
    if (!product) return;
    setTargets((previous) => {
      const next = { ...(previous && typeof previous === 'object' ? previous : {}) };
      if (price === null || price === undefined) delete next[productId];
      else next[productId] = price;
      return next;
    });
    if (price === null || price === undefined) showToast(`‘${product.name}’ 목표가를 삭제했습니다`);
    else showToast(`‘${product.name}’ 목표가 ${num(price)}원으로 저장했습니다`);
  }, [setTargets, showToast]);

  const toggleAlert = useCallback((key) => {
    const label = key === 'pork' ? '삼겹살' : '한우';
    const threshold = key === 'pork' ? META.thresholds.pork : META.thresholds.beef;
    const current = safeToggles[key];
    setAlertToggles({
      pork: safeToggles.pork,
      beef: safeToggles.beef,
      [key]: !current,
    });
    showToast(`${label} ${num(threshold)}원 이하 알림 ${!current ? '켜짐' : '꺼짐'}`);
  }, [safeToggles, setAlertToggles, showToast]);

  const saveAlerts = useCallback(() => {
    const payload = {
      porkAtOrBelow: META.thresholds.pork,
      beefAtOrBelow: META.thresholds.beef,
      enabled: safeToggles,
      targets: safeTargets,
      savedAt: new Date().toISOString(),
    };
    try { localStorage.setItem('meat-price-alerts', JSON.stringify(payload)); } catch { /* ignore */ }
    const customCount = Object.keys(safeTargets).length;
    showToast(
      `알림 기준을 저장했습니다 · 삼겹살 ${num(META.thresholds.pork)}원 · 한우 ${num(META.thresholds.beef)}원 이하` +
      (customCount ? ` · 상품별 목표 ${customCount}개` : ''),
    );
  }, [safeTargets, safeToggles, showToast]);

  const addRecent = useCallback((productId) => {
    setRecent((previous) => {
      const list = Array.isArray(previous) ? previous.filter((id) => byId[id]) : [];
      return [productId, ...list.filter((id) => id !== productId)].slice(0, 5);
    });
  }, [setRecent]);

  const openDetail = useCallback((productId) => {
    if (!byId[productId]) return;
    addRecent(productId);
    setDetailId(productId);
  }, [addRecent]);

  const openHotsale = useCallback((productCode) => {
    setHotsaleDetailCode(productCode);
  }, []);

  const clearRecent = useCallback(() => {
    setRecent([]);
    showToast('최근 본 상품 기록을 지웠습니다');
  }, [setRecent, showToast]);

  const navigateTo = useCallback((targetId) => {
    const id = String(targetId).replace(/^#/, '');
    setDrawerOpen(false);
    setSearchOpen(false);
    if (id === 'mypage') {
      if (window.location.hash === '#mypage') setRoute('mypage');
      else window.location.hash = '#mypage';
      return;
    }
    if (window.location.hash === `#${id}`) {
      if (route !== 'home') setRoute('home');
      setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 30);
    } else {
      window.location.hash = `#${id}`;
    }
  }, [route]);

  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash.replace(/^#/, '');
      setDrawerOpen(false);
      if (hash === 'main') {
        document.getElementById('main')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (hash === 'mypage') {
        setRoute('mypage');
        setPendingScroll(null);
        window.scrollTo({ top: 0 });
        return;
      }
      setRoute('home');
      setPendingScroll(hash || 'deals');
      if (!hash) window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHashChange);
    const initialHash = window.location.hash.replace(/^#/, '');
    if (initialHash && initialHash !== 'mypage' && initialHash !== 'main') {
      setPendingScroll(initialHash);
    }
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (route !== 'home' || !pendingScroll) return undefined;
    const timer = setTimeout(() => {
      const element = document.getElementById(pendingScroll);
      if (element) element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else if (pendingScroll === 'deals') window.scrollTo({ top: 0, behavior: 'smooth' });
      setPendingScroll(null);
    }, 30);
    return () => clearTimeout(timer);
  }, [route, pendingScroll]);

  useEffect(() => {
    if (route !== 'home') return undefined;
    const ids = ['deals', 'hotsale', 'flow', 'parts'];
    const line = 68 + 120; // 스티키 헤더 아래 기준선을 지난 마지막 섹션을 현재 섹션으로 본다
    const sync = () => {
      let current = ids[0];
      ids.forEach((id) => {
        const element = document.getElementById(id);
        if (element && element.getBoundingClientRect().top <= line) current = id;
      });
      setActiveSection(current);
    };
    sync();
    window.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, [route]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setDrawerOpen(false);
        setDetailId(null);
        setHotsaleDetailCode(null);
      }
      if (event.key === '/' && !searchOpen && !detailId && !hotsaleDetailCode) {
        const tag = String(document.activeElement?.tagName || '').toUpperCase();
        const editable = tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable;
        if (!editable) {
          event.preventDefault();
          setSearchQuery('');
          setSearchOpen(true);
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, detailId, hotsaleDetailCode]);

  const enabledGlobal = (safeToggles.pork ? 1 : 0) + (safeToggles.beef ? 1 : 0);
  const badgeCount = enabledGlobal + Object.keys(safeTargets).length;

  const pickSearchResult = (item) => {
    setSearchOpen(false);
    navigateTo(item.target);
    showToast(`‘${item.name}’ 관련 섹션으로 이동했습니다`);
  };

  const detailProduct = detailId ? byId[detailId] : null;
  const hotsaleDetailProduct = hotsaleDetailCode
    ? HS_PRODUCTS.find((product) => product.productCode === hotsaleDetailCode)
    : null;

  return (
    <div className="theme-b">
      <a className="skip" href="#main">본문 바로가기</a>

      <header className="hdr">
        <div className="hdr-in">
          <a className="brand" href="#deals" aria-label="렛츠미트 홈" onClick={() => setDrawerOpen(false)}>
            <span className="brand-mark"><MeatMarkIcon /></span>
            <span className="brand-txt"><strong>렛츠미트</strong><small>마트 최저가 · 리서치 보드</small></span>
          </a>
          <span className="hdr-last" id="hdrLastCollected" aria-label={`마지막 수집 ${dateDotFull(META.lastDate)}`}>
            <span className="hl-long">마지막 수집 <b>{dateShort(META.lastDate)}</b></span>
            <span className="hl-short"><b>{dateShort(META.lastDate)}</b> 수집</span>
          </span>
          <nav className="site-nav" aria-label="주 메뉴">
            {NAV.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                aria-current={route === 'home' && activeSection === item.id ? 'true' : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="hdr-tools">
            <button
              className="hsearch"
              type="button"
              aria-label="검색"
              onClick={() => { setSearchQuery(''); setSearchOpen(true); }}
            >
              <SearchIcon /><span className="label-full">검색</span>
            </button>
            <a className="alerts-btn" href="#mypage" aria-label="내 알림·찜" onClick={() => setDrawerOpen(false)}>
              <BellIcon /><span className="al-txt">내 알림·찜</span>
              {badgeCount > 0 && <span className="bdg">{badgeCount}</span>}
            </a>
            <button
              className="ico-btn menu-btn"
              type="button"
              aria-label="메뉴 열기"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
            >
              <MenuIcon />
            </button>
          </div>
        </div>
      </header>

      <div
        className={`drawer-backdrop${drawerOpen ? ' show' : ''}`}
        onClick={() => setDrawerOpen(false)}
      />
      <aside className={`drawer${drawerOpen ? ' on' : ''}`} aria-label="모바일 메뉴" aria-hidden={!drawerOpen}>
        <div className="drawer-head">
          <strong>렛츠미트 메뉴</strong>
          <button className="ico-btn drawer-close" type="button" aria-label="메뉴 닫기" onClick={() => setDrawerOpen(false)}>
            <CloseIcon />
          </button>
        </div>
        <nav>
          <a href="#deals" onClick={() => setDrawerOpen(false)}>마트 특가 <span>실측 vs KAMIS {activeCount}</span></a>
          {HS_META ? <a href="#hotsale" onClick={() => setDrawerOpen(false)}>핫세일 <span>HOT 세일 {num(HS_META.total)}개</span></a> : null}
          <a href="#flow" onClick={() => setDrawerOpen(false)}>가격 흐름 <span>{META.distinctDates}일</span></a>
          <a href="#parts" onClick={() => setDrawerOpen(false)}>부위별 비교 <span>KAMIS {META.kamisLivestockCount}종</span></a>
          <a href="#mypage" onClick={() => setDrawerOpen(false)}>내 알림·찜 <span>목표가 {badgeCount}개</span></a>
        </nav>
        <p className="drawer-note">
          메가마트 공개 판매가 {dateDot(META.firstDate)} ~ {dateDot(META.lastDate)} ({num(META.rawCsvRows)}행)<br />
          KAMIS 전국 소매 {dateDot(META.kamisLivestockDate)} · {META.kamisAgeDays === 0 ? '오늘 기준' : `${META.kamisAgeDays}일 전 기준${META.kamisAgeDays > 4 ? ' · ⚠ 노후 주의' : ''}`}
        </p>
      </aside>

      {searchOpen && (
        <SearchModal
          query={searchQuery}
          setQuery={setSearchQuery}
          onClose={() => setSearchOpen(false)}
          onPick={pickSearchResult}
        />
      )}

      {route === 'mypage' ? (
        <MyPage
          data={D}
          byId={byId}
          active={active}
          favs={favs}
          toggleFav={toggleFav}
          targets={targets}
          saveTarget={saveTarget}
          recent={recent}
          clearRecent={clearRecent}
          alertToggles={alertToggles}
          toggleAlert={toggleAlert}
          saveAlerts={saveAlerts}
          toast={showToast}
          openDetail={openDetail}
          dataAgeDays={dataAgeDays}
          todayIso={todayIso}
        />
      ) : (
        <HomePage
          dataAgeDays={dataAgeDays}
          favs={safeFavs}
          toggleFav={toggleFav}
          alertToggles={safeToggles}
          toggleAlert={toggleAlert}
          saveAlerts={saveAlerts}
          navigateTo={navigateTo}
          showToast={showToast}
          openDetail={openDetail}
          openHotsale={openHotsale}
        />
      )}

      <footer className="ft">
        <div className="wrap ft-in">
          <div>
            <div className="ft-brand">
              <span className="brand-mark"><MeatMarkIcon /></span>
              <strong>렛츠미트</strong>
              <span className="ft-stale">마지막 수집 {dateDotFull(META.lastDate)} · {ageText(dataAgeDays)}</span>
            </div>
            <p className="ft-note" style={{ marginTop: 12 }}>
              데이터: 메가마트 공개 판매가 {dateDot(META.firstDate)} ~ {dateDot(META.lastDate)} ({num(META.rawCsvRows)}행 · {META.distinctDates}관측일) ·
              {' '}aT KAMIS 전국 소매 {dateDot(META.kamisLivestockDate)} (축산물 {META.kamisLivestockCount}종) ·
              {HS_META ? ` 메가마트 HOT 세일 ${num(HS_META.total)}개(${dateDot(HS_META.lastDate)} · 쿠팡 비교 확인 ${HS_META.verifiedCount}개) ·` : ''}
              {' '}사진: Wikimedia Commons (CC0 · CC BY · CC BY-SA, <a href="./photos-credits.json" target="_blank" rel="noreferrer">photos-credits.json</a>).
            </p>
            <details className="ft-credits">
              <summary>사진 출처 보기 ({USED_CREDITS.length}장 사용)</summary>
              <ul>
                {USED_CREDITS.map((credit) => (
                  <li key={credit.file}>
                    <a href={credit.page} target="_blank" rel="noreferrer">{credit.title}</a> · {credit.author} · {credit.license}
                  </li>
                ))}
              </ul>
            </details>
          </div>
          <div className="ft-links">
            {NAV.map((item) => <a key={item.id} href={`#${item.id}`}>{item.label}</a>)}
            <a href="#mypage">내 알림·찜</a>
            <a href="https://github.com/pyw31337/meat" target="_blank" rel="noreferrer">데이터와 수집 방식 ↗</a>
          </div>
        </div>
      </footer>

      <nav className="tabbar" aria-label="하단 메뉴">
        {TABS.map((tab) => {
          const Icon = tab.Icon;
          const isOn = route === 'mypage' ? tab.id === 'mypage' : (route === 'home' && activeSection === tab.id);
          return (
            <a key={tab.id} href={`#${tab.id}`} className={isOn ? 'on' : ''}>
              <Icon />
              <b>{tab.label}</b>
            </a>
          );
        })}
      </nav>

      {detailProduct && (
        <ProductDetail
          key={detailProduct.productId}
          product={detailProduct}
          isFav={safeFavs.includes(detailProduct.productId)}
          onToggleFav={toggleFav}
          target={safeTargets[detailProduct.productId]}
          onSaveTarget={saveTarget}
          onClose={() => setDetailId(null)}
        />
      )}

      {hotsaleDetailProduct && HS_META && (
        <HotsaleDetail
          key={hotsaleDetailProduct.productCode}
          product={hotsaleDetailProduct}
          meta={HS_META}
          onClose={() => setHotsaleDetailCode(null)}
        />
      )}

      <div className={`toast${toast.on ? ' on' : ''}`} role="status">{toast.msg}</div>
    </div>
  );
}
