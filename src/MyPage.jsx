import { useEffect, useMemo, useState } from 'react';
import { PUSH_CONFIG } from './pushConfig.js';
import {
  ageText,
  catLabel,
  dateDot,
  dateDotFull,
  dateFull,
  dateShort,
  formatDateTimeKst,
  num,
  pct,
  pctClass,
  signalClass,
  won,
} from './lib/format.js';
import { BellIcon, HeartIcon } from './components/icons.jsx';
import Photo from './components/Photo.jsx';

function vapidKeyBytes(key) {
  const padding = '='.repeat((4 - (key.length % 4)) % 4);
  const base64 = (key + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) output[index] = raw.charCodeAt(index);
  return output;
}

const CHANNEL_LABEL = { ntfy: '모바일 알림', email: '메일', web_push: '앱 푸시', push: '앱 푸시' };
const NOTIFY_STATUS_LABEL = {
  not_eligible: '조건 충족 상품 없음',
  eligible: '발송 대상 있음',
  delivered: '알림 발송 완료',
  failed: '알림 발송 실패',
  skipped: '발송 생략',
};
const STAGE_LABEL = { collect: '가격 수집', analyze: '가격 비교', quality: '데이터 점검', publish: '사이트 배포', kamis: 'KAMIS 기준표' };
const STAGE_STATUS_LABEL = {
  success: '정상',
  attention: '확인 필요',
  stale: '기준일 오래됨',
  missing: '없음',
  not_started: '대기',
  failed: '실패',
};

function WishRow({ product, target, onToggleFav, onSaveTarget, openDetail }) {
  const [draft, setDraft] = useState(target ? String(target) : '');
  useEffect(() => { setDraft(target ? String(target) : ''); }, [target]);
  const reached = Boolean(target) && product.latest <= target;
  const diff = target ? product.latest - target : 0;
  const ratio = target ? Math.min(100, (target / product.latest) * 100) : 0;

  const submit = (event) => {
    event.preventDefault();
    const value = Number(draft);
    if (!Number.isFinite(value) || value <= 0) return;
    onSaveTarget(product.productId, Math.round(value));
  };

  return (
    <div className="wish-row" data-id={product.productId}>
      <Photo file={product.photo} variant="thumb" alt={product.name} />
      <div className="wish-info">
        <b>{product.name}</b>
        <small>
          {num(product.latest)}원 / 100g ·{' '}
          <span className={`delta ${pctClass(product.vsKamisPct)}`}>{pct(product.vsKamisPct)}</span> vs KAMIS ·{' '}
          <span className={`tag ${signalClass(product)}`} style={{ padding: '1px 5px' }}>{product.signal}</span>
        </small>
        {target ? (
          <>
            <div className="target-progress"><i style={{ width: `${ratio.toFixed(1)}%` }} /></div>
            <small>
              목표 {won(target)} ·{' '}
              <span className={`status-badge ${reached ? 'reached' : 'pending'}`}>
                {reached ? '도달 ✓' : `목표까지 -${num(diff)}원`}
              </span>
            </small>
          </>
        ) : (
          <small>목표가 미설정 · 아래에서 100g 목표가를 정해 보세요.</small>
        )}
        <form className="wish-target-form" onSubmit={submit}>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={draft}
            onChange={(event) => setDraft(event.target.value.replace(/[^0-9]/g, ''))}
            placeholder={`목표가 (현재 ${num(product.latest)}원)`}
            aria-label={`${product.name} 목표가 (원/100g)`}
          />
          <button type="submit" disabled={!draft}>목표가 저장</button>
          <button type="button" className="ghost-btn" onClick={() => openDetail(product.productId)}>자세히</button>
        </form>
      </div>
      <button
        type="button"
        className="fav"
        aria-pressed="true"
        data-name={product.name}
        aria-label={`찜 해제: ${product.name}`}
        onClick={() => onToggleFav(product.productId)}
      >
        <HeartIcon />
      </button>
    </div>
  );
}

export default function MyPage({
  data,
  byId,
  active,
  favs,
  toggleFav,
  targets,
  saveTarget,
  recent,
  clearRecent,
  alertToggles,
  toggleAlert,
  saveAlerts,
  toast,
  openDetail,
  dataAgeDays,
  todayIso,
}) {
  const { meta } = data;
  const [selectedId, setSelectedId] = useState(active[0]?.productId || '');
  const [targetDraft, setTargetDraft] = useState('');
  const [perm, setPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
  const [working, setWorking] = useState(false);
  const [pushMsg, setPushMsg] = useState('');
  const [pushTone, setPushTone] = useState('');

  const favIds = useMemo(() => (Array.isArray(favs) ? favs : []).filter((id) => byId[id]), [favs, byId]);
  const recentIds = useMemo(() => (Array.isArray(recent) ? recent : []).filter((id) => byId[id]).slice(0, 5), [recent, byId]);
  const validTargets = useMemo(() => {
    const out = {};
    if (targets && typeof targets === 'object') {
      Object.entries(targets).forEach(([id, price]) => {
        const value = Number(price);
        if (byId[id] && Number.isFinite(value) && value > 0) out[id] = Math.round(value);
      });
    }
    return out;
  }, [targets, byId]);
  const customEntries = Object.entries(validTargets);

  const defaults = useMemo(() => [
    { key: 'pork', label: '삼겹살', threshold: meta.thresholds.pork },
    { key: 'beef', label: '한우', threshold: meta.thresholds.beef },
  ], [meta.thresholds]);

  const enabledGlobal = defaults.filter((def) => alertToggles?.[def.key] === true).length;
  const enabledAlertCount = enabledGlobal + customEntries.length;

  const reachedList = useMemo(() => {
    const map = new Map();
    defaults.forEach((def) => {
      if (alertToggles?.[def.key] !== true) return;
      active
        .filter((product) => product.category === def.key && product.latest <= def.threshold)
        .forEach((product) => map.set(product.productId, product));
    });
    customEntries.forEach(([id, price]) => {
      const product = byId[id];
      if (product && product.latest <= price) map.set(id, product);
    });
    return [...map.values()];
  }, [active, alertToggles, byId, customEntries, defaults]);

  const expiryText = dataAgeDays > 7
    ? `${dateShort(meta.lastDate)} 이후 새 기록 없음 · 오늘 기준 ${dataAgeDays}일 경과`
    : dataAgeDays === 0
      ? `오늘 수집 완료 · ${dateShort(meta.lastDate)} 기준`
      : `최신 수집 ${dateShort(meta.lastDate)} · 오늘 기준 ${dataAgeDays}일 경과`;

  const submitTarget = (event) => {
    event.preventDefault();
    if (!selectedId) return;
    const value = Number(targetDraft);
    if (!Number.isFinite(value) || value <= 0) {
      toast('목표가는 1원 이상의 숫자로 입력해 주세요');
      return;
    }
    saveTarget(selectedId, Math.round(value));
    setTargetDraft(String(Math.round(value)));
  };

  const ns = meta.notificationStatus;
  const channels = (ns?.configured_channels || []).map((channel) => CHANNEL_LABEL[channel] || channel).join(' · ');
  const obs = meta.observability;
  const stages = obs?.stages || {};
  const contract = meta.contractStatus;
  const priceGuard = contract?.price_guard || { min_ratio: 0.35, max_ratio: 3.0 };
  const kamisStale = Number.isFinite(meta.kamisAgeDays) && meta.kamisAgeDays > 4;
  const missingRequired = Array.isArray(contract?.missing_required) ? contract.missing_required : [];
  const missingStock = Array.isArray(contract?.stock_dependent_missing) ? contract.stock_dependent_missing : [];
  const untrackedIds = Array.isArray(contract?.untracked_product_ids) ? contract.untracked_product_ids : [];
  const itemName = (item) => item.product_name || item.product_id;
  const collectionOk = !contract?.collection_outcome || contract.collection_outcome === 'success';
  const contractDateOk = Boolean(contract) && (!meta.lastDate || contract.date === meta.lastDate);
  let checkStatus = null;
  if (contract && contractDateOk) {
    if (!collectionOk) {
      checkStatus = { tone: 'warn', title: '오늘 가격 수집이 끝나지 않았습니다', detail: '가격이 일부만 들어왔을 수 있어 오늘 기록은 아직 확정되지 않았습니다.' };
    } else if (missingRequired.length) {
      checkStatus = { tone: 'bad', title: `늘 관측하는 상품 ${missingRequired.length}개가 오늘 빠졌습니다`, detail: `빠진 상품: ${missingRequired.map(itemName).join(', ')}` };
    } else if (contract.decision === 'hold') {
      checkStatus = { tone: 'bad', title: '오늘 수집 점검이 필요합니다', detail: '평소와 크게 다른 가격이 감지되었거나 가격 기록에 문제가 있습니다.' };
    } else if (contract.decision === 'warn') {
      checkStatus = {
        tone: 'warn',
        title: '확인할 항목이 있습니다',
        detail: untrackedIds.length ? `처음 보는 상품 ${untrackedIds.length}개가 포함됐습니다.` : '가격 변동 폭이 커서 한 번 더 확인할 항목이 있습니다.',
      };
    } else {
      const requiredCount = contract.expected_product_count_min ?? contract.expected_product_count ?? meta.latestProducts;
      checkStatus = { tone: 'ok', title: '오늘 가격 수집 정상', detail: `늘 관측하는 상품 ${requiredCount}개를 모두 수집했습니다.` };
    }
  }
  const stockMissingText = missingStock.length
    ? `품절 등으로 오늘 집계에서 빠진 상품 ${missingStock.length}개 — ${missingStock.map(itemName).join(', ')}`
    : null;
  const stageRows = ['collect', 'analyze', 'quality', 'publish', 'kamis']
    .filter((key) => stages[key])
    .map((key) => {
      const stage = stages[key] || {};
      let detail = '';
      if (key === 'collect' && stage.ledger_verified !== undefined) detail = `가격 기록 ${num(stage.ledger_verified)}건 확인`;
      else if (key === 'analyze' && stage.ok !== undefined && stage.ok !== null) detail = `비교 상품 ${num(stage.ok)}개`;
      else if (key === 'quality' && kamisStale) detail = `KAMIS 기준일이 ${meta.kamisAgeDays}일 지났습니다`;
      else if (key === 'kamis' && meta.kamisLivestockDate) detail = `기준일 ${dateDot(meta.kamisLivestockDate)} · ${meta.kamisAgeDays}일 전`;
      return {
        key,
        status: stage.status || '',
        label: STAGE_LABEL[key] || key,
        statusLabel: STAGE_STATUS_LABEL[stage.status] || '확인 중',
        detail,
      };
    });
  const config = PUSH_CONFIG || {};
  const hasPushServer = Boolean(config.subscribeUrl && config.vapidPublicKey);

  const enableNotifications = async () => {
    if (enabledAlertCount === 0) {
      setPushMsg('먼저 목표가 알림 기준을 하나 이상 켜 주세요. 기준이 모두 꺼져 있으면 보낼 알림이 없습니다.');
      setPushTone('error');
      return;
    }
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setPushMsg('이 브라우저에서는 웹 알림을 지원하지 않습니다. 최신 Safari, Chrome, 삼성 인터넷 또는 Whale에서 다시 시도해 주세요.');
      setPushTone('error');
      return;
    }
    setWorking(true);
    setPushMsg('');
    try {
      const permission = await Notification.requestPermission();
      setPerm(permission);
      if (permission !== 'granted') {
        setPushMsg('알림 권한이 허용되지 않았습니다. 브라우저 또는 앱 설정에서 이 사이트의 알림을 허용해 주세요.');
        setPushTone('error');
        return;
      }
      let registration = await navigator.serviceWorker.getRegistration();
      if (!registration) registration = await navigator.serviceWorker.register('./service-worker.js');
      registration = await navigator.serviceWorker.ready;

      const preferences = {
        porkAtOrBelow: meta.thresholds.pork,
        beefAtOrBelow: meta.thresholds.beef,
        enabled: {
          pork: alertToggles?.pork === true,
          beef: alertToggles?.beef === true,
        },
        targets: validTargets,
      };
      try {
        localStorage.setItem('meat-price-alerts', JSON.stringify({ ...preferences, enabledAt: new Date().toISOString() }));
      } catch { /* storage unavailable */ }

      if (reachedList.length) {
        const item = reachedList[0];
        await registration.showNotification('렛츠미트 가격 조건 충족', {
          body: `${item.name} ${num(item.latest)}원 / 100g`,
          icon: './pwa-192.png',
          badge: './favicon-object.png',
          tag: 'meat-price-alert-preview',
          data: { url: './#mypage' },
        });
      }

      if (!hasPushServer) {
        setPushMsg('이 기기의 알림 권한을 허용했습니다. 다만 앱이 닫힌 뒤 모든 기기에 가격 알림을 보내려면 푸시 발송 서버 연결이 필요합니다.');
        setPushTone('ok');
        return;
      }

      const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidKeyBytes(config.vapidPublicKey),
      });
      const response = await fetch(config.subscribeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: subscription.toJSON(), preferences }),
      });
      if (!response.ok) throw new Error('구독 정보를 저장하지 못했습니다.');
      setPushMsg('이 기기를 가격 알림 대상에 등록했습니다. 조건 충족 시 설치된 앱으로 알림을 보냅니다.');
      setPushTone('ok');
    } catch (error) {
      setPushMsg(error?.message || '알림 설정 중 오류가 발생했습니다.');
      setPushTone('error');
    } finally {
      setWorking(false);
    }
  };

  const permissionLabel = {
    granted: '허용됨',
    denied: '차단됨',
    default: '아직 요청 안 함',
    unsupported: '지원하지 않음',
  }[perm] || perm;

  return (
    <main id="main" className="mypage-main">
      <div className="wrap mypage-hero" data-block="mypage-hero">
        <div className="mh-left">
          <p className="eyebrow">My Page · 내 알림·찜</p>
          <h1>내 알림·찜</h1>
          <p className="mh-sub">
            목표가 알림, 찜한 상품, 최근 본 상품, 알림 기록을 렛츠미트 전용 화면에서 한곳에 봅니다.
            설정은 로그인 없이 이 기기에만 저장됩니다.
          </p>
          <p className={dataAgeDays > 7 ? 'age-warning' : 'age-ok'} role="status">{expiryText}</p>
        </div>
        <div className="mh-stats">
          <div><small>찜한 상품</small><b>{favIds.length}개</b></div>
          <div><small>목표가 알림</small><b>{enabledAlertCount}개 <i className={enabledAlertCount ? '' : 'is-off'}>{enabledAlertCount ? '켜짐' : '꺼짐'}</i></b></div>
          <div><small>목표 도달</small><b>{reachedList.length}개 <i>상품</i></b></div>
          <div><small>최근 본 상품</small><b>{recentIds.length}개</b></div>
        </div>
      </div>

      <div className="wrap mypage-grid" data-block="mypage">
        <div className="mypage-col">
          <section className="panel" aria-labelledby="goal-title">
            <div className="panel-head">
              <div>
                <p className="panel-kicker">01 · 목표가 알림</p>
                <h2 id="goal-title">목표가 아래로 오면 알려드립니다</h2>
                <p>알림 기준은 100g 단가입니다 · 최신 수집 {dateShort(meta.lastDate)} 기준 · 처음에는 모두 꺼져 있습니다</p>
              </div>
            </div>

            {defaults.map((def) => {
              const cheapest = [...active]
                .filter((product) => product.category === def.key)
                .sort((a, b) => a.latest - b.latest)[0];
              const reached = Boolean(cheapest) && cheapest.latest <= def.threshold;
              const diff = cheapest ? cheapest.latest - def.threshold : 0;
              const on = alertToggles?.[def.key] === true;
              return (
                <div className={`goal-row${on ? '' : ' is-off'}`} data-cat={def.key} key={def.key}>
                  <button
                    type="button"
                    className="sw"
                    role="switch"
                    aria-checked={on}
                    aria-label={`${def.label} ${num(def.threshold)}원 이하 알림`}
                    onClick={() => toggleAlert(def.key)}
                  />
                  <div className="goal-info">
                    <b>{def.label} {num(def.threshold)}원 / 100g 이하</b>
                    <small>
                      {cheapest
                        ? `${cheapest.name} 현재 최저 ${num(cheapest.latest)}원 · ${reached ? '목표가 도달 ✓' : `목표까지 -${num(diff)}원`}`
                        : '관측 상품이 없습니다'}
                    </small>
                  </div>
                  <span className={`status-badge ${reached ? 'reached' : 'pending'}`}>
                    {reached ? '도달 ✓' : '미도달'}
                  </span>
                </div>
              );
            })}

            {customEntries.length > 0 && (
              <div className="target-list">
                {customEntries.map(([id, price]) => {
                  const product = byId[id];
                  const reached = product.latest <= price;
                  const diff = product.latest - price;
                  const ratio = Math.min(100, (price / product.latest) * 100);
                  return (
                    <div className="target-row" data-id={id} key={id}>
                      <div>
                        <b>{product.name}</b>
                        <small>현재 {num(product.latest)}원 / 100g · 목표 {won(price)}</small>
                      </div>
                      <span className={`status-badge ${reached ? 'reached' : 'pending'}`}>
                        {reached ? '도달 ✓' : `목표까지 -${num(diff)}원`}
                      </span>
                      <div className="target-progress"><i style={{ width: `${ratio.toFixed(1)}%` }} /></div>
                      <button type="button" className="ghost-btn tiny" onClick={() => saveTarget(id, null)}>삭제</button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="target-add">
              <p className="target-add-title">상품별 목표가 추가</p>
              <div className="target-chips" role="group" aria-label="목표가 상품 선택">
                {active.map((product) => (
                  <button
                    type="button"
                    key={product.productId}
                    className={`tchip${selectedId === product.productId ? ' is-on' : ''}`}
                    aria-pressed={selectedId === product.productId}
                    onClick={() => {
                      setSelectedId(product.productId);
                      setTargetDraft(validTargets[product.productId] ? String(validTargets[product.productId]) : '');
                    }}
                  >
                    {product.name} <small>{num(product.latest)}원</small>
                  </button>
                ))}
              </div>
              <form className="target-form" onSubmit={submitTarget}>
                <label htmlFor="targetPriceInput">목표가 (원 / 100g)</label>
                <input
                  id="targetPriceInput"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={targetDraft}
                  onChange={(event) => setTargetDraft(event.target.value.replace(/[^0-9]/g, ''))}
                  placeholder={selectedId ? `현재 ${num(byId[selectedId].latest)}원` : '상품을 먼저 선택하세요'}
                  aria-label="상품별 목표가 (원/100g)"
                />
                <button type="submit" className="btn btn-primary" id="targetAddBtn" disabled={!selectedId || !targetDraft}>목표가 저장</button>
              </form>
              {selectedId && (
                <p className="target-hint">
                  선택: {byId[selectedId].name} · 현재 {num(byId[selectedId].latest)}원/100g
                  {validTargets[selectedId] ? ` · 설정된 목표 ${num(validTargets[selectedId])}원` : ''}
                </p>
              )}
            </div>

            <div className="goal-foot">
              <button type="button" className="btn btn-primary" id="alertSave" onClick={saveAlerts}>알림 기준 저장</button>
              <span className="sig-note" style={{ margin: 0 }}>스위치와 목표가는 바꾸는 즉시 이 기기에 저장됩니다.</span>
            </div>
          </section>

          <section className="panel" aria-labelledby="wish-title">
            <div className="panel-head">
              <div>
                <p className="panel-kicker">02 · 찜한 상품</p>
                <h2 id="wish-title">찜한 상품 {favIds.length}개</h2>
                <p>마트 특가 카드의 하트로 담은 상품입니다. 찜마다 100g 목표가를 정할 수 있습니다.</p>
              </div>
            </div>
            {favIds.length === 0 ? (
              <div className="empty-state" id="wishEmpty">
                <p>아직 찜한 상품이 없어요. 마트 특가에서 하트를 눌러 담아보세요.</p>
                <a className="btn btn-ghost" href="#deals">마트 특가 보기</a>
              </div>
            ) : (
              <div className="wish-list">
                {favIds.map((id) => (
                  <WishRow
                    key={id}
                    product={byId[id]}
                    target={validTargets[id]}
                    onToggleFav={toggleFav}
                    onSaveTarget={saveTarget}
                    openDetail={openDetail}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="recent-title">
            <div className="panel-head">
              <div>
                <p className="panel-kicker">03 · 최근 본 상품</p>
                <h2 id="recent-title">최근 본 상품 {recentIds.length}개</h2>
                <p>상품 카드의 ‘자세히 보기’로 열어 본 상품을 최대 5개까지 기억합니다.</p>
              </div>
              {recentIds.length > 0 && (
                <button type="button" className="ghost-btn tiny" id="clearRecent" onClick={clearRecent}>기록 지우기</button>
              )}
            </div>
            {recentIds.length === 0 ? (
              <div className="empty-state" id="recentEmpty">
                <p>아직 최근 본 상품이 없어요. 마트 특가에서 ‘자세히 보기’를 눌러보세요.</p>
              </div>
            ) : (
              <div className="recent-list">
                {recentIds.map((id) => {
                  const product = byId[id];
                  return (
                    <div className="recent-row" data-id={id} key={id}>
                      <Photo file={product.photo} variant="thumb" alt={product.name} />
                      <div className="recent-info">
                        <b>{product.name}</b>
                        <small>{num(product.latest)}원 / 100g · {catLabel(product)} · {product.signal}</small>
                      </div>
                      <button type="button" className="ghost-btn tiny" onClick={() => openDetail(id)}>다시 보기</button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="mypage-col">
          <section className="panel" aria-labelledby="collect-title">
            <div className="panel-head">
              <div>
                <p className="panel-kicker">04 · 수집 상태</p>
                <h2 id="collect-title">지금 데이터는 어디까지 왔나</h2>
                <p>모든 수치는 마지막 수집 시점 기준입니다.</p>
              </div>
            </div>
            <div className="status-list">
              <div className="status-row"><span>마지막 수집</span><b>{dateFull(meta.lastDate)} · {ageText(dataAgeDays)}</b></div>
              <div className="status-row"><span>오늘 (KST)</span><b>{dateDotFull(todayIso)}</b></div>
              <div className="status-row"><span>수집 마트</span><b>메가마트 1곳</b></div>
              <div className="status-row">
                <span>관측 계열</span>
                <b>{meta.latestProducts}개 (전체 {meta.productFamilies}개 · 기록 끊김 {meta.staleProducts}개)</b>
              </div>
              <div className="status-row">
                <span>가격 기록</span>
                <b>{num(meta.rawCsvRows)}행 · {meta.distinctDates}개 관측일</b>
              </div>
              <div className="status-row">
                <span>KAMIS 기준일</span>
                <b>{dateDotFull(meta.kamisLivestockDate)} · {meta.kamisAgeDays === 0 ? '오늘' : `${meta.kamisAgeDays}일 전`}</b>
              </div>
              <div className="status-row">
                <span>이상 가격 거르기</span>
                <b>평소 가격의 {priceGuard.min_ratio}~{priceGuard.max_ratio}배 밖은 제외</b>
              </div>
            </div>
            {checkStatus && (
              <div className={`check-box ${checkStatus.tone}`} role="status">
                <i aria-hidden="true" />
                <div>
                  <b>{checkStatus.title}</b>
                  <small>{checkStatus.detail}</small>
                </div>
              </div>
            )}
            {stockMissingText && <p className="sig-note">{stockMissingText}</p>}
            {kamisStale && (
              <p className="sig-note">
                KAMIS 전국 소매 시세는 기준일이 {meta.kamisAgeDays}일 지나 지금 시세와 다를 수 있습니다.
              </p>
            )}
            {stageRows.length > 0 && (
              <ul className="stage-list" aria-label="수집 단계 상태">
                {stageRows.map((row) => (
                  <li key={row.key}>
                    <i className={`stage-dot ${row.status}`} />
                    <b>{row.label}</b>
                    <span>{row.statusLabel}{row.detail ? ` · ${row.detail}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
            {(contract || Object.keys(stages).length > 0) && (
              <details className="tech-details">
                <summary>기술 상세 (관리용)</summary>
                <div className="tech-rows">
                  {contract && (
                    <div><span>수집 점검</span><b>{contract.decision || '-'} · {contract.collection_outcome || '-'}</b></div>
                  )}
                  {contract && contract.actual_product_count !== null && contract.actual_product_count !== undefined && (
                    <div><span>상품 수</span><b>기준 {contract.expected_product_count_min ?? '-'}~{contract.expected_product_count_max ?? '-'} · 실제 {contract.actual_product_count}</b></div>
                  )}
                  {contract?.checked_at && (
                    <div><span>점검 시각</span><b>{formatDateTimeKst(contract.checked_at)}</b></div>
                  )}
                  {contract?.violations?.length > 0 && (
                    <div><span>위반 항목</span><b>{contract.violations.join(' / ')}</b></div>
                  )}
                  {contract?.warnings?.length > 0 && (
                    <div><span>경고 항목</span><b>{contract.warnings.join(' / ')}</b></div>
                  )}
                  {contract?.holds?.length > 0 && (
                    <div><span>보류 항목</span><b>{contract.holds.join(' / ')}</b></div>
                  )}
                  {Object.entries(stages).filter(([, stage]) => stage && stage.status).map(([key, stage]) => (
                    <div key={key}><span>stage.{key}</span><b>{stage.status}{stage.detail ? ` · ${stage.detail}` : ''}</b></div>
                  ))}
                </div>
              </details>
            )}
          </section>

          <section className="panel" aria-labelledby="log-title">
            <div className="panel-head">
              <div>
                <p className="panel-kicker">05 · 알림 기록</p>
                <h2 id="log-title">최근 알림 발송 상태</h2>
                <p>가격 수집기가 남긴 가장 최근 알림 발송 기록입니다.</p>
              </div>
            </div>
            {ns ? (
              <div className="log-row">
                <span className={`sig-dot ${ns.status === 'failed' ? 'high' : ns.status === 'delivered' ? 'buy' : 'fair'}`} />
                <div>
                  <b>{NOTIFY_STATUS_LABEL[ns.status] || ns.status}</b>
                  <small>
                    {formatDateTimeKst(ns.checked_at)} · 조건 충족 {ns.eligible_count}개 ·
                    {' '}{ns.delivered ? '발송 완료' : '발송 없음'} · 채널 {channels || '설정 없음'}
                  </small>
                </div>
              </div>
            ) : (
              <div className="empty-state"><p>알림 기록이 아직 없습니다.</p></div>
            )}
            <p className="sig-note">
              도달한 상품이 있을 때 수집기(메가마트 가격 모니터)가 ntfy·메일로 알리고, 이 기기에서 앱 푸시를 설정하면
              발송 서버를 통해 설치된 앱으로도 알림이 옵니다.
            </p>
          </section>

          <section className="panel" aria-labelledby="push-title">
            <div className="panel-head">
              <div>
                <p className="panel-kicker">06 · 기기 알림 · 저장</p>
                <h2 id="push-title">이 기기에서 알림 받기</h2>
                <p>{hasPushServer ? '발송 서버 연결됨 · 이 기기를 가격 알림 대상에 등록할 수 있습니다.' : '발송 서버 연결 필요 · 지금은 기기 알림 권한과 미리보기만 동작합니다.'}</p>
              </div>
            </div>
            <div className="status-list">
              <div className="status-row"><span>기기 알림 권한</span><b>{permissionLabel}</b></div>
              <div className="status-row"><span>발송 서버</span><b>{hasPushServer ? '연결됨' : '연결 필요'}</b></div>
              <div className="status-row"><span>현재 도달 상품</span><b>{reachedList.length ? reachedList.map((p) => p.name).join(', ') : '없음'}</b></div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, alignItems: 'center' }}>
              <button type="button" className="btn btn-primary" id="enablePush" onClick={enableNotifications} disabled={working}>
                <BellIcon /> {working ? '설정 중…' : '이 기기 알림 설정'}
              </button>
              <span className="sig-note" style={{ margin: 0 }}>iPhone/iPad는 Safari ‘홈 화면에 추가’ 후 앱 안에서 설정하세요.</span>
            </div>
            {pushMsg && <p className={`push-status ${pushTone}`} role="status" aria-live="polite">{pushMsg}</p>}
            <div className="account-note">
              <b>비로그인 · 이 기기에만 저장</b>
              현재 로그인하지 않아도 찜 {favIds.length}개 · 목표가 {customEntries.length}개 · 최근 본 {recentIds.length}개 ·
              알림 스위치 {enabledGlobal}개가 이 브라우저에만 저장됩니다. 다른 기기와 동기화되지 않으며,
              계정 정보나 가짜 개인 데이터는 표시하지 않습니다.
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
