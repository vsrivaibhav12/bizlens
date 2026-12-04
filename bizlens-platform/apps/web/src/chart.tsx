import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import type { Slice } from './story';
import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, MarkPointComponent } from 'echarts/components';
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers';
echarts.use([BarChart, LineChart, PieChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, MarkPointComponent, CanvasRenderer, SVGRenderer]);

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** One colour per job, in a fixed order. Never recoloured by rank. */
export const COLORS = { var: '#257de0', fix: '#f47230', profit: '#00b894', tax: '#6a4ce2', other: '#f2a600', grey: '#b9c2cf', ink: '#121a2a', brand: '#0b6e63', red: '#c4351f', line: '#dfe5ec', soft: '#edf1f5', text: '#5d6b82',
  teal: '#0b6e63', teal2: '#9fd3cb', amber: '#f2a600', green: '#0b7a4b', blue: '#257de0' };
const axisText = { color: '#5d6b82', fontSize: 11.5 };

export function short(v: number) {
  const a = Math.abs(v), s = v < 0 ? '−' : '';
  if (a >= 1e7) return `${s}${(a / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `${s}${(a / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `${s}${(a / 1e3).toFixed(0)}k`;
  return `${s}${Math.round(a)}`;
}

export function Chart({ option, height = 280, svg = false, width, onClick, label }: { option: any; height?: number; svg?: boolean; width?: number; onClick?: (p: any) => void; label?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const click = useRef(onClick); click.current = onClick;
  useEffect(() => {
    if (!el.current) return;
    inst.current = echarts.init(el.current, undefined, { renderer: svg ? 'svg' : 'canvas' });
    inst.current.on('click', (p) => click.current?.(p));
    const onResize = () => inst.current?.resize();
    window.addEventListener('resize', onResize);
    const ro = new ResizeObserver(onResize); ro.observe(el.current);
    return () => { window.removeEventListener('resize', onResize); ro.disconnect(); inst.current?.dispose(); inst.current = null; };
  }, []);
  useEffect(() => {
    inst.current?.setOption({
      animation: false, textStyle: { fontFamily: 'inherit' }, grid: { left: 4, right: 12, top: 30, bottom: 4, containLabel: true },
      tooltip: {
        trigger: 'axis', confine: true, backgroundColor: '#fff', borderColor: '#dfe5ec', textStyle: { color: '#121a2a', fontSize: 12.5 }, extraCssText: 'box-shadow:0 8px 24px rgba(18,26,42,.14);border-radius:10px;',
        formatter: (params: any) => {
          const list = Array.isArray(params) ? params : [params];
          const head = escapeHtml(String(list[0]?.axisValue ?? list[0]?.name ?? ''));
          const rows = list.map((p: any) => `${escapeHtml(String(p.seriesName ?? ''))}: ${typeof p.value === 'number' ? short(p.value) : p.value}`).join('<br/>');
          return `<div>${head}</div>${rows}`;
        },
        valueFormatter: (v: any) => (typeof v === 'number' ? short(v) : v)
      },
      xAxis: { axisLabel: axisText, axisLine: { lineStyle: { color: '#dfe5ec' } }, axisTick: { show: false } },
      yAxis: { type: 'value', axisLabel: { ...axisText, formatter: (v: number) => short(v) }, splitLine: { lineStyle: { color: '#edf1f5' } } },
      ...option
    }, true);
  }, [option]);
  return <div ref={el} style={{ height, width: width ?? '100%' }} role="img" aria-label={label} />;
}

/** Step chart ("bridge"): each step floats from the running total; totals sit on the baseline. Handles crossing zero. */
export function waterfall(steps: { name: string; value: number; color: string; total?: boolean }[]) {
  let run = 0;
  const base: number[] = [], up: any[] = [], down: any[] = [];
  const cell = (v: number, color: string) => ({ value: v, itemStyle: { color } });
  steps.forEach((s) => {
    if (s.total) { base.push(0); up.push(cell(s.value >= 0 ? s.value : 0, s.color)); down.push(cell(s.value < 0 ? s.value : 0, s.color)); run = s.value; return; }
    const next = run + s.value, lo = Math.min(run, next), hi = Math.max(run, next);
    if (lo >= 0) { base.push(lo); up.push(cell(hi - lo, s.color)); down.push(cell(0, s.color)); }
    else if (hi <= 0) { base.push(hi); up.push(cell(0, s.color)); down.push(cell(lo - hi, s.color)); }
    else { base.push(0); up.push(cell(hi, s.color)); down.push(cell(lo, s.color)); }
    run = next;
  });
  return {
    tooltip: { trigger: 'axis', axisPointer: { type: 'none' }, formatter: (p: any) => { const i = p[0].dataIndex; return `<b>${escapeHtml(steps[i].name)}</b><br/>${steps[i].value < 0 && !steps[i].total ? '−' : ''}${short(Math.abs(steps[i].value))}`; } },
    xAxis: { type: 'category', data: steps.map((s) => s.name), axisLabel: { ...axisText, interval: 0, fontSize: 11 }, axisLine: { onZero: true, lineStyle: { color: '#8794a8' } } },
    series: [
      { type: 'bar', stack: 'w', data: base, itemStyle: { color: 'transparent' }, silent: true },
      { type: 'bar', stack: 'w', data: up, barMaxWidth: 46, itemStyle: { borderRadius: [4, 4, 0, 0] } },
      { type: 'bar', stack: 'w', data: down, barMaxWidth: 46, itemStyle: { borderRadius: [0, 0, 4, 4] } }
    ]
  };
}

const CAT = ['#257de0', '#f47230', '#00b894', '#6a4ce2', '#f2a600'];
const KIND: Record<string, string> = { variable: COLORS.var, fixed: COLORS.fix, tax: COLORS.tax, profit: COLORS.profit };

/** A pie with each slice named and shown as a share. At most six slices; no legend. */
export function Pie({ title, slices, height = 280 }: { title: string; slices: Slice[]; height?: number }) {
  // a pie of "each ₹100" shows rupees, so the labels match the sentence even when other income pushes the total past 100
  const rupees = title.startsWith('Each ₹100');
  const show = (p: any) => (rupees ? `₹${Math.round(p.value)}` : `${Math.round(p.percent)}%`);
  const data = slices.map((s, i) => ({ name: s.label, value: s.value, itemStyle: { color: s.kind !== 'other' ? KIND[s.kind] : s.label === 'Everyone else' ? COLORS.grey : CAT[i % CAT.length] } }));
  const option = {
    xAxis: undefined, yAxis: undefined, grid: undefined,
    tooltip: { trigger: 'item', confine: true, formatter: (p: any) => `${escapeHtml(p.name)}: ${show(p)}` },
    series: [{ type: 'pie', radius: ['38%', '64%'], center: ['50%', '50%'], data, avoidLabelOverlap: true, itemStyle: { borderColor: '#fff', borderWidth: 2 }, label: { formatter: (p: any) => `${p.name}\n${show(p)}`, color: '#364152', fontSize: 12.5 }, labelLine: { lineStyle: { color: '#b9c2cf' } } }]
  };
  return <div className="pie"><h3 className="chart-t">{title}</h3><Chart option={option} height={height} label={`${title}: ${slices.map((s) => `${s.label} ${Math.round(s.value)}`).join(', ')}`} /></div>;
}
