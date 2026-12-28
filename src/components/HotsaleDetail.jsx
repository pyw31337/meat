import { num, won, dateDotFull, pctClass } from '../lib/format.js';
import { CloseIcon } from './icons.jsx';
import LineChart from './LineChart.jsx';

function unitText(product) {
  if (product.unitLabel && product.unitPrice !== null) {
    const per10 = product.unitKind === 'count' || product.unitPrice10 === null
      ? null
      : ` · 10${product.unitKind === 'volume' ? 'ml' : 'g'}당 ${num(product.unitPrice10)}원`;
    return `${product.unitLabel} ${num(product.unitPrice)}원${per10 || ''}`;
  }
  return `단가 계산 불가 (${product.unit || '판매 단위 미제공'})`;
}

export default function HotsaleDetail({ product, meta, onClose }) {
  const c = product.coupang;
  const cheaper = c && product.vsCoupangPct !== null && product.vsCoupangPct <= 0;
  const chartSeries = [{ id: product.productCode, color: '#7A1F2B', name: product.name, product: { name: product.name, series: product.series } }];
  if (product.regularPrice > product.price) {
    const lastDate = product.series.at(-1)?.[0] || meta.lastDate;
    chartSeries.push({
      id: `${product.productCode}-regular`,
      color: '#B9B1A3',
      name: '정상가',
      product: { name: '정상가', series: [[lastDate, product.regularPrice]] },
    });
  }

  return (
    <div
      className="detail-backdrop hs-backdrop"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section className="detail-box hs-detail" role="dialog" aria-modal="true" aria-labelledby="hs-detail-title">
        <div className="detail-photo hs-detail-photo">
          <img src={product.image} alt={product.name} />
          <button type="button" className="ico-btn detail-close" onClick={onClose} aria-label="상세 닫기">
            <CloseIcon />
          </button>
        </div>
        <div className="detail-body">
          <div className="lc-cat">
            핫세일 · {product.categoryPath && product.categoryPath !== product.category ? product.categoryPath : product.category}
          </div>
          <h2 id="hs-detail-title">{product.name}</h2>
          <div className="detail-price">
            <strong>{num(product.price)}</strong>
            <span>원</span>
            {product.regularPrice > product.price ? <s className="hs-was">{num(product.regularPrice)}원</s> : null}
            {product.discountRate > 0 ? <em className="hs-off">{product.discountRate}% 할인</em> : null}
          </div>
          <p className="hs-unit-line">{unitText(product)}</p>

          <div className="detail-rows">
            <div><span>행사</span><b>{meta.exhibitionName || 'HOT 세일'} · {dateDotFull(product.eventStart || meta.eventStart)} ~ {dateDotFull(product.eventEnd || meta.eventEnd)}</b></div>
            <div><span>판매 단위</span><b>{product.unit || '–'}{product.origin ? ` · ${product.origin}` : ''}{product.brand ? ` · ${product.brand}` : ''}</b></div>
            <div><span>상품 코드</span><b>{product.productCode}</b></div>
            <div><span>수집</span><b>{dateDotFull(product.collectedDate || meta.collectedDate)} · 가격 이력 {product.historyDays}일</b></div>
          </div>

          <div className="hs-sub">
            <h3>쿠팡 가격 비교</h3>
            {c ? (
              <>
                <div className="hs-cmp-grid">
                  <div className={`hs-cmp-cell${cheaper ? ' win' : ''}`}>
                    <small>메가마트 핫세일</small>
                    <b>{num(product.unitPrice)}원</b>
                    <span>{product.unitLabel}</span>
                  </div>
                  <div className="hs-cmp-cell">
                    <small>쿠팡</small>
                    <b>{num(c.unitPrice)}원</b>
                    <span>{c.unitLabel}</span>
                  </div>
                  <div className={`hs-cmp-verdict ${product.vsCoupangPct === null ? 'flat' : pctClass(product.vsCoupangPct)}`}>
                    {product.vsCoupangPct === null
                      ? '단가 비교 불가'
                      : product.vsCoupangPct <= 0
                        ? `메가마트가 ${Math.abs(product.vsCoupangPct).toFixed(1)}% 저렴`
                        : `메가마트가 ${product.vsCoupangPct.toFixed(1)}% 비쌈`}
                  </div>
                </div>
                <div className="detail-rows hs-cmp-rows">
                  <div><span>쿠팡 상품</span><b>{c.name}</b></div>
                  <div><span>쿠팡 판매가</span><b>{won(c.price)} · {c.qty}</b></div>
                  <div><span>유사도</span><b>{c.match || '동일·유사 상품'}</b></div>
                  <div><span>출처</span><b>{c.source}{c.indexedAt ? ` · 페이지 기준 ${dateDotFull(c.indexedAt)}` : ''}</b></div>
                  <div><span>확인일</span><b>{dateDotFull(meta.coupangCheckedAt)}</b></div>
                </div>
                {c.note ? <p className="sig-note">{c.note}</p> : null}
                <div className="hs-links">
                  <a className="btn btn-ghost" href={c.url} target="_blank" rel="noreferrer">쿠팡 상품 페이지 ↗</a>
                  <a className="btn btn-ghost" href={product.url} target="_blank" rel="noreferrer">메가마트에서 보기 ↗</a>
                </div>
              </>
            ) : (
              <>
                <div className="hs-wait" data-wait="true">
                  <b>쿠팡 비교 대기</b>
                  <span>쿠팡 직접 접속이 차단되어 동일·유사 상품의 실제 가격을 확인하지 못했습니다. 추측 가격은 넣지 않았습니다.</span>
                </div>
                <div className="hs-links">
                  <a className="btn btn-ghost" href={product.url} target="_blank" rel="noreferrer">메가마트에서 보기 ↗</a>
                </div>
              </>
            )}
          </div>

          <div className="hs-sub">
            <h3>가격 추이 <span>실제 수집 이력 {product.historyDays}일</span></h3>
            <div className="hs-trend">
              <LineChart series={chartSeries} days={0} endDate={meta.lastDate} firstDate={meta.firstDate} valueSuffix="원" />
            </div>
            <p className="sig-note">
              {product.historyDays > 1
                ? `② ${dateDotFull(meta.firstDate)} ~ ${dateDotFull(meta.lastDate)} · ${product.historyDays}일 누적 · 핫세일가(버건디)와 정상가(회색)입니다.`
                : `${dateDotFull(product.collectedDate || meta.collectedDate)} 첫 수집 기록입니다. 핫세일 수집이 매일 실행되면 같은 상품의 가격 추이가 이어서 누적됩니다. (정상가 ${won(product.regularPrice)})`}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
