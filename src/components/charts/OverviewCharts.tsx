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
import { formatCompactNumber } from '../../utils/formatters';

export interface OverviewEvolutionPoint {
  label: string;
  valor: number;
}

export const OverviewEvolutionChart: React.FC<{ data: OverviewEvolutionPoint[] }> = ({ data }) => (
  <ResponsiveContainer width="100%" height="100%">
    <AreaChart data={data} margin={{ top: 10, right: 12, left: -16, bottom: 0 }} accessibilityLayer>
      <defs>
        <linearGradient id="overviewCyanArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="5%" stopColor="#00D9FF" stopOpacity={0.38} />
          <stop offset="95%" stopColor="#087BFF" stopOpacity={0.02} />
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
        }}
      />
      <Area
        type="monotone"
        dataKey="valor"
        name="Consultas / Valor"
        stroke="#00D9FF"
        strokeWidth={2.6}
        fill="url(#overviewCyanArea)"
        dot={{ r: 3.5, fill: '#00D9FF', stroke: 'var(--chart-dot-stroke)', strokeWidth: 2 }}
        activeDot={{ r: 5.5, fill: 'var(--chart-dot-stroke)', stroke: '#00D9FF', strokeWidth: 2.5 }}
      />
    </AreaChart>
  </ResponsiveContainer>
);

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
        innerRadius={48}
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
          borderColor: 'rgba(139,53,255,0.45)',
          borderRadius: '10px',
          color: 'var(--text-primary)',
          fontSize: '12px',
        }}
      />
    </PieChart>
  </ResponsiveContainer>
);

export const OverviewChatMiniBar: React.FC<{
  points: { label?: string; primary?: number; [key: string]: unknown }[];
}> = ({ points }) => (
  <ResponsiveContainer width="100%" height="100%">
    <BarChart data={points} accessibilityLayer>
      <XAxis dataKey="label" fontSize={10} stroke="#A8B7D0" tickLine={false} axisLine={false} />
      <Bar dataKey="primary" radius={[4, 4, 0, 0]}>
        {points.map((_, i) => (
          <Cell key={i} fill={i % 2 === 0 ? '#087BFF' : '#8B35FF'} />
        ))}
      </Bar>
    </BarChart>
  </ResponsiveContainer>
);
