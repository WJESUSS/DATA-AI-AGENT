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

export const DARK_SERIES_COLORS = ['#4686FF', '#8B65F5', '#22D3EE', '#20D6A0', '#A78BFA', '#60A5FA'];
export const LIGHT_SERIES_COLORS = ['#2F6FED', '#6D4CC9', '#0082A0', '#059669', '#7C3AED', '#3B82F6'];
const SERIES_COLORS = DARK_SERIES_COLORS;

interface TooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
}

const ThemeChartTooltip: React.FC<{
  active?: boolean;
  label?: string;
  payload?: TooltipPayloadItem[];
}> = ({ active, label, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg bg-card/95 border border-line px-3 py-2 shadow-xl text-xs backdrop-blur">
      {label && <p className="font-medium text-ink mb-1.5">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-muted">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#3478F6' }}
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
  const { theme } = usePlatform();
  const isDark = theme === 'dark';
  const gridColor = isDark ? 'rgba(170,179,208,0.10)' : 'rgba(23,28,50,0.08)';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const dotStroke = isDark ? '#080D19' : '#FFFFFF';
  const gradId = React.useId().replace(/:/g, '');
  const gradId2 = `${gradId}_2`;

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#3478F6" stopOpacity={isDark ? 0.34 : 0.24} />
              <stop offset="95%" stopColor="#3478F6" stopOpacity={0} />
            </linearGradient>
            <linearGradient id={gradId2} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#8855FF" stopOpacity={isDark ? 0.30 : 0.22} />
              <stop offset="95%" stopColor="#8855FF" stopOpacity={0} />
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
            stroke="#3478F6"
            strokeWidth={2.2}
            fill={`url(#${gradId})`}
            activeDot={{ r: 4, fill: '#3478F6', stroke: dotStroke, strokeWidth: 2 }}
          />
          {secondaryLabel && (
            <Area
              type="monotone"
              dataKey="secondary"
              name={secondaryLabel}
              stroke="#8855FF"
              strokeWidth={2.2}
              fill={`url(#${gradId2})`}
              activeDot={{ r: 4, fill: '#8855FF', stroke: dotStroke, strokeWidth: 2 }}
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
  const { theme } = usePlatform();
  const isDark = theme === 'dark';
  const gridColor = isDark ? 'rgba(170,179,208,0.10)' : 'rgba(23,28,50,0.08)';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const cursorFill = isDark ? 'rgba(52,120,246,0.10)' : 'rgba(52,120,246,0.08)';

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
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
            fill="#3478F6"
            radius={[5, 5, 0, 0]}
            maxBarSize={42}
          />
          {secondaryLabel && (
            <Bar
              dataKey="secondary"
              name={secondaryLabel}
              fill="#8855FF"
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
  const { theme } = usePlatform();
  const isDark = theme === 'dark';
  const gridColor = isDark ? 'rgba(170,179,208,0.10)' : 'rgba(23,28,50,0.08)';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const dotStroke = isDark ? '#080D19' : '#FFFFFF';
  const colors = isDark ? DARK_SERIES_COLORS : LIGHT_SERIES_COLORS;

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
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
        <PieChart>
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
