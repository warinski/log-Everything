'use client';

import { Check, Loader2, Pencil, X } from 'lucide-react';
import { LogItem } from '@/components/LogCard';

interface ExplorerRowActionBarProps {
  row: LogItem;
  top: number;
  isEditing: boolean;
  isSaving: boolean;
  onStartEdit: (e: React.MouseEvent, row: LogItem) => void;
  onSaveRow: (e: React.MouseEvent, row: LogItem) => Promise<void> | void;
  onCancelEdit: (e: React.MouseEvent, row: LogItem) => void;
}

export default function ExplorerRowActionBar({
  row,
  top,
  isEditing,
  isSaving,
  onStartEdit,
  onSaveRow,
  onCancelEdit,
}: ExplorerRowActionBarProps) {
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{ top: `${top}px` }}
      className="absolute right-2.5 -translate-y-1/2 z-30 flex items-center gap-1.5 rounded-xl bg-white/95 backdrop-blur-xs p-1.5 shadow-md border border-blue-300"
    >
      {isEditing ? (
        <>
          <button
            type="button"
            onClick={(e) => void onSaveRow(e, row)}
            disabled={isSaving}
            title="Save entire row"
            aria-label="Save entire row"
            className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer disabled:opacity-50"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={(e) => onCancelEdit(e, row)}
            title="Cancel row edit"
            aria-label="Cancel row edit"
            className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={(e) => onStartEdit(e, row)}
          title="Edit entire row"
          aria-label={`Edit entire row for ${row.title || 'entry'}`}
          className="p-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
        >
          <Pencil className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}