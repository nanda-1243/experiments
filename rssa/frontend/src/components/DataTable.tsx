import { useEffect, useMemo, useRef, useState } from 'react';
import {
  flexRender, getCoreRowModel, getSortedRowModel, useReactTable,
  type ColumnDef, type SortingState, type VisibilityState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';

interface Props<T> {
  data: T[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<T, any>[];
  rowKey: (r: T) => string | number;
  storageKey: string;
  initialSort?: SortingState;
  defaultHidden?: string[];
  onRowClick?: (r: T, e: React.MouseEvent) => void;
  onRowDoubleClick?: (r: T) => void;
  onRowHover?: (r: T | null) => void;
  rowClass?: (r: T) => string;
  empty?: React.ReactNode;
}

function load<T>(k: string, d: T): T {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
}
function save(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch { /* ignore */ }
}

export default function DataTable<T>({ data, columns, rowKey, storageKey, initialSort = [], defaultHidden = [], onRowClick, onRowDoubleClick, onRowHover, rowClass, empty }: Props<T>) {
  const [sorting, setSorting] = useState<SortingState>(() => load(`${storageKey}:sort`, initialSort));
  const [visibility, setVisibility] = useState<VisibilityState>(() =>
    load(`${storageKey}:vis`, Object.fromEntries(defaultHidden.map((c) => [c, false]))),
  );
  const [chooser, setChooser] = useState(false);
  useEffect(() => save(`${storageKey}:sort`, sorting), [sorting, storageKey]);
  useEffect(() => save(`${storageKey}:vis`, visibility), [visibility, storageKey]);

  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnVisibility: visibility },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (r) => String(rowKey(r)),
    enableMultiSort: true,
    sortDescFirst: false,
  });
  const rows = table.getRowModel().rows;
  const scrollRef = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => scrollRef.current, estimateSize: () => 28, overscan: 12 });
  const items = virt.getVirtualItems();
  const totalW = useMemo(() => table.getVisibleLeafColumns().reduce((a, c) => a + c.getSize(), 0), [table, visibility]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="dt">
      <div className="dt-tools">
        <button className="btn ghost small" onClick={() => setChooser(!chooser)}>Columns ▾</button>
        {sorting.length > 0 && <button className="btn ghost small" onClick={() => setSorting([])}>clear sort</button>}
        <span className="muted small">shift-click headers for multi-sort</span>
        {chooser && (
          <div className="dt-chooser" onMouseLeave={() => setChooser(false)}>
            {table.getAllLeafColumns().map((c) => (
              <label key={c.id} className="check">
                <input type="checkbox" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} />
                <span>{typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id}</span>
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="dt-scroll" ref={scrollRef}>
        <div className="dt-inner" style={{ width: totalW }}>
          <div className="dt-head">
            {table.getHeaderGroups()[0].headers.map((h) => {
              const sorted = h.column.getIsSorted();
              const idx = h.column.getSortIndex();
              return (
                <div
                  key={h.id}
                  className={`dt-th ${h.column.getCanSort() ? 'sortable' : ''} ${sorted ? 'sorted' : ''}`}
                  style={{ width: h.getSize() }}
                  onClick={h.column.getToggleSortingHandler()}
                  title={(h.column.columnDef.meta as { title?: string } | undefined)?.title ?? (typeof h.column.columnDef.header === 'string' ? h.column.columnDef.header : '')}
                >
                  {flexRender(h.column.columnDef.header, h.getContext())}
                  {sorted && <span className="sort-ind">{sorted === 'asc' ? '▲' : '▼'}{sorting.length > 1 ? idx + 1 : ''}</span>}
                </div>
              );
            })}
          </div>
          {rows.length === 0 && <div className="dt-empty">{empty ?? 'No rows'}</div>}
          <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
            {items.map((vi) => {
              const row = rows[vi.index];
              return (
                <div
                  key={row.id}
                  className={`dt-tr ${rowClass?.(row.original) ?? ''}`}
                  style={{ transform: `translateY(${vi.start}px)`, height: vi.size }}
                  onClick={(e) => onRowClick?.(row.original, e)}
                  onDoubleClick={() => onRowDoubleClick?.(row.original)}
                  onMouseEnter={() => onRowHover?.(row.original)}
                  onMouseLeave={() => onRowHover?.(null)}
                >
                  {row.getVisibleCells().map((c) => (
                    <div key={c.id} className="dt-td" style={{ width: c.column.getSize() }}>
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
