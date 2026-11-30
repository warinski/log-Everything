'use client';

import { useLayoutEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import {
  estimateTextareaRows,
  FieldEditorMeta,
  getInputTypeForKind,
  isMultilineTextValue,
} from '@/lib/analytics/fieldEditorMeta';

interface ExplorerInlineCellEditorProps {
  ariaLabel: string;
  placeholder?: string;
  value: string;
  currentValue: string;
  editorMeta?: FieldEditorMeta;
  isRowEditing: boolean;
  hasDraftChange: boolean;
  minWidthClass?: string;
  maxWidthClass?: string;
  onChange: (nextVal: string) => void;
  onCommit: (overrideValue?: string) => void;
  onCloseEditor: () => void;
}

export default function ExplorerInlineCellEditor({
  ariaLabel,
  placeholder,
  value,
  currentValue,
  editorMeta = { kind: 'text', options: [] },
  isRowEditing,
  hasDraftChange,
  minWidthClass = 'min-w-[92px]',
  maxWidthClass = 'max-w-[220px]',
  onChange,
  onCommit,
  onCloseEditor,
}: ExplorerInlineCellEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const sourceText = value || currentValue;
  const useTextarea = isMultilineTextValue(currentValue || value, editorMeta, 36);
  const inputType = getInputTypeForKind(editorMeta.kind);
  const textareaRows = estimateTextareaRows(sourceText, {
    charsPerLine: 18,
    minRows: 3,
    maxRows: 12,
  });

  useLayoutEffect(() => {
    if (!useTextarea || !textareaRef.current) return;
    const el = textareaRef.current;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [useTextarea, value, currentValue, textareaRows, isRowEditing]);

  if (editorMeta.kind === 'dropdown') {
    return (
      <select
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        autoFocus={!isRowEditing}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => {
          const nextOption = e.target.value;
          onChange(nextOption);
          if (!isRowEditing) {
            onCommit(nextOption);
            onCloseEditor();
          }
        }}
        onBlur={() => {
          if (!isRowEditing) onCloseEditor();
        }}
        style={{ fontSize: '16px' }}
        className="box-border rounded-lg border border-blue-400 bg-white px-2.5 py-1 text-gray-900 focus:outline-none focus:border-blue-600 cursor-pointer max-w-[250px]"
      >
        <option value="">—</option>
        {!editorMeta.options.includes(value) && value !== '' && (
          <option value={value}>{value}</option>
        )}
        {editorMeta.options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    );
  }

  if (editorMeta.kind === 'checkbox') {
    return (
      <select
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        autoFocus={!isRowEditing}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => {
          const nextBool = e.target.value;
          onChange(nextBool);
          if (!isRowEditing) {
            onCommit(nextBool);
            onCloseEditor();
          }
        }}
        onBlur={() => {
          if (!isRowEditing) onCloseEditor();
        }}
        style={{ fontSize: '16px' }}
        className="box-border rounded-lg border border-blue-400 bg-white px-2.5 py-1 text-gray-900 focus:outline-none focus:border-blue-600 cursor-pointer"
      >
        <option value="">—</option>
        <option value="true">true</option>
        <option value="false">false</option>
      </select>
    );
  }

  const saveButton = !isRowEditing && hasDraftChange && (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        onCommit();
        onCloseEditor();
      }}
      aria-label={`Save ${ariaLabel}`}
      title="Save"
      className="p-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white shrink-0 cursor-pointer"
    >
      <Check className="w-4 h-4" />
    </button>
  );

  if (useTextarea) {
    return (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="box-border flex items-start gap-1 w-full min-w-[240px] max-w-[280px]"
      >
        <textarea
          ref={textareaRef}
          rows={textareaRows}
          autoFocus={!isRowEditing}
          aria-label={ariaLabel}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            if (!isRowEditing) {
              onCommit();
              onCloseEditor();
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onCommit();
              if (!isRowEditing) onCloseEditor();
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              onChange(currentValue);
              onCloseEditor();
            }
          }}
          style={{ fontSize: '15.2px', lineHeight: '21px' }}
          className="box-border w-full rounded-lg border border-blue-400 bg-white px-2.5 py-1 text-gray-900 focus:outline-none focus:border-blue-600 resize-y"
        />
        {saveButton}
      </div>
    );
  }

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="box-border inline-flex items-center gap-1 max-w-[280px]"
    >
      <input
        type={inputType}
        step={inputType === 'number' ? 'any' : undefined}
        autoFocus={!isRowEditing}
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          if (!isRowEditing) {
            onCommit();
            onCloseEditor();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onCommit();
            if (!isRowEditing) onCloseEditor();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            onChange(currentValue);
            onCloseEditor();
          }
        }}
        style={{ fontSize: '16px' }}
        className={`box-border ${minWidthClass} ${maxWidthClass} rounded-lg border border-blue-400 bg-white px-2.5 py-1 text-gray-900 focus:outline-none focus:border-blue-600`}
      />
      {saveButton}
    </div>
  );
}