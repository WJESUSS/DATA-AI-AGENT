#!/usr/bin/env python3
"""
DATA AI AGENT — Motor real de Business Intelligence (Pandas, NumPy, SciPy).
Ações:
- overview: detecta colunas (data, métrica, categoria, região), aplica filtros dinâmicos
            (período, categoria, região), calcula KPIs reais, anomalias (IQR / Z-score),
            comparações, tendências, distribuições (histograma / dispersão) e mapa de calor.
- chart:    gera dados reais agregados/transformados para qualquer um dos 8 tipos de gráficos:
            bar | line | pie | scatter | histogram | area | heatmap | comparison
Sem dados fictícios: tudo é calculado sobre o current.csv efetivamente processado.
"""

import argparse
import json
import math
import sys
import warnings
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from scipy import stats as scipy_stats

from data_processor import clean_json_value, normalize_numeric_series, read_current_csv

warnings.filterwarnings("ignore")

REVENUE_HINTS = (
    "faturamento", "receita", "revenue", "valor", "total", "venda", "vendas",
    "preco", "preço", "price", "amount", "sales", "ticket", "lucro", "profit",
    "gross", "net", "gasto", "custo", "cost",
)
REGION_HINTS = (
    "regiao", "região", "region", "estado", "uf", "state", "cidade", "city",
    "pais", "país", "country", "zona", "area", "área", "filial", "unidade",
    "branch", "store", "loja", "municipio", "município", "territorio", "território",
)
CATEGORY_HINTS = (
    "categoria", "category", "produto", "product", "segmento", "segment",
    "departamento", "department", "grupo", "group", "tipo", "type", "linha",
    "canal", "channel", "vendedor", "seller", "cliente", "customer", "status",
    "classe", "class", "marca", "brand",
)
DATE_HINTS = (
    "data", "date", "dt", "periodo", "período", "period", "mes", "mês", "month",
    "ano", "year", "timestamp", "created", "updated", "dia", "day", "competencia",
)


def safe_num(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, 4)
    except Exception:
        return None


def _score_name(col_name: str, hints: Tuple[str, ...]) -> int:
    low = col_name.strip().lower()
    score = 0
    for idx, h in enumerate(hints):
        if low == h:
            score += 100 - idx
        elif h in low:
            score += 40 - min(idx, 20)
    return score


def _classify_columns(df: pd.DataFrame) -> Dict[str, Any]:
    numeric_cols: List[str] = []
    date_cols: List[str] = []
    cat_cols: List[str] = []

    for col in df.columns:
        s = df[col]
        non_null = s.dropna()
        if len(non_null) == 0:
            continue

        # Checa numérica primeiro
        num_s, _ = normalize_numeric_series(s)
        num_ratio = float(num_s.notna().sum()) / max(1, len(non_null))
        if pd.api.types.is_bool_dtype(s):
            cat_cols.append(col)
            continue
        if pd.api.types.is_numeric_dtype(s) or num_ratio >= 0.85:
            # Evita tratar colunas inteiras puramente de ano (ex: 2020..2025) como métrica principal sem sinal
            numeric_cols.append(col)
            if _score_name(col, DATE_HINTS) >= 40 and non_null.nunique() <= 40:
                date_cols.append(col)
            continue

        # Checa data em texto
        sample = non_null.astype(str).head(150)
        parsed = pd.to_datetime(sample, errors="coerce", dayfirst=True)
        dt_ratio = float(parsed.notna().sum()) / max(1, len(sample))
        if pd.api.types.is_datetime64_any_dtype(s) or dt_ratio >= 0.72:
            date_cols.append(col)
            continue

        # Categórica
        cat_cols.append(col)

    # Melhores sugestões automáticas
    metric_col = None
    if numeric_cols:
        scored = sorted(
            numeric_cols,
            key=lambda c: (_score_name(c, REVENUE_HINTS), 1 if df[c].nunique() > 1 else 0),
            reverse=True,
        )
        metric_col = scored[0]

    date_col = None
    if date_cols:
        date_col = sorted(date_cols, key=lambda c: _score_name(c, DATE_HINTS), reverse=True)[0]

    region_col = None
    region_candidates = [c for c in cat_cols if _score_name(c, REGION_HINTS) > 0 and 1 <= df[c].nunique() <= 60]
    if region_candidates:
        region_col = sorted(region_candidates, key=lambda c: _score_name(c, REGION_HINTS), reverse=True)[0]

    category_col = None
    cat_candidates = [c for c in cat_cols if c != region_col and 1 <= df[c].nunique() <= 80]
    if cat_candidates:
        category_col = sorted(
            cat_candidates,
            key=lambda c: (_score_name(c, CATEGORY_HINTS), -abs(df[c].nunique() - 8)),
            reverse=True,
        )[0]
    elif cat_cols:
        fallback = [c for c in cat_cols if c != region_col]
        if fallback:
            category_col = fallback[0]

    return {
        "allColumns": list(df.columns),
        "numericColumns": numeric_cols,
        "dateColumns": date_cols,
        "categoricalColumns": cat_cols,
        "suggestedMetric": metric_col,
        "suggestedDate": date_col,
        "suggestedCategory": category_col,
        "suggestedRegion": region_col,
    }


def _extract_periods(df: pd.DataFrame, date_col: Optional[str]) -> Tuple[pd.Series, List[str]]:
    if not date_col or date_col not in df.columns:
        return pd.Series([None] * len(df), index=df.index), []
    parsed = pd.to_datetime(df[date_col], errors="coerce", dayfirst=True)
    if parsed.notna().sum() == 0:
        # fallback texto (ex: "2024-01", "Jan/2025")
        raw = df[date_col].astype(str).where(df[date_col].notna(), None)
        vals = sorted([str(v) for v in raw.dropna().unique().tolist()])[:120]
        return raw, vals
    # Decide granularidade automaticamente pelo intervalo de datas
    span_days = int((parsed.max() - parsed.min()).days) if parsed.notna().sum() >= 2 else 0
    if span_days > 45:
        periods = parsed.dt.strftime("%Y-%m")
    else:
        periods = parsed.dt.strftime("%Y-%m-%d")
    uniq = sorted([str(v) for v in periods.dropna().unique().tolist()])
    return periods, uniq


def _apply_filters(
    df: pd.DataFrame,
    date_col: Optional[str],
    category_col: Optional[str],
    region_col: Optional[str],
    filters: Dict[str, Any],
) -> Tuple[pd.DataFrame, pd.Series]:
    filtered = df.copy()
    periods, _ = _extract_periods(filtered, date_col)

    period_from = filters.get("periodFrom")
    period_to = filters.get("periodTo")
    if date_col and (period_from or period_to):
        mask = pd.Series(True, index=filtered.index)
        p_str = periods.astype(str)
        has_p = periods.notna()
        if period_from:
            mask &= has_p & (p_str >= str(period_from))
        if period_to:
            mask &= has_p & (p_str <= str(period_to))
        filtered = filtered[mask]
        periods = periods.loc[filtered.index]

    categories = filters.get("categories")
    if category_col and category_col in filtered.columns and isinstance(categories, list) and len(categories) > 0:
        allowed = {str(v) for v in categories}
        mask = filtered[category_col].astype(str).isin(allowed)
        filtered = filtered[mask]
        periods = periods.loc[filtered.index]

    regions = filters.get("regions")
    if region_col and region_col in filtered.columns and isinstance(regions, list) and len(regions) > 0:
        allowed = {str(v) for v in regions}
        mask = filtered[region_col].astype(str).isin(allowed)
        filtered = filtered[mask]
        periods = periods.loc[filtered.index]

    return filtered, periods


def _compute_agg(series: pd.Series, agg: str) -> Optional[float]:
    valid = series.dropna()
    if len(valid) == 0:
        return None
    if agg == "mean":
        return safe_num(valid.mean())
    if agg == "median":
        return safe_num(valid.median())
    if agg == "max":
        return safe_num(valid.max())
    if agg == "min":
        return safe_num(valid.min())
    if agg == "count":
        return safe_num(len(valid))
    return safe_num(valid.sum())


def _build_histogram(series: pd.Series, col_name: str, bins: int = 12) -> Dict[str, Any]:
    num_s, _ = normalize_numeric_series(series)
    valid = num_s.dropna()
    if len(valid) < 2:
        return {"title": f"Distribuição de {col_name}", "chartType": "histogram", "data": [], "primaryLabel": "Frequência"}
    arr = valid.to_numpy(dtype=float)
    n_bins = max(4, min(int(bins or 12), 20))
    if np.min(arr) == np.max(arr):
        return {
            "title": f"Distribuição de {col_name}",
            "chartType": "histogram",
            "primaryLabel": "Frequência",
            "data": [{"label": f"{safe_num(arr[0])}", "primary": int(len(arr)), "binStart": safe_num(arr[0]), "binEnd": safe_num(arr[0])}],
        }
    counts, edges = np.histogram(arr, bins=n_bins)
    points = []
    for i in range(len(counts)):
        lo = round(float(edges[i]), 2)
        hi = round(float(edges[i + 1]), 2)
        points.append({
            "label": f"{lo:g}–{hi:g}",
            "primary": int(counts[i]),
            "binStart": lo,
            "binEnd": hi,
        })
    return {
        "title": f"Histograma — {col_name}",
        "chartType": "histogram",
        "primaryLabel": "Frequência",
        "data": points,
    }


def _build_scatter(df: pd.DataFrame, x_col: str, y_col: str, label_col: Optional[str] = None, max_points: int = 250) -> Dict[str, Any]:
    xs, _ = normalize_numeric_series(df[x_col])
    ys, _ = normalize_numeric_series(df[y_col])
    work = pd.DataFrame({"x": xs, "y": ys})
    if label_col and label_col in df.columns:
        work["lbl"] = df[label_col].astype(str)
    work = work.dropna(subset=["x", "y"])
    if len(work) == 0:
        return {"title": f"Dispersão: {x_col} vs {y_col}", "chartType": "scatter", "xLabel": x_col, "yLabel": y_col, "scatterData": [], "correlation": None}

    corr = None
    if len(work) >= 3 and work["x"].nunique() > 1 and work["y"].nunique() > 1:
        r_val, _ = scipy_stats.pearsonr(work["x"], work["y"])
        corr = safe_num(r_val)

    if len(work) > max_points:
        work = work.sample(n=max_points, random_state=42)

    pts = []
    for _, row in work.iterrows():
        pts.append({
            "x": safe_num(row["x"]) or 0,
            "y": safe_num(row["y"]) or 0,
            "label": str(row["lbl"])[:28] if "lbl" in work.columns else "",
        })
    return {
        "title": f"Dispersão: {x_col} × {y_col}",
        "chartType": "scatter",
        "primaryLabel": y_col,
        "xLabel": x_col,
        "yLabel": y_col,
        "correlation": corr,
        "scatterData": pts,
    }


def _build_heatmap_crosstab(
    df: pd.DataFrame,
    row_col: str,
    col_col: str,
    val_col: Optional[str],
    agg: str = "sum",
    max_rows: int = 10,
    max_cols: int = 10,
) -> Dict[str, Any]:
    work = df.dropna(subset=[row_col, col_col]).copy()
    if len(work) == 0:
        return {"title": f"Mapa de calor: {row_col} × {col_col}", "chartType": "heatmap", "heatmap": {"rows": [], "cols": [], "cells": [], "min": 0, "max": 0, "metricLabel": "Contagem"}}

    top_rows = work[row_col].astype(str).value_counts().head(max_rows).index.tolist()
    top_cols = work[col_col].astype(str).value_counts().head(max_cols).index.tolist()
    work["_r"] = work[row_col].astype(str)
    work["_c"] = work[col_col].astype(str)
    work = work[work["_r"].isin(top_rows) & work["_c"].isin(top_cols)]

    if val_col and val_col in work.columns and agg != "count":
        num_s, _ = normalize_numeric_series(work[val_col])
        work["_v"] = num_s
        agg_fn = agg if agg in ("sum", "mean", "median", "max", "min") else "sum"
        pivot = work.pivot_table(index="_r", columns="_c", values="_v", aggfunc=agg_fn, fill_value=0)
        metric_label = f"{agg_fn}({val_col})"
    else:
        pivot = pd.crosstab(work["_r"], work["_c"])
        metric_label = "Contagem"

    rows_labels = [str(r)[:22] for r in pivot.index.tolist()]
    cols_labels = [str(c)[:18] for c in pivot.columns.tolist()]
    cells = []
    vals: List[float] = []
    for ri, r_orig in enumerate(pivot.index.tolist()):
        for ci, c_orig in enumerate(pivot.columns.tolist()):
            v = safe_num(pivot.loc[r_orig, c_orig]) or 0.0
            vals.append(v)
            cells.append({"row": ri, "col": ci, "rowLabel": rows_labels[ri], "colLabel": cols_labels[ci], "value": v})

    return {
        "title": f"Mapa de calor: {row_col} × {col_col}",
        "chartType": "heatmap",
        "primaryLabel": metric_label,
        "heatmap": {
            "rows": rows_labels,
            "cols": cols_labels,
            "cells": cells,
            "min": safe_num(min(vals)) if vals else 0,
            "max": safe_num(max(vals)) if vals else 0,
            "metricLabel": metric_label,
        },
    }


def _build_correlation_heatmap(df: pd.DataFrame, numeric_cols: List[str]) -> Dict[str, Any]:
    work = pd.DataFrame()
    chosen: List[str] = []
    for col in numeric_cols[:8]:
        num_s, _ = normalize_numeric_series(df[col])
        valid = num_s.dropna()
        if len(valid) >= 3 and valid.nunique() > 1:
            work[col] = num_s
            chosen.append(col)
    if len(chosen) < 2:
        return {"title": "Matriz de correlação", "chartType": "heatmap", "heatmap": {"rows": [], "cols": [], "cells": [], "min": -1, "max": 1, "metricLabel": "Correlação (r)"}}

    corr = work.corr(method="pearson")
    labels = [c[:18] for c in chosen]
    cells = []
    for ri, r_name in enumerate(chosen):
        for ci, c_name in enumerate(chosen):
            v = safe_num(corr.loc[r_name, c_name])
            cells.append({"row": ri, "col": ci, "rowLabel": labels[ri], "colLabel": labels[ci], "value": v if v is not None else 0})
    return {
        "title": "Mapa de calor — Correlação de Pearson",
        "chartType": "heatmap",
        "primaryLabel": "Correlação (r)",
        "heatmap": {
            "rows": labels,
            "cols": labels,
            "cells": cells,
            "min": -1,
            "max": 1,
            "metricLabel": "Correlação (r)",
            "isCorrelation": True,
        },
    }


def _build_comparison(
    df: pd.DataFrame,
    group_col: str,
    compare_col: str,
    metric_col: Optional[str],
    agg: str = "sum",
    max_groups: int = 10,
) -> Dict[str, Any]:
    work = df.dropna(subset=[group_col, compare_col]).copy()
    if len(work) == 0:
        return {"title": f"Comparativo: {group_col} por {compare_col}", "chartType": "comparison", "data": [], "seriesKeys": [], "primaryLabel": metric_col or "Contagem"}

    work["_g"] = work[group_col].astype(str)
    work["_s"] = work[compare_col].astype(str)
    top_groups = work["_g"].value_counts().head(max_groups).index.tolist()
    top_series = work["_s"].value_counts().head(4).index.tolist()
    work = work[work["_g"].isin(top_groups) & work["_s"].isin(top_series)]

    if metric_col and metric_col in work.columns and agg != "count":
        num_s, _ = normalize_numeric_series(work[metric_col])
        work["_v"] = num_s
        agg_fn = agg if agg in ("sum", "mean", "median", "max", "min") else "sum"
        pivot = work.pivot_table(index="_g", columns="_s", values="_v", aggfunc=agg_fn, fill_value=0)
        label = f"{agg_fn}({metric_col})"
    else:
        pivot = pd.crosstab(work["_g"], work["_s"])
        label = "Contagem"

    # Ordena grupos pelo total decrescente
    pivot["_tot"] = pivot.sum(axis=1)
    pivot = pivot.sort_values("_tot", ascending=False).drop(columns=["_tot"])

    series_keys = [str(c)[:22] for c in pivot.columns.tolist()]
    data = []
    for idx, row in pivot.iterrows():
        entry: Dict[str, Any] = {"label": str(idx)[:22]}
        for raw_col, key in zip(pivot.columns.tolist(), series_keys):
            entry[key] = safe_num(row[raw_col]) or 0
        # Mantém primary/secondary para compatibilidade
        if series_keys:
            entry["primary"] = entry[series_keys[0]]
        if len(series_keys) > 1:
            entry["secondary"] = entry[series_keys[1]]
        data.append(entry)

    return {
        "title": f"Comparativo: {label} por {group_col} × {compare_col}",
        "chartType": "comparison",
        "primaryLabel": label,
        "seriesKeys": series_keys,
        "data": data,
    }


def _aggregate_series(
    df: pd.DataFrame,
    group_col: Optional[str],
    metric_col: Optional[str],
    agg: str,
    chart_type: str,
    periods: Optional[pd.Series] = None,
    limit: int = 16,
    sort_by_label: bool = False,
) -> Dict[str, Any]:
    if group_col == "__period__" and periods is not None:
        g_series = periods
        g_label = "Período"
    elif group_col and group_col in df.columns:
        g_series = df[group_col].astype(str).where(df[group_col].notna(), "Não informado")
        g_label = group_col
    else:
        return {"title": "Sem dimensão disponível", "chartType": chart_type, "primaryLabel": "Contagem", "data": []}

    work = pd.DataFrame({"_g": g_series})
    if metric_col and metric_col in df.columns and agg != "count":
        num_s, _ = normalize_numeric_series(df[metric_col])
        work["_v"] = num_s
        work = work.dropna(subset=["_g", "_v"])
        if len(work) == 0:
            return {"title": f"{metric_col} por {g_label}", "chartType": chart_type, "primaryLabel": metric_col, "data": []}
        agg_fn = agg if agg in ("sum", "mean", "median", "max", "min") else "sum"
        grouped = work.groupby("_g")["_v"].agg(agg_fn)
        metric_label = f"{agg_fn}({metric_col})" if agg_fn != "sum" else metric_col
    else:
        work = work.dropna(subset=["_g"])
        grouped = work.groupby("_g").size()
        metric_label = "Registros"

    if sort_by_label:
        grouped = grouped.sort_index().tail(limit)
    else:
        grouped = grouped.sort_values(ascending=False).head(limit)

    points = [{"label": str(k)[:24], "primary": safe_num(v) or 0} for k, v in grouped.items()]
    return {
        "title": f"{metric_label} por {g_label}",
        "chartType": chart_type,
        "primaryLabel": metric_label,
        "data": points,
    }


def _detect_anomalies(df: pd.DataFrame, metric_col: Optional[str], category_col: Optional[str], date_col: Optional[str]) -> Dict[str, Any]:
    if not metric_col or metric_col not in df.columns:
        return {"available": False, "iqrCount": 0, "zScoreCount": 0, "samples": [], "bounds": None}
    num_s, _ = normalize_numeric_series(df[metric_col])
    valid_mask = num_s.notna()
    valid = num_s[valid_mask]
    if len(valid) < 4:
        return {"available": False, "iqrCount": 0, "zScoreCount": 0, "samples": [], "bounds": None}

    arr = valid.to_numpy(dtype=float)
    q1 = float(np.percentile(arr, 25))
    q3 = float(np.percentile(arr, 75))
    iqr = q3 - q1
    lo = q1 - 1.5 * iqr
    hi = q3 + 1.5 * iqr
    std_val = float(np.std(arr, ddof=1))

    iqr_mask = (num_s < lo) | (num_s > hi)
    if std_val > 0:
        z_arr = np.abs(scipy_stats.zscore(arr, ddof=1))
        z_series = pd.Series(z_arr, index=valid.index)
        z_outliers_idx = z_series[z_series > 3.0].index
    else:
        z_series = pd.Series(0.0, index=valid.index)
        z_outliers_idx = valid.iloc[0:0].index

    iqr_df = df.loc[valid_mask & iqr_mask].copy()
    iqr_df["_num_val"] = num_s.loc[iqr_df.index]
    iqr_df["_z"] = z_series.reindex(iqr_df.index).fillna(0.0)
    iqr_df["_dev"] = (iqr_df["_num_val"] - float(np.median(arr))).abs()
    iqr_df = iqr_df.sort_values("_dev", ascending=False).head(8)

    samples = []
    for idx, row in iqr_df.iterrows():
        val = safe_num(row["_num_val"]) or 0
        samples.append({
            "rowIndex": int(idx) + 1 if isinstance(idx, (int, np.integer)) else str(idx),
            "label": str(clean_json_value(row[category_col]))[:28] if category_col and category_col in df.columns else f"Linha {idx}",
            "date": str(clean_json_value(row[date_col]))[:16] if date_col and date_col in df.columns else None,
            "value": val,
            "zScore": safe_num(row["_z"]) or 0,
            "direction": "acima" if val > hi else "abaixo",
        })

    return {
        "available": True,
        "column": metric_col,
        "iqrCount": int((valid_mask & iqr_mask).sum()),
        "zScoreCount": int(len(z_outliers_idx)),
        "bounds": [safe_num(lo), safe_num(hi)],
        "median": safe_num(np.median(arr)),
        "mean": safe_num(np.mean(arr)),
        "std": safe_num(std_val),
        "samples": samples,
    }


def action_overview(df: pd.DataFrame, payload: Dict[str, Any]) -> Dict[str, Any]:
    schema = _classify_columns(df)
    config = payload.get("config") or {}
    filters = payload.get("filters") or {}

    metric_col = config.get("metricCol") if config.get("metricCol") in df.columns else schema["suggestedMetric"]
    date_col = config.get("dateCol") if config.get("dateCol") in df.columns else schema["suggestedDate"]
    category_col = config.get("categoryCol") if config.get("categoryCol") in df.columns else schema["suggestedCategory"]
    region_col = config.get("regionCol") if config.get("regionCol") in df.columns else schema["suggestedRegion"]
    compare_mode = str(config.get("compareMode") or "category")

    # Opções completas de filtro (sobre o dataset inteiro)
    _, all_periods = _extract_periods(df, date_col)
    all_categories = (
        sorted([str(v) for v in df[category_col].dropna().unique().tolist()])[:100]
        if category_col and category_col in df.columns
        else []
    )
    all_regions = (
        sorted([str(v) for v in df[region_col].dropna().unique().tolist()])[:100]
        if region_col and region_col in df.columns
        else []
    )

    filtered, periods = _apply_filters(df, date_col, category_col, region_col, filters)
    total_rows = int(len(df))
    filtered_rows = int(len(filtered))

    # KPIs principais reais
    is_revenue = bool(metric_col and _score_name(metric_col, REVENUE_HINTS) > 0)
    metric_sum = None
    metric_avg = None
    metric_median = None
    metric_max = None
    metric_min = None
    if metric_col and metric_col in filtered.columns and filtered_rows > 0:
        num_s, _ = normalize_numeric_series(filtered[metric_col])
        valid = num_s.dropna()
        if len(valid) > 0:
            metric_sum = safe_num(valid.sum())
            metric_avg = safe_num(valid.mean())
            metric_median = safe_num(valid.median())
            metric_max = safe_num(valid.max())
            metric_min = safe_num(valid.min())

    # Tendência temporal real
    trend_chart = None
    trend_info: Dict[str, Any] = {"available": False}
    if date_col and filtered_rows > 0 and periods.notna().sum() >= 2:
        trend_chart = _aggregate_series(filtered, "__period__", metric_col, "sum" if metric_col else "count", "line", periods=periods, limit=24, sort_by_label=True)
        vals = [float(p["primary"]) for p in trend_chart["data"]]
        if len(vals) >= 2:
            first_v, last_v = vals[0], vals[-1]
            growth_pct = ((last_v - first_v) / abs(first_v) * 100.0) if first_v != 0 else None
            reg = scipy_stats.linregress(np.arange(len(vals)), vals)
            peak_p = max(trend_chart["data"], key=lambda x: x["primary"])
            low_p = min(trend_chart["data"], key=lambda x: x["primary"])
            mean_v = float(np.mean(vals))
            rel_slope = (float(reg.slope) / abs(mean_v)) if mean_v != 0 else 0.0
            direction = "crescimento" if rel_slope > 0.02 else ("queda" if rel_slope < -0.02 else "estabilidade")
            trend_info = {
                "available": True,
                "direction": direction,
                "growthPct": safe_num(growth_pct),
                "slope": safe_num(reg.slope),
                "rValue": safe_num(reg.rvalue),
                "peakPeriod": peak_p,
                "lowestPeriod": low_p,
                "periodsCount": len(vals),
            }

    # Desempenho por categoria & região
    category_chart = (
        _aggregate_series(filtered, category_col, metric_col, "sum" if metric_col else "count", "bar", limit=10)
        if category_col and filtered_rows > 0
        else None
    )
    region_chart = (
        _aggregate_series(filtered, region_col, metric_col, "sum" if metric_col else "count", "pie", limit=6)
        if region_col and filtered_rows > 0
        else None
    )

    top_performer = None
    if category_chart and category_chart["data"]:
        total_cat = sum(p["primary"] for p in category_chart["data"])
        best = category_chart["data"][0]
        top_performer = {
            "dimension": category_col,
            "name": best["label"],
            "value": best["primary"],
            "sharePct": safe_num((best["primary"] / total_cat * 100.0) if total_cat > 0 else None),
        }
    elif region_chart and region_chart["data"]:
        total_reg = sum(p["primary"] for p in region_chart["data"])
        best = region_chart["data"][0]
        top_performer = {
            "dimension": region_col,
            "name": best["label"],
            "value": best["primary"],
            "sharePct": safe_num((best["primary"] / total_reg * 100.0) if total_reg > 0 else None),
        }

    # Anomalias reais (IQR / Z-score)
    anomalies = _detect_anomalies(filtered, metric_col, category_col, date_col)

    # Histograma de distribuição real
    histogram_chart = _build_histogram(filtered[metric_col], metric_col, bins=10) if metric_col and filtered_rows >= 2 else None

    # Dispersão real se houver >= 2 colunas numéricas
    scatter_chart = None
    num_cols = schema["numericColumns"]
    if len(num_cols) >= 2 and filtered_rows >= 2:
        x_sc = next((c for c in num_cols if c != metric_col), num_cols[0])
        y_sc = metric_col if metric_col in num_cols else num_cols[1]
        if x_sc == y_sc:
            y_sc = num_cols[1]
        scatter_chart = _build_scatter(filtered, x_sc, y_sc, label_col=category_col or region_col)

    # Mapa de calor real (Categoria × Região ou Correlação de Pearson)
    heatmap_chart = None
    if category_col and region_col and filtered_rows > 0:
        heatmap_chart = _build_heatmap_crosstab(filtered, category_col, region_col, metric_col, agg="sum" if metric_col else "count")
    elif len(num_cols) >= 2 and filtered_rows >= 3:
        heatmap_chart = _build_correlation_heatmap(filtered, num_cols)
    elif category_col and date_col and filtered_rows > 0 and periods.notna().sum() >= 2:
        tmp = filtered.copy()
        tmp["Período"] = periods
        heatmap_chart = _build_heatmap_crosstab(tmp, category_col, "Período", metric_col, agg="sum" if metric_col else "count")

    # Comparativo real
    comparison_chart = None
    if compare_mode == "region" and region_col and category_col and filtered_rows > 0:
        comparison_chart = _build_comparison(filtered, region_col, category_col, metric_col, agg="sum" if metric_col else "count")
    elif compare_mode == "period" and date_col and category_col and filtered_rows > 0 and periods.notna().sum() >= 2:
        tmp = filtered.copy()
        tmp["Período"] = periods
        comparison_chart = _build_comparison(tmp, "Período", category_col, metric_col, agg="sum" if metric_col else "count")
    elif category_col and region_col and filtered_rows > 0:
        comparison_chart = _build_comparison(filtered, category_col, region_col, metric_col, agg="sum" if metric_col else "count")
    elif category_chart:
        comparison_chart = {
            **category_chart,
            "chartType": "bar",
            "title": f"Ranking por {category_col}",
        }

    # Área acumulada (ou série de volume)
    area_chart = None
    if trend_chart and trend_chart["data"]:
        running = 0.0
        cum_data = []
        for p in trend_chart["data"]:
            running += float(p["primary"])
            cum_data.append({"label": p["label"], "primary": round(running, 2)})
        area_chart = {
            "title": f"Evolução acumulada — {metric_col or 'Registros'}",
            "chartType": "area",
            "primaryLabel": f"Acumulado ({metric_col or 'Registros'})",
            "data": cum_data,
        }

    return {
        "schema": schema,
        "activeConfig": {
            "metricCol": metric_col,
            "dateCol": date_col,
            "categoryCol": category_col,
            "regionCol": region_col,
            "compareMode": compare_mode,
        },
        "filterOptions": {
            "periods": all_periods,
            "categories": all_categories,
            "regions": all_regions,
        },
        "kpis": {
            "totalRows": total_rows,
            "filteredRows": filtered_rows,
            "isRevenueMetric": is_revenue,
            "metricColumn": metric_col,
            "metricSum": metric_sum,
            "metricAvg": metric_avg,
            "metricMedian": metric_median,
            "metricMin": metric_min,
            "metricMax": metric_max,
            "topPerformer": top_performer,
            "trend": trend_info,
            "anomaliesCount": anomalies["iqrCount"],
            "zScoreAnomaliesCount": anomalies["zScoreCount"],
        },
        "anomalies": anomalies,
        "charts": {
            "trend": trend_chart,
            "area": area_chart,
            "categoryBar": category_chart,
            "regionPie": region_chart,
            "comparison": comparison_chart,
            "histogram": histogram_chart,
            "scatter": scatter_chart,
            "heatmap": heatmap_chart,
        },
    }


def action_chart(df: pd.DataFrame, payload: Dict[str, Any]) -> Dict[str, Any]:
    spec = payload.get("spec") or {}
    filters = payload.get("filters") or {}
    schema = _classify_columns(df)

    date_col = filters.get("dateCol") if filters.get("dateCol") in df.columns else schema["suggestedDate"]
    cat_col = filters.get("categoryCol") if filters.get("categoryCol") in df.columns else schema["suggestedCategory"]
    reg_col = filters.get("regionCol") if filters.get("regionCol") in df.columns else schema["suggestedRegion"]

    filtered, periods = _apply_filters(df, date_col, cat_col, reg_col, filters)
    if len(filtered) == 0:
        return {"error": "Nenhum registro corresponde aos filtros atuais."}

    chart_type = str(spec.get("chartType") or "bar").lower()
    if chart_type not in ("bar", "line", "pie", "scatter", "histogram", "area", "heatmap", "comparison"):
        chart_type = "bar"

    x_col = spec.get("xCol")
    y_col = spec.get("yCol")
    series_col = spec.get("seriesCol")
    agg = str(spec.get("agg") or "sum").lower()
    if agg not in ("sum", "mean", "median", "max", "min", "count"):
        agg = "sum"
    limit = max(3, min(int(spec.get("limit") or 12), 24))
    title = str(spec.get("title") or "").strip()[:120]

    # Resolve colunas padrão reais se omitidas
    if chart_type == "histogram":
        col = y_col if y_col in filtered.columns else (x_col if x_col in filtered.columns else schema["suggestedMetric"])
        if not col:
            return {"error": "Nenhuma coluna numérica encontrada para gerar histograma."}
        result = _build_histogram(filtered[col], col, bins=limit)
    elif chart_type == "scatter":
        num_cols = schema["numericColumns"]
        if len(num_cols) < 2:
            return {"error": "São necessárias pelo menos 2 colunas numéricas para um gráfico de dispersão."}
        xc = x_col if x_col in num_cols else num_cols[0]
        yc = y_col if y_col in num_cols and y_col != xc else next((c for c in num_cols if c != xc), num_cols[1])
        result = _build_scatter(filtered, xc, yc, label_col=series_col if series_col in filtered.columns else schema["suggestedCategory"])
    elif chart_type == "heatmap":
        if x_col == "__corr__" or (not x_col and not series_col):
            if len(schema["numericColumns"]) >= 2:
                result = _build_correlation_heatmap(filtered, schema["numericColumns"])
            elif schema["suggestedCategory"] and schema["suggestedRegion"]:
                result = _build_heatmap_crosstab(filtered, schema["suggestedCategory"], schema["suggestedRegion"], schema["suggestedMetric"], agg=agg)
            else:
                return {"error": "São necessárias 2 dimensões categóricas ou 2 colunas numéricas para o mapa de calor."}
        else:
            r_col = x_col if x_col in filtered.columns else schema["suggestedCategory"]
            c_col = series_col if series_col in filtered.columns else schema["suggestedRegion"]
            if not r_col or not c_col or r_col == c_col:
                if len(schema["numericColumns"]) >= 2:
                    result = _build_correlation_heatmap(filtered, schema["numericColumns"])
                else:
                    return {"error": "Selecione duas colunas diferentes para o mapa de calor."}
            else:
                result = _build_heatmap_crosstab(filtered, r_col, c_col, y_col if y_col in filtered.columns else schema["suggestedMetric"], agg=agg)
    elif chart_type == "comparison":
        g_col = x_col if x_col in filtered.columns else schema["suggestedCategory"]
        s_col = series_col if series_col in filtered.columns else schema["suggestedRegion"]
        if not g_col or not s_col or g_col == s_col:
            # fallback automático com período se existir
            if g_col and date_col and periods.notna().sum() >= 2:
                tmp = filtered.copy()
                tmp["Período"] = periods
                result = _build_comparison(tmp, "Período", g_col, y_col if y_col in filtered.columns else schema["suggestedMetric"], agg=agg, max_groups=limit)
            else:
                return {"error": "Selecione uma dimensão principal e uma coluna de comparação diferentes para o gráfico comparativo."}
        else:
            result = _build_comparison(filtered, g_col, s_col, y_col if y_col in filtered.columns else schema["suggestedMetric"], agg=agg, max_groups=limit)
    else:
        # bar | line | area | pie
        if x_col == "__period__" or (chart_type in ("line", "area") and not x_col and date_col):
            result = _aggregate_series(
                filtered,
                "__period__",
                y_col if y_col in filtered.columns else schema["suggestedMetric"],
                agg if (y_col or schema["suggestedMetric"]) else "count",
                chart_type,
                periods=periods,
                limit=limit,
                sort_by_label=True,
            )
        else:
            chosen_x = x_col if x_col in filtered.columns else (schema["suggestedDate"] if chart_type in ("line", "area") else schema["suggestedCategory"] or schema["allColumns"][0])
            sort_lbl = chosen_x in schema["dateColumns"]
            if chosen_x in schema["dateColumns"] and chosen_x == date_col:
                result = _aggregate_series(
                    filtered,
                    "__period__",
                    y_col if y_col in filtered.columns else schema["suggestedMetric"],
                    agg if (y_col or schema["suggestedMetric"]) else "count",
                    chart_type,
                    periods=periods,
                    limit=limit,
                    sort_by_label=True,
                )
            else:
                result = _aggregate_series(
                    filtered,
                    chosen_x,
                    y_col if y_col in filtered.columns else schema["suggestedMetric"],
                    agg if (y_col or schema["suggestedMetric"]) else "count",
                    chart_type,
                    limit=min(limit, 8) if chart_type == "pie" else limit,
                    sort_by_label=sort_lbl,
                )

    if title:
        result["title"] = title
    result["filteredRows"] = int(len(filtered))
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--action", required=True, choices=["overview", "chart"])
    args = parser.parse_args()

    payload = json.loads(sys.stdin.read() or "{}")
    current_csv = payload.get("currentCsv")
    if not current_csv:
        raise ValueError("Caminho da base (currentCsv) não informado.")

    df = read_current_csv(current_csv)
    if args.action == "overview":
        result = action_overview(df, payload)
    else:
        result = action_chart(df, payload)

    if isinstance(result, dict) and result.get("error"):
        print(json.dumps({"ok": False, "error": result["error"]}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)

    print(json.dumps({"ok": True, "result": result}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
