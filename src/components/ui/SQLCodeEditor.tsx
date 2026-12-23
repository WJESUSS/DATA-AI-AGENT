import React, { useMemo, useRef, useState } from 'react';

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'GROUP', 'BY', 'ORDER', 'ASC', 'DESC', 'LIMIT',
  'OFFSET', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS', 'ON',
  'AS', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'LIKE', 'ILIKE', 'BETWEEN',
  'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'DISTINCT', 'HAVING', 'UNION', 'ALL',
  'WITH', 'RECURSIVE', 'EXISTS', 'CAST', 'TRUE', 'FALSE', 'EXPLAIN', 'ANALYZE',
]);

const SQL_FUNCTIONS = new Set([
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'NULLIF', 'ROUND', 'LOWER',
  'UPPER', 'TRIM', 'LENGTH', 'SUBSTRING', 'DATE_TRUNC', 'EXTRACT', 'NOW',
  'CURRENT_DATE', 'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'LAG', 'LEAD', 'OVER',
  'PARTITION', 'STRING_AGG', 'ARRAY_AGG', 'ABS', 'CEIL', 'FLOOR',
]);

const TOKEN_RE =
  /(\/\*[\s\S]*?\*\/|--[^\n]*|'(?:''|[^'])*'|"(?:""|[^"])*"|:[a-zA-Z_][a-zA-Z0-9_]*|\b\d+(?:\.\d+)?\b|\b[a-zA-Z_][a-zA-Z0-9_]*\b|[(),;=<>!+\-*/.%]+)/g;

function highlightSql(code: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = TOKEN_RE.exec(code)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <React.Fragment key={key++}>{code.slice(lastIndex, match.index)}</React.Fragment>
      );
    }
    const tok = match[0];
    if (tok.startsWith('--') || tok.startsWith('/*')) {
      parts.push(<span key={key++} className="sql-cmt">{tok}</span>);
    } else if (tok.startsWith("'")) {
      parts.push(<span key={key++} className="sql-str">{tok}</span>);
    } else if (tok.startsWith('"')) {
      parts.push(<span key={key++} className="text-ink">{tok}</span>);
    } else if (tok.startsWith(':')) {
      parts.push(<span key={key++} className="text-brand-purple font-semibold">{tok}</span>);
    } else if (/^\d/.test(tok)) {
      parts.push(<span key={key++} className="sql-num">{tok}</span>);
    } else if (/^[a-zA-Z_]/.test(tok)) {
      const upper = tok.toUpperCase();
      if (SQL_KEYWORDS.has(upper)) {
        parts.push(<span key={key++} className="sql-kw">{tok}</span>);
      } else if (SQL_FUNCTIONS.has(upper)) {
        parts.push(<span key={key++} className="sql-fn">{tok}</span>);
      } else {
        parts.push(<React.Fragment key={key++}>{tok}</React.Fragment>);
      }
    } else {
      parts.push(<span key={key++} className="sql-op">{tok}</span>);
    }
    lastIndex = match.index + tok.length;
  }

  if (lastIndex < code.length) {
    parts.push(<React.Fragment key={key++}>{code.slice(lastIndex)}</React.Fragment>);
  }
  return parts;
}

interface AutocompleteItem {
  label: string;
  kind: 'keyword' | 'table' | 'column' | 'fn';
}

export interface SQLCodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  onExecute?: () => void;
  placeholder?: string;
  tables?: string[];
  columns?: string[];
  minRows?: number;
}

export const SQLCodeEditor: React.FC<SQLCodeEditorProps> = ({
  value,
  onChange,
  onExecute,
  placeholder,
  tables = [],
  columns = [],
  minRows = 9,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const [cursorWord, setCursorWord] = useState<{ word: string; start: number; end: number } | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  const lines = useMemo(() => {
    const count = Math.max(minRows, value.split('\n').length);
    return Array.from({ length: count }, (_, i) => i + 1);
  }, [value, minRows]);

  const suggestions = useMemo<AutocompleteItem[]>(() => {
    if (!cursorWord || cursorWord.word.length < 2) return [];
    const prefix = cursorWord.word.toLowerCase();
    const pool: AutocompleteItem[] = [];
    const seen = new Set<string>();

    const add = (label: string, kind: AutocompleteItem['kind']) => {
      const k = `${kind}:${label.toLowerCase()}`;
      if (seen.has(k)) return;
      if (label.toLowerCase().startsWith(prefix) && label.toLowerCase() !== prefix) {
        seen.add(k);
        pool.push({ label, kind });
      }
    };

    tables.forEach((t) => add(t, 'table'));
    columns.forEach((c) => add(c, 'column'));
    SQL_KEYWORDS.forEach((kw) => add(kw, 'keyword'));
    SQL_FUNCTIONS.forEach((fn) => add(fn, 'fn'));

    return pool.slice(0, 7);
  }, [cursorWord, tables, columns]);

  const highlighted = useMemo(() => highlightSql(value || ''), [value]);

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = ta.scrollTop;
      highlightRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const updateCursorWord = (val: string, caret: number) => {
    const before = val.slice(0, caret);
    const m = /([a-zA-Z_][a-zA-Z0-9_]*)$/.exec(before);
    if (m) {
      setCursorWord({ word: m[1], start: caret - m[1].length, end: caret });
      setActiveIdx(0);
    } else {
      setCursorWord(null);
    }
  };

  const applySuggestion = (item: AutocompleteItem) => {
    if (!cursorWord) return;
    const next = value.slice(0, cursorWord.start) + item.label + value.slice(cursorWord.end);
    onChange(next);
    const newCaret = cursorWord.start + item.label.length;
    setCursorWord(null);
    window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(newCaret, newCaret);
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && onExecute) {
      e.preventDefault();
      setCursorWord(null);
      onExecute();
      return;
    }

    if (suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (i + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        applySuggestion(suggestions[activeIdx]);
        return;
      }
      if (e.key === 'Escape') {
        setCursorWord(null);
        return;
      }
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(next);
      window.requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + 2;
      });
    }
  };

  const kindColor: Record<AutocompleteItem['kind'], string> = {
    keyword: 'text-brand-cyan',
    fn: 'text-brand-purple',
    table: 'text-status-success',
    column: 'text-brand-blue',
  };

  const minHeightPx = Math.max(210, minRows * 22.5 + 32);

  return (
    <div className="relative flex bg-code-bg font-mono text-[13px] leading-[22.5px]">
      {/* Numeração de linhas */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="w-12 shrink-0 py-4 pr-3 text-right text-ink-subtle/60 select-none overflow-hidden border-r border-line bg-surface-inset/60 tabular-nums"
        style={{ maxHeight: '420px' }}
      >
        {lines.map((n) => (
          <div key={n}>{n}</div>
        ))}
      </div>

      {/* Camada de destaque de sintaxe + textarea transparente */}
      <div className="relative flex-1 min-w-0 overflow-hidden" style={{ minHeight: minHeightPx }}>
        <pre
          ref={highlightRef}
          aria-hidden="true"
          className="pointer-events-none m-0 p-4 whitespace-pre-wrap break-words overflow-auto text-code-ink font-mono text-[13px] leading-[22.5px]"
          style={{ maxHeight: '420px', minHeight: minHeightPx }}
        >
          {value ? (
            <>
              {highlighted}
              {value.endsWith('\n') ? '\n' : null}
            </>
          ) : (
            <span className="text-ink-subtle/55">{placeholder}</span>
          )}
        </pre>

        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            updateCursorWord(e.target.value, e.target.selectionStart);
          }}
          onClick={(e) => updateCursorWord(e.currentTarget.value, e.currentTarget.selectionStart)}
          onKeyUp={(e) => {
            if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) {
              updateCursorWord(e.currentTarget.value, e.currentTarget.selectionStart);
            }
          }}
          onBlur={() => window.setTimeout(() => setCursorWord(null), 150)}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label="Editor SQL com destaque de sintaxe"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={suggestions.length > 0}
          aria-controls={suggestions.length > 0 ? 'sql-autocomplete-list' : undefined}
          aria-activedescendant={
            suggestions.length > 0 ? `sql-autocomplete-option-${activeIdx}` : undefined
          }
          className="absolute inset-0 w-full h-full p-4 bg-transparent text-transparent caret-brand-cyan selection:bg-brand-blue/30 font-mono text-[13px] leading-[22.5px] whitespace-pre-wrap break-words resize-none focus:outline-none overflow-auto"
          style={{ maxHeight: '420px' }}
        />

        {/* Autocompletar */}
        {suggestions.length > 0 && (
          <div
            id="sql-autocomplete-list"
            role="listbox"
            aria-label="Sugestões SQL"
            className="absolute left-4 bottom-3 z-20 min-w-[210px] max-w-[300px] rounded-xl bg-card/98 backdrop-blur-xl border border-line-strong/45 shadow-2xl overflow-hidden py-1"
          >
            {suggestions.map((item, idx) => (
              <div
                key={`${item.kind}-${item.label}`}
                id={`sql-autocomplete-option-${idx}`}
                role="option"
                aria-selected={idx === activeIdx}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applySuggestion(item);
                }}
                onMouseEnter={() => setActiveIdx(idx)}
                className={`w-full px-3 py-1.5 flex items-center justify-between gap-3 text-xs font-mono text-left cursor-pointer ${
                  idx === activeIdx
                    ? 'bg-brand-blue-soft text-ink'
                    : 'text-ink-muted hover:bg-fill-subtle'
                }`}
              >
                <span className="truncate">{item.label}</span>
                <span className={`text-[10px] uppercase shrink-0 ${kindColor[item.kind]}`}>
                  {item.kind === 'keyword'
                    ? 'SQL'
                    : item.kind === 'fn'
                    ? 'FN'
                    : item.kind === 'table'
                    ? 'TAB'
                    : 'COL'}
                </span>
              </div>
            ))}
            <div className="px-3 pt-1 mt-0.5 border-t border-line text-[10px] text-ink-subtle font-sans">
              Tab ou Enter para completar · Esc para fechar
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
