import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent } from 'echarts/components';
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers';
echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, CanvasRenderer, SVGRenderer]);

export const COLORS = { teal: '#4f46e5', teal2: '#a5b4fc', navy: '#0f172a', amber: '#f59e0b', red: '#ef4444', green: '#10b981', grey: '#cbd5e1', blue: '#3b82f6', ink: '#0f172a' };
const axisText = { color: '#94a3b8', fontSize: 11.5 };

export function Chart({ option, height = 280, svg = false, width }: { option: any; height?: number; svg?: boolean; width?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  useEffect(() => {
    if (!el.current) return;
    inst.current = echarts.init(el.current, undefined, { renderer: svg ? 'svg' : 'canvas' });
    const onResize = () => inst.current?.resize();
    window.addEventListener('resize', onResize);
    const ro = new ResizeObserver(onResize); ro.observe(el.current);
    return () => { window.removeEventListener('resize', onResize); ro.disconnect(); inst.current?.dispose(); inst.current = null; };
  }, []);
  useEffect(() => {
    inst.current?.setOption({
      animation: false, textStyle: { fontFamily: 'inherit' }, grid: { left: 4, right: 10, top: 28, bottom: 4, containLabel: true },
      tooltip: { trigger: 'axis', confine: true, backgroundColor: '#fff', borderColor: '#e5e7eb', textStyle: { color: '#0f172a', fontSize: 12.5 }, extraCssText: 'box-shadow:0 8px 24px rgba(15,23,42,.12);border-radius:8px;', valueFormatter: (v: any) => (typeof v === 'number' ? short(v) : v) },
      xAxis: { axisLabel: axisText, axisLine: { lineStyle: { color: '#e5e7eb' } }, axisTick: { show: false } },
      yAxis: { type: 'value', axisLabel: { ...axisText, formatter: (v: number) => short(v) }, splitLine: { lineStyle: { color: '#f1f5f9' } } },
      ...option
    }, true);
  }, [option]);
  return <div ref={el} style={{ height, width: width ?? '100%' }} role="img" />;
}

export function short(v: number) {
  const a = Math.abs(v), s = v < 0 ? '−' : '';
  if (a >= 1e7) return `${s}${(a / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `${s}${(a / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `${s}${(a / 1e3).toFixed(0)}k`;
  return `${s}${Math.round(a)}`;
}
