import { useEffect, useState } from 'react';
import { catLabel, dateKo, dateShort, num, pct, pctClass, won } from '../lib/format.js';
import { HeartIcon, CloseIcon } from './icons.jsx';
import Photo from './Photo.jsx';

export default function ProductDetail({
  product,
  isFav,
  onToggleFav,
  target,
  onSaveTarget,
  onClose,
}) {
  const [draft, setDraft] = useState(target ? String(target) : '');
  const [cartCompareUrl, setCartCompareUrl] = useState(null);

  useEffect(() => {
    let alive = true;
    setCartCompareUrl(null);
    const sdk = typeof window !== 'undefined' ? window.LetsEntity : null;
    if (sdk && typeof sdk.resolve === 'function' && product?.name) {
      sdk.resolve('cart_product', product.name)
        .then((res) => {
          if (alive && res && res.found && !res.ambiguous && res.url && res.id) {
            setCartCompareUrl(res.url);
          }
        })
        .catch(() => {});
    }
    return () => { alive = false; };
  }, [product?.name]);
  const reached = target && product.latest <= target;
  const diff = target ? product.latest - target : 0;

  const submit = (event) => {
    event.preventDefault();
    const value = Number(draft);
    if (!Number.isFinite(value) || value <= 0) return;
    onSaveTarget(product.productId, Math.round(value));
  };

  return (
    <div
      className="detail-backdrop"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section className="detail-box" role="dialog" aria-modal="true" aria-labelledby="detail-title">
        <div className="detail-photo">
          <Photo file={product.photo} variant="detail" alt={product.name} />
          <button type="button" className="ico-btn detail-close" onClick={onClose} aria-label="상세 닫기">
            <CloseIcon />
          </button>
        </div>
        <div className="detail-body">
          <div className="lc-cat">
            {catLabel(product)} · {product.sub} · {dateKo(product.lastDate)}
          </div>
          <h2 id="detail-title">{product.name}</h2>
          <div className="detail-price">
            <strong>{num(product.latest)}</strong>
            <span>원 / 100g</span>
            <em className={`delta ${pctClass(product.vsKamisPct)}`} style={{ fontStyle: 'normal', fontWeight: 850 }}>
              {pct(product.vsKamisPct)} vs KAMIS
            </em>
          </div>
          <div className="detail-cart-ref" style={{ fontSize: '13px', marginBottom: '8px' }}>
            {cartCompareUrl ? (
              <a className="lds-entity" href={cartCompareUrl} target="_blank" rel="noopener">
                렛츠카트 100g 단가 비교
              </a>
            ) : (
              <span>렛츠카트 100g 단가 비교</span>
            )}
          </div>
          <div className="detail-actions">
            <span className={`tag ${product.signalKey === 'buy' ? 'tag-buy' : product.signalKey === 'high' ? 'tag-high' : 'tag-fair'}`}>
              {product.signal}
            </span>
            <button
              type="button"
              className="fav"
              aria-pressed={isFav}
              aria-label={`${isFav ? '찜 해제: ' : '찜하기: '}${product.name}`}
              data-name={product.name}
              onClick={() => onToggleFav(product.productId)}
              style={{ width: 38, height: 38 }}
            >
              <HeartIcon />
            </button>
            <span className="sig-note" style={{ margin: 0 }}>찜·목표가는 이 기기에 저장됩니다.</span>
          </div>
          <div className="detail-rows">
            <div>
              <span>KAMIS 같은 등급</span>
              <b>{product.kamisName} {won(product.kamisPrice)} ({pct(product.vsKamisPct)}) · {dateShort(product.kamisDate)} 기준</b>
            </div>
            <div>
              <span>30일 평균</span>
              <b>{won(product.avg30)} ({pct(product.vs30Pct)})</b>
            </div>
            <div>
              <span>기간 최저 · 최고</span>
              <b>{won(product.min)} · {won(product.max)}</b>
            </div>
            <div>
              <span>관측 기록</span>
              <b>{dateShort(product.firstDate)} ~ {dateShort(product.lastDate)} · {product.observations}회</b>
            </div>
          </div>
          <form className="detail-target" onSubmit={submit}>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={draft}
              onChange={(event) => setDraft(event.target.value.replace(/[^0-9]/g, ''))}
              placeholder={`목표가 (원/100g) · 현재 ${num(product.latest)}원`}
              aria-label={`${product.name} 목표가 (원/100g)`}
            />
            <button type="submit" className="btn btn-primary" disabled={!draft}>목표가 저장</button>
          </form>
          {target ? (
            <p className="sig-note" role="status">
              목표 {won(target)} / 100g · {reached ? '도달 ✓' : `목표까지 -${num(diff)}원`}
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
