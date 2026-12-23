#!/usr/bin/env python3
"""
DATA AI AGENT — Motor real de Business Intelligence (Pandas, NumPy, SciPy).
Ações:
- overview: detecta colunas (data, métrica, categoria, região), aplica filtros dinâmicos
            (período, categoria, região), calcula KPIs reais, anomalias (IQR / Z-score),
            comparações, tendências, distribuições (histograma / dispersão) e mapa de calor.
- chart:    gera dados reais agregados/transformados para qualquer um dos 8 tipos de gráficos:
            bar | line | pie | scatter | histogram | area | heatmap | comparison
- decompose: decomposição aritmética da variação entre dois períodos por dimensão
            (contribuição por categoria, efeito volume vs. preço/mix, mix vs. taxa para médias),
            com fechamento exato (soma das contribuições = variação total).
Sem dados fictícios: tudo é calculado sobre o current.csv efetivamente processado.
"""

import argparse
import json
import math
import os
import sys
import warnings
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from scipy import stats as scipy_stats

from data_processor import clean_json_value, compute_profile, normalize_numeric_series, read_current_csv

warnings.filterwarnings("ignore")

_DF_CACHE: Dict[str, Tuple[Tuple[int, int], pd.DataFrame]] = {}
_DF_CACHE_MAX = 4


def load_current_csv_cached(path: str) -> pd.DataFrame:
    try:
        st = os.stat(path)
        sig = (st.st_mtime_ns, st.st_size)
    except OSError:
        return read_current_csv(path)
    entry = _DF_CACHE.get(path)
    if entry and entry[0] == sig:
        return entry[1].copy()
    df = read_current_csv(path)
    while len(_DF_CACHE) >= _DF_CACHE_MAX and path not in _DF_CACHE:
        oldest = next(iter(_DF_CACHE))
        _DF_CACHE.pop(oldest, None)
    _DF_CACHE[path] = (sig, df)
    return df.copy()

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
        parsed = _parse_dates(sample)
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


def _parse_dates(series: pd.Series) -> pd.Series:
    """Interpreta ISO (aaaa-mm-dd) sem dayfirst e formatos BR (dd/mm/aaaa) com dayfirst."""
    sample = series.dropna().astype(str).head(200)
    if len(sample) == 0:
        return pd.to_datetime(series, errors="coerce")
    iso_ratio = float(sample.str.match(r"^\d{4}-\d{2}(-\d{2})?([ T].*)?$").mean())
    dayfirst = iso_ratio < 0.7
    return pd.to_datetime(series, errors="coerce", dayfirst=dayfirst)


def _extract_periods(df: pd.DataFrame, date_col: Optional[str]) -> Tuple[pd.Series, List[str]]:
    if not date_col or date_col not in df.columns:
        return pd.Series([None] * len(df), index=df.index), []
    parsed = _parse_dates(df[date_col])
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


MAX_DIMENSION_UNIQUE = 50
MAX_DIMENSIONS_ANALYZED = 6
MAX_CONTRIBUTIONS_SHOWN = 12


def _category_stats(df: pd.DataFrame, dim: str, metric: Optional[str], agg: str) -> pd.DataFrame:
    """Agrega a métrica por categoria de uma dimensão, usando apenas linhas válidas."""
    work = pd.DataFrame(index=df.index)
    src = df
    if metric and metric in df.columns and agg != "count":
        num_s, _ = normalize_numeric_series(df[metric])
        work["_v"] = num_s
        work = work.dropna(subset=["_v"])
        src = df.loc[work.index]
    else:
        work["_v"] = 1.0
    work["_g"] = src[dim].astype(str).where(src[dim].notna(), "(Não informado)")

    grouped = work.groupby("_g")["_v"]
    if agg == "mean":
        stats = grouped.agg(["mean", "size", "sum"])
        stats.columns = ["mean", "n", "sum"]
        return stats
    stats = grouped.agg(["sum", "size"])
    stats.columns = ["sum", "n"]
    stats["mean"] = stats.apply(lambda r: (r["sum"] / r["n"]) if r["n"] else None, axis=1)
    return stats


def _volume_by_category(df: pd.DataFrame, dim: str, volume_col: Optional[str]) -> pd.Series:
    if not volume_col or volume_col not in df.columns:
        return pd.Series(dtype=float)
    num_s, _ = normalize_numeric_series(df[volume_col])
    work = pd.DataFrame({"_g": df[dim].astype(str).where(df[dim].notna(), "(Não informado)"), "_v": num_s})
    work = work.dropna(subset=["_v"])
    return work.groupby("_g")["_v"].sum()


def _decompose_dimension(
    base_df: pd.DataFrame,
    target_df: pd.DataFrame,
    dim: str,
    metric: Optional[str],
    agg: str,
    volume_col: Optional[str] = None,
) -> Dict[str, Any]:
    """Contribuição por categoria; fecha exatamente com a variação total da agregação."""
    b = _category_stats(base_df, dim, metric, agg)
    t = _category_stats(target_df, dim, metric, agg)

    base_n = float(b["n"].sum())
    target_n = float(t["n"].sum())
    if agg == "mean":
        base_total = float(b["sum"].sum() / base_n) if base_n else 0.0
        target_total = float(t["sum"].sum() / target_n) if target_n else 0.0
    else:
        base_total = float(b["sum"].sum())
        target_total = float(t["sum"].sum())

    labels = sorted({str(x) for x in b.index} | {str(x) for x in t.index})
    volume_base = _volume_by_category(base_df, dim, volume_col) if agg == "sum" else pd.Series(dtype=float)
    volume_target = _volume_by_category(target_df, dim, volume_col) if agg == "sum" else pd.Series(dtype=float)
    base_volume_total = float(volume_base.sum()) if len(volume_base) else 0.0
    target_volume_total = float(volume_target.sum()) if len(volume_target) else 0.0
    ref_price_base = (base_total / base_volume_total) if base_volume_total else 0.0
    ref_price_target = (target_total / target_volume_total) if target_volume_total else 0.0

    items: List[Dict[str, Any]] = []
    for label in labels:
        b_row = b.loc[label] if label in b.index else None
        t_row = t.loc[label] if label in t.index else None
        b_sum = float(b_row["sum"]) if b_row is not None else 0.0
        t_sum = float(t_row["sum"]) if t_row is not None else 0.0
        b_n = float(b_row["n"]) if b_row is not None else 0.0
        t_n = float(t_row["n"]) if t_row is not None else 0.0
        b_mean = float(b_row["mean"]) if b_row is not None and pd.notna(b_row["mean"]) else None
        t_mean = float(t_row["mean"]) if t_row is not None and pd.notna(t_row["mean"]) else None

        item: Dict[str, Any] = {
            "label": label[:48],
            "baseValue": safe_num(b_sum),
            "targetValue": safe_num(t_sum),
            "baseRows": int(b_n),
            "targetRows": int(t_n),
            "baseMean": safe_num(b_mean) if b_mean is not None else None,
            "targetMean": safe_num(t_mean) if t_mean is not None else None,
            "_raw": 0.0,
        }

        if agg == "mean":
            w_b = (b_n / base_n) if base_n else 0.0
            w_t = (t_n / target_n) if target_n else 0.0
            m_b_ref = b_mean if b_mean is not None else base_total
            m_t_ref = t_mean if t_mean is not None else target_total
            mix = (w_t - w_b) * m_b_ref
            rate = w_b * (m_t_ref - m_b_ref)
            interaction = (w_t - w_b) * (m_t_ref - m_b_ref)
            delta = w_t * (t_mean or 0.0) - w_b * (b_mean or 0.0)
            item.update({
                "baseSharePct": safe_num(w_b * 100.0),
                "targetSharePct": safe_num(w_t * 100.0),
                "mixEffect": safe_num(mix),
                "rateEffect": safe_num(rate),
                "interactionEffect": safe_num(interaction),
            })
            item["_raw"] = delta
        else:
            delta = t_sum - b_sum
            item["_raw"] = delta
            if agg == "sum" and volume_col and len(volume_base) + len(volume_target) > 0:
                v_b = float(volume_base.get(label, 0.0))
                v_t = float(volume_target.get(label, 0.0))
                p_b = (b_sum / v_b) if v_b else ref_price_base
                p_t = (t_sum / v_t) if v_t else ref_price_target
                volume_effect = (v_t - v_b) * p_b
                price_effect = v_t * (p_t - p_b)
                item.update({
                    "baseVolume": safe_num(v_b),
                    "targetVolume": safe_num(v_t),
                    "baseUnitValue": safe_num(p_b),
                    "targetUnitValue": safe_num(p_t),
                    "volumeEffect": safe_num(volume_effect),
                    "priceEffect": safe_num(price_effect),
                })

        item["delta"] = safe_num(delta)
        if base_total != 0:
            item["deltaPctOfBase"] = safe_num(delta / abs(base_total) * 100.0)
        items.append(item)

    items.sort(key=lambda x: abs(x["_raw"]), reverse=True)
    raw_sum = float(sum(x["_raw"] for x in items))
    raw_delta = target_total - base_total
    abs_total = float(sum(abs(x["_raw"]) for x in items))
    for x in items:
        x["absSharePct"] = safe_num((abs(x["_raw"]) / abs_total * 100.0) if abs_total else 0.0)
        x.pop("_raw", None)

    tolerance = max(1e-6, abs(raw_delta) * 1e-9)
    return {
        "dimension": dim,
        "aggregationLabel": f"{agg}({metric or 'registros'})",
        "baseTotal": safe_num(base_total),
        "targetTotal": safe_num(target_total),
        "delta": safe_num(raw_delta),
        "deltaPct": safe_num((raw_delta / abs(base_total) * 100.0) if base_total else None),
        "baseRows": int(base_n),
        "targetRows": int(target_n),
        "contributions": items,
        "closure": {
            "delta": safe_num(raw_delta),
            "sumContributions": safe_num(raw_sum),
            "residual": safe_num(raw_delta - raw_sum),
            "tolerance": tolerance,
            "closes": abs(raw_delta - raw_sum) <= tolerance,
        },
        "_rawDelta": raw_delta,
        "_rawItems": [{"label": x["label"], "value": x["delta"] or 0.0} for x in items],
    }


def _waterfall_from_items(
    items: List[Dict[str, Any]],
    base_total: float,
    target_total: float,
    shown: int = 8,
) -> List[Dict[str, Any]]:
    ordered = sorted(items, key=lambda x: abs(x["value"]), reverse=True)
    head = [{"label": x["label"], "value": float(x["value"]), "categories": None} for x in ordered[:shown]]
    rest = ordered[shown:]
    if rest:
        head.append({
            "label": f"Outros ({len(rest)})",
            "value": float(sum(x["value"] for x in rest)),
            "categories": [x["label"] for x in rest],
        })
    if head:
        residual = target_total - (base_total + sum(x["value"] for x in head))
        head[-1]["value"] += residual
        head[-1]["value"] = round(head[-1]["value"], 4)

    data: List[Dict[str, Any]] = []
    cumulative = base_total
    for entry in head:
        start = cumulative
        cumulative = round(cumulative + entry["value"], 4)
        data.append({
            "label": entry["label"],
            "value": round(entry["value"], 4),
            "start": safe_num(start),
            "end": safe_num(cumulative),
            "type": "increase" if entry["value"] > 0 else ("decrease" if entry["value"] < 0 else "neutral"),
            "categories": entry["categories"],
        })
    data.append({
        "label": "Resultado",
        "value": safe_num(target_total),
        "start": 0,
        "end": safe_num(target_total),
        "type": "total",
        "categories": None,
    })
    return data


def action_decompose(df: pd.DataFrame, payload: Dict[str, Any]) -> Dict[str, Any]:
    config = payload.get("config") or {}
    filters = payload.get("filters") or {}
    target_period = payload.get("targetPeriod")
    comparison_period = payload.get("comparisonPeriod")

    schema = _classify_columns(df)
    metric_col = config.get("metricCol") if config.get("metricCol") in df.columns else schema["suggestedMetric"]
    date_col = config.get("dateCol") if config.get("dateCol") in df.columns else schema["suggestedDate"]
    if not date_col or date_col not in df.columns:
        return {"error": "A decomposição da variação exige uma coluna de data/período na base."}

    agg = str(config.get("agg") or ("sum" if metric_col else "count")).lower()
    if agg not in ("sum", "count", "mean"):
        return {"error": f"Agregação '{agg}' não suportada na decomposição. Use sum, count ou mean."}
    volume_col = config.get("volumeCol") if config.get("volumeCol") in df.columns else None

    periods, all_periods = _extract_periods(df, date_col)
    if len(all_periods) < 2:
        return {"error": "É necessário pelo menos dois períodos distintos para comparar a variação."}
    if not target_period or not comparison_period:
        return {"error": "Informe os períodos alvo e de comparação.", "availablePeriods": all_periods}
    target_period = str(target_period)
    comparison_period = str(comparison_period)
    if target_period == comparison_period:
        return {"error": "Os períodos alvo e de comparação precisam ser diferentes.", "availablePeriods": all_periods}

    category_col = config.get("categoryCol") if config.get("categoryCol") in df.columns else schema["suggestedCategory"]
    region_col = config.get("regionCol") if config.get("regionCol") in df.columns else schema["suggestedRegion"]
    filtered, filtered_periods = _apply_filters(
        df,
        date_col,
        category_col,
        region_col,
        {k: v for k, v in filters.items() if k not in ("periodFrom", "periodTo")},
    )

    period_text = filtered_periods.astype(str)

    def period_mask(label: str) -> pd.Series:
        exact = period_text == label
        if bool(exact.any()):
            return exact
        return period_text.str.startswith(label + "-")

    for label in (target_period, comparison_period):
        if not bool(period_mask(label).any()):
            return {"error": f"Período '{label}' não encontrado na base.", "availablePeriods": all_periods}
    target_mask = period_mask(target_period)
    base_mask = period_mask(comparison_period)
    if bool((target_mask & base_mask).any()):
        return {
            "error": "Os períodos informados se sobrepõem (um é prefixo do outro). Use períodos distintos.",
            "availablePeriods": all_periods,
        }
    target_df = filtered[target_mask]
    base_df = filtered[base_mask]
    if len(target_df) == 0 or len(base_df) == 0:
        return {
            "error": "Um dos períodos ficou sem registros após os filtros ativos.",
            "availablePeriods": all_periods,
        }

    requested_dim = config.get("dimensionCol") if config.get("dimensionCol") in df.columns else None
    candidates: List[str] = []
    for col in ([requested_dim] if requested_dim else []) + [category_col, region_col] + schema["categoricalColumns"]:
        if col and col in df.columns and col not in candidates:
            candidates.append(col)

    analyzed: List[Dict[str, Any]] = []
    skipped: List[Dict[str, Any]] = []
    best: Optional[Dict[str, Any]] = None
    locked = False
    for dim in candidates[:MAX_DIMENSIONS_ANALYZED]:
        uniq = int(filtered[dim].astype(str).nunique(dropna=True))
        if uniq < 2:
            skipped.append({"dimension": dim, "reason": "sem variação (0 ou 1 valor distinto)"})
            continue
        if uniq > MAX_DIMENSION_UNIQUE:
            skipped.append({
                "dimension": dim,
                "reason": f"muitos valores únicos ({uniq} > {MAX_DIMENSION_UNIQUE}); decompor por registro não agregaria",
            })
            continue
        result = _decompose_dimension(base_df, target_df, dim, metric_col, agg, volume_col)
        top = result["contributions"][0] if result["contributions"] else None
        abs_total = sum(abs(c["delta"] or 0.0) for c in result["contributions"])
        concentration = (
            safe_num(abs(top["delta"] or 0.0) / abs_total * 100.0) if top and abs_total else None
        )
        summary = {
            "dimension": dim,
            "categories": len(result["contributions"]),
            "topContributor": {
                "label": top["label"],
                "delta": top["delta"],
                "absSharePct": top["absSharePct"],
            } if top else None,
            "concentrationPct": concentration,
            "closes": result["closure"]["closes"],
        }
        analyzed.append(summary)
        if requested_dim and dim == requested_dim:
            best = result
            locked = True
        elif not locked and (
            best is None
            or (
                concentration is not None
                and (best.get("_concentration") is None or concentration > best["_concentration"])
            )
        ):
            result["_concentration"] = concentration
            best = result
    analyzed.sort(key=lambda x: (x["concentrationPct"] or 0.0), reverse=True)

    if best is None:
        return {
            "error": "Nenhuma dimensão categórica adequada foi encontrada para decompor a variação.",
            "skippedDimensions": skipped,
        }

    raw_items = best["_rawItems"]
    waterfall = _waterfall_from_items(raw_items, best["baseTotal"] or 0.0, best["targetTotal"] or 0.0)
    shown = best["contributions"][:MAX_CONTRIBUTIONS_SHOWN]
    table_rows = []
    for c in shown:
        row: List[Any] = [c["label"], c["baseValue"], c["targetValue"], c["delta"], c["absSharePct"]]
        if agg == "mean":
            row.extend([c["mixEffect"], c["rateEffect"], c["interactionEffect"]])
        elif volume_col:
            row.extend([c["volumeEffect"], c["priceEffect"]])
        table_rows.append(row)
    table_columns = ["Categoria", "Período base", "Período alvo", "Contribuição", "% |contribuição|"]
    if agg == "mean":
        table_columns.extend(["Efeito mix", "Efeito taxa", "Interação"])
    elif volume_col:
        table_columns.extend([f"Efeito volume ({volume_col})", "Efeito preço/mix"])

    caveats = [
        "A decomposição mede contribuição aritmética/associação entre categorias e a variação observada; não é prova de causalidade.",
        "As contribuições fecham com a variação total por construção; categorias ausentes em um período entram como zero.",
    ]
    if agg == "mean":
        caveats.append(
            "Para médias, o efeito mix vem da mudança no peso de cada categoria, o efeito taxa da mudança na média interna, e a interação do produto entre ambos. Categorias que aparecem/desaparecem usam a média do período como referência."
        )
    if volume_col and agg == "sum":
        caveats.append(
            f"O efeito volume usa a variação de '{volume_col}' e o efeito preço/mix usa o valor unitário médio implícito; o segundo ainda absorve mudanças de composição interna da categoria."
        )
    if skipped:
        caveats.append("Dimensões listadas em skippedDimensions não foram analisadas por falta de variação, excesso de valores únicos ou ausência de dados.")

    dimension_result = {k: v for k, v in best.items() if not k.startswith("_")}
    return {
        "metric": metric_col or "registros",
        "agg": agg,
        "volumeColumn": volume_col,
        "dateColumn": date_col,
        "comparisonPeriod": comparison_period,
        "targetPeriod": target_period,
        "availablePeriods": all_periods,
        "filtersApplied": {k: v for k, v in filters.items() if k not in ("periodFrom", "periodTo")},
        "dimensionSummaries": analyzed,
        "skippedDimensions": skipped,
        "dimension": dimension_result["dimension"],
        "aggregationLabel": dimension_result["aggregationLabel"],
        "baseTotal": dimension_result["baseTotal"],
        "targetTotal": dimension_result["targetTotal"],
        "delta": dimension_result["delta"],
        "deltaPct": dimension_result["deltaPct"],
        "baseRows": dimension_result["baseRows"],
        "targetRows": dimension_result["targetRows"],
        "contributions": shown,
        "otherContributionsCount": max(0, len(best["contributions"]) - len(shown)),
        "closure": dimension_result["closure"],
        "waterfall": waterfall,
        "chart": {
            "title": f"Por que variou? {metric_col or 'registros'} ({comparison_period} → {target_period})",
            "chartType": "waterfall",
            "primaryLabel": metric_col or "registros",
            "data": waterfall,
        },
        "table": {
            "title": f"Contribuição por {dimension_result['dimension']}",
            "columns": table_columns,
            "rows": table_rows,
        },
        "caveats": caveats,
    }


def _fmt_num(v: Any) -> str:
    n = safe_num(v)
    if n is None:
        return "—"
    if abs(n - round(n)) < 1e-9:
        return f"{int(round(n)):,}".replace(",", ".")
    return f"{n:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def action_insights(df: pd.DataFrame, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Bateria determinística de fatos; a narrativa só usa números calculados aqui."""
    config = payload.get("config") or {}
    filters = payload.get("filters") or {}
    schema = _classify_columns(df)

    metric_col = config.get("metricCol") if config.get("metricCol") in df.columns else schema["suggestedMetric"]
    date_col = config.get("dateCol") if config.get("dateCol") in df.columns else schema["suggestedDate"]
    category_col = config.get("categoryCol") if config.get("categoryCol") in df.columns else schema["suggestedCategory"]
    region_col = config.get("regionCol") if config.get("regionCol") in df.columns else schema["suggestedRegion"]

    filtered, periods = _apply_filters(df, date_col, category_col, region_col, filters)
    metric_label = metric_col or "registros"

    insights: List[Dict[str, Any]] = []
    limitations: List[str] = []

    def add_insight(insight_id: str, category: str, severity: str, title: str, statement: str,
                    facts: Dict[str, Any], evidence: Dict[str, Any]) -> None:
        insights.append({
            "id": insight_id,
            "category": category,
            "severity": severity,
            "title": title,
            "statement": statement,
            "facts": facts,
            "evidence": evidence,
        })

    # 1. Qualidade dos dados
    profile = compute_profile(filtered)
    null_pct = float(profile.get("nullPercent") or 0.0)
    dup_count = int(profile.get("duplicateRowCount") or 0)
    quality_severity = "attention" if (null_pct > 5.0 or dup_count > 0) else "positive"
    add_insight(
        "quality",
        "qualidade",
        quality_severity,
        "Qualidade da base",
        f"A base filtrada tem {_fmt_num(profile['rowCount'])} registros, {_fmt_num(null_pct)}% de nulos "
        f"e {_fmt_num(dup_count)} linha(s) duplicada(s); score de qualidade {_fmt_num(profile.get('qualityScore'))}.",
        {
            "rowCount": profile["rowCount"],
            "columnCount": profile["columnCount"],
            "nullPercent": safe_num(null_pct),
            "duplicateRowCount": dup_count,
            "qualityScore": safe_num(profile.get("qualityScore")),
        },
        {
            "method": "compute_profile(df) do data_processor",
            "columns": list(df.columns),
            "rowsConsidered": int(len(filtered)),
        },
    )

    # 2. Variação temporal relevante
    trend_series: Optional[pd.Series] = None
    if date_col and len(filtered) > 0 and periods.notna().sum() >= 2:
        work = pd.DataFrame({"_p": periods})
        if metric_col and metric_col in filtered.columns:
            num_s, _ = normalize_numeric_series(filtered[metric_col])
            work["_v"] = num_s
            work = work.dropna(subset=["_v"])
            trend_series = work.groupby("_p")["_v"].sum().sort_index()
        else:
            trend_series = work.groupby("_p").size().sort_index()
    if trend_series is not None and len(trend_series) >= 2:
        vals = trend_series.astype(float)
        first_p, last_p = str(vals.index[0]), str(vals.index[-1])
        first_v, last_v = float(vals.iloc[0]), float(vals.iloc[-1])
        delta = last_v - first_v
        delta_pct = (delta / abs(first_v) * 100.0) if first_v else None
        prev_v = float(vals.iloc[-2])
        last_delta = last_v - prev_v
        last_delta_pct = (last_delta / abs(prev_v) * 100.0) if prev_v else None
        peak_p = str(vals.idxmax())
        low_p = str(vals.idxmin())
        severity = "attention" if delta < 0 else "positive"
        statement = (
            f"{metric_label} foi de {_fmt_num(first_v)} em {first_p} para {_fmt_num(last_v)} em {last_p}"
            f" ({'+' if delta >= 0 else ''}{_fmt_num(delta)}"
            + (f", {_fmt_num(delta_pct)}%" if delta_pct is not None else "")
            + f"). Pico em {peak_p} ({_fmt_num(vals.max())}), vale em {low_p} ({_fmt_num(vals.min())})."
        )
        add_insight(
            "variation",
            "variação",
            severity,
            "Variação do período",
            statement,
            {
                "firstPeriod": first_p,
                "firstValue": safe_num(first_v),
                "lastPeriod": last_p,
                "lastValue": safe_num(last_v),
                "delta": safe_num(delta),
                "deltaPct": safe_num(delta_pct),
                "lastPeriodDelta": safe_num(last_delta),
                "lastPeriodDeltaPct": safe_num(last_delta_pct),
                "peakPeriod": peak_p,
                "peakValue": safe_num(vals.max()),
                "lowPeriod": low_p,
                "lowValue": safe_num(vals.min()),
                "periodsCount": int(len(vals)),
            },
            {
                "method": "soma (ou contagem) da métrica por período e diferenças de primeira/última observação",
                "metric": metric_col,
                "dateColumn": date_col,
                "periods": [str(p) for p in vals.index.tolist()],
            },
        )
    elif date_col:
        limitations.append("Há menos de dois períodos válidos: não foi possível avaliar variação temporal.")
    else:
        limitations.append("Sem coluna de data detectada: variação, sazonalidade e série temporal não foram avaliadas.")

    # 3. Outliers (IQR / Z-score)
    anomalies = _detect_anomalies(filtered, metric_col, category_col, date_col)
    if anomalies.get("available") and (anomalies["iqrCount"] > 0 or anomalies["zScoreCount"] > 0):
        samples = anomalies.get("samples") or []
        top_sample = samples[0] if samples else None
        add_insight(
            "outliers",
            "anomalias",
            "attention" if anomalies["iqrCount"] > 0 else "info",
            "Valores fora do padrão",
            f"{_fmt_num(anomalies['iqrCount'])} registro(s) fora dos limites IQR "
            f"[{_fmt_num(anomalies['bounds'][0])}; {_fmt_num(anomalies['bounds'][1])}] e "
            f"{_fmt_num(anomalies['zScoreCount'])} com |Z-score| > 3 em {metric_label}."
            + (f" Maior desvio: {top_sample['label']} = {_fmt_num(top_sample['value'])}." if top_sample else ""),
            {
                "iqrCount": anomalies["iqrCount"],
                "zScoreCount": anomalies["zScoreCount"],
                "bounds": anomalies["bounds"],
                "median": anomalies.get("median"),
                "mean": anomalies.get("mean"),
                "std": anomalies.get("std"),
                "samples": samples[:5],
            },
            {
                "method": "regra IQR (1.5x) e Z-score absoluto > 3 sobre a métrica",
                "metric": metric_col,
                "rowsConsidered": int(len(filtered)),
            },
        )
    elif metric_col:
        limitations.append("Nenhuma anomalia estatística relevante foi encontrada (IQR/Z-score).")

    # 4. Concentração (top categoria / região)
    conc_col = category_col or region_col
    if conc_col and len(filtered) >= 2 and filtered[conc_col].astype(str).nunique(dropna=True) >= 2:
        stats = _category_stats(filtered, conc_col, metric_col, "sum" if metric_col else "count")
        total = float(stats["sum"].sum())
        if total != 0:
            shares = (stats["sum"] / total).sort_values(ascending=False)
            top_label = str(shares.index[0])
            top_share = float(shares.iloc[0])
            hhi = float((shares ** 2).sum())
            concentration = "alta" if hhi >= 0.25 else ("moderada" if hhi >= 0.15 else "baixa")
            add_insight(
                "concentration",
                "concentração",
                "attention" if hhi >= 0.25 else "info",
                "Concentração do resultado",
                f"{top_label} responde por {_fmt_num(top_share * 100.0)}% de {metric_label}; "
                f"índice HHI = {_fmt_num(hhi)} (concentração {concentration}) em {conc_col}.",
                {
                    "dimension": conc_col,
                    "topLabel": top_label,
                    "topSharePct": safe_num(top_share * 100.0),
                    "hhi": safe_num(hhi),
                    "concentrationLevel": concentration,
                    "categories": [
                        {"label": str(k), "value": safe_num(v), "sharePct": safe_num(v / total * 100.0)}
                        for k, v in stats["sum"].sort_values(ascending=False).head(8).items()
                    ],
                },
                {
                    "method": "participação por categoria e HHI (soma dos quadrados das participações)",
                    "dimension": conc_col,
                    "metric": metric_col,
                },
            )
    else:
        limitations.append("Sem dimensão categórica com variação: concentração não foi avaliada.")

    # 5. Correlação mais forte entre colunas numéricas
    corr_numeric: List[str] = []
    corr_frame = pd.DataFrame()
    for col in schema["numericColumns"][:8]:
        num_s, _ = normalize_numeric_series(filtered[col])
        if num_s.notna().sum() >= 10 and num_s.nunique() > 1:
            corr_frame[col] = num_s
            corr_numeric.append(col)
    if len(corr_numeric) >= 2:
        corr = corr_frame.corr(method="pearson")
        best_pair: Optional[Tuple[str, str, float]] = None
        for i in range(len(corr_numeric)):
            for j in range(i + 1, len(corr_numeric)):
                a, b = corr_numeric[i], corr_numeric[j]
                r = corr.loc[a, b]
                if pd.isna(r):
                    continue
                if best_pair is None or abs(float(r)) > abs(best_pair[2]):
                    best_pair = (a, b, float(r))
        if best_pair and abs(best_pair[2]) >= 0.5:
            a, b, r = best_pair
            add_insight(
                "correlation",
                "correlação",
                "info",
                "Associação entre variáveis",
                f"Correlação de Pearson entre {a} e {b}: r = {_fmt_num(r)} "
                f"({ 'positiva' if r > 0 else 'negativa'}, |r| = {_fmt_num(abs(r))}). "
                "Associação não implica causalidade.",
                {"columnA": a, "columnB": b, "pearsonR": safe_num(r), "absR": safe_num(abs(r))},
                {
                    "method": "coeficiente de Pearson pareado (linhas com ambos os valores)",
                    "columns": [a, b],
                    "pairsConsidered": len(corr_numeric),
                },
            )
        elif best_pair:
            limitations.append(
                f"A maior correlação encontrada foi |r| = {_fmt_num(abs(best_pair[2]))} ({best_pair[0]} × {best_pair[1]}), abaixo do limiar de relevância 0,5."
            )
    else:
        limitations.append("Menos de duas colunas numéricas com dados suficientes: correlação não foi avaliada.")

    # 6. Sazonalidade (mês do ano) só com histórico suficiente
    if date_col and metric_col and len(filtered) > 0:
        parsed = _parse_dates(filtered[date_col])
        valid = parsed.notna()
        if valid.sum() > 0:
            work = pd.DataFrame({"_dt": parsed[valid]})
            num_s, _ = normalize_numeric_series(filtered.loc[valid, metric_col])
            work["_v"] = num_s
            work = work.dropna(subset=["_v"])
            monthly = work.groupby(work["_dt"].dt.to_period("M"))["_v"].sum()
            if len(monthly) >= 18:
                by_month = monthly.groupby(monthly.index.month).agg(["mean", "count"])
                overall = float(monthly.mean())
                ss_total = float(((monthly - overall) ** 2).sum())
                ss_between = float(
                    sum(int(row["count"]) * (float(row["mean"]) - overall) ** 2 for _, row in by_month.iterrows())
                )
                strength = (ss_between / ss_total) if ss_total > 0 else 0.0
                best_month = int(by_month["mean"].idxmax())
                worst_month = int(by_month["mean"].idxmin())
                if strength >= 0.3:
                    add_insight(
                        "seasonality",
                        "sazonalidade",
                        "info",
                        "Padrão sazonal",
                        f"O mês do ano explica {_fmt_num(strength * 100.0)}% da variação mensal de {metric_label} "
                        f"(média histórica). Melhor mês: {best_month:02d} ({_fmt_num(by_month.loc[best_month, 'mean'])}); "
                        f"pior mês: {worst_month:02d} ({_fmt_num(by_month.loc[worst_month, 'mean'])}).",
                        {
                            "monthsAnalyzed": int(len(monthly)),
                            "strength": safe_num(strength),
                            "bestMonth": best_month,
                            "bestMonthMean": safe_num(by_month.loc[best_month, "mean"]),
                            "worstMonth": worst_month,
                            "worstMonthMean": safe_num(by_month.loc[worst_month, "mean"]),
                            "monthlyMeans": [
                                {"month": int(m), "mean": safe_num(by_month.loc[m, "mean"]), "years": int(by_month.loc[m, "count"])}
                                for m in sorted(by_month.index.tolist())
                            ],
                        },
                        {
                            "method": "agregação mensal e decomposição da variância pela média de cada mês do ano",
                            "metric": metric_col,
                            "dateColumn": date_col,
                            "monthsAnalyzed": int(len(monthly)),
                        },
                    )
                else:
                    limitations.append(
                        f"Há {len(monthly)} meses de histórico, mas o padrão sazonal é fraco (força {_fmt_num(strength * 100.0)}% < 30%)."
                    )
            else:
                limitations.append(
                    f"Sazonalidade exige pelo menos 18 meses de histórico mensal; há {len(monthly)}."
                )

    # 5 perguntas sugeridas ancoradas no schema real e nos insights encontrados
    found = {i["id"] for i in insights}
    candidates: List[Dict[str, Any]] = []
    if "variation" in found:
        v = next(i for i in insights if i["id"] == "variation")["facts"]
        candidates.append({
            "question": f"O que mais contribuiu para a variação de {metric_label} entre {v['firstPeriod']} e {v['lastPeriod']}?",
            "anchors": {"columns": [c for c in [metric_col, date_col] if c], "insightId": "variation"},
        })
    if "concentration" in found:
        c = next(i for i in insights if i["id"] == "concentration")["facts"]
        candidates.append({
            "question": f"{c['topLabel']} concentra {_fmt_num(c['topSharePct'])}% de {metric_label}. Como ela evoluiu no período?",
            "anchors": {"columns": [c["dimension"], metric_col] if metric_col else [c["dimension"]], "insightId": "concentration"},
        })
    if "outliers" in found:
        candidates.append({
            "question": f"Quais registros estão fora do padrão em {metric_label} e o que eles têm em comum?",
            "anchors": {"columns": [c for c in [metric_col, category_col, date_col] if c], "insightId": "outliers"},
        })
    if "correlation" in found:
        c = next(i for i in insights if i["id"] == "correlation")["facts"]
        candidates.append({
            "question": f"Existe relação entre {c['columnA']} e {c['columnB']}? Mostre a dispersão.",
            "anchors": {"columns": [c["columnA"], c["columnB"]], "insightId": "correlation"},
        })
    if "seasonality" in found:
        candidates.append({
            "question": f"{metric_label} tem sazonalidade? Compare o mesmo mês entre anos.",
            "anchors": {"columns": [c for c in [metric_col, date_col] if c], "insightId": "seasonality"},
        })
    if category_col:
        candidates.append({
            "question": f"Como {metric_label} se distribui por {category_col}?",
            "anchors": {"columns": [category_col] + ([metric_col] if metric_col else [])},
        })
    if region_col:
        candidates.append({
            "question": f"Qual é o desempenho de {metric_label} por {region_col}?",
            "anchors": {"columns": [region_col] + ([metric_col] if metric_col else [])},
        })
    if "quality" in found:
        candidates.append({
            "question": "Quais colunas têm mais nulos ou inconsistências e como tratá-las?",
            "anchors": {"columns": list(df.columns)[:8], "insightId": "quality"},
        })
    seen_q: set = set()
    suggested: List[Dict[str, Any]] = []
    for cand in candidates:
        if cand["question"] in seen_q:
            continue
        seen_q.add(cand["question"])
        suggested.append(cand)
        if len(suggested) == 5:
            break

    return {
        "available": {
            "metricColumn": metric_col,
            "dateColumn": date_col,
            "categoryColumn": category_col,
            "regionColumn": region_col,
        },
        "rowsConsidered": int(len(filtered)),
        "insights": insights,
        "suggestedQuestions": suggested,
        "limitations": limitations,
        "narrativeNote": "Os textos acima são montados exclusivamente a partir dos números calculados; nenhum fato foi inferido pela IA.",
    }


MIN_PERIODS_TREND = 6
MIN_PERIODS_ELASTICITY = 8


def _period_metric_series(
    df: pd.DataFrame,
    date_col: str,
    metric_col: Optional[str],
    agg: str,
) -> pd.Series:
    periods, _ = _extract_periods(df, date_col)
    work = pd.DataFrame({"_p": periods})
    if metric_col and metric_col in df.columns:
        num_s, _ = normalize_numeric_series(df[metric_col])
        work["_v"] = num_s
        work = work.dropna(subset=["_p", "_v"])
        series = work.groupby("_p")["_v"].agg("mean" if agg == "mean" else "sum")
    else:
        work = work.dropna(subset=["_p"])
        series = work.groupby("_p").size().astype(float)
    return series.sort_index()


def _fit_base_model(series: pd.Series, model: str) -> Dict[str, Any]:
    y = series.to_numpy(dtype=float)
    n = len(y)
    if model == "moving_average":
        k = min(3, n)
        fitted = float(np.mean(y[-k:]))
        residuals = y[-k:] - fitted
        sigma = float(np.std(residuals, ddof=1)) if k > 1 else 0.0
        explanation = f"média móvel dos últimos {k} períodos"
        slope = None
        r2 = None
    else:
        if n < MIN_PERIODS_TREND:
            return {"error": f"Tendência exige pelo menos {MIN_PERIODS_TREND} períodos; há {n}."}
        x = np.arange(n, dtype=float)
        reg = scipy_stats.linregress(x, y)
        fitted = float(reg.intercept + reg.slope * n)
        residuals = y - (reg.intercept + reg.slope * x)
        sigma = float(np.std(residuals, ddof=2)) if n > 2 else 0.0
        explanation = "regressão linear do valor por período, projetada para o próximo período"
        slope = reg.slope
        r2 = reg.rvalue ** 2
    return {
        "value": fitted,
        "sigma": sigma,
        "slope": safe_num(slope) if slope is not None else None,
        "rSquared": safe_num(r2) if r2 is not None else None,
        "explanation": explanation,
        "periodsUsed": n,
    }


def _backtest_trend(series: pd.Series, max_folds: int = 6) -> Optional[Dict[str, Any]]:
    y = series.to_numpy(dtype=float)
    n = len(y)
    folds = min(max_folds, n - 4)
    if folds < 2:
        return None
    errors: List[float] = []
    for i in range(n - folds, n):
        train = y[:i]
        if len(train) < 4:
            continue
        reg = scipy_stats.linregress(np.arange(len(train), dtype=float), train)
        pred = float(reg.intercept + reg.slope * len(train))
        actual = float(y[i])
        if actual != 0:
            errors.append(abs(pred - actual) / abs(actual) * 100.0)
    if not errors:
        return None
    return {
        "method": f"validação walk-forward de 1 passo em {len(errors)} período(s)",
        "mapePct": safe_num(float(np.mean(errors))),
        "maxErrorPct": safe_num(float(np.max(errors))),
    }


def _estimate_elasticity(
    df: pd.DataFrame,
    date_col: str,
    metric_col: str,
    quantity_col: str,
) -> Dict[str, Any]:
    periods, _ = _extract_periods(df, date_col)
    work = pd.DataFrame({"_p": periods})
    m_num, _ = normalize_numeric_series(df[metric_col])
    q_num, _ = normalize_numeric_series(df[quantity_col])
    work["_m"] = m_num
    work["_q"] = q_num
    work = work.dropna(subset=["_p", "_m", "_q"])
    work = work[(work["_q"] > 0) & (work["_m"] > 0)]
    if len(work) == 0:
        return {"available": False, "reason": f"'{quantity_col}' não tem valores positivos pareados com a métrica."}
    grouped = work.groupby("_p").agg(revenue=("_m", "sum"), quantity=("_q", "sum"))
    grouped = grouped[(grouped["quantity"] > 0) & (grouped["revenue"] > 0)]
    if len(grouped) < MIN_PERIODS_ELASTICITY:
        return {
            "available": False,
            "reason": f"A estimativa de elasticidade exige {MIN_PERIODS_ELASTICITY} períodos com preço e quantidade; há {len(grouped)}.",
        }
    price = grouped["revenue"] / grouped["quantity"]
    log_p = np.log(price.to_numpy(dtype=float))
    log_q = np.log(grouped["quantity"].to_numpy(dtype=float))
    if float(np.std(log_p)) < 0.01:
        return {"available": False, "reason": "O preço unitário não variou no histórico; elasticidade não identificável."}
    reg = scipy_stats.linregress(log_p, log_q)
    return {
        "available": True,
        "value": safe_num(float(reg.slope)),
        "rSquared": safe_num(float(reg.rvalue ** 2)),
        "pValue": safe_num(float(reg.pvalue)),
        "periodsUsed": int(len(grouped)),
        "method": f"regressão log-log de quantidade sobre preço unitário implícito ({metric_col}/{quantity_col})",
    }


def action_scenario(df: pd.DataFrame, payload: Dict[str, Any]) -> Dict[str, Any]:
    config = payload.get("config") or {}
    filters = payload.get("filters") or {}
    scenarios_req = payload.get("scenarios")
    if not isinstance(scenarios_req, list) or len(scenarios_req) == 0:
        return {"error": "Informe ao menos um cenário em 'scenarios'."}

    schema = _classify_columns(df)
    metric_col = config.get("metricCol") if config.get("metricCol") in df.columns else schema["suggestedMetric"]
    date_col = config.get("dateCol") if config.get("dateCol") in df.columns else schema["suggestedDate"]
    category_col = config.get("categoryCol") if config.get("categoryCol") in df.columns else schema["suggestedCategory"]
    region_col = config.get("regionCol") if config.get("regionCol") in df.columns else schema["suggestedRegion"]
    if not date_col or date_col not in df.columns:
        return {"error": "Cenários exigem uma coluna de data/período na base."}

    agg = str(config.get("agg") or ("sum" if metric_col else "count")).lower()
    if agg not in ("sum", "mean"):
        return {"error": "Cenários suportam agregação sum ou mean."}
    model = str(config.get("model") or "trend").lower()
    if model not in ("trend", "moving_average"):
        model = "trend"

    filtered, _ = _apply_filters(df, date_col, category_col, region_col, filters)
    series = _period_metric_series(filtered, date_col, metric_col, agg)
    if len(series) < 2:
        return {"error": "Dados insuficientes: são necessários pelo menos dois períodos com valores."}

    fitted = _fit_base_model(series, model)
    if fitted.get("error"):
        return {"error": fitted["error"], "periodsAvailable": int(len(series))}
    base_value = float(fitted["value"])
    if base_value <= 0:
        return {
            "error": "O modelo base projeta valor não positivo para o próximo período; escolha outro modelo ou período.",
            "baseProjection": safe_num(base_value),
        }
    sigma = float(fitted["sigma"])
    backtest = _backtest_trend(series)

    quantity_col = config.get("quantityCol") if config.get("quantityCol") in df.columns else None
    client_col = config.get("clientCol") if config.get("clientCol") in df.columns else None
    if not client_col:
        client_candidates = [
            c for c in schema["categoricalColumns"]
            if any(h in c.lower() for h in ("cliente", "customer", "comprador", "buyer", "account", "conta"))
        ]
        client_col = client_candidates[0] if client_candidates else None

    elasticity_cache: Optional[Dict[str, Any]] = None
    results: List[Dict[str, Any]] = []
    for idx, req in enumerate(scenarios_req[:5]):
        if not isinstance(req, dict):
            continue
        stype = str(req.get("type") or "").lower()
        assumptions: List[Dict[str, Any]] = []
        warnings: List[str] = []
        multiplier = 1.0
        available = True
        reason = None

        if stype == "price_change":
            pct = req.get("pct")
            if not isinstance(pct, (int, float)):
                available, reason = False, "Informe a variação percentual de preço em 'pct'."
            elif not quantity_col:
                available, reason = False, "Não há coluna de quantidade configurada para estimar o efeito de preço."
            else:
                if elasticity_cache is None:
                    elasticity_cache = _estimate_elasticity(filtered, date_col, metric_col or "", quantity_col)
                user_elasticity = req.get("elasticity")
                if elasticity_cache.get("available"):
                    elasticity = float(elasticity_cache["value"])
                    assumptions.append({
                        "name": "elasticidade-preço estimada dos dados",
                        "value": safe_num(elasticity),
                        "source": "estimated",
                        "method": elasticity_cache["method"],
                        "rSquared": elasticity_cache.get("rSquared"),
                    })
                elif isinstance(user_elasticity, (int, float)):
                    elasticity = float(user_elasticity)
                    assumptions.append({
                        "name": "elasticidade-preço informada pelo usuário",
                        "value": safe_num(elasticity),
                        "source": "user_premise",
                        "method": "premissa explícita; não estimável com os dados atuais",
                    })
                    warnings.append(elasticity_cache.get("reason", "Elasticidade não estimável dos dados."))
                else:
                    available, reason = False, elasticity_cache.get("reason", "Elasticidade não estimável dos dados.") + " Informe 'elasticity' como premissa se quiser simular."
                if available:
                    assumptions.append({"name": "variação de preço", "value": pct, "source": "user"})
                    multiplier = (1.0 + float(pct) / 100.0) ** (1.0 + elasticity)
                    warnings.append("Modelo log-log simplificado: receita ∝ preço^(1+elasticidade); não captura concorrência nem saturação.")

        elif stype == "top_clients_loss":
            count = req.get("count")
            if not client_col:
                available, reason = False, "Nenhuma coluna de cliente foi identificada; informe 'clientCol' na configuração."
            elif not isinstance(count, (int, float)) or int(count) < 1:
                available, reason = False, "Informe quantos clientes serão perdidos em 'count'."
            else:
                stats = _category_stats(filtered, client_col, metric_col, agg)
                total = float(stats["sum"].sum()) if agg != "mean" else float(stats["sum"].sum())
                if agg == "mean":
                    total = float(series.mean() * len(series))
                ranked = stats["sum"].sort_values(ascending=False)
                top = ranked.head(int(count))
                lost = float(top.sum())
                share = (lost / total) if total else 0.0
                multiplier = max(0.0, 1.0 - share)
                assumptions.append({
                    "name": f"perda dos {int(count)} maiores clientes",
                    "value": [str(k) for k in top.index.tolist()],
                    "lostValue": safe_num(lost),
                    "sharePct": safe_num(share * 100.0),
                    "source": "user",
                })
                warnings.append("Simulação proporcional ao histórico: assume que os demais clientes mantêm o comportamento observado.")

        else:
            available, reason = False, f"Tipo de cenário desconhecido: '{stype}'. Use price_change ou top_clients_loss."

        if not available:
            results.append({"id": f"scn_{idx}", "type": stype, "available": False, "reason": reason, "isEstimate": True})
            continue

        simulated = base_value * multiplier
        sigma_scaled = sigma * abs(multiplier)
        interval_base = [max(0.0, base_value - 1.96 * sigma), base_value + 1.96 * sigma]
        interval_sim = [max(0.0, simulated - 1.96 * sigma_scaled), simulated + 1.96 * sigma_scaled]
        results.append({
            "id": f"scn_{idx}",
            "type": stype,
            "available": True,
            "isEstimate": True,
            "label": req.get("label") or ("Preço " + f"{req.get('pct'):+g}%" if stype == "price_change" else f"Perda de {req.get('count')} clientes"),
            "assumptions": assumptions,
            "multiplier": safe_num(multiplier),
            "baseScenario": {
                "value": safe_num(base_value),
                "interval95Approx": [safe_num(interval_base[0]), safe_num(interval_base[1])],
            },
            "simulatedScenario": {
                "value": safe_num(simulated),
                "interval95Approx": [safe_num(interval_sim[0]), safe_num(interval_sim[1])],
                "delta": safe_num(simulated - base_value),
                "deltaPct": safe_num(((simulated - base_value) / base_value * 100.0) if base_value else None),
            },
            "warnings": warnings,
        })

    if not any(r.get("available") for r in results):
        return {
            "error": "Nenhum cenário pôde ser simulado com os dados disponíveis.",
            "scenarios": results,
        }

    return {
        "metric": metric_col or "registros",
        "agg": agg,
        "dateColumn": date_col,
        "model": {
            "name": model,
            "explanation": fitted["explanation"],
            "slopePerPeriod": fitted.get("slope"),
            "rSquared": fitted.get("rSquared"),
            "residualSigma": safe_num(sigma),
            "periodsUsed": fitted["periodsUsed"],
        },
        "backtest": backtest or {
            "method": "não aplicável",
            "mapePct": None,
            "note": "Histórico curto demais para validação walk-forward.",
        },
        "historicalDataUsed": {
            "rows": int(len(filtered)),
            "periodsCount": int(len(series)),
            "firstPeriod": str(series.index[0]),
            "lastPeriod": str(series.index[-1]),
            "series": [{"period": str(p), "value": safe_num(v)} for p, v in series.items()],
        },
        "scenarios": results,
        "estimateNote": "Valores simulados são estimativas de modelo com incerteza; não são fatos nem garantias.",
        "caveats": [
            "O intervalo de 95% é aproximado a partir do desvio dos resíduos do modelo, não de uma distribuição validada.",
            "Cenários what-if não provam causalidade nem antecipam reação de mercado.",
        ],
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
    parser.add_argument("--action", required=True, choices=["overview", "chart", "decompose", "insights", "scenario"])
    args = parser.parse_args()

    payload = json.loads(sys.stdin.read() or "{}")
    current_csv = payload.get("currentCsv")
    if not current_csv:
        raise ValueError("Caminho da base (currentCsv) não informado.")

    df = load_current_csv_cached(current_csv)
    if args.action == "overview":
        result = action_overview(df, payload)
    elif args.action == "decompose":
        result = action_decompose(df, payload)
    elif args.action == "insights":
        result = action_insights(df, payload)
    elif args.action == "scenario":
        result = action_scenario(df, payload)
    else:
        result = action_chart(df, payload)

    if isinstance(result, dict) and result.get("error"):
        print(json.dumps({"ok": False, "error": result["error"]}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)

    print(json.dumps({"ok": True, "result": result}, ensure_ascii=False))


if __name__ == "__main__":
    if "--worker" in sys.argv:
        from worker_loop import run_worker

        def _worker_argv(payload: Dict[str, Any]) -> List[str]:
            return [sys.argv[0], "--action", str(payload.get("action") or "overview")]

        run_worker(_worker_argv, main)
    else:
        try:
            main()
        except Exception as exc:
            print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
            sys.exit(1)
