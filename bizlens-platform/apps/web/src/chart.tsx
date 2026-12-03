import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent } from 'echarts/components';
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers';
echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, CanvasRenderer, SVGRenderer]);

export const COLORS = { teal: '#0e6b63', teal2: '#5fb3aa', navy: '#25405f', amber: '#c98a1b', red: '#b3261e', green: '#1b7f4b', grey: '#98a1b0', blue: '#2d5fa8' };
const axisText = { color: '#667082', fontSize: 12 };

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
      animation: false, textStyle: { fontFamily: 'inherit' }, grid: { left: 8, right: 14, top: 28, bottom: 6, containLabel: true },
      tooltip: { trigger: 'axis', confine: true, valueFormatter: (v: any) => (typeof v === 'number' ? short(v) : v) },
      xAxis: { axisLabel: axisText, axisLine: { lineStyle: { color: '#d3d0c5' } } },
      yAxis: { type: 'value', axisLabel: { ...axisText, formatter: (v: number) => short(v) }, splitLine: { lineStyle: { color: '#eeece4' } } },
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
