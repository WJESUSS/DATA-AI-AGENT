import { ColumnType, DatasetColumn, DatasetRecord } from '../types/platform';
import { formatFileSize, uid } from '../utils/formatters';

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

function detectDelimiter(headerLine: string): string {
  const counts = [
    { d: ',', c: (headerLine.match(/,/g) || []).length },
    { d: ';', c: (headerLine.match(/;/g) || []).length },
    { d: '\t', c: (headerLine.match(/\t/g) || []).length },
  ];
  counts.sort((a, b) => b.c - a.c);
  return counts[0].c > 0 ? counts[0].d : ',';
}

function coerceValue(raw: string): string | number | boolean | null {
  if (raw === '' || raw.toLowerCase() === 'null' || raw.toLowerCase() === 'n/a') {
    return null;
  }
  if (raw.toLowerCase() === 'true') return true;
  if (raw.toLowerCase() === 'false') return false;
  const normalized = raw.replace(/\./g, '').replace(',', '.');
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)) return Number(normalized);
  return raw;
}

function inferColumnType(values: (string | number | boolean | null)[]): ColumnType {
  const nonNull = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (nonNull.length === 0) return 'string';
  const numCount = nonNull.filter((v) => typeof v === 'number').length;
  if (numCount / nonNull.length >= 0.8) return 'number';
  const boolCount = nonNull.filter((v) => typeof v === 'boolean').length;
  if (boolCount / nonNull.length >= 0.8) return 'boolean';
  const dateCount = nonNull.filter(
    (v) =>
      typeof v === 'string' &&
      (/^\d{4}-\d{2}-\d{2}/.test(v) || /^\d{2}\/\d{2}\/\d{4}/.test(v))
  ).length;
  if (dateCount / nonNull.length >= 0.7) return 'date';
  return 'string';
}

export function buildColumnsMeta(
  headers: string[],
  rows: Record<string, string | number | boolean | null>[]
): DatasetColumn[] {
  return headers.map((name) => {
    const values = rows.map((row) => row[name] ?? null);
    const nullCount = values.filter((v) => v === null || v === '').length;
    const uniqueSet = new Set(values.filter((v) => v !== null).map((v) => String(v)));
    const sampleValues = Array.from(uniqueSet).slice(0, 3);
    return {
      name,
      type: inferColumnType(values),
      nullCount,
      uniqueCount: uniqueSet.size,
      sampleValues,
    };
  });
}

export function parseUploadedText(
  fileName: string,
  text: string,
  byteSize: number,
  description?: string
): DatasetRecord {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('O arquivo enviado está vazio.');
  }

  const lower = fileName.toLowerCase();
  let headers: string[] = [];
  let rows: Record<string, string | number | boolean | null>[] = [];
  let sourceType: DatasetRecord['sourceType'] = 'csv';

  if (lower.endsWith('.json')) {
    sourceType = 'json';
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('JSON inválido. Verifique a formatação do arquivo e tente novamente.');
    }
    const list = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' && parsed !== null
      ? (Object.values(parsed).find((v) => Array.isArray(v)) as unknown[] | undefined) || [parsed]
      : [];
    if (list.length === 0) {
      throw new Error('Nenhum registro encontrado no arquivo JSON.');
    }
    const headerSet = new Set<string>();
    list.slice(0, 500).forEach((item) => {
      if (typeof item === 'object' && item !== null) {
        Object.keys(item).forEach((k) => headerSet.add(k));
      }
    });
    headers = Array.from(headerSet);
    if (headers.length === 0) {
      throw new Error('O JSON precisa conter uma lista de objetos com colunas.');
    }
    rows = list.slice(0, 500).map((item) => {
      const obj = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
      const row: Record<string, string | number | boolean | null> = {};
      headers.forEach((h) => {
        const val = obj[h];
        if (val === null || val === undefined) row[h] = null;
        else if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'string') {
          row[h] = val;
        } else {
          row[h] = JSON.stringify(val);
        }
      });
      return row;
    });
  } else if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      throw new Error('O arquivo precisa ter ao menos uma linha de cabeçalho e uma linha de dados.');
    }
    const delimiter = lower.endsWith('.tsv') ? '\t' : detectDelimiter(lines[0]);
    headers = parseCsvLine(lines[0], delimiter).map((h, idx) => h || `coluna_${idx + 1}`);
    rows = lines.slice(1, 501).map((line) => {
      const cells = parseCsvLine(line, delimiter);
      const row: Record<string, string | number | boolean | null> = {};
      headers.forEach((h, idx) => {
        row[h] = cells[idx] !== undefined ? coerceValue(cells[idx]) : null;
      });
      return row;
    });
  } else {
    throw new Error('Formato não suportado nesta etapa. Envie arquivos CSV, TSV, TXT ou JSON.');
  }

  const totalEstimatedRows =
    sourceType === 'json'
      ? rows.length
      : Math.max(rows.length, trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0).length - 1);

  const cleanName = fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');

  return {
    id: uid('ds'),
    name: cleanName.charAt(0).toUpperCase() + cleanName.slice(1),
    description:
      description?.trim() ||
      `Base importada localmente a partir de ${fileName} com ${totalEstimatedRows} registros e ${headers.length} colunas.`,
    sourceType,
    rowCount: totalEstimatedRows,
    columnCount: headers.length,
    sizeLabel: formatFileSize(byteSize),
    updatedAt: new Date().toISOString(),
    status: 'ready',
    schemaName: 'local_uploads',
    columns: buildColumnsMeta(headers, rows),
    rows,
    isUploaded: true,
  };
}

export function getNumericColumns(dataset: DatasetRecord): string[] {
  return dataset.columns.filter((c) => c.type === 'number').map((c) => c.name);
}

export function getCategoricalColumns(dataset: DatasetRecord): string[] {
  return dataset.columns.filter((c) => c.type === 'string' || c.type === 'date').map((c) => c.name);
}
