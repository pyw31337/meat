import { useEffect, useMemo, useRef, useState } from 'react';
import { dateKo, dateShort, diffDays, num, shiftDate } from '../lib/format.js';

function niceStep(raw) {
  if (!(raw > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * power;
}

export default function LineChart({ series, days, endDate, firstDate, valueSuffix = '원/100g' }) {
  const wrapRef = useRef(null);
  const [tip, setTip] = useState(null);
  const [boxW, setBoxW] = useState(0);
  const seriesKey = series.map((s) => `${s.id}:${s.color}`).join('|');

  useEffect(() => {
    setTip(null);
  }, [seriesKey, days, endDate]);

  // 뷰포트 폭과 무관하게 SVG 1단위 = CSS 1px로 그려 눈금 글자(12px)가 작아지지 않게 한다 (LDS §31-4)
  useEffect(() => {
    const node = wrapRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return undefined;
    const update = () => setBoxW(Math.round(node.getBoundingClientRect().width));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const chart = useMemo(() => {
    const start = days ? shiftDate(endDate, -(days - 1)) : firstDate;
    const list = series.map((s) => ({
      ...s,
      obs: s.product.series.filter(([date]) => date >= start && date <= endDate),
    })).filter((s) => s.obs.length);
    if (!list.length) return null;

    const W = Math.max(280, boxW || 1120);
    const compact = W < 560;
    const H = compact ? 232 : W < 780 ? 300 : 340;
    const M = compact ? { l: 60, r: 12, t: 16, b: 38 } : { l: 58, r: 22, t: 18, b: 34 };
    const innerW = W - M.l - M.r;
    const innerH = H - M.t - M.b;
    const all = list.flatMap((s) => s.obs.map(([, value]) => value));
    const rawMin = Math.min(...all);
    const rawMax = Math.max(...all);
    const step = niceStep((rawMax - rawMin) / 4 || rawMax / 4 || 1);
    const lo = Math.max(0, Math.floor(rawMin / step) * step);
    const hi = Math.max(lo + step, Math.ceil(rawMax / step) * step);
    const rawDays = diffDays(endDate, start);
    const totalDays = Math.max(1, rawDays);
    const x = (date) => M.l + (diffDays(date, start) / totalDays) * innerW;
    const y = (value) => M.t + (1 - (value - lo) / (hi - lo)) * innerH;

    const tickCount = Math.max(1, Math.round((hi - lo) / step));
    const grid = [];
    for (let i = 0; i <= tickCount; i += 1) {
      const value = lo + step * i;
      const yy = y(value);
      grid.push(
        <g key={`grid-${value}`}>
          <line x1={M.l} x2={W - M.r} y1={yy} y2={yy} stroke="#e9e6e1" strokeWidth="1" />
          <text x={M.l - 8} y={yy + 4} textAnchor="end" className="lc-axis">{num(value)}</text>
        </g>,
      );
    }

    const xticks = [];
    if (rawDays <= 0) {
      xticks.push(
        <text
          key={`xt-${start}`}
          x={x(start)}
          y={H - 8}
          textAnchor="middle"
          className="lc-axis"
        >{dateShort(start)}</text>,
      );
    } else {
      const ticks = 5;
      for (let i = 0; i <= ticks; i += 1) {
        const date = shiftDate(start, Math.round((totalDays * i) / ticks));
        xticks.push(
          <text
            key={`xt-${date}`}
            x={x(date)}
            y={H - 8}
            textAnchor={i === 0 ? 'start' : i === ticks ? 'end' : 'middle'}
            className="lc-axis"
          >{dateShort(date)}</text>,
        );
      }
    }

    const paths = [];
    const points = [];
    list.forEach((s) => {
      let line = '';
      let prevDate = null;
      let segment = [];
      const flush = () => {
        if (!segment.length) return;
        line += segment.map((pt, index) => `${index === 0 ? 'M' : 'L'}${pt[0].toFixed(1)},${pt[1].toFixed(1)}`).join(' ');
        line += ' ';
        segment = [];
      };
      s.obs.forEach(([date, value]) => {
        if (prevDate && diffDays(date, prevDate) > 2) flush();
        segment.push([x(date), y(value)]);
        prevDate = date;
      });
      flush();
      paths.push(
        <path
          key={`path-${s.id}`}
          d={line.trim()}
          fill="none"
          stroke={s.color}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.95"
        />,
      );
      const last = s.obs[s.obs.length - 1];
      paths.push(
        <circle
          key={`last-${s.id}`}
          cx={x(last[0])}
          cy={y(last[1])}
          r="5"
          fill={s.color}
          stroke="#fff"
          strokeWidth="2"
        />,
      );
      s.obs.forEach(([date, value]) => {
        points.push(
          <circle
            key={`pt-${s.id}-${date}`}
            className="lc-pt"
            cx={x(date)}
            cy={y(value)}
            r="11"
            fill="transparent"
            data-name={s.product.name}
            data-date={date}
            data-val={value}
            data-color={s.color}
            onMouseEnter={(event) => {
              const circle = event.currentTarget;
              const wrap = wrapRef.current;
              if (!wrap) return;
              const rect = circle.getBoundingClientRect();
              const wrapRect = wrap.getBoundingClientRect();
              const left = Math.min(
                Math.max(rect.left - wrapRect.left + rect.width / 2, 70),
                Math.max(70, wrapRect.width - 70),
              );
              setTip({
                name: s.product.name,
                date,
                value,
                color: s.color,
                left,
                top: rect.top - wrapRect.top,
              });
            }}
            onMouseLeave={() => setTip(null)}
          />,
        );
      });
    });

    return {
      W,
      H,
      nodes: (
        <>
          {grid}
          {xticks}
          {paths}
          {points}
        </>
      ),
    };
  }, [series, days, endDate, firstDate, boxW, valueSuffix]);

  if (!chart) {
    return <div className="lc-wrap"><p className="sig-note">선택한 기간에 표시할 기록이 없습니다.</p></div>;
  }

  return (
    <div className="lc-wrap" ref={wrapRef}>
      <svg className="lc-svg" id="trendSvg" viewBox={`0 0 ${chart.W} ${chart.H}`} role="img" aria-label="가격 흐름 선 그래프">
        {chart.nodes}
      </svg>
      <div
        className={`lc-tip${tip ? ' on' : ''}`}
        role="status"
        style={tip
          ? { left: `${tip.left}px`, top: `${tip.top}px`, borderColor: tip.color }
          : undefined}
      >
        {tip ? (
          <>
            <b>{tip.name}</b>
            <span>{dateKo(tip.date)} · {num(tip.value)}{valueSuffix}</span>
          </>
        ) : null}
      </div>
    </div>
  );
}
