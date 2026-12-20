/* LDS §32 — 공용 마이크로인터랙션 SDK(sdk/lds-motion.js) 로드 대기 헬퍼.
   index.html 이 lds-motion.js 를 defer 로 싣기 때문에 첫 상호작용 시점에 아직
   window.LDSMotion 이 없을 수 있다. 50ms 간격으로 짧게 재시도해 누락을 막는다.
   반환값은 취소 함수(useEffect cleanup 에서 부르면 된다). */
export function whenMotion(fn, opts = {}) {
  const tries = opts.tries ?? 100;
  const delay = opts.delay ?? 50;
  let cancelled = false;
  let timer = null;
  (function attempt(left) {
    if (cancelled) return;
    const motion = typeof window !== 'undefined' ? window.LDSMotion : null;
    if (motion) {
      try { fn(motion); } catch { /* 서비스 핸들러 오류는 화면을 막지 않는다 */ }
      return;
    }
    if (left <= 0) return;
    timer = setTimeout(() => attempt(left - 1), delay);
  })(tries);
  return () => {
    cancelled = true;
    if (timer) clearTimeout(timer);
  };
}
