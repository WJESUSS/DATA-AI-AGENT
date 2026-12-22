import React from 'react';
import { ChartPoint } from '../../types/platform';
import { usePlatform } from '../../context/PlatformContext';
import { formatNumber } from '../../utils/formatters';
import {
  AnalyticsAreaChart,
  AnalyticsBarChart,
  AnalyticsLineChart,
  AnalyticsPieChart,
  DARK_SERIES_COLORS,
  LIGHT_SERIES_COLORS,
} from './AnalyticsCharts';

export interface DataChartProps {
  type: 'area' | 'bar' | 'line' | 'pie';
  data: ChartPoint[];
  primaryLabel?: string;
  secondaryLabel?: string;
  height?: number;
  showLegend?: boolean;
}

export const DataChart: React.FC<DataChartProps> = ({
  type,
  data,
  primaryLabel = 'Valor',
  secondaryLabel,
  height = 250,
  showLegend = false,
}) => {
  const { theme } = usePlatform();
  const colors = theme === 'dark' ? DARK_SERIES_COLORS : LIGHT_SERIES_COLORS;

  if (type === 'pie') {
    const total = data.reduce((acc, d) => acc + (Number(d.primary) || 0), 0);
    return (
      <div className={showLegend ? 'grid grid-cols-1 sm:grid-cols-12 gap-4 items-center' : ''}>
        <div className={showLegend ? 'sm:col-span-6' : ''}>
          <AnalyticsPieChart data={data} height={height} />
        </div>
        {showLegend && (
          <ul className="sm:col-span-6 space-y-2.5 text-xs">
            {data.slice(0, 6).map((item, idx) => {
              const pct = total > 0 ? Math.round((Number(item.primary) / total) * 100) : 0;
              return (
                <li key={item.label} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-ink-muted min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: colors[idx % colors.length] }}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="font-mono font-semibold text-ink tabular-nums shrink-0">
                    {pct}%
                    <span className="ml-1.5 text-ink-subtle font-normal">
                      ({formatNumber(item.primary)})
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {showLegend && (
        <div className="flex flex-wrap items-center gap-5 text-xs text-ink-muted">
          <span className="flex items-center gap-2">
            <span
              className="w-2.5 h-0.5 rounded-full"
              style={{ backgroundColor: type === 'line' ? '#3478F6' : colors[0] }}
            />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span className="flex items-center gap-2">
              <span
                className="w-2.5 h-0.5 rounded-full"
                style={{ backgroundColor: colors[2] }}
              />
              {secondaryLabel}
            </span>
          )}
        </div>
      )}
      {type === 'area' ? (
        <AnalyticsAreaChart
          data={data}
          primaryLabel={primaryLabel}
          secondaryLabel={secondaryLabel}
          height={height}
        />
      ) : type === 'line' ? (
        <AnalyticsLineChart
          data={data}
          primaryLabel={primaryLabel}
          secondaryLabel={secondaryLabel}
          height={height}
        />
      ) : (
        <AnalyticsBarChart
          data={data}
          primaryLabel={primaryLabel}
          secondaryLabel={secondaryLabel}
          height={height}
        />
      )}
    </div>
  );
};
