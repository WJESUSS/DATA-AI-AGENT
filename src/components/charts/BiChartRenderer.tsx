import React, { Suspense } from 'react';
import type { BiChartCardProps } from './BiChartCard';
import { BiChartType } from '../../types/platform';

export const BI_COLORS = ['#3478F6', '#8855FF', '#00D9FF', '#20D6A0', '#7651D6', '#5590FF'];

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

const LazyBiChartCard = React.lazy(() =>
  import('./BiChartCard').then((m) => ({ default: m.BiChartCard }))
);

export type { BiChartCardProps };

export const BiChartCard: React.FC<BiChartCardProps> = (props) => (
  <Suspense
    fallback={
      <div
        className="rounded-2xl border border-line bg-fill-subtle/40 animate-pulse"
        style={{ height: props.height ?? 268 }}
        aria-hidden="true"
      />
    }
  >
    <LazyBiChartCard {...props} />
  </Suspense>
);
