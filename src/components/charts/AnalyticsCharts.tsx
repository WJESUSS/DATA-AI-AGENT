import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartPoint } from '../../types/platform';
import { usePlatform } from '../../context/PlatformContext';
import { formatCompactNumber, formatNumber } from '../../utils/formatters';

export const DARK_SERIES_COLORS = ['#FF8A00', '#FFC247', '#60A5FA', '#22C55E', '#A78BFA', '#A3A3A3'];
export const LIGHT_SERIES_COLORS = ['#C96200', '#D98A00', '#2563EB', '#15803D', '#7C3AED', '#525252'];
const SERIES_COLORS = DARK_SERIES_COLORS;

export interface ChartTooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
}

export const ThemeChartTooltip: React.FC<{
  active?: boolean;
  label?: string;
  payload?: ChartTooltipPayloadItem[];
}> = ({ active, label, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg bg-card/95 border border-line px-3 py-2 shadow-xl text-xs backdrop-blur">
      {label !== undefined && label !== '' && (
        <p className="font-medium text-ink mb-1.5 max-w-[200px] truncate">{String(label)}</p>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-muted">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#FF8A00' }}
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

function useChartTheme() {
  const { theme } = usePlatform();
  const isDark = theme === 'dark';
  return {
    isDark,
    gridColor: isDark ? 'rgba(245,245,245,0.075)' : 'rgba(20,20,20,0.08)',
    axisColor: isDark ? '#A3A3A3' : '#525252',
    dotStroke: isDark ? '#171717' : '#FFFFFF',
    cursorFill: isDark ? 'rgba(255,138,0,0.10)' : 'rgba(201,98,0,0.08)',
    colors: isDark ? DARK_SERIES_COLORS : LIGHT_SERIES_COLORS,
  };
}

interface ChartProps {
  data: ChartPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  height?: number;
}

export const AnalyticsAreaChart: React.FC<ChartProps> = ({
  data,
  primaryLabel,
  secondaryLabel,
  height = 260,
}) => {
  const { isDark, gridColor, axisColor, dotStroke, colors } = useChartTheme();
  const gradId = React.useId().replace(/:/g, '');
  const gradId2 = `${gradId}_2`;

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, left: -10, bottom: 0 }} accessibilityLayer>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={colors[0]} stopOpacity={isDark ? 0.34 : 0.24} />
              <stop offset="95%" stopColor={colors[0]} stopOpacity={0} />
            </linearGradient>
            <linearGradient id={gradId2} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={colors[2]} stopOpacity={isDark ? 0.26 : 0.18} />
              <stop offset="95%" stopColor={colors[2]} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
          <XAxis
            dataKey="label"
            stroke={axisColor}
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            stroke={axisColor}
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => formatCompactNumber(Number(v))}
          />
          <Tooltip content={<ThemeChartTooltip />} />
          <Area
            type="monotone"
            dataKey="primary"
            name={primaryLabel}
            stroke={colors[0]}
            strokeWidth={2.2}
            fill={`url(#${gradId})`}
            activeDot={{ r: 4, fill: colors[0], stroke: dotStroke, strokeWidth: 2 }}
          />
          {secondaryLabel && (
            <Area
              type="monotone"
              dataKey="secondary"
              name={secondaryLabel}
              stroke={colors[2]}
              strokeWidth={2.2}
              fill={`url(#${gradId2})`}
              activeDot={{ r: 4, fill: colors[2], stroke: dotStroke, strokeWidth: 2 }}
            />
          )}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};

export const AnalyticsBarChart: React.FC<ChartProps> = ({
  data,
  primaryLabel,
  secondaryLabel,
  height = 260,
}) => {
  const { gridColor, axisColor, cursorFill, colors } = useChartTheme();

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: -10, bottom: 0 }} accessibilityLayer>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
          <XAxis
            dataKey="label"
            stroke={axisColor}
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            stroke={axisColor}
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => formatCompactNumber(Number(v))}
          />
          <Tooltip content={<ThemeChartTooltip />} cursor={{ fill: cursorFill }} />
          <Bar
            dataKey="primary"
            name={primaryLabel}
            fill={colors[0]}
            radius={[5, 5, 0, 0]}
            maxBarSize={42}
          />
          {secondaryLabel && (
            <Bar
              dataKey="secondary"
              name={secondaryLabel}
              fill={colors[2]}
              radius={[5, 5, 0, 0]}
              maxBarSize={42}
            />
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

export const AnalyticsLineChart: React.FC<ChartProps> = ({
  data,
  primaryLabel,
  secondaryLabel,
  height = 260,
}) => {
  const { gridColor, axisColor, dotStroke, colors } = useChartTheme();

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: -10, bottom: 0 }} accessibilityLayer>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
          <XAxis
            dataKey="label"
            stroke={axisColor}
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            stroke={axisColor}
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => formatCompactNumber(Number(v))}
          />
          <Tooltip content={<ThemeChartTooltip />} />
          <Line
            type="monotone"
            dataKey="primary"
            name={primaryLabel}
            stroke={colors[0]}
            strokeWidth={2.4}
            dot={{ r: 3, fill: colors[0], stroke: dotStroke, strokeWidth: 1.5 }}
            activeDot={{ r: 5, fill: colors[0], stroke: dotStroke, strokeWidth: 2 }}
          />
          {secondaryLabel && (
            <Line
              type="monotone"
              dataKey="secondary"
              name={secondaryLabel}
              stroke={colors[2]}
              strokeWidth={2.2}
              dot={{ r: 3, fill: colors[2], stroke: dotStroke, strokeWidth: 1.5 }}
              activeDot={{ r: 5, fill: colors[2], stroke: dotStroke, strokeWidth: 2 }}
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
};

export const AnalyticsPieChart: React.FC<{
  data: ChartPoint[];
  height?: number;
}> = ({ data, height = 240 }) => {
  const { theme } = usePlatform();
  const colors = theme === 'dark' ? DARK_SERIES_COLORS : LIGHT_SERIES_COLORS;

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart accessibilityLayer>
          <Pie
            data={data}
            dataKey="primary"
            nameKey="label"
            cx="50%"
            cy="50%"
            innerRadius={56}
            outerRadius={86}
            paddingAngle={3}
            stroke="none"
          >
            {data.map((_, index) => (
              <Cell key={index} fill={colors[index % colors.length] ?? SERIES_COLORS[index % SERIES_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip content={<ThemeChartTooltip />} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
};
