#!/usr/bin/env python3
"""
DATA AI AGENT — Ferramentas analíticas reais em Python/Pandas para Function Calling do Gemini.
Recebe argumentos JSON via stdin e devolve somente resultados reais calculados sobre current.csv.
"""

import argparse
import json
import math
import sys
import warnings
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from scipy import stats as scipy_stats

from data_processor import (
    clean_json_value,
    compute_profile,
    normalize_numeric_series,
    read_current_csv,
)

warnings.filterwarnings("ignore")


def safe_float(val: Any) -> Optional[float]:
    if val is None or pd.isna(val):
        return None
    f = float(val)
    if math.isnan(f) or math.isinf(f):
        return None
    return round(f, 4)


def apply_filters(df: pd.DataFrame, filters: Optional[List[Dict[str, Any]]]) -> pd.DataFrame:
    if not filters:
        return df
    out = df.copy()
    for flt in filters:
        if not isinstance(flt, dict):
            continue
        col = flt.get("column")
        op = str(flt.get("op", "eq")).lower()
        val = flt.get("value")
        if col not in out.columns:
            continue
        s = out[col]
        if op == "eq":
            out = out[s.astype(str).str.strip().str.lower() == str(val).strip().lower()]
        elif op == "neq":
            out = out[s.astype(str).str.strip().str.lower() != str(val).strip().lower()]
        elif op == "contains":
            out = out[s.astype(str).str.lower().str.contains(str(val).lower(), na=False, regex=False)]
        elif op in ("gt", "gte", "lt", "lte"):
            num_s, _ = normalize_numeric_series(s)
            try:
                num_val = float(val)
            except (TypeError, ValueError):
                continue
            if op == "gt":
                out = out[num_s > num_val]
            elif op == "gte":
                out = out[num_s >= num_val]
            elif op == "lt":
                out = out[num_s < num_val]
            elif op == "lte":
                out = out[num_s <= num_val]
        elif op == "is_null":
            out = out[s.isna()]
        elif op == "not_null":
            out = out[s.notna()]
    return out


def tool_get_dataset_metadata(df: pd.DataFrame) -> Dict[str, Any]:
    profile = compute_profile(df)
    return {
        "rowCount": profile["rowCount"],
        "columnCount": profile["columnCount"],
        "totalNullCount": profile["totalNullCount"],
        "nullPercent": profile["nullPercent"],
        "duplicateRowCount": profile["duplicateRowCount"],
        "inconsistencyCount": profile["inconsistencyCount"],
        "qualityScore": profile["qualityScore"],
        "qualityBreakdown": profile["qualityBreakdown"],
        "columns": [
            {
                "name": c["name"],
                "type": c["type"],
                "nullCount": c["nullCount"],
                "nullPercent": c["nullPercent"],
                "uniqueCount": c["uniqueCount"],
                "sampleValues": c["sampleValues"][:4],
                "issuesCount": len(c.get("inconsistencies") or []),
            }
            for c in profile["columns"]
        ],
    }


def tool_get_descriptive_statistics(df: pd.DataFrame, args: Dict[str, Any]) -> Dict[str, Any]:
    profile = compute_profile(df)
    requested = args.get("columns")
    req_set = set(requested) if isinstance(requested, list) and requested else None

    num_stats = [
        s for s in profile["numericStats"] if req_set is None or s["column"] in req_set
    ]
    cat_stats = [
        s for s in profile["categoricalStats"] if req_set is None or s["column"] in req_set
    ]
    return {
        "rowCount": profile["rowCount"],
        "numericStats": num_stats[:20],
        "categoricalStats": cat_stats[:15],
    }


def tool_aggregate_data(df: pd.DataFrame, args: Dict[str, Any]) -> Dict[str, Any]:
    group_by = args.get("group_by")
    metric = args.get("metric")
    agg = str(args.get("agg", "sum")).lower()
    sort_order = str(args.get("sort_order", "desc")).lower()
    limit = int(args.get("limit") or 12)
    limit = max(1, min(limit, 50))

    if agg not in ("sum", "mean", "count", "min", "max", "median", "nunique"):
        return {"error": f"Agregação inválida: {agg}. Use sum, mean, count, min, max, median ou nunique."}

    filtered = apply_filters(df, args.get("filters"))
    if len(filtered) == 0:
        return {"error": "Nenhum registro encontrado após aplicar os filtros.", "availableColumns": list(df.columns)}

    if group_by and group_by not in filtered.columns:
        return {
            "error": f"A coluna '{group_by}' não existe na base.",
            "availableColumns": list(df.columns),
        }

    if metric and metric not in filtered.columns:
        return {
            "error": f"A coluna de métrica '{metric}' não existe na base.",
            "availableColumns": list(df.columns),
        }

    working = filtered.copy()

    # Caso sem agrupamento (agregação global)
    if not group_by:
        if agg == "count" and not metric:
            return {"aggregation": "count", "value": int(len(working)), "filteredRows": int(len(working))}
        if not metric:
            return {"error": "Informe 'metric' ou 'group_by' para realizar a agregação."}
        if agg in ("sum", "mean", "median", "min", "max"):
            num_s, failed = normalize_numeric_series(working[metric])
            valid = num_s.dropna()
            if len(valid) == 0:
                return {"error": f"A coluna '{metric}' não possui valores numéricos válidos para '{agg}'."}
            val = getattr(valid, agg)()
            return {
                "metric": metric,
                "aggregation": agg,
                "value": safe_float(val),
                "validRows": int(len(valid)),
                "nonNumericIgnored": int(failed),
                "filteredRows": int(len(working)),
            }
        if agg == "nunique":
            return {"metric": metric, "aggregation": "nunique", "value": int(working[metric].nunique(dropna=True))}
        return {"metric": metric, "aggregation": "count", "value": int(working[metric].notna().sum())}

    # Caso com agrupamento
    working[group_by] = working[group_by].fillna("(Vazio)").astype(str).str.strip()

    if agg == "count" and not metric:
        grouped = working.groupby(group_by, dropna=False).size().reset_index(name="resultado")
        metric_label = "contagem_registros"
    elif agg == "count" and metric:
        grouped = working.groupby(group_by, dropna=False)[metric].count().reset_index(name="resultado")
        metric_label = f"contagem_{metric}"
    elif agg == "nunique" and metric:
        grouped = working.groupby(group_by, dropna=False)[metric].nunique().reset_index(name="resultado")
        metric_label = f"unicos_{metric}"
    else:
        if not metric:
            return {"error": f"A agregação '{agg}' exige uma coluna numérica em 'metric'."}
        num_s, _ = normalize_numeric_series(working[metric])
        working["_num_metric"] = num_s
        if working["_num_metric"].notna().sum() == 0:
            return {"error": f"A coluna '{metric}' não possui valores numéricos válidos para '{agg}'."}
        grouped = (
            working.groupby(group_by, dropna=False)["_num_metric"]
            .agg(agg)
            .reset_index(name="resultado")
        )
        metric_label = f"{agg}_{metric}"

    grouped = grouped.dropna(subset=["resultado"])
    ascending = sort_order == "asc"
    grouped = grouped.sort_values("resultado", ascending=ascending).head(limit)

    total_sum = float(grouped["resultado"].sum()) if len(grouped) > 0 and agg in ("sum", "count") else None
    rows = [
        {
            "label": str(row[group_by]),
            "value": safe_float(row["resultado"]),
        }
        for _, row in grouped.iterrows()
    ]

    return {
        "groupBy": group_by,
        "metric": metric or "registros",
        "metricLabel": metric_label,
        "agg": agg,
        "sortOrder": sort_order,
        "filteredRows": int(len(filtered)),
        "totalShown": len(rows),
        "sumShown": safe_float(total_sum),
        "rows": rows,
        "chart": {
            "title": f"{metric_label} por {group_by}",
            "chartType": "bar",
            "primaryLabel": metric_label,
            "data": [{"label": r["label"][:18], "primary": r["value"] or 0} for r in rows[:10]],
        },
        "table": {
            "title": f"Ranking por {group_by}",
            "columns": [group_by, metric_label],
            "rows": [[r["label"], r["value"] if r["value"] is not None else "—"] for r in rows],
        },
    }


def tool_analyze_time_series(df: pd.DataFrame, args: Dict[str, Any]) -> Dict[str, Any]:
    date_col = args.get("date_column")
    metric_col = args.get("metric_column")
    agg = str(args.get("agg", "sum")).lower()
    granularity = str(args.get("granularity", "month")).lower()
    last_n = args.get("last_n_periods")

    if agg not in ("sum", "mean", "count", "median"):
        agg = "sum"
    if granularity not in ("day", "month", "quarter", "year"):
        granularity = "month"

    if date_col not in df.columns:
        return {
            "error": f"Coluna de data '{date_col}' não encontrada.",
            "availableColumns": list(df.columns),
        }

    filtered = apply_filters(df, args.get("filters")).copy()
    parsed_dates = pd.to_datetime(filtered[date_col], errors="coerce", dayfirst=True)
    valid_mask = parsed_dates.notna()
    valid_count = int(valid_mask.sum())

    if valid_count == 0:
        return {
            "error": f"A coluna '{date_col}' não contém datas interpretáveis.",
            "sampleValues": [str(clean_json_value(v)) for v in df[date_col].dropna().unique()[:5]],
        }

    filtered = filtered[valid_mask].copy()
    filtered["_dt"] = parsed_dates[valid_mask]

    if granularity == "day":
        filtered["_period"] = filtered["_dt"].dt.strftime("%Y-%m-%d")
    elif granularity == "quarter":
        filtered["_period"] = filtered["_dt"].dt.to_period("Q").astype(str)
    elif granularity == "year":
        filtered["_period"] = filtered["_dt"].dt.strftime("%Y")
    else:
        filtered["_period"] = filtered["_dt"].dt.strftime("%Y-%m")

    if metric_col and metric_col in filtered.columns and agg != "count":
        num_s, _ = normalize_numeric_series(filtered[metric_col])
        filtered["_val"] = num_s
        if filtered["_val"].notna().sum() == 0:
            return {"error": f"A coluna '{metric_col}' não possui valores numéricos válidos."}
        series = filtered.groupby("_period")["_val"].agg(agg).sort_index()
        metric_label = f"{agg}_{metric_col}"
    else:
        series = filtered.groupby("_period").size().sort_index()
        metric_label = "contagem_registros"

    if isinstance(last_n, (int, float)) and int(last_n) > 0:
        series = series.tail(int(last_n))

    if len(series) == 0:
        return {"error": "Nenhum período encontrado após filtragem."}

    periods = [{"period": str(idx), "value": safe_float(val)} for idx, val in series.items()]
    vals = [float(v) for v in series.values if not pd.isna(v)]

    peak_idx = int(np.argmax(vals))
    low_idx = int(np.argmin(vals))
    first_val = vals[0]
    last_val = vals[-1]
    growth_pct = ((last_val - first_val) / abs(first_val) * 100.0) if first_val != 0 else None

    slope = 0.0
    r2 = 0.0
    trend = "estável"
    if len(vals) >= 2:
        x = np.arange(len(vals), dtype=float)
        y = np.array(vals, dtype=float)
        coef = np.polyfit(x, y, 1)
        slope = float(coef[0])
        y_pred = coef[0] * x + coef[1]
        ss_res = float(np.sum((y - y_pred) ** 2))
        ss_tot = float(np.sum((y - np.mean(y)) ** 2))
        r2 = (1.0 - ss_res / ss_tot) if ss_tot > 0 else 0.0
        mean_y = float(np.mean(y))
        rel_slope = (slope / abs(mean_y)) if mean_y != 0 else 0.0
        if rel_slope > 0.02:
            trend = "crescimento"
        elif rel_slope < -0.02:
            trend = "queda"
        else:
            trend = "estabilidade"

    return {
        "dateColumn": date_col,
        "metric": metric_col or "registros",
        "metricLabel": metric_label,
        "granularity": granularity,
        "periodsAnalyzed": len(periods),
        "validDateRows": valid_count,
        "total": safe_float(sum(vals)),
        "averagePerPeriod": safe_float(np.mean(vals)),
        "peakPeriod": periods[peak_idx],
        "lowestPeriod": periods[low_idx],
        "growthPctFirstToLast": safe_float(growth_pct),
        "trendDirection": trend,
        "linearSlopePerPeriod": safe_float(slope),
        "rSquared": safe_float(r2),
        "periods": periods,
        "chart": {
            "title": f"Evolução de {metric_label} ({granularity})",
            "chartType": "area",
            "primaryLabel": metric_label,
            "data": [{"label": p["period"], "primary": p["value"] or 0} for p in periods],
        },
        "table": {
            "title": f"Série temporal ({metric_label})",
            "columns": ["Período", metric_label],
            "rows": [[p["period"], p["value"] if p["value"] is not None else "—"] for p in periods],
        },
    }


def tool_detect_data_quality_issues(df: pd.DataFrame) -> Dict[str, Any]:
    profile = compute_profile(df)
    issues_by_column = []
    for c in profile["columns"]:
        if c.get("inconsistencies"):
            issues_by_column.append(
                {
                    "column": c["name"],
                    "type": c["type"],
                    "nullCount": c["nullCount"],
                    "nullPercent": c["nullPercent"],
                    "inconsistencies": c["inconsistencies"],
                }
            )
    return {
        "rowCount": profile["rowCount"],
        "columnCount": profile["columnCount"],
        "qualityScore": profile["qualityScore"],
        "qualityBreakdown": profile["qualityBreakdown"],
        "totalNullCount": profile["totalNullCount"],
        "nullPercent": profile["nullPercent"],
        "duplicateRowCount": profile["duplicateRowCount"],
        "duplicatePercent": profile["duplicatePercent"],
        "inconsistencyCount": profile["inconsistencyCount"],
        "issuesByColumn": issues_by_column,
    }


def tool_filter_and_preview_rows(df: pd.DataFrame, args: Dict[str, Any]) -> Dict[str, Any]:
    filtered = apply_filters(df, args.get("filters"))
    columns = args.get("columns")
    if isinstance(columns, list) and columns:
        valid_cols = [c for c in columns if c in filtered.columns]
    else:
        valid_cols = list(filtered.columns)

    sort_by = args.get("sort_by")
    sort_order = str(args.get("sort_order", "desc")).lower()
    if sort_by and sort_by in filtered.columns:
        filtered = filtered.sort_values(sort_by, ascending=(sort_order == "asc"), na_position="last")

    limit = max(1, min(int(args.get("limit") or 10), 25))
    sample = filtered[valid_cols].head(limit)
    rows = [
        [clean_json_value(row[col]) for col in valid_cols]
        for _, row in sample.iterrows()
    ]
    return {
        "matchedRowCount": int(len(filtered)),
        "shownRowCount": len(rows),
        "columns": valid_cols,
        "rows": rows,
        "table": {
            "title": f"Amostra filtrada ({len(rows)} de {len(filtered)} registros)",
            "columns": valid_cols,
            "rows": [[v if v is not None else "NULL" for v in r] for r in rows],
        },
    }


def tool_compute_correlations(df: pd.DataFrame, args: Dict[str, Any]) -> Dict[str, Any]:
    requested = args.get("columns")
    numeric_cols: List[str] = []
    working = pd.DataFrame()

    candidate_cols = (
        [c for c in requested if c in df.columns]
        if isinstance(requested, list) and requested
        else list(df.columns)
    )

    for col in candidate_cols:
        num_s, failed = normalize_numeric_series(df[col])
        valid = num_s.dropna()
        if len(valid) >= 3 and (len(valid) / max(1, len(df[col].dropna()))) >= 0.8 and valid.nunique() > 1:
            working[col] = num_s
            numeric_cols.append(col)

    if len(numeric_cols) < 2:
        return {
            "error": "São necessárias pelo menos 2 colunas numéricas com variação para calcular correlações.",
            "numericColumnsFound": numeric_cols,
        }

    corr = working.corr(method="pearson")
    pairs = []
    for i in range(len(numeric_cols)):
        for j in range(i + 1, len(numeric_cols)):
            c1, c2 = numeric_cols[i], numeric_cols[j]
            val = safe_float(corr.loc[c1, c2])
            if val is not None:
                pairs.append(
                    {
                        "columnA": c1,
                        "columnB": c2,
                        "correlation": val,
                        "absStrength": round(abs(val), 4),
                    }
                )
    pairs.sort(key=lambda x: x["absStrength"], reverse=True)

    return {
        "numericColumns": numeric_cols,
        "topPairs": pairs[:12],
        "table": {
            "title": "Correlações de Pearson",
            "columns": ["Coluna A", "Coluna B", "Correlação (r)"],
            "rows": [[p["columnA"], p["columnB"], p["correlation"]] for p in pairs[:10]],
        },
    }


def tool_statistical_suite(df: pd.DataFrame, args: Dict[str, Any]) -> Dict[str, Any]:
    col = args.get("column")
    mode_type = str(args.get("analysis", "summary")).lower()
    if not col or col not in df.columns:
        return {
            "error": f"Coluna '{col}' não encontrada na base.",
            "availableColumns": list(df.columns),
        }
    num_s, failed = normalize_numeric_series(df[col])
    valid = num_s.dropna()
    if len(valid) < 2:
        return {"error": f"A coluna '{col}' precisa de pelo menos 2 valores numéricos válidos."}

    arr = valid.to_numpy(dtype=float)
    q1 = float(np.percentile(arr, 25))
    q3 = float(np.percentile(arr, 75))
    iqr = q3 - q1
    low_iqr = q1 - 1.5 * iqr
    high_iqr = q3 + 1.5 * iqr

    # Moda real via SciPy
    try:
        mode_res = scipy_stats.mode(arr, keepdims=True)
        mode_val = safe_float(mode_res.mode[0])
        mode_count = int(mode_res.count[0])
    except Exception:
        mode_series = valid.mode()
        mode_val = safe_float(mode_series.iloc[0]) if len(mode_series) > 0 else None
        mode_count = int((valid == mode_series.iloc[0]).sum()) if len(mode_series) > 0 else 0

    std_val = float(np.std(arr, ddof=1))
    var_val = float(np.var(arr, ddof=1))

    # Anomalias via Z-score (|z| > 3) e IQR
    z_scores = np.abs(scipy_stats.zscore(arr, ddof=1)) if std_val > 0 else np.zeros_like(arr)
    iqr_outliers = valid[(valid < low_iqr) | (valid > high_iqr)]
    z_outliers = valid[z_scores > 3.0]

    # Teste de tendência linear (SciPy linregress) ao longo da ordem dos registros
    reg = scipy_stats.linregress(np.arange(len(arr)), arr)

    result: Dict[str, Any] = {
        "column": col,
        "analysis": mode_type,
        "count": int(len(arr)),
        "nonNumericIgnored": int(failed),
        "sum": safe_float(np.sum(arr)),
        "mean": safe_float(np.mean(arr)),
        "median": safe_float(np.median(arr)),
        "mode": mode_val,
        "modeFrequency": mode_count,
        "std": safe_float(std_val),
        "variance": safe_float(var_val),
        "min": safe_float(np.min(arr)),
        "max": safe_float(np.max(arr)),
        "q25": safe_float(q1),
        "q75": safe_float(q3),
        "iqr": safe_float(iqr),
        "skewness": safe_float(scipy_stats.skew(arr)) if len(arr) >= 3 else None,
        "kurtosis": safe_float(scipy_stats.kurtosis(arr)) if len(arr) >= 4 else None,
        "trendSlope": safe_float(reg.slope),
        "trendRValue": safe_float(reg.rvalue),
        "trendPValue": safe_float(reg.pvalue),
        "anomalies": {
            "iqrCount": int(len(iqr_outliers)),
            "iqrBounds": [safe_float(low_iqr), safe_float(high_iqr)],
            "iqrSamples": [safe_float(v) for v in iqr_outliers.head(10).tolist()],
            "zScoreCount": int(len(z_outliers)),
            "zScoreSamples": [safe_float(v) for v in z_outliers.head(10).tolist()],
        },
        "table": {
            "title": f"Resumo estatístico — {col}",
            "columns": ["Métrica", "Valor"],
            "rows": [
                ["Contagem", int(len(arr))],
                ["Soma", safe_float(np.sum(arr)) or 0],
                ["Média", safe_float(np.mean(arr)) or 0],
                ["Mediana", safe_float(np.median(arr)) or 0],
                ["Moda", mode_val if mode_val is not None else "—"],
                ["Desvio padrão", safe_float(std_val) or 0],
                ["Variância", safe_float(var_val) or 0],
                ["Anomalias (IQR)", int(len(iqr_outliers))],
                ["Anomalias (Z-score > 3)", int(len(z_outliers))],
            ],
        },
    }
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tool", required=True)
    args = parser.parse_args()

    payload = json.loads(sys.stdin.read() or "{}")
    current_csv = payload["currentCsv"]
    tool_args = payload.get("arguments") or {}

    df = read_current_csv(current_csv)

    if args.tool == "get_dataset_metadata":
        result = tool_get_dataset_metadata(df)
    elif args.tool == "get_descriptive_statistics":
        result = tool_get_descriptive_statistics(df, tool_args)
    elif args.tool == "aggregate_data":
        result = tool_aggregate_data(df, tool_args)
    elif args.tool == "analyze_time_series":
        result = tool_analyze_time_series(df, tool_args)
    elif args.tool == "detect_data_quality_issues":
        result = tool_detect_data_quality_issues(df)
    elif args.tool == "filter_and_preview_rows":
        result = tool_filter_and_preview_rows(df, tool_args)
    elif args.tool == "compute_correlations":
        result = tool_compute_correlations(df, tool_args)
    elif args.tool == "statistical_suite":
        result = tool_statistical_suite(df, tool_args)
    else:
        raise ValueError(f"Ferramenta desconhecida: {args.tool}")

    print(json.dumps({"ok": True, "result": result}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
