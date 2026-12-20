import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartPoint } from '../../types/platform';
import { formatCompactNumber, formatNumber } from '../../utils/formatters';

const SERIES_COLORS = ['#00E5FF', '#7C5CFF', '#38BDF8', '#A78BFA', '#22D3EE', '#6366F1'];

interface TooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
}

const DarkChartTooltip: React.FC<{
  active?: boolean;
  label?: string;
  payload?: TooltipPayloadItem[];
}> = ({ active, label, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg bg-[#0D0F17]/95 border border-white/[0.14] px-3 py-2 shadow-xl text-xs backdrop-blur">
      {label && <p className="font-medium text-white mb-1.5">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[#A0A5B0]">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#00E5FF' }}
              />
              {entry.name}
            </span>
            <span className="font-mono text-white tabular-nums">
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
  const gradId = React.useId().replace(/:/g, '');
  const gradId2 = `${gradId}_2`;

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#00E5FF" stopOpacity={0.28} />
              <stop offset="95%" stopColor="#00E5FF" stopOpacity={0} />
            </linearGradient>
            <linearGradient id={gradId2} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#7C5CFF" stopOpacity={0.26} />
              <stop offset="95%" stopColor="#7C5CFF" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
          <XAxis
            dataKey="label"
            stroke="#6E7484"
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            stroke="#6E7484"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => formatCompactNumber(Number(v))}
          />
          <Tooltip content={<DarkChartTooltip />} />
          <Area
            type="monotone"
            dataKey="primary"
            name={primaryLabel}
            stroke="#00E5FF"
            strokeWidth={2}
            fill={`url(#${gradId})`}
            activeDot={{ r: 4, fill: '#00E5FF', stroke: '#0A0B10', strokeWidth: 2 }}
          />
          {secondaryLabel && (
            <Area
              type="monotone"
              dataKey="secondary"
              name={secondaryLabel}
              stroke="#7C5CFF"
              strokeWidth={2}
              fill={`url(#${gradId2})`}
              activeDot={{ r: 4, fill: '#7C5CFF', stroke: '#0A0B10', strokeWidth: 2 }}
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
}) => (
  <div style={{ width: '100%', height }}>
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
        <XAxis
          dataKey="label"
          stroke="#6E7484"
          fontSize={11}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          stroke="#6E7484"
          fontSize={11}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v) => formatCompactNumber(Number(v))}
        />
        <Tooltip content={<DarkChartTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
        <Bar
          dataKey="primary"
          name={primaryLabel}
          fill="#00E5FF"
          radius={[5, 5, 0, 0]}
          maxBarSize={42}
        />
        {secondaryLabel && (
          <Bar
            dataKey="secondary"
            name={secondaryLabel}
            fill="#7C5CFF"
            radius={[5, 5, 0, 0]}
            maxBarSize={42}
          />
        )}
      </BarChart>
    </ResponsiveContainer>
  </div>
);

export const AnalyticsPieChart: React.FC<{
  data: ChartPoint[];
  height?: number;
}> = ({ data, height = 240 }) => (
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
            <Cell key={index} fill={SERIES_COLORS[index % SERIES_COLORS.length]} />
          ))}
        </Pie>
        <Tooltip content={<DarkChartTooltip />} />
      </PieChart>
    </ResponsiveContainer>
  </div>
);
