import React, { useMemo, useRef } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { Download, FileSpreadsheet, Image as ImageIcon } from 'lucide-react';
import { BiChartPayload, BiChartType } from '../../types/platform';
import { usePlatform } from '../../context/PlatformContext';
import { formatCompactNumber, formatNumber } from '../../utils/formatters';

export const BI_COLORS = ['#4169FF', '#9B5CFF', '#5D80FF', '#B37FFF', '#2D55E8', '#7A3EF0'];

export const BI_CHART_TYPE_LABELS: Record<BiChartType, string> = {
  bar: 'Barras',
  line: 'Linhas',
  pie: 'Pizza',
  scatter: 'Dispersão',
  histogram: 'Histograma',
  area: 'Área',
  heatmap: 'Mapa de calor',
  comparison: 'Comparativo',
};

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
}

const BiTooltip: React.FC<{
  active?: boolean;
  label?: string;
  payload?: TooltipEntry[];
}> = ({ active, label, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg bg-card/95 border border-line px-3 py-2 text-xs shadow-xl backdrop-blur">
      {label !== undefined && label !== '' && (
        <p className="font-medium text-ink mb-1.5 max-w-[200px] truncate">{String(label)}</p>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-muted">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#4169FF' }}
              />
              {entry.name}
            </span>
            <span className="font-mono text-ink tabular-nums">
              {typeof entry.value === 'number' ? formatNumber(entry.value) : entry.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

function sanitizeFileName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'grafico';
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportChartCsv(chart: BiChartPayload): void {
  let csv = '';
  if (chart.chartType === 'scatter' && chart.scatterData) {
    csv = `${chart.xLabel || 'x'},${chart.yLabel || 'y'},label\n`;
    csv += chart.scatterData
      .map((p) => `${p.x},${p.y},"${String(p.label || '').replace(/"/g, '""')}"`)
      .join('\n');
  } else if (chart.chartType === 'heatmap' && chart.heatmap) {
    csv = 'linha,coluna,valor\n';
    csv += chart.heatmap.cells
      .map((c) => `"${c.rowLabel.replace(/"/g, '""')}","${c.colLabel.replace(/"/g, '""')}",${c.value}`)
      .join('\n');
  } else if (chart.chartType === 'comparison' && chart.data && chart.seriesKeys?.length) {
    csv = ['categoria', ...chart.seriesKeys].map((h) => `"${h.replace(/"/g, '""')}"`).join(',') + '\n';
    csv += chart.data
      .map((row) =>
        [
          `"${String(row.label).replace(/"/g, '""')}"`,
          ...chart.seriesKeys!.map((k) => Number(row[k] ?? 0)),
        ].join(',')
      )
      .join('\n');
  } else if (chart.data) {
    csv = `"categoria","${chart.primaryLabel.replace(/"/g, '""')}"\n`;
    csv += chart.data
      .map((row) => `"${String(row.label).replace(/"/g, '""')}",${row.primary}`)
      .join('\n');
  }
  if (!csv) return;
  downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), `${sanitizeFileName(chart.title)}.csv`);
}

function heatmapCellColor(
  value: number,
  min: number,
  max: number,
  isDark: boolean,
  isCorr?: boolean
): string {
  if (isCorr) {
    const t = Math.max(-1, Math.min(1, value));
    if (t >= 0) {
      const alpha = (isDark ? 0.14 : 0.12) + t * 0.74;
      return `rgba(65, 105, 255, ${alpha.toFixed(3)})`;
    }
    const alpha = (isDark ? 0.14 : 0.12) + Math.abs(t) * 0.72;
    return `rgba(155, 92, 255, ${alpha.toFixed(3)})`;
  }
  const span = max - min;
  const ratio = span > 0 ? Math.max(0, Math.min(1, (value - min) / span)) : value > 0 ? 0.6 : 0;
  if (ratio < 0.5) {
    const a = (isDark ? 0.12 : 0.1) + ratio * 0.85;
    return `rgba(155, 92, 255, ${a.toFixed(3)})`;
  }
  const a = 0.28 + (ratio - 0.5) * 1.24;
  return `rgba(65, 105, 255, ${Math.min(0.9, a).toFixed(3)})`;
}

function heatmapTextIsLight(
  value: number,
  min: number,
  max: number,
  isDark: boolean,
  isCorr?: boolean
): boolean {
  if (isDark) return true;
  if (isCorr) return Math.abs(value) > 0.45;
  const span = max - min;
  const ratio = span > 0 ? Math.max(0, Math.min(1, (value - min) / span)) : value > 0 ? 0.6 : 0;
  return ratio > 0.45;
}

function exportHeatmapPng(chart: BiChartPayload, isDark: boolean): void {
  const hm = chart.heatmap;
  if (!hm || hm.rows.length === 0 || hm.cols.length === 0) return;
  const cellW = 86;
  const cellH = 38;
  const leftPad = 150;
  const topPad = 72;
  const rightPad = 24;
  const bottomPad = 64;
  const width = leftPad + hm.cols.length * cellW + rightPad;
  const height = topPad + hm.rows.length * cellH + bottomPad;

  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(2, 2);

  ctx.fillStyle = isDark ? '#151B2D' : '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = isDark ? '#F5F7FF' : '#171C32';
  ctx.font = '600 15px sans-serif';
  ctx.fillText(chart.title, 24, 34);
  ctx.fillStyle = isDark ? '#AAB3D0' : '#69738D';
  ctx.font = '12px sans-serif';
  ctx.fillText(hm.metricLabel, 24, 52);

  for (let ri = 0; ri < hm.rows.length; ri++) {
    ctx.fillStyle = isDark ? '#F5F7FF' : '#171C32';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(hm.rows[ri].slice(0, 18), leftPad - 10, topPad + ri * cellH + cellH / 2 + 4);
  }

  for (let ci = 0; ci < hm.cols.length; ci++) {
    ctx.save();
    ctx.fillStyle = isDark ? '#AAB3D0' : '#69738D';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(hm.cols[ci].slice(0, 12), leftPad + ci * cellW + cellW / 2, topPad + hm.rows.length * cellH + 22);
    ctx.restore();
  }

  for (const cell of hm.cells) {
    const x = leftPad + cell.col * cellW + 2;
    const y = topPad + cell.row * cellH + 2;
    ctx.fillStyle = heatmapCellColor(cell.value, hm.min, hm.max, isDark, hm.isCorrelation);
    ctx.fillRect(x, y, cellW - 4, cellH - 4);
    ctx.fillStyle = heatmapTextIsLight(cell.value, hm.min, hm.max, isDark, hm.isCorrelation)
      ? '#FFFFFF'
      : '#171C32';
    ctx.font = '500 11px monospace';
    ctx.textAlign = 'center';
    const label = hm.isCorrelation ? cell.value.toFixed(2) : formatCompactNumber(cell.value);
    ctx.fillText(label, x + (cellW - 4) / 2, y + (cellH - 4) / 2 + 4);
  }

  canvas.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${sanitizeFileName(chart.title)}.png`);
  }, 'image/png');
}

function exportContainerSvg(container: HTMLElement | null, chart: BiChartPayload): void {
  if (!container) return;
  const svg = container.querySelector('svg.recharts-surface') || container.querySelector('svg');
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const serialized = new XMLSerializer().serializeToString(clone);
  downloadBlob(
    new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' }),
    `${sanitizeFileName(chart.title)}.svg`
  );
}

function exportContainerPng(container: HTMLElement | null, chart: BiChartPayload, isDark: boolean): void {
  if (chart.chartType === 'heatmap') {
    exportHeatmapPng(chart, isDark);
    return;
  }
  if (!container) return;
  const svg = container.querySelector('svg.recharts-surface') || container.querySelector('svg');
  if (!svg) return;

  const rect = svg.getBoundingClientRect();
  const w = Math.max(480, Math.round(rect.width || 720));
  const h = Math.max(280, Math.round(rect.height || 300));
  const pad = 28;
  const titleH = 44;

  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  const svgStr = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  const img = new window.Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = (w + pad * 2) * 2;
    canvas.height = (h + titleH + pad) * 2;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(2, 2);
      ctx.fillStyle = isDark ? '#151B2D' : '#FFFFFF';
      ctx.fillRect(0, 0, w + pad * 2, h + titleH + pad);
      ctx.fillStyle = isDark ? '#F5F7FF' : '#171C32';
      ctx.font = '600 14px sans-serif';
      ctx.fillText(chart.title, pad, 28);
      ctx.drawImage(img, pad, titleH, w, h);
      canvas.toBlob((blob) => {
        if (blob) downloadBlob(blob, `${sanitizeFileName(chart.title)}.png`);
      }, 'image/png');
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

const HeatmapMatrix: React.FC<{ chart: BiChartPayload; isDark: boolean }> = ({ chart, isDark }) => {
  const hm = chart.heatmap;
  const cellLookup = useMemo(() => {
    const map = new Map<string, number>();
    if (!hm) return map;
    for (const c of hm.cells) {
      map.set(`${c.row}:${c.col}`, c.value);
    }
    return map;
  }, [hm]);

  if (!hm || hm.rows.length === 0 || hm.cols.length === 0) {
    return (
      <div className="h-[240px] flex items-center justify-center text-xs text-ink-subtle">
        Dados insuficientes para montar o mapa de calor com os filtros atuais.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto pb-1">
      <table className="w-full border-separate border-spacing-1 text-[11px]">
        <thead>
          <tr>
            <th className="text-left text-ink-subtle font-medium px-2 py-1 min-w-[110px]">
              {hm.metricLabel}
            </th>
            {hm.cols.map((col, ci) => (
              <th
                key={ci}
                className="text-center text-ink-muted font-medium px-1.5 py-1 max-w-[96px] truncate"
                title={col}
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {hm.rows.map((row, ri) => (
            <tr key={ri}>
              <td
                className="text-left text-ink font-medium px-2 py-1.5 max-w-[140px] truncate"
                title={row}
              >
                {row}
              </td>
              {hm.cols.map((col, ci) => {
                const val = cellLookup.get(`${ri}:${ci}`) ?? 0;
                const display = hm.isCorrelation ? val.toFixed(2) : formatCompactNumber(val);
                const useLightText = heatmapTextIsLight(val, hm.min, hm.max, isDark, hm.isCorrelation);
                return (
                  <td
                    key={ci}
                    title={`${row} × ${col}: ${formatNumber(val)}`}
                    className={`rounded px-2 py-2.5 text-center font-mono tabular-nums transition-transform duration-150 hover:scale-[1.03] ${
                      useLightText ? 'text-white' : 'text-[#171C32]'
                    }`}
                    style={{
                      backgroundColor: heatmapCellColor(val, hm.min, hm.max, isDark, hm.isCorrelation),
                    }}
                  >
                    {display}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2.5 flex items-center justify-end gap-3 text-[11px] text-ink-subtle tabular-nums">
        <span>Mín: {hm.isCorrelation ? '-1,00' : formatCompactNumber(hm.min)}</span>
        <div
          className="h-2 w-28 rounded-full"
          style={{
            background: hm.isCorrelation
              ? isDark
                ? 'linear-gradient(90deg, rgba(155,92,255,0.88), rgba(245,247,255,0.12), rgba(65,105,255,0.9))'
                : 'linear-gradient(90deg, rgba(155,92,255,0.88), rgba(23,28,50,0.08), rgba(65,105,255,0.9))'
              : 'linear-gradient(90deg, rgba(155,92,255,0.18), rgba(155,92,255,0.6), rgba(65,105,255,0.9))',
          }}
        />
        <span>Máx: {hm.isCorrelation ? '+1,00' : formatCompactNumber(hm.max)}</span>
      </div>
    </div>
  );
};

interface BiChartCardProps {
  chart: BiChartPayload;
  subtitle?: string;
  height?: number;
  headerAction?: React.ReactNode;
  footer?: React.ReactNode;
  onExported?: (format: 'png' | 'svg' | 'csv', title: string) => void;
}

export const BiChartCard: React.FC<BiChartCardProps> = ({
  chart,
  subtitle,
  height = 268,
  headerAction,
  footer,
  onExported,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const { theme } = usePlatform();
  const isDark = theme === 'dark';

  const gridColor = isDark ? 'rgba(170,179,208,0.10)' : 'rgba(23,28,50,0.08)';
  const axisColor = isDark ? '#8E98B8' : '#69738D';
  const cursorFill = isDark ? 'rgba(65,105,255,0.10)' : 'rgba(65,105,255,0.08)';
  const dotStroke = isDark ? '#090B16' : '#FFFFFF';
  const legendColor = isDark ? '#AAB3D0' : '#69738D';

  const handlePng = () => {
    exportContainerPng(containerRef.current, chart, isDark);
    onExported?.('png', chart.title);
  };

  const handleSvg = () => {
    exportContainerSvg(containerRef.current, chart);
    onExported?.('svg', chart.title);
  };

  const handleCsv = () => {
    exportChartCsv(chart);
    onExported?.('csv', chart.title);
  };

  const hasData =
    chart.chartType === 'scatter'
      ? Boolean(chart.scatterData && chart.scatterData.length > 0)
      : chart.chartType === 'heatmap'
        ? Boolean(chart.heatmap && chart.heatmap.cells.length > 0)
        : Boolean(chart.data && chart.data.length > 0);

  return (
    <div className="glass-panel rounded-xl p-4 sm:p-5 flex flex-col gap-3 min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] text-ink-subtle">
            <span>{BI_CHART_TYPE_LABELS[chart.chartType]}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{chart.primaryLabel}</span>
            {typeof chart.correlation === 'number' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-brand-blue">
                  r = {chart.correlation.toFixed(2).replace('.', ',')}
                </span>
              </>
            )}
          </div>
          <h3 className="mt-0.5 text-sm font-semibold text-ink truncate" title={chart.title}>
            {chart.title}
          </h3>
          {subtitle && <p className="mt-0.5 text-xs text-ink-muted">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handlePng}
            disabled={!hasData}
            title="Exportar PNG"
            className="h-7 px-2 rounded-md border border-line text-ink-muted hover:text-ink hover:border-line-strong disabled:opacity-35 inline-flex items-center gap-1 text-[11px] cursor-pointer transition-colors"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">PNG</span>
          </button>
          {chart.chartType !== 'heatmap' && (
            <button
              type="button"
              onClick={handleSvg}
              disabled={!hasData}
              title="Exportar SVG"
              className="h-7 px-2 rounded-md border border-line text-ink-muted hover:text-ink hover:border-line-strong disabled:opacity-35 inline-flex items-center gap-1 text-[11px] cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">SVG</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCsv}
            disabled={!hasData}
            title="Exportar dados CSV"
            className="h-7 px-2 rounded-md border border-line text-ink-muted hover:text-ink hover:border-line-strong disabled:opacity-35 inline-flex items-center gap-1 text-[11px] cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">CSV</span>
          </button>
          {headerAction}
        </div>
      </div>

      <div ref={containerRef} className="w-full min-w-0">
        {!hasData ? (
          <div
            className="flex items-center justify-center text-xs text-ink-subtle rounded-lg bg-surface-inset border border-line"
            style={{ height }}
          >
            Sem dados suficientes para exibir este gráfico com os filtros atuais.
          </div>
        ) : chart.chartType === 'heatmap' ? (
          <HeatmapMatrix chart={chart} isDark={isDark} />
        ) : chart.chartType === 'bar' || chart.chartType === 'histogram' ? (
          <div style={{ width: '100%', height }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chart.data}
                margin={{ top: 8, right: 12, left: -8, bottom: 8 }}
                barCategoryGap={chart.chartType === 'histogram' ? '6%' : '22%'}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke={axisColor}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  interval={chart.data && chart.data.length > 10 ? 1 : 0}
                />
                <YAxis
                  stroke={axisColor}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                />
                <Tooltip content={<BiTooltip />} cursor={{ fill: cursorFill }} />
                <Bar
                  dataKey="primary"
                  name={chart.primaryLabel}
                  fill={chart.chartType === 'histogram' ? '#9B5CFF' : '#4169FF'}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : chart.chartType === 'line' ? (
          <div style={{ width: '100%', height }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart.data} margin={{ top: 8, right: 12, left: -8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="label" stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis
                  stroke={axisColor}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                />
                <Tooltip content={<BiTooltip />} />
                <Line
                  type="monotone"
                  dataKey="primary"
                  name={chart.primaryLabel}
                  stroke="#4169FF"
                  strokeWidth={2.2}
                  dot={{ r: 3, fill: '#4169FF', stroke: dotStroke, strokeWidth: 1.5 }}
                  activeDot={{ r: 5, fill: '#9B5CFF', stroke: dotStroke, strokeWidth: 2 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : chart.chartType === 'area' ? (
          <div style={{ width: '100%', height }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chart.data} margin={{ top: 8, right: 12, left: -8, bottom: 8 }}>
                <defs>
                  <linearGradient id="biAreaBlue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4169FF" stopOpacity={isDark ? 0.34 : 0.24} />
                    <stop offset="95%" stopColor="#9B5CFF" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="label" stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis
                  stroke={axisColor}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                />
                <Tooltip content={<BiTooltip />} />
                <Area
                  type="monotone"
                  dataKey="primary"
                  name={chart.primaryLabel}
                  stroke="#4169FF"
                  strokeWidth={2.2}
                  fill="url(#biAreaBlue)"
                  activeDot={{ r: 4, fill: '#9B5CFF', stroke: dotStroke, strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : chart.chartType === 'pie' ? (
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] items-center gap-3" style={{ minHeight: height }}>
            <div style={{ width: '100%', height }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chart.data}
                    dataKey="primary"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={88}
                    paddingAngle={2.5}
                    stroke="none"
                  >
                    {chart.data!.map((_, idx) => (
                      <Cell key={idx} fill={BI_COLORS[idx % BI_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip content={<BiTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-1.5 text-xs">
              {chart.data!.map((item, idx) => (
                <li key={idx} className="flex items-center justify-between gap-2 min-w-0">
                  <span className="flex items-center gap-1.5 text-ink truncate">
                    <span
                      className="w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: BI_COLORS[idx % BI_COLORS.length] }}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="font-mono text-ink-muted tabular-nums shrink-0">
                    {formatCompactNumber(item.primary)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : chart.chartType === 'scatter' ? (
          <div style={{ width: '100%', height }}>
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 16, left: -4, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis
                  type="number"
                  dataKey="x"
                  name={chart.xLabel || 'X'}
                  stroke={axisColor}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  name={chart.yLabel || 'Y'}
                  stroke={axisColor}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                />
                <ZAxis range={[44, 44]} />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: gridColor }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload as { x: number; y: number; label?: string };
                    return (
                      <div className="rounded-lg bg-card/95 border border-line px-3 py-2 text-xs shadow-xl">
                        {pt.label && <p className="font-medium text-ink mb-1">{pt.label}</p>}
                        <p className="text-ink-muted font-mono tabular-nums">
                          {chart.xLabel}: <span className="text-ink">{formatNumber(pt.x)}</span>
                        </p>
                        <p className="text-ink-muted font-mono tabular-nums">
                          {chart.yLabel}: <span className="text-ink">{formatNumber(pt.y)}</span>
                        </p>
                      </div>
                    );
                  }}
                />
                <Scatter name={chart.yLabel || 'Pontos'} data={chart.scatterData} fill="#4169FF" fillOpacity={0.82} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        ) : (
          /* comparison */
          <div style={{ width: '100%', height }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart.data} margin={{ top: 8, right: 12, left: -8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="label" stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis
                  stroke={axisColor}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                />
                <Tooltip content={<BiTooltip />} cursor={{ fill: cursorFill }} />
                {chart.seriesKeys && chart.seriesKeys.length > 0 && (
                  <Legend wrapperStyle={{ fontSize: 11, color: legendColor }} />
                )}
                {(chart.seriesKeys && chart.seriesKeys.length > 0 ? chart.seriesKeys : ['primary']).map(
                  (key, idx) => (
                    <Bar
                      key={key}
                      dataKey={key}
                      name={key === 'primary' ? chart.primaryLabel : key}
                      fill={BI_COLORS[idx % BI_COLORS.length]}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                  )
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {footer}
    </div>
  );
};
