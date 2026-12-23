#!/usr/bin/env python3
"""
DATA AI AGENT — Motor real de ingestão, profiling e tratamento de dados com Pandas.
Suporta CSV, XLSX e XLS com saída estritamente em JSON (NaN/Inf convertidos para null).
"""

import argparse
import csv
import json
import math
import os
import re
import sys
import warnings
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")

MAX_PREVIEW_ROWS = 50
MAX_TRANSFORM_PREVIEW_ROWS = 30
MAX_GEMINI_SAMPLE_ROWS = 8
CANDIDATE_DELIMITERS = [",", ";", "\t", "|"]
CANDIDATE_ENCODINGS = ["utf-8-sig", "utf-8", "latin-1", "cp1252"]
NULL_TOKENS = {"", "null", "none", "nan", "n/a", "na", "nil", "-", "--", "sem valor", "indefinido"}


def clean_json_value(val: Any) -> Any:
    """Converte valores Pandas/NumPy para tipos JSON seguros."""
    if val is None:
        return None
    if isinstance(val, (bool, np.bool_)):
        return bool(val)
    if isinstance(val, (int, np.integer)):
        return int(val)
    if isinstance(val, (float, np.floating)):
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, 6)
    if isinstance(val, pd.Timestamp):
        if pd.isna(val):
            return None
        return val.isoformat()
    if pd.isna(val):
        return None
    return str(val)


def normalize_numeric_series(series: pd.Series) -> Tuple[pd.Series, int]:
    """Tenta converter texto (incluindo formato BR 1.234,56 e moeda) para numérico."""
    non_null = series.dropna()
    if len(non_null) == 0:
        return pd.to_numeric(series, errors="coerce"), 0

    if pd.api.types.is_numeric_dtype(series):
        return pd.to_numeric(series, errors="coerce"), 0

    def parse_one(v: Any) -> Any:
        if v is None or pd.isna(v):
            return np.nan
        s = str(v).strip()
        if s.lower() in NULL_TOKENS:
            return np.nan
        s = re.sub(r"[R$€£\s]", "", s)
        s = s.replace("%", "")
        if re.match(r"^-?\d{1,3}(\.\d{3})+(,\d+)?$", s):
            s = s.replace(".", "").replace(",", ".")
        elif re.match(r"^-?\d+(,\d+)$", s):
            s = s.replace(",", ".")
        elif re.match(r"^-?\d{1,3}(,\d{3})+(\.\d+)?$", s):
            s = s.replace(",", "")
        try:
            return float(s)
        except ValueError:
            return np.nan

    converted = series.apply(parse_one)
    failed = int(((series.notna()) & (converted.isna())).sum())
    return converted, failed


def normalize_boolean_series(series: pd.Series) -> Tuple[pd.Series, int]:
    true_vals = {"true", "verdadeiro", "sim", "yes", "1", "s", "y", "ativo"}
    false_vals = {"false", "falso", "nao", "não", "no", "0", "n", "inativo"}

    def parse_bool(v: Any) -> Any:
        if v is None or pd.isna(v):
            return np.nan
        if isinstance(v, (bool, np.bool_)):
            return bool(v)
        s = str(v).strip().lower()
        if s in true_vals:
            return True
        if s in false_vals:
            return False
        return np.nan

    converted = series.apply(parse_bool)
    failed = int(((series.notna()) & (converted.isna())).sum())
    return converted, failed


def detect_csv_encoding_and_delimiter(file_path: str) -> Tuple[str, str]:
    with open(file_path, "rb") as f:
        raw = f.read(65536)

    chosen_enc = "utf-8"
    sample_text = ""
    for enc in CANDIDATE_ENCODINGS:
        try:
            sample_text = raw.decode(enc)
            chosen_enc = enc
            break
        except UnicodeDecodeError:
            continue
    if not sample_text:
        sample_text = raw.decode("latin-1", errors="replace")
        chosen_enc = "latin-1"

    lines = [ln for ln in sample_text.splitlines() if ln.strip()][:20]
    chosen_delim = ","
    if lines:
        best_score = -1.0
        header = lines[0]
        for delim in CANDIDATE_DELIMITERS:
            counts = [ln.count(delim) for ln in lines]
            if counts[0] == 0:
                continue
            same_count = sum(1 for c in counts if c == counts[0])
            consistency = same_count / len(counts)
            score = counts[0] * (0.5 + consistency)
            if score > best_score:
                best_score = score
                chosen_delim = delim
        if best_score < 0:
            try:
                dialect = csv.Sniffer().sniff("\n".join(lines), delimiters=",;\t|")
                chosen_delim = dialect.delimiter
            except Exception:
                chosen_delim = ","

    return chosen_enc, chosen_delim


def read_tabular_file(
    file_path: str, ext: str, sheet_name: Optional[str] = None
) -> Tuple[pd.DataFrame, Dict[str, Any]]:
    meta: Dict[str, Any] = {
        "encoding": "utf-8",
        "delimiter": None,
        "sheetNames": [],
        "activeSheet": None,
    }
    ext = ext.lower()

    if ext == ".csv":
        enc, delim = detect_csv_encoding_and_delimiter(file_path)
        meta["encoding"] = enc
        meta["delimiter"] = delim
        df = pd.read_csv(
            file_path,
            encoding=enc,
            sep=delim,
            na_values=list(NULL_TOKENS),
            keep_default_na=True,
            low_memory=False,
        )
    elif ext == ".xlsx":
        xls = pd.ExcelFile(file_path, engine="openpyxl")
        meta["sheetNames"] = list(xls.sheet_names)
        active = sheet_name if sheet_name and sheet_name in xls.sheet_names else xls.sheet_names[0]
        meta["activeSheet"] = active
        df = pd.read_excel(xls, sheet_name=active, na_values=list(NULL_TOKENS), keep_default_na=True)
    elif ext == ".xls":
        xls = pd.ExcelFile(file_path, engine="xlrd")
        meta["sheetNames"] = list(xls.sheet_names)
        active = sheet_name if sheet_name and sheet_name in xls.sheet_names else xls.sheet_names[0]
        meta["activeSheet"] = active
        df = pd.read_excel(xls, sheet_name=active, na_values=list(NULL_TOKENS), keep_default_na=True)
    else:
        raise ValueError(f"Formato não suportado: {ext}. Envie arquivos CSV, XLSX ou XLS.")

    # Normaliza nomes de colunas (sem perder nomes únicos)
    clean_cols: List[str] = []
    seen: Dict[str, int] = {}
    for idx, col in enumerate(df.columns):
        base = str(col).strip()
        if not base or base.startswith("Unnamed:"):
            base = f"coluna_{idx + 1}"
        if base in seen:
            seen[base] += 1
            base = f"{base}_{seen[base]}"
        else:
            seen[base] = 0
        clean_cols.append(base)
    df.columns = clean_cols

    # Remove linhas completamente vazias
    df = df.dropna(how="all").reset_index(drop=True)
    return df, meta


def infer_column_type(series: pd.Series) -> str:
    non_null = series.dropna()
    if len(non_null) == 0:
        return "string"

    if pd.api.types.is_bool_dtype(series):
        return "boolean"
    if pd.api.types.is_integer_dtype(series):
        return "integer"
    if pd.api.types.is_float_dtype(series):
        vals = non_null.values
        if np.all(np.isfinite(vals)) and np.all(np.floor(vals) == vals):
            return "integer"
        return "float"
    if pd.api.types.is_datetime64_any_dtype(series):
        return "datetime"

    # Checa boolean em texto
    lowered = non_null.astype(str).str.strip().str.lower()
    bool_set = {"true", "false", "verdadeiro", "falso", "sim", "não", "nao", "yes", "no"}
    if lowered.isin(bool_set).mean() >= 0.9:
        return "boolean"

    # Checa numérico em texto
    num_s, failed_num = normalize_numeric_series(non_null)
    valid_ratio = (len(non_null) - failed_num) / len(non_null)
    if valid_ratio >= 0.85 and num_s.notna().sum() > 0:
        vals = num_s.dropna().values
        if np.all(np.floor(vals) == vals):
            return "integer"
        return "float"

    # Checa datas em texto (evita confundir códigos curtos)
    sample = non_null.astype(str).str.strip().head(200)
    date_pattern = sample.str.match(
        r"^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})"
    )
    if date_pattern.mean() >= 0.75:
        parsed_dt = pd.to_datetime(sample, errors="coerce", dayfirst=True)
        if parsed_dt.notna().mean() >= 0.75:
            return "datetime"

    return "string"


def detect_inconsistencies(series: pd.Series, inferred_type: str) -> List[Dict[str, Any]]:
    issues: List[Dict[str, Any]] = []
    total = len(series)
    if total == 0:
        return issues

    null_count = int(series.isna().sum())
    if null_count > 0:
        pct = round((null_count / total) * 100, 1)
        severity = "high" if pct >= 20 else ("medium" if pct >= 5 else "low")
        issues.append(
            {
                "code": "missing_values",
                "severity": severity,
                "count": null_count,
                "message": f"{null_count} valores nulos ({pct}%).",
            }
        )

    non_null = series.dropna()
    if len(non_null) == 0:
        issues.append(
            {
                "code": "empty_column",
                "severity": "high",
                "count": total,
                "message": "Coluna totalmente vazia.",
            }
        )
        return issues

    if pd.api.types.is_object_dtype(series):
        str_vals = non_null.astype(str)
        ws_count = int((str_vals != str_vals.str.strip()).sum())
        if ws_count > 0:
            issues.append(
                {
                    "code": "whitespace",
                    "severity": "low",
                    "count": ws_count,
                    "message": f"{ws_count} registros com espaços extras no início/fim.",
                }
            )

        # Inconsistência de maiúsculas/minúsculas (ex: "São Paulo" vs "são paulo")
        if inferred_type == "string":
            raw_unique = str_vals.str.strip().nunique()
            norm_unique = str_vals.str.strip().str.lower().nunique()
            if raw_unique > norm_unique and norm_unique <= max(100, int(len(non_null) * 0.6)):
                diff = int(raw_unique - norm_unique)
                issues.append(
                    {
                        "code": "case_variation",
                        "severity": "medium",
                        "count": diff,
                        "message": f"{diff} variações de maiúsculas/minúsculas em categorias iguais.",
                    }
                )

        # Tipo misto (números misturados com texto)
        if inferred_type in ("integer", "float"):
            _, failed = normalize_numeric_series(non_null)
            if failed > 0:
                issues.append(
                    {
                        "code": "mixed_numeric_text",
                        "severity": "high",
                        "count": failed,
                        "message": f"{failed} valores não numéricos em uma coluna majoritariamente numérica.",
                    }
                )
            else:
                issues.append(
                    {
                        "code": "numeric_as_text",
                        "severity": "medium",
                        "count": len(non_null),
                        "message": "Armazenada como texto, mas pode ser convertida para número.",
                    }
                )
        elif inferred_type == "datetime":
            parsed_dt = pd.to_datetime(non_null.astype(str), errors="coerce", dayfirst=True)
            invalid_dt = int(parsed_dt.isna().sum())
            if invalid_dt > 0:
                issues.append(
                    {
                        "code": "invalid_dates",
                        "severity": "medium",
                        "count": invalid_dt,
                        "message": f"{invalid_dt} registros com formato de data inconsistente.",
                    }
                )

    # Coluna constante
    if int(non_null.nunique(dropna=True)) == 1 and len(non_null) > 1:
        issues.append(
            {
                "code": "constant_column",
                "severity": "low",
                "count": len(non_null),
                "message": "Coluna contém apenas um único valor repetido.",
            }
        )

    # Outliers (IQR) para colunas numéricas
    if inferred_type in ("integer", "float"):
        num_s, _ = normalize_numeric_series(non_null)
        num_clean = num_s.dropna()
        if len(num_clean) >= 8:
            q1 = float(num_clean.quantile(0.25))
            q3 = float(num_clean.quantile(0.75))
            iqr = q3 - q1
            if iqr > 0:
                lower = q1 - 1.5 * iqr
                upper = q3 + 1.5 * iqr
                outliers = int(((num_clean < lower) | (num_clean > upper)).sum())
                if outliers > 0:
                    issues.append(
                        {
                            "code": "outliers_detected",
                            "severity": "low",
                            "count": outliers,
                            "message": f"{outliers} possíveis outliers detectados (critério IQR).",
                        }
                    )

    return issues


def compute_profile(df: pd.DataFrame, extra_meta: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    row_count = int(len(df))
    col_count = int(len(df.columns))
    total_cells = row_count * col_count
    total_nulls = int(df.isna().sum().sum()) if total_cells > 0 else 0
    null_percent = round((total_nulls / total_cells) * 100, 2) if total_cells > 0 else 0.0
    duplicate_rows = int(df.duplicated().sum()) if row_count > 0 else 0
    duplicate_percent = round((duplicate_rows / row_count) * 100, 2) if row_count > 0 else 0.0

    columns_meta: List[Dict[str, Any]] = []
    numeric_stats: List[Dict[str, Any]] = []
    categorical_stats: List[Dict[str, Any]] = []
    inconsistency_count = 0
    high_issue_count = 0

    for col in df.columns:
        s = df[col]
        inferred = infer_column_type(s)
        null_c = int(s.isna().sum())
        col_null_pct = round((null_c / row_count) * 100, 2) if row_count > 0 else 0.0
        unique_c = int(s.nunique(dropna=True))
        non_null_c = row_count - null_c
        dup_val_c = max(0, non_null_c - unique_c)
        sample_vals = [str(clean_json_value(v)) for v in s.dropna().unique()[:5]]
        issues = detect_inconsistencies(s, inferred)
        inconsistency_count += len(issues)
        high_issue_count += sum(1 for i in issues if i["severity"] == "high")

        columns_meta.append(
            {
                "name": str(col),
                "rawDtype": str(s.dtype),
                "type": inferred,
                "nullCount": null_c,
                "nullPercent": col_null_pct,
                "uniqueCount": unique_c,
                "duplicateValueCount": dup_val_c,
                "sampleValues": sample_vals,
                "inconsistencies": issues,
            }
        )

        # Estatísticas descritivas numéricas
        if inferred in ("integer", "float"):
            num_s, _ = normalize_numeric_series(s)
            num_clean = num_s.dropna()
            if len(num_clean) > 0:
                q25 = float(num_clean.quantile(0.25))
                q50 = float(num_clean.quantile(0.50))
                q75 = float(num_clean.quantile(0.75))
                iqr = q75 - q25
                outliers = (
                    int(((num_clean < q25 - 1.5 * iqr) | (num_clean > q75 + 1.5 * iqr)).sum())
                    if iqr > 0
                    else 0
                )
                skew_val = float(num_clean.skew()) if len(num_clean) > 2 else 0.0
                std_val = float(num_clean.std()) if len(num_clean) > 1 else 0.0
                numeric_stats.append(
                    {
                        "column": str(col),
                        "count": int(len(num_clean)),
                        "missing": null_c,
                        "mean": clean_json_value(num_clean.mean()),
                        "std": clean_json_value(std_val),
                        "min": clean_json_value(num_clean.min()),
                        "q25": clean_json_value(q25),
                        "median": clean_json_value(q50),
                        "q75": clean_json_value(q75),
                        "max": clean_json_value(num_clean.max()),
                        "sum": clean_json_value(num_clean.sum()),
                        "skew": clean_json_value(skew_val),
                        "outliers": outliers,
                    }
                )
        else:
            vc = s.dropna().astype(str).value_counts().head(5)
            top_values = [
                {
                    "value": str(k)[:80],
                    "count": int(v),
                    "percent": round((int(v) / non_null_c) * 100, 1) if non_null_c > 0 else 0.0,
                }
                for k, v in vc.items()
            ]
            categorical_stats.append(
                {
                    "column": str(col),
                    "count": non_null_c,
                    "missing": null_c,
                    "unique": unique_c,
                    "topValue": top_values[0]["value"] if top_values else None,
                    "topCount": top_values[0]["count"] if top_values else 0,
                    "topValues": top_values,
                }
            )

    # Qualidade da base (0 a 100) baseada em completude, unicidade e consistência real
    completeness = max(0.0, 100.0 - null_percent)
    uniqueness = max(0.0, 100.0 - duplicate_percent)
    consistency_penalty = min(40.0, high_issue_count * 7.0 + max(0, inconsistency_count - high_issue_count) * 1.5)
    consistency = max(0.0, 100.0 - consistency_penalty)
    quality_score = round(completeness * 0.45 + uniqueness * 0.30 + consistency * 0.25, 1)

    preview_df = df.head(MAX_PREVIEW_ROWS)
    preview_rows: List[Dict[str, Any]] = []
    for _, row in preview_df.iterrows():
        preview_rows.append({str(col): clean_json_value(row[col]) for col in df.columns})

    # Amostra de linhas duplicadas para inspeção
    dup_mask = df.duplicated(keep="first")
    duplicate_preview_rows: List[Dict[str, Any]] = []
    if dup_mask.any():
        for _, row in df[dup_mask].head(10).iterrows():
            duplicate_preview_rows.append({str(col): clean_json_value(row[col]) for col in df.columns})

    # Contexto estruturado pronto para envio ao Gemini
    gemini_sample = [
        {str(col): clean_json_value(row[col]) for col in df.columns}
        for _, row in df.head(MAX_GEMINI_SAMPLE_ROWS).iterrows()
    ]
    gemini_context = {
        "rowCount": row_count,
        "columnCount": col_count,
        "qualityScore": quality_score,
        "duplicateRowCount": duplicate_rows,
        "totalNullCount": total_nulls,
        "schema": [
            {
                "name": c["name"],
                "type": c["type"],
                "nullPercent": c["nullPercent"],
                "uniqueCount": c["uniqueCount"],
                "sampleValues": c["sampleValues"][:3],
            }
            for c in columns_meta
        ],
        "numericStats": numeric_stats[:12],
        "sampleRows": gemini_sample,
    }

    profile: Dict[str, Any] = {
        "rowCount": row_count,
        "columnCount": col_count,
        "totalCells": total_cells,
        "totalNullCount": total_nulls,
        "nullPercent": null_percent,
        "duplicateRowCount": duplicate_rows,
        "duplicatePercent": duplicate_percent,
        "inconsistencyCount": inconsistency_count,
        "qualityScore": quality_score,
        "qualityBreakdown": {
            "completeness": round(completeness, 1),
            "uniqueness": round(uniqueness, 1),
            "consistency": round(consistency, 1),
        },
        "columns": columns_meta,
        "numericStats": numeric_stats,
        "categoricalStats": categorical_stats,
        "rows": preview_rows,
        "duplicatePreviewRows": duplicate_preview_rows,
        "geminiContext": gemini_context,
    }
    if extra_meta:
        profile.update(extra_meta)
    return profile


def apply_cleaning_plan(
    df: pd.DataFrame, plan: Dict[str, Any]
) -> Tuple[pd.DataFrame, List[Dict[str, Any]], List[str]]:
    working = df.copy()
    changes: List[Dict[str, Any]] = []
    warnings_list: List[str] = []

    # 1. Trim de espaços extras em colunas de texto
    if plan.get("trimStrings"):
        trimmed_total = 0
        for col in working.columns:
            if pd.api.types.is_object_dtype(working[col]):
                s = working[col]
                mask = s.notna()
                stripped = s[mask].astype(str).str.strip()
                changed = int((s[mask].astype(str) != stripped).sum())
                if changed > 0:
                    working.loc[mask, col] = stripped
                    trimmed_total += changed
        if trimmed_total > 0:
            changes.append(
                {
                    "column": "Todas as colunas de texto",
                    "action": "trim_strings",
                    "affectedCount": trimmed_total,
                    "detail": f"Espaços extras removidos em {trimmed_total} células.",
                }
            )

    # 2. Conversão de tipos de dados
    type_casts: Dict[str, str] = plan.get("typeCasts") or {}
    for col, target_type in type_casts.items():
        if col not in working.columns or not target_type:
            continue
        if target_type == "string":
            working[col] = working[col].apply(lambda v: np.nan if pd.isna(v) else str(v).strip())
            changes.append(
                {
                    "column": col,
                    "action": "cast_type",
                    "affectedCount": int(working[col].notna().sum()),
                    "detail": "Convertida para texto (string).",
                }
            )
        elif target_type in ("integer", "float"):
            converted, failed = normalize_numeric_series(working[col])
            if target_type == "integer":
                working[col] = converted.round(0).astype("Int64")
            else:
                working[col] = converted.astype(float)
            label = "inteiro" if target_type == "integer" else "decimal"
            changes.append(
                {
                    "column": col,
                    "action": "cast_type",
                    "affectedCount": int(working[col].notna().sum()),
                    "detail": f"Convertida para {label}.",
                }
            )
            if failed > 0:
                warnings_list.append(
                    f"Na coluna '{col}', {failed} valor(es) não puderam ser convertidos para {label} e viraram nulos."
                )
        elif target_type == "datetime":
            before_nulls = int(working[col].isna().sum())
            parsed = pd.to_datetime(working[col], errors="coerce", dayfirst=True)
            after_nulls = int(parsed.isna().sum())
            failed = max(0, after_nulls - before_nulls)
            working[col] = parsed.dt.strftime("%Y-%m-%d").where(parsed.notna(), np.nan)
            changes.append(
                {
                    "column": col,
                    "action": "cast_type",
                    "affectedCount": int(parsed.notna().sum()),
                    "detail": "Padronizada como data (YYYY-MM-DD).",
                }
            )
            if failed > 0:
                warnings_list.append(
                    f"Na coluna '{col}', {failed} data(s) inválida(s) foram convertidas para nulo."
                )
        elif target_type == "boolean":
            converted, failed = normalize_boolean_series(working[col])
            working[col] = converted
            changes.append(
                {
                    "column": col,
                    "action": "cast_type",
                    "affectedCount": int(converted.notna().sum()),
                    "detail": "Convertida para booleano (true/false).",
                }
            )
            if failed > 0:
                warnings_list.append(
                    f"Na coluna '{col}', {failed} valor(es) não reconhecidos como booleano viraram nulos."
                )

    # 3. Tratamento de valores ausentes por coluna
    missing_strategies: Dict[str, Dict[str, Any]] = plan.get("missingStrategies") or {}
    for col, cfg in missing_strategies.items():
        if col not in working.columns or not isinstance(cfg, dict):
            continue
        action = cfg.get("action", "keep")
        if action == "keep":
            continue
        null_count = int(working[col].isna().sum())
        if null_count == 0:
            continue

        if action == "drop_rows":
            working = working[working[col].notna()].reset_index(drop=True)
            changes.append(
                {
                    "column": col,
                    "action": "drop_missing_rows",
                    "affectedCount": null_count,
                    "detail": f"{null_count} linha(s) com valor nulo removidas.",
                }
            )
        elif action == "mean":
            num_s, _ = normalize_numeric_series(working[col])
            if num_s.notna().sum() == 0:
                warnings_list.append(f"Coluna '{col}' não possui valores numéricos para calcular a média.")
                continue
            val = round(float(num_s.mean()), 4)
            working[col] = num_s.fillna(val)
            changes.append(
                {
                    "column": col,
                    "action": "fill_mean",
                    "affectedCount": null_count,
                    "detail": f"{null_count} nulo(s) preenchidos com a média ({val}).",
                }
            )
        elif action == "median":
            num_s, _ = normalize_numeric_series(working[col])
            if num_s.notna().sum() == 0:
                warnings_list.append(f"Coluna '{col}' não possui valores numéricos para calcular a mediana.")
                continue
            val = round(float(num_s.median()), 4)
            working[col] = num_s.fillna(val)
            changes.append(
                {
                    "column": col,
                    "action": "fill_median",
                    "affectedCount": null_count,
                    "detail": f"{null_count} nulo(s) preenchidos com a mediana ({val}).",
                }
            )
        elif action == "mode":
            modes = working[col].mode(dropna=True)
            if len(modes) == 0:
                warnings_list.append(f"Coluna '{col}' não possui moda disponível.")
                continue
            val = modes.iloc[0]
            working[col] = working[col].fillna(val)
            changes.append(
                {
                    "column": col,
                    "action": "fill_mode",
                    "affectedCount": null_count,
                    "detail": f"{null_count} nulo(s) preenchidos com a moda ('{clean_json_value(val)}').",
                }
            )
        elif action == "zero":
            working[col] = working[col].fillna(0)
            changes.append(
                {
                    "column": col,
                    "action": "fill_zero",
                    "affectedCount": null_count,
                    "detail": f"{null_count} nulo(s) preenchidos com 0.",
                }
            )
        elif action == "empty":
            working[col] = working[col].fillna("Não informado")
            changes.append(
                {
                    "column": col,
                    "action": "fill_label",
                    "affectedCount": null_count,
                    "detail": f"{null_count} nulo(s) preenchidos com 'Não informado'.",
                }
            )
        elif action == "constant":
            const_val = cfg.get("value", "")
            working[col] = working[col].fillna(const_val)
            changes.append(
                {
                    "column": col,
                    "action": "fill_constant",
                    "affectedCount": null_count,
                    "detail": f"{null_count} nulo(s) preenchidos com '{const_val}'.",
                }
            )

    # 4. Remoção de duplicidades
    if plan.get("removeDuplicates"):
        subset = plan.get("duplicateSubset")
        valid_subset = [c for c in subset if c in working.columns] if isinstance(subset, list) and subset else None
        keep = plan.get("duplicateKeep", "first")
        if keep not in ("first", "last"):
            keep = "first"
        before_len = len(working)
        working = working.drop_duplicates(subset=valid_subset, keep=keep).reset_index(drop=True)
        removed = before_len - len(working)
        if removed > 0:
            scope = f"nas colunas ({', '.join(valid_subset)})" if valid_subset else "em todas as colunas"
            changes.append(
                {
                    "column": "Linhas duplicadas",
                    "action": "remove_duplicates",
                    "affectedCount": int(removed),
                    "detail": f"{removed} linha(s) duplicada(s) removida(s) {scope}.",
                }
            )

    return working, changes, warnings_list


def read_current_csv(path: str) -> pd.DataFrame:
    return pd.read_csv(path, encoding="utf-8", na_values=list(NULL_TOKENS), keep_default_na=True, low_memory=False)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--action",
        required=True,
        choices=["ingest", "reprofile", "preview_transform", "apply_transform", "reset_original"],
    )
    args = parser.parse_args()

    payload = json.loads(sys.stdin.read() or "{}")

    if args.action == "ingest":
        raw_path = payload["rawPath"]
        ext = payload["ext"]
        original_csv = payload["originalCsv"]
        current_csv = payload["currentCsv"]
        sheet_name = payload.get("sheetName")

        df, read_meta = read_tabular_file(raw_path, ext, sheet_name)
        if len(df.columns) == 0:
            raise ValueError("Nenhuma coluna válida foi identificada no arquivo enviado.")
        if len(df) == 0:
            raise ValueError("O arquivo não contém registros de dados após o cabeçalho.")

        df.to_csv(original_csv, index=False, encoding="utf-8")
        df.to_csv(current_csv, index=False, encoding="utf-8")
        profile = compute_profile(df, read_meta)
        print(json.dumps({"ok": True, "profile": profile}, ensure_ascii=False))
        return

    if args.action == "reprofile":
        current_csv = payload["currentCsv"]
        df = read_current_csv(current_csv)
        profile = compute_profile(df)
        print(json.dumps({"ok": True, "profile": profile}, ensure_ascii=False))
        return

    if args.action == "reset_original":
        original_csv = payload["originalCsv"]
        current_csv = payload["currentCsv"]
        df = read_current_csv(original_csv)
        df.to_csv(current_csv, index=False, encoding="utf-8")
        profile = compute_profile(df)
        print(json.dumps({"ok": True, "profile": profile}, ensure_ascii=False))
        return

    if args.action in ("preview_transform", "apply_transform"):
        current_csv = payload["currentCsv"]
        plan = payload.get("plan") or {}
        df_before = read_current_csv(current_csv)
        before_profile = compute_profile(df_before)

        df_after, changes, warnings_list = apply_cleaning_plan(df_before, plan)
        after_profile = compute_profile(df_after)

        column_diff = []
        before_cols_map = {c["name"]: c for c in before_profile["columns"]}
        for ac in after_profile["columns"]:
            bc = before_cols_map.get(ac["name"], {})
            column_diff.append(
                {
                    "name": ac["name"],
                    "beforeType": bc.get("type", ac["type"]),
                    "afterType": ac["type"],
                    "beforeNulls": bc.get("nullCount", 0),
                    "afterNulls": ac["nullCount"],
                    "changed": bc.get("type") != ac["type"] or bc.get("nullCount") != ac["nullCount"],
                }
            )

        if args.action == "apply_transform":
            df_after.to_csv(current_csv, index=False, encoding="utf-8")

        result = {
            "ok": True,
            "before": {
                "rowCount": before_profile["rowCount"],
                "columnCount": before_profile["columnCount"],
                "duplicateRowCount": before_profile["duplicateRowCount"],
                "totalNullCount": before_profile["totalNullCount"],
                "qualityScore": before_profile["qualityScore"],
            },
            "after": {
                "rowCount": after_profile["rowCount"],
                "columnCount": after_profile["columnCount"],
                "duplicateRowCount": after_profile["duplicateRowCount"],
                "totalNullCount": after_profile["totalNullCount"],
                "qualityScore": after_profile["qualityScore"],
            },
            "changes": changes,
            "warnings": warnings_list,
            "columnDiff": column_diff,
            "previewRows": after_profile["rows"][:MAX_TRANSFORM_PREVIEW_ROWS],
        }
        if args.action == "apply_transform":
            result["profile"] = after_profile
        print(json.dumps(result, ensure_ascii=False))
        return


if __name__ == "__main__":
    if "--worker" in sys.argv:
        from worker_loop import run_worker

        def _worker_argv(payload: Dict[str, Any]) -> List[str]:
            return [sys.argv[0], "--action", str(payload.get("action") or "ingest")]

        run_worker(_worker_argv, main)
    else:
        try:
            main()
        except Exception as exc:
            print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
            sys.exit(1)
