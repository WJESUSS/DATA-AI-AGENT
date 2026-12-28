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
import { usePlatform } from '../../context/PlatformContext';
import { formatCompactNumber } from '../../utils/formatters';

export interface OverviewEvolutionPoint {
  label: string;
  valor: number;
}

export const OverviewEvolutionChart: React.FC<{ data: OverviewEvolutionPoint[] }> = ({ data }) => {
  const { theme } = usePlatform();
  const isDark = theme === 'dark';
  const stroke = isDark ? '#FF8A00' : '#C96200';
  const stopEnd = isDark ? '#FFC247' : '#E07A00';

  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 10, right: 12, left: -16, bottom: 0 }} accessibilityLayer>
        <defs>
          <linearGradient id="overviewOrangeArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={stroke} stopOpacity={isDark ? 0.28 : 0.2} />
            <stop offset="95%" stopColor={stopEnd} stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
        <XAxis
          dataKey="label"
          stroke="var(--chart-axis)"
          fontSize={11}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          stroke="var(--chart-axis)"
          fontSize={11}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v) => formatCompactNumber(Number(v))}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: 'var(--chart-tooltip-bg)',
            borderColor: 'var(--border-strong)',
            borderRadius: '12px',
            color: 'var(--text-primary)',
            fontSize: '12px',
            boxShadow: '0 12px 32px -12px rgba(0,0,0,0.45)',
          }}
        />
        <Area
          type="monotone"
          dataKey="valor"
          name="Consultas / Valor"
          stroke={stroke}
          strokeWidth={2}
          fill="url(#overviewOrangeArea)"
          dot={{ r: 3, fill: stroke, stroke: 'var(--chart-dot-stroke)', strokeWidth: 2 }}
          activeDot={{ r: 5, fill: 'var(--chart-dot-stroke)', stroke, strokeWidth: 2.25 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
};

export interface OverviewCategoryPoint {
  label: string;
  value: number;
  color: string;
}

export const OverviewCategoryDonut: React.FC<{ data: OverviewCategoryPoint[] }> = ({ data }) => (
  <ResponsiveContainer width="100%" height="100%">
    <PieChart accessibilityLayer>
      <Pie
        data={data}
        dataKey="value"
        nameKey="label"
        cx="50%"
        cy="50%"
        innerRadius={50}
        outerRadius={72}
        paddingAngle={3}
        stroke="none"
      >
        {data.map((entry) => (
          <Cell key={entry.label} fill={entry.color} />
        ))}
      </Pie>
      <Tooltip
        contentStyle={{
          backgroundColor: 'var(--chart-tooltip-bg)',
          borderColor: 'var(--border-strong)',
          borderRadius: '10px',
          color: 'var(--text-primary)',
          fontSize: '12px',
          boxShadow: '0 12px 32px -12px rgba(0,0,0,0.45)',
        }}
      />
    </PieChart>
  </ResponsiveContainer>
);

export const OverviewChatMiniBar: React.FC<{
  points: { label?: string; primary?: number; [key: string]: unknown }[];
}> = ({ points }) => {
  const { theme } = usePlatform();
  const isDark = theme === 'dark';
  const primary = isDark ? '#FF8A00' : '#C96200';
  const secondary = isDark ? '#FFC247' : '#D98A00';

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={points} accessibilityLayer>
        <XAxis dataKey="label" fontSize={10} stroke="var(--chart-axis)" tickLine={false} axisLine={false} />
        <Bar dataKey="primary" radius={[4, 4, 0, 0]}>
          {points.map((_, i) => (
            <Cell key={i} fill={i % 2 === 0 ? primary : secondary} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
};
