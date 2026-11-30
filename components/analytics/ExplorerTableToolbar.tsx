'use client';

import { LayoutGrid, Table2 } from 'lucide-react';

export type ExplorerViewMode = 'table' | 'cards';

interface ExplorerTableToolbarProps {
  totalCount: number;
  hasActiveSort: boolean;
  onClearSort: () => void;
  viewMode: ExplorerViewMode;
  onSelectViewMode: (mode: ExplorerViewMode) => void;
}

export default function ExplorerTableToolbar({
  totalCount,
  hasActiveSort,
  onClearSort,
  viewMode,
  onSelectViewMode,
}: ExplorerTableToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[15.2px] text-gray-500">
      <div className="flex items-center gap-3">
        <span className="hidden sm:inline">
          Matching entries: <strong className="text-gray-800">{totalCount}</strong>
        </span>

        {hasActiveSort && (
          <button
            type="button"
            onClick={onClearSort}
            className="text-blue-600 hover:underline font-medium cursor-pointer"
          >
            Clear sort
          </button>
        )}
      </div>

      <div
        role="group"
        aria-label="Explorer view mode"
        className="ml-auto inline-flex items-center rounded-xl border border-gray-200 bg-gray-50 p-0.5"
      >
        <button
          type="button"
          onClick={() => onSelectViewMode('cards')}
          aria-pressed={viewMode === 'cards'}
          title="Cards view"
          aria-label="Cards view"
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13.9px] font-medium transition-colors cursor-pointer ${
            viewMode === 'cards'
              ? 'bg-white text-blue-600 shadow-2xs'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Cards</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectViewMode('table')}
          aria-pressed={viewMode === 'table'}
          title="Table view"
          aria-label="Table view"
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13.9px] font-medium transition-colors cursor-pointer ${
            viewMode === 'table'
              ? 'bg-white text-blue-600 shadow-2xs'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <Table2 className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Table</span>
        </button>
      </div>
    </div>
  );
}