'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { LogItem } from '@/components/LogCard';
import { useUndoToast } from '@/components/UndoToastProvider';
import { createLog, deleteLog, updateLog } from '@/lib/actions/logActions';
import {
  ALL_VALUES_SENTINEL,
  buildSuggestedExplorerViewName,
  ExplorerFieldOption,
  ExplorerSortConfig,
  ExplorerViewSaveConfig,
  filterAndSortExplorerLogs,
  formatTagsDisplay,
  getAvailableExplorerFields,
  getExplorerValueOptions,
  normalizeFieldValue,
  parseTagsInput,
  pickPreferredFieldKey,
  resolveLogAttribute,
} from '@/lib/analytics/fieldValueExplorer';
import {
  coerceByEditorKind,
  FieldEditorKind,
  FieldEditorMeta,
  getNormalizedOptions,
  resolveFieldEditorMeta,
} from '@/lib/analytics/fieldEditorMeta';
import ExplorerFilterBar from '@/components/analytics/ExplorerFilterBar';
import ExplorerLogsTable from '@/components/analytics/ExplorerLogsTable';

export type { ExplorerFieldOption, FieldEditorKind, FieldEditorMeta };

interface FieldValueExplorerProps {
  userId: string;
  categories: any[];
  logs: LogItem[];
  onLogUpdated?: (updatedLog: LogItem) => void;
  onDeleteLog?: (id: string) => Promise<void> | void;
  onRefreshLogs?: () => Promise<void> | void;
  onSaveExplorerView?: (config: ExplorerViewSaveConfig) => void;
}

interface PersistedExplorerState {
  selectedCategoryId: string;
  selectedFieldKey: string;
  selectedValue: string;
  sortConfig: ExplorerSortConfig | null;
}

const SORTABLE_META_COLUMNS = new Set([
  '__title__',
  '__notes__',
  '__tags__',
  '__last_modified__',
]);

const EXPLORER_SESSION_PREFIX = 'loggerlogger_explorer_state_v1:';

function getExplorerSessionKey(userId: string): string {
  return `${EXPLORER_SESSION_PREFIX}${userId || 'default'}`;
}

function readPersistedExplorerState(userId: string): Partial<PersistedExplorerState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(getExplorerSessionKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};

    const validSort =
      parsed.sortConfig &&
      typeof parsed.sortConfig === 'object' &&
      typeof parsed.sortConfig.columnKey === 'string' &&
      (parsed.sortConfig.direction === 'asc' || parsed.sortConfig.direction === 'desc')
        ? ({
            columnKey: parsed.sortConfig.columnKey,
            direction: parsed.sortConfig.direction,
          } as ExplorerSortConfig)
        : null;

    return {
      selectedCategoryId:
        typeof parsed.selectedCategoryId === 'string' ? parsed.selectedCategoryId : '',
      selectedFieldKey:
        typeof parsed.selectedFieldKey === 'string' ? parsed.selectedFieldKey : '',
      selectedValue: typeof parsed.selectedValue === 'string' ? parsed.selectedValue : '',
      sortConfig: validSort,
    };
  } catch {
    return {};
  }
}

function writePersistedExplorerState(userId: string, state: PersistedExplorerState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(getExplorerSessionKey(userId), JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

function normalizeLookupKey(val?: string): string {
  if (!val) return '';
  return String(val)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function getLocalDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function refreshDateAttributesForLogAgain(
  sourceLog: LogItem,
  category: any
): Record<string, any> {
  const attrs = sourceLog.attributes ? { ...sourceLog.attributes } : {};
  const categoryFields: any[] = Array.isArray(category?.fields) ? category.fields : [];

  const dateFieldKeys = new Set<string>();
  categoryFields.forEach((field) => {
    const fieldType = field.fieldType || field.type;
    if (fieldType === 'date') {
      if (field.name) dateFieldKeys.add(field.name);
      if (field.label) {
        dateFieldKeys.add(normalizeLookupKey(field.label));
      }
    }
  });

  const todayStr = getLocalDateString();

  Object.keys(attrs).forEach((key) => {
    const val = attrs[key];
    const normalizedKey = normalizeLookupKey(key);
    const isDateField =
      dateFieldKeys.has(key) ||
      dateFieldKeys.has(normalizedKey) ||
      (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim()));

    if (isDateField) {
      attrs[key] = todayStr;
    }
  });

  return attrs;
}

function findMatchingCategoryField(category: any, field: ExplorerFieldOption): any {
  const fields: any[] = Array.isArray(category?.fields) ? category.fields : [];
  const targetKeys = new Set(
    [field.key, field.label, ...(field.aliases || [])]
      .map(normalizeLookupKey)
      .filter(Boolean)
  );

  return fields.find((f) => {
    const candidates = [f?.key, f?.name, f?.label]
      .map(normalizeLookupKey)
      .filter(Boolean);
    return candidates.some((c) => targetKeys.has(c));
  });
}

export default function FieldValueExplorer({
  userId,
  categories,
  logs,
  onLogUpdated,
  onDeleteLog,
  onRefreshLogs,
  onSaveExplorerView,
}: FieldValueExplorerProps) {
  const { showUndoToast } = useUndoToast();

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [selectedFieldKey, setSelectedFieldKey] = useState<string>('');
  const [selectedValue, setSelectedValue] = useState<string>('');
  const [sortConfig, setSortConfig] = useState<ExplorerSortConfig | null>(null);
  const [hasHydratedSession, setHasHydratedSession] = useState<boolean>(false);

  const prevCategoryIdRef = useRef<string | null>(null);
  const prevFieldKeyRef = useRef<string | null>(null);

  const [draftTitles, setDraftTitles] = useState<Record<string, string>>({});
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [draftTags, setDraftTags] = useState<Record<string, string>>({});
  const [savingCellKey, setSavingCellKey] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  // Hydrate persisted Field Explorer selections from sessionStorage
  useEffect(() => {
    const saved = readPersistedExplorerState(userId);
    if (saved.selectedCategoryId) {
      setSelectedCategoryId(saved.selectedCategoryId);
    }
    if (saved.selectedFieldKey) {
      setSelectedFieldKey(saved.selectedFieldKey);
    }
    if (saved.selectedValue) {
      setSelectedValue(saved.selectedValue);
    }
    if (saved.sortConfig) {
      setSortConfig(saved.sortConfig);
    }
    setHasHydratedSession(true);
  }, [userId]);

  // Persist Field Explorer selections to sessionStorage after hydration
  useEffect(() => {
    if (!hasHydratedSession) return;
    writePersistedExplorerState(userId, {
      selectedCategoryId,
      selectedFieldKey,
      selectedValue,
      sortConfig,
    });
  }, [
    userId,
    hasHydratedSession,
    selectedCategoryId,
    selectedFieldKey,
    selectedValue,
    sortConfig,
  ]);

  useEffect(() => {
    if (!hasHydratedSession || categories.length === 0) return;

    if (!selectedCategoryId) {
      setSelectedCategoryId(String(categories[0]._id));
      return;
    }

    const exists = categories.some((c) => String(c._id) === String(selectedCategoryId));
    if (!exists) {
      setSelectedCategoryId(String(categories[0]._id));
    }
  }, [hasHydratedSession, categories, selectedCategoryId]);

  // Reset field & value when the user explicitly switches categories
  useEffect(() => {
    if (!hasHydratedSession) return;
    if (prevCategoryIdRef.current === null) {
      prevCategoryIdRef.current = selectedCategoryId;
      return;
    }
    if (prevCategoryIdRef.current !== selectedCategoryId) {
      prevCategoryIdRef.current = selectedCategoryId;
      setSelectedFieldKey('');
      setSelectedValue('');
      setSortConfig(null);
    }
  }, [hasHydratedSession, selectedCategoryId]);

  // Reset value filter when the user explicitly switches fields
  useEffect(() => {
    if (!hasHydratedSession) return;
    if (prevFieldKeyRef.current === null) {
      prevFieldKeyRef.current = selectedFieldKey;
      return;
    }
    if (prevFieldKeyRef.current !== selectedFieldKey) {
      prevFieldKeyRef.current = selectedFieldKey;
      setSelectedValue('');
    }
  }, [hasHydratedSession, selectedFieldKey]);

  const selectedCategoryObj = useMemo(
    () => categories.find((c) => String(c._id) === String(selectedCategoryId)),
    [categories, selectedCategoryId]
  );

  const categoryLogs = useMemo(() => {
    if (!selectedCategoryId) return [];
    return logs.filter(
      (log) => log.categoryId && String(log.categoryId) === String(selectedCategoryId)
    );
  }, [logs, selectedCategoryId]);

  const availableFields = useMemo(() => {
    const rawFields = getAvailableExplorerFields(selectedCategoryObj, categoryLogs);
    return rawFields.map((field) => {
      if ((field.kind || 'attribute') !== 'attribute') return field;
      const schema = findMatchingCategoryField(selectedCategoryObj, field);
      const schemaOptions = getNormalizedOptions(
        schema?.options ?? schema?.optionsString
      );
      const resolvedType =
        schema?.fieldType ||
        schema?.type ||
        field.type ||
        (schemaOptions.length > 0 ? 'select' : undefined);
      const mergedOptions =
        schemaOptions.length > 0
          ? schemaOptions
          : getNormalizedOptions(field.options);

      return {
        ...field,
        type: resolvedType,
        options: mergedOptions.length > 0 ? mergedOptions : field.options,
      };
    });
  }, [selectedCategoryObj, categoryLogs]);

  useEffect(() => {
    if (!hasHydratedSession) return;
    if (availableFields.length === 0) {
      if (categories.length > 0 && selectedCategoryId) {
        setSelectedFieldKey('');
        setSelectedValue('');
      }
      return;
    }
    if (!selectedFieldKey || !availableFields.some((f) => f.key === selectedFieldKey)) {
      setSelectedFieldKey(pickPreferredFieldKey(availableFields));
    }
  }, [hasHydratedSession, categories.length, selectedCategoryId, availableFields, selectedFieldKey]);

  useEffect(() => {
    if (!hasHydratedSession || !sortConfig) return;
    if (availableFields.length === 0) return;
    if (
      !SORTABLE_META_COLUMNS.has(sortConfig.columnKey) &&
      !availableFields.some((f) => f.key === sortConfig.columnKey)
    ) {
      setSortConfig(null);
    }
  }, [hasHydratedSession, availableFields, sortConfig]);

  const activeField = useMemo(
    () => availableFields.find((f) => f.key === selectedFieldKey) || null,
    [availableFields, selectedFieldKey]
  );

  const attributeFields = useMemo(
    () => availableFields.filter((f) => (f.kind || 'attribute') === 'attribute'),
    [availableFields]
  );

  const valueOptions = useMemo(
    () => getExplorerValueOptions(categoryLogs, activeField),
    [categoryLogs, activeField]
  );

  useEffect(() => {
    if (!hasHydratedSession || !activeField) return;
    if (
      selectedValue !== '' &&
      (selectedValue === ALL_VALUES_SENTINEL ||
        valueOptions.some((v) => v.value === selectedValue))
    ) {
      return;
    }
    const firstWithLogs = valueOptions.find((v) => v.count > 0);
    if (firstWithLogs) setSelectedValue(firstWithLogs.value);
    else if (valueOptions.length > 0) setSelectedValue(valueOptions[0].value);
    else setSelectedValue(ALL_VALUES_SENTINEL);
  }, [hasHydratedSession, activeField, valueOptions, selectedValue]);

  const sortedLogs = useMemo(
    () =>
      filterAndSortExplorerLogs(
        categoryLogs,
        activeField,
        selectedValue,
        sortConfig,
        attributeFields
      ),
    [categoryLogs, activeField, selectedValue, sortConfig, attributeFields]
  );

  useEffect(() => {
    if (sortedLogs.length === 0) return;

    setDraftTitles((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const log of sortedLogs) {
        if (!(log._id in next)) {
          next[log._id] = log.title || '';
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    setDraftInputs((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const log of sortedLogs) {
        for (const field of attributeFields) {
          const cellId = `${log._id}::${field.key}`;
          if (!(cellId in next)) {
            next[cellId] = normalizeFieldValue(
              resolveLogAttribute(log.attributes, field).value
            );
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });

    setDraftNotes((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const log of sortedLogs) {
        if (!(log._id in next)) {
          next[log._id] = log.notes || '';
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    setDraftTags((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const log of sortedLogs) {
        if (!(log._id in next)) {
          next[log._id] = formatTagsDisplay(log.tags);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [sortedLogs, attributeFields]);

  const handleToggleSort = (columnKey: string) => {
    setSortConfig((prev) => {
      if (!prev || prev.columnKey !== columnKey) {
        return { columnKey, direction: 'asc' };
      }
      if (prev.direction === 'asc') {
        return { columnKey, direction: 'desc' };
      }
      return null;
    });
  };

  const commitInlineTitleUpdate = async (log: LogItem, nextTitleValue: string) => {
    if (savingCellKey) return;
    const trimmed = nextTitleValue.trim();
    if (!trimmed) {
      setFeedbackMessage('Title cannot be empty.');
      return;
    }

    setSavingCellKey(`${log._id}::__title__`);
    setFeedbackMessage(null);
    try {
      const updated = await updateLog(log._id, userId, { title: trimmed });
      const mergedLog: LogItem = {
        ...log,
        ...(updated || {}),
        title: updated?.title ?? trimmed,
      };
      setDraftTitles((prev) => ({ ...prev, [log._id]: mergedLog.title || '' }));
      setFeedbackMessage(`Updated title to "${mergedLog.title}".`);
      onLogUpdated?.(mergedLog);
    } catch (error) {
      console.error('Failed to update title inline:', error);
      setFeedbackMessage('Could not update title. Please try again.');
    } finally {
      setSavingCellKey(null);
    }
  };

  const commitInlineFieldUpdate = async (
    log: LogItem,
    field: ExplorerFieldOption,
    nextRawValue: string
  ) => {
    if (savingCellKey) return;
    const cellId = `${log._id}::${field.key}`;
    const { attrKey, value: currentAttrValue } = resolveLogAttribute(
      log.attributes,
      field
    );
    const editorMeta = resolveFieldEditorMeta(
      selectedCategoryObj,
      field,
      currentAttrValue
    );
    const coerced = coerceByEditorKind(nextRawValue, editorMeta, field.type);
    const updatedAttributes = {
      ...(log.attributes || {}),
      [attrKey || field.key]: coerced,
    };

    setSavingCellKey(cellId);
    setFeedbackMessage(null);
    try {
      const updated = await updateLog(log._id, userId, {
        attributes: updatedAttributes,
      });
      const mergedLog: LogItem = {
        ...log,
        ...(updated || {}),
        attributes: updated?.attributes ?? updatedAttributes,
      };
      setDraftInputs((prev) => ({
        ...prev,
        [cellId]: normalizeFieldValue(
          resolveLogAttribute(mergedLog.attributes, field).value
        ),
      }));
      setFeedbackMessage(`Updated "${field.label}" on "${log.title}".`);
      onLogUpdated?.(mergedLog);
    } catch (error) {
      console.error('Failed to update field inline:', error);
      setFeedbackMessage('Could not update field value. Please try again.');
    } finally {
      setSavingCellKey(null);
    }
  };

  const commitInlineNotesUpdate = async (log: LogItem, nextNotesValue: string) => {
    if (savingCellKey) return;
    setSavingCellKey(`${log._id}::__notes__`);
    setFeedbackMessage(null);
    try {
      const updated = await updateLog(log._id, userId, { notes: nextNotesValue });
      const mergedLog: LogItem = {
        ...log,
        ...(updated || {}),
        notes: updated?.notes ?? nextNotesValue,
      };
      setDraftNotes((prev) => ({ ...prev, [log._id]: mergedLog.notes || '' }));
      setFeedbackMessage(`Updated notes on "${log.title}".`);
      onLogUpdated?.(mergedLog);
    } catch (error) {
      console.error('Failed to update notes inline:', error);
      setFeedbackMessage('Could not update notes. Please try again.');
    } finally {
      setSavingCellKey(null);
    }
  };

  const commitInlineTagsUpdate = async (log: LogItem, nextTagsRaw: string) => {
    if (savingCellKey) return;
    const parsedTags = parseTagsInput(nextTagsRaw);
    setSavingCellKey(`${log._id}::__tags__`);
    setFeedbackMessage(null);
    try {
      const updated = await updateLog(log._id, userId, { tags: parsedTags });
      const mergedLog: LogItem = {
        ...log,
        ...(updated || {}),
        tags: Array.isArray(updated?.tags) ? updated.tags : parsedTags,
      };
      setDraftTags((prev) => ({
        ...prev,
        [log._id]: formatTagsDisplay(mergedLog.tags),
      }));
      setFeedbackMessage(`Updated tags on "${log.title}".`);
      onLogUpdated?.(mergedLog);
    } catch (error) {
      console.error('Failed to update tags inline:', error);
      setFeedbackMessage('Could not update tags. Please try again.');
    } finally {
      setSavingCellKey(null);
    }
  };

  const handleLogAgain = useCallback(
    async (targetLog: LogItem) => {
      const resolvedUserId = userId || targetLog.userId;
      const rawCategoryId =
        typeof targetLog.categoryId === 'object' && targetLog.categoryId !== null
          ? (targetLog.categoryId as any)._id ||
            (targetLog.categoryId as any).id ||
            String(targetLog.categoryId)
          : targetLog.categoryId;

      const matchingCategory =
        categories.find((c) => String(c._id) === String(rawCategoryId)) ||
        selectedCategoryObj;

      setFeedbackMessage(null);
      try {
        const created = await createLog({
          userId: resolvedUserId,
          categoryId: rawCategoryId || undefined,
          categoryName: targetLog.categoryName,
          categoryIcon: targetLog.categoryIcon,
          categoryColor: targetLog.categoryColor,
          title: targetLog.title,
          notes: targetLog.notes || '',
          tags: Array.isArray(targetLog.tags) ? [...targetLog.tags] : [],
          attributes: refreshDateAttributesForLogAgain(targetLog, matchingCategory),
          timestamp: new Date(),
        });

        if (created) {
          onLogUpdated?.(created);
        } else {
          await onRefreshLogs?.();
        }
        setFeedbackMessage(`Logged "${targetLog.title}" again.`);
      } catch (error) {
        console.error('Failed to log again:', error);
        setFeedbackMessage('Could not log entry again. Please try again.');
      }
    },
    [userId, categories, selectedCategoryObj, onLogUpdated, onRefreshLogs]
  );

  const handleDelete = useCallback(
    async (id: string) => {
      const deletedSnapshot = logs.find((log) => log._id === id);
      const resolvedUserId = userId || deletedSnapshot?.userId || '';
      setFeedbackMessage(null);

      try {
        if (onDeleteLog) {
          await onDeleteLog(id);
        } else if (resolvedUserId) {
          await deleteLog(id, resolvedUserId);
          await onRefreshLogs?.();
        }

        if (deletedSnapshot && resolvedUserId) {
          const rawCategoryId =
            typeof deletedSnapshot.categoryId === 'object' &&
            deletedSnapshot.categoryId !== null
              ? (deletedSnapshot.categoryId as any)._id ||
                (deletedSnapshot.categoryId as any).id ||
                String(deletedSnapshot.categoryId)
              : deletedSnapshot.categoryId;

          showUndoToast({
            message: `Deleted "${deletedSnapshot.title || 'log'}"`,
            onUndo: async () => {
              const restored = await createLog({
                userId: resolvedUserId,
                categoryId: rawCategoryId || undefined,
                categoryName: deletedSnapshot.categoryName,
                categoryIcon: deletedSnapshot.categoryIcon,
                categoryColor: deletedSnapshot.categoryColor,
                title: deletedSnapshot.title,
                notes: deletedSnapshot.notes || '',
                tags: Array.isArray(deletedSnapshot.tags)
                  ? [...deletedSnapshot.tags]
                  : [],
                attributes: deletedSnapshot.attributes || {},
                timestamp: deletedSnapshot.timestamp
                  ? new Date(deletedSnapshot.timestamp)
                  : undefined,
              });
              if (restored) {
                onLogUpdated?.(restored);
              } else {
                await onRefreshLogs?.();
              }
            },
          });
        }
      } catch (error) {
        console.error('Failed to delete log:', error);
        setFeedbackMessage('Could not delete log entry. Please try again.');
      }
    },
    [logs, userId, onDeleteLog, onRefreshLogs, showUndoToast, onLogUpdated]
  );

  const suggestedViewName = useMemo(
    () =>
      buildSuggestedExplorerViewName(
        selectedCategoryObj?.name,
        selectedValue,
        activeField,
        selectedFieldKey
      ),
    [selectedCategoryObj?.name, selectedValue, activeField, selectedFieldKey]
  );

  if (categories.length === 0) return null;

  return (
    <section className="bg-white border border-blue-100 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
      <ExplorerFilterBar
        categories={categories}
        categoryLogsCount={categoryLogs.length}
        selectedCategoryId={selectedCategoryId}
        onCategoryChange={setSelectedCategoryId}
        availableFields={availableFields}
        selectedFieldKey={selectedFieldKey}
        onFieldChange={setSelectedFieldKey}
        valueOptions={valueOptions}
        selectedValue={selectedValue}
        onValueChange={setSelectedValue}
        onSaveExplorerView={onSaveExplorerView}
        suggestedViewName={suggestedViewName}
      />

      {feedbackMessage && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-blue-50/70 border border-blue-100 px-3 py-2 text-[15.2px] text-blue-800">
          <span>{feedbackMessage}</span>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            aria-label="Dismiss status message"
            className="p-0.5 text-blue-500 hover:text-blue-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div>
        <ExplorerLogsTable
          userId={userId}
          categories={categories}
          selectedCategory={selectedCategoryObj}
          sortedLogs={sortedLogs}
          activeField={activeField}
          selectedFieldKey={selectedFieldKey}
          selectedValue={selectedValue}
          attributeFields={attributeFields}
          sortConfig={sortConfig}
          onToggleSort={handleToggleSort}
          onClearSort={() => setSortConfig(null)}
          draftTitles={draftTitles}
          onDraftTitleChange={(logId, val) =>
            setDraftTitles((prev) => ({ ...prev, [logId]: val }))
          }
          onCommitTitle={commitInlineTitleUpdate}
          draftInputs={draftInputs}
          onDraftInputChange={(cellId, val) =>
            setDraftInputs((prev) => ({ ...prev, [cellId]: val }))
          }
          onCommitAttribute={commitInlineFieldUpdate}
          draftNotes={draftNotes}
          onDraftNotesChange={(logId, val) =>
            setDraftNotes((prev) => ({ ...prev, [logId]: val }))
          }
          onCommitNotes={commitInlineNotesUpdate}
          draftTags={draftTags}
          onDraftTagsChange={(logId, val) =>
            setDraftTags((prev) => ({ ...prev, [logId]: val }))
          }
          onCommitTags={commitInlineTagsUpdate}
          savingCellKey={savingCellKey}
          onDeleteLog={handleDelete}
          onLogAgain={handleLogAgain}
          onRefreshLogs={onRefreshLogs}
        />
      </div>
    </section>
  );
}