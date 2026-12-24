'use client';

import { useState } from 'react';
import type { VizNarrative } from '@/lib/viz/types';

const TYPE_COLORS: Record<string, string> = {
  textual: '#C8956C',
  archaeological: '#6AADAD',
  geological: '#7E8EA0',
  oral_tradition: '#8B7EC8',
};

/** Up to this many markers are shown all at once, with no scroll bar. */
export const FIT_WITHOUT_SCROLL = 6;

function yearLabel(y: number) {
  return y < 0 ? `${Math.abs(y).toLocaleString()} BCE` : `${y} CE`;
}

export function NarrativeTimeline({ narratives }: { narratives: VizNarrative[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scrollPct, setScrollPct] = useState(50); // start in the middle so earliest + latest are both reachable

  // Sort by year, exclude geological
  const events = [...narratives]
    .filter(n => n.type !== 'geological')
    .sort((a, b) => a.year - b.year);

  if (events.length === 0) return null;

  const MIN = Math.min(...events.map(e => e.year));
  const MAX = Math.max(...events.map(e => e.year));
  const RANGE = MAX - MIN;

  // A single date sits in the middle; otherwise the earliest and latest sit at the ends.
  const xPct = (year: number) => (RANGE === 0 ? 50 : ((year - MIN) / RANGE) * 100);

  const selected = selectedId ? events.find(e => e.id === selectedId) : null;

  // Lane assignment — avoids label collisions
  const LANES = 4;
  const lanes: (VizNarrative | null)[][] = Array.from({ length: LANES }, () => []);
  const eventLanes: Record<string, number> = {};

  events.forEach(ev => {
    let placed = false;
    for (let l = 0; l < LANES; l++) {
      const last = lanes[l].filter(Boolean).at(-1);
      if (!last || xPct(ev.year) - xPct(last!.year) > 4) {
        lanes[l].push(ev);
        eventLanes[ev.id] = l;
        placed = true;
        break;
      }
    }
    if (!placed) {
      const minLane = lanes.reduce((min, l, i) => l.length < lanes[min].length ? i : min, 0);
      lanes[minLane].push(ev);
      eventLanes[ev.id] = minLane;
    }
  });

  const LANE_H = 32;
  const TOP_OFFSET = 20;
  const AXIS_Y = TOP_OFFSET + LANES * LANE_H + 8;
  const TOTAL_H = AXIS_Y + 40;

  // Key epoch markers
  const EPOCHS = [
    { year: -9000, label: '9000 BCE' },
    { year: -6000, label: '6000 BCE' },
    { year: -4000, label: '4000 BCE' },
    { year: -2000, label: '2000 BCE' },
    { year: 0, label: '0 CE' },
    { year: 600, label: '600 CE' },
  ].filter(e => e.year >= MIN - 500 && e.year <= MAX + 500);

  // SVG uses a fixed logical width of 1200; viewBox window (VISIBLE_W) slides via scrollPct
  // A few markers all fit at once; only a crowded timeline pans.
  const SVG_W = 1200;
  const scrolls = events.length > FIT_WITHOUT_SCROLL;
  const VISIBLE_W = scrolls ? 820 : SVG_W;
  const PAD = 40;
  const maxScrollX = SVG_W - VISIBLE_W;
  const viewX = (scrollPct / 100) * maxScrollX;

  return (
    <div className="space-y-0">
      {/* Timeline SVG — constrained to content width, panned by slider */}
      <div style={{ width: '100%', overflow: 'hidden' }}>
        <svg
          viewBox={`${viewX - PAD} 0 ${VISIBLE_W + PAD * 2} ${TOTAL_H}`}
          width="100%"
          height={TOTAL_H}
          preserveAspectRatio="xMinYMid meet"
          style={{ display: 'block' }}
        >
          {/* Epoch gridlines */}
          {EPOCHS.map(ep => {
            const x = (xPct(ep.year) / 100) * SVG_W;
            return (
              <g key={ep.year}>
                <line
                  x1={x} y1={TOP_OFFSET - 8} x2={x} y2={AXIS_Y}
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth={0.5}
                />
                <text
                  x={x} y={AXIS_Y + 18}
                  textAnchor="middle"
                  fill="rgba(255,255,255,0.55)"
                  fontSize={11}
                  fontFamily="'IBM Plex Mono', monospace"
                  letterSpacing={1}
                >
                  {ep.label}
                </text>
              </g>
            );
          })}

          {/* Axis line */}
          <line
            x1={0} y1={AXIS_Y} x2={SVG_W} y2={AXIS_Y}
            stroke="rgba(255,255,255,0.25)"
            strokeWidth={1}
          />

          {/* Events */}
          {events.map(ev => {
            const x = (xPct(ev.year) / 100) * SVG_W;
            const lane = eventLanes[ev.id] ?? 0;
            const cy = TOP_OFFSET + lane * LANE_H + LANE_H / 2;
            const col = TYPE_COLORS[ev.type] || '#C8956C';
            const isSelected = selectedId === ev.id;

            return (
              <g
                key={ev.id}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedId(ev.id === selectedId ? null : ev.id)}
              >
                <line
                  x1={x} y1={cy + 5} x2={x} y2={AXIS_Y}
                  stroke={isSelected ? col : 'rgba(255,255,255,0.20)'}
                  strokeWidth={isSelected ? 1 : 0.5}
                  strokeDasharray="2,3"
                />
                <circle
                  cx={x} cy={cy}
                  r={isSelected ? 6 : 4}
                  fill={isSelected ? col : `rgba(${parseInt(col.slice(1, 3), 16)},${parseInt(col.slice(3, 5), 16)},${parseInt(col.slice(5, 7), 16)},0.8)`}
                />
                <circle cx={x} cy={cy} r={isSelected ? 2.5 : 1.5} fill="rgba(255,255,255,0.8)" />
                <text
                  x={x} y={cy - 9}
                  textAnchor="middle"
                  fill={isSelected ? col : 'rgba(255,255,255,0.65)'}
                  fontSize={10}
                  fontFamily="'IBM Plex Mono', monospace"
                  fontWeight={isSelected ? '600' : '400'}
                >
                  {ev.tradition.split(' ')[0]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Pan slider */}
      {scrolls && (
      <div className="border-t border-border px-5 py-3 flex items-center gap-3">
        <span className="font-mono text-[9px] text-text-tertiary shrink-0 tabular-nums w-20">
          {yearLabel(MIN)}
        </span>
        <input
          type="range"
          min={0}
          max={100}
          value={scrollPct}
          onChange={(e) => setScrollPct(Number(e.target.value))}
          className="flex-1 accent-[#C8956C] h-0.5 cursor-pointer"
          aria-label="Scroll timeline"
        />
        <span className="font-mono text-[9px] text-text-tertiary shrink-0 tabular-nums w-20 text-right">
          {yearLabel(MAX)}
        </span>
      </div>
      )}

      {/* Selected detail */}
      {selected && (
        <div className="border-t border-border bg-ground-light/40 px-5 py-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: TYPE_COLORS[selected.type] }}
                />
                <span className="font-mono text-[9px] tracking-[0.2em] uppercase" style={{ color: TYPE_COLORS[selected.type] }}>
                  {selected.tradition}
                </span>
                <span className="font-mono text-[9px] text-text-tertiary">
                  {yearLabel(selected.year)}
                </span>
                <span className="font-mono text-[9px] text-text-tertiary border border-border px-1.5">
                  {selected.region}
                </span>
              </div>
              <h4 className="font-serif text-base mb-1.5">{selected.title}</h4>
              <p className="text-sm text-text-secondary leading-relaxed max-w-2xl mb-1.5">{selected.desc}</p>
              <p className="font-mono text-[9px] text-text-tertiary">{selected.source}</p>
            </div>
            <button
              onClick={() => setSelectedId(null)}
              className="font-mono text-[9px] text-text-tertiary hover:text-text-primary shrink-0 mt-0.5"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="border-t border-border bg-ground-light/20 px-5 py-3 flex flex-wrap gap-4">
        {Object.entries(TYPE_COLORS).filter(([t]) => t !== 'geological').map(([type, color]) => (
          <div key={type} className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full" style={{ background: color }} />
            <span className="font-mono text-[11px] tracking-wider uppercase text-text-secondary">
              {type.replace('_', ' ')}
            </span>
          </div>
        ))}
        <span className="font-mono text-[11px] text-text-secondary ml-auto">
          Click any marker to expand
        </span>
      </div>
    </div>
  );
}
