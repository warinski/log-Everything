'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { Download, FileSpreadsheet, FileJson, Eye, EyeOff, BarChart3, Loader2 } from 'lucide-react';
import { createLog, deleteLog, getFilteredLogs, updateLog } from '@/lib/actions/logActions';
import { getUserCategories } from '@/lib/actions/categoryActions';
import {
  getSavedViews,
  createSavedView,
  updateSavedView,
  renameSavedView,
  deleteSavedView,
  restoreSavedView,
} from '@/lib/actions/savedViewActions';
import { LogItem } from '@/components/LogCard';
import { CategoryTemplate } from '@/components/LogModal';
import { useUndoToast } from '@/components/UndoToastProvider';
import SavedViewsBar from '@/components/analytics/SavedViewsBar';
import AnalyticsFilters from '@/components/analytics/AnalyticsFilters';
import SummaryCardsSection from '@/components/analytics/SummaryCardsSection';
import ExplorerLogsTable from '@/components/analytics/ExplorerLogsTable';
import { SortConfig } from '@/components/analytics/AnalyticsDataTable';
import CardExpandModal from '@/components/analytics/CardExpandModal';
import ExpandedCardContent, {
  ExpandedCardTarget,
} from '@/components/analytics/ExpandedCardContent';
import { exportAnalyticsLogs } from '@/lib/analytics/exportLogs';
import { AnalyticsCardKey, SavedAnalyticsView } from '@/lib/analytics/savedViews';
import {
  discoverDynamicColumns,
  computeAggregates,
  buildPieSlices,
  parseNumeric,
} from '@/lib/analytics/aggregations';
import {
  ExplorerFieldOption,
  ExplorerSortConfig,
  formatTagsDisplay,
  getAvailableExplorerFields,
  normalizeFieldValue,
  parseTagsInput,
  resolveLogAttribute,
} from '@/lib/analytics/fieldValueExplorer';
import { coerceByEditorKind, resolveFieldEditorMeta } from '@/lib/analytics/fieldEditorMeta';
import { TrendGranularity } from '@/lib/analytics/timelineTrend';

interface AnalyticsClientProps {
  userId: string;
}

interface PersistedAnalyticsState {
  selectedCategories: string[];
  searchQuery: string;
  dateFrom: string;
  dateTo: string;
  activeViewId: string | null;
  lastAppliedViewId: string | null;
  timelineGranularity: TrendGranularity;
  timelineMetricKey: string;
  breakdownFieldKey: string;
  breakdownMetricKey: string;
  hiddenCardKeys: AnalyticsCardKey[];
  selectedPieFieldKey: string;
  showDataTable: boolean;
  sortConfigs: SortConfig[];
}

const ANALYTICS_SESSION_PREFIX = 'loggerlogger_analytics_state_v1:';
const ANALYTICS_LOG_LIMIT = 500;

function getAnalyticsSessionKey(userId: string): string {
  return `${ANALYTICS_SESSION_PREFIX}${userId || 'default'}`;
}

function readPersistedAnalyticsState(userId: string): Partial<PersistedAnalyticsState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(getAnalyticsSessionKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};

    const validGranularities: TrendGranularity[] = ['day', 'week', 'month'];
    const granularity: TrendGranularity = validGranularities.includes(parsed.timelineGranularity)
      ? parsed.timelineGranularity
      : 'day';

    return {
      selectedCategories: Array.isArray(parsed.selectedCategories)
        ? parsed.selectedCategories.filter((id: unknown): id is string => typeof id === 'string')
        : [],
      searchQuery: typeof parsed.searchQuery === 'string' ? parsed.searchQuery : '',
      dateFrom: typeof parsed.dateFrom === 'string' ? parsed.dateFrom : '',
      dateTo: typeof parsed.dateTo === 'string' ? parsed.dateTo : '',
      activeViewId: typeof parsed.activeViewId === 'string' ? parsed.activeViewId : null,
      lastAppliedViewId:
        typeof parsed.lastAppliedViewId === 'string' ? parsed.lastAppliedViewId : null,
      timelineGranularity: granularity,
      timelineMetricKey:
        typeof parsed.timelineMetricKey === 'string' && parsed.timelineMetricKey
          ? parsed.timelineMetricKey
          : '__count__',
      breakdownFieldKey:
        typeof parsed.breakdownFieldKey === 'string' ? parsed.breakdownFieldKey : '',
      breakdownMetricKey:
        typeof parsed.breakdownMetricKey === 'string' ? parsed.breakdownMetricKey : '',
      hiddenCardKeys: Array.isArray(parsed.hiddenCardKeys)
        ? (parsed.hiddenCardKeys as AnalyticsCardKey[])
        : [],
      selectedPieFieldKey:
        typeof parsed.selectedPieFieldKey === 'string' ? parsed.selectedPieFieldKey : '',
      showDataTable: Boolean(parsed.showDataTable),
      sortConfigs: Array.isArray(parsed.sortConfigs)
        ? (parsed.sortConfigs as SortConfig[])
        : [],
    };
  } catch {
    return {};
  }
}

function writePersistedAnalyticsState(userId: string, state: PersistedAnalyticsState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(getAnalyticsSessionKey(userId), JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

export default function AnalyticsClient({ userId }: AnalyticsClientProps) {
  const searchParams = useSearchParams();
  const requestedViewId = searchParams.get('view');
  const appliedQueryViewIdRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const { showUndoToast } = useUndoToast();

  const [categories, setCategories] = useState<CategoryTemplate[]>([]);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isFetchingLogs, setIsFetchingLogs] = useState(true);
  const [hasHydratedSession, setHasHydratedSession] = useState(false);

  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const [savedViews, setSavedViews] = useState<SavedAnalyticsView[]>([]);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [lastAppliedViewId, setLastAppliedViewId] = useState<string | null>(null);
  const [deletedView, setDeletedView] = useState<SavedAnalyticsView | null>(null);
  const [isSavingView, setIsSavingView] = useState(false);

  const [timelineGranularity, setTimelineGranularity] = useState<TrendGranularity>('day');
  const [timelineMetricKey, setTimelineMetricKey] = useState<string>('__count__');
  const [breakdownFieldKey, setBreakdownFieldKey] = useState<string>('');
  const [breakdownMetricKey, setBreakdownMetricKey] = useState<string>('');
  const [hiddenCardKeys, setHiddenCardKeys] = useState<AnalyticsCardKey[]>([]);

  const [expandedCard, setExpandedCard] = useState<ExpandedCardTarget>(null);
  const [modalHoveredSliceIndex, setModalHoveredSliceIndex] = useState<number | null>(null);

  const [selectedPieFieldKey, setSelectedPieFieldKey] = useState<string>('');
  const [showDataTable, setShowDataTable] = useState<boolean>(false);
  const [sortConfigs, setSortConfigs] = useState<SortConfig[]>([]);

  // Inline edit draft & save state for ExplorerLogsTable
  const [draftTitles, setDraftTitles] = useState<Record<string, string>>({});
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [draftTags, setDraftTags] = useState<Record<string, string>>({});
  const [savingCellKey, setSavingCellKey] = useState<string | null>(null);

  // Hydrate persisted analytics inputs & view controls from sessionStorage
  useEffect(() => {
    const saved = readPersistedAnalyticsState(userId);
    if (saved.selectedCategories) setSelectedCategories(saved.selectedCategories);
    if (typeof saved.searchQuery === 'string') setSearchQuery(saved.searchQuery);
    if (typeof saved.dateFrom === 'string') setDateFrom(saved.dateFrom);
    if (typeof saved.dateTo === 'string') setDateTo(saved.dateTo);
    if (saved.activeViewId !== undefined) setActiveViewId(saved.activeViewId);
    if (saved.lastAppliedViewId !== undefined) setLastAppliedViewId(saved.lastAppliedViewId);
    if (saved.timelineGranularity) setTimelineGranularity(saved.timelineGranularity);
    if (saved.timelineMetricKey) setTimelineMetricKey(saved.timelineMetricKey);
    if (typeof saved.breakdownFieldKey === 'string') setBreakdownFieldKey(saved.breakdownFieldKey);
    if (typeof saved.breakdownMetricKey === 'string')
      setBreakdownMetricKey(saved.breakdownMetricKey);
    if (saved.hiddenCardKeys) setHiddenCardKeys(saved.hiddenCardKeys);
    if (typeof saved.selectedPieFieldKey === 'string')
      setSelectedPieFieldKey(saved.selectedPieFieldKey);
    if (typeof saved.showDataTable === 'boolean') setShowDataTable(saved.showDataTable);
    if (Array.isArray(saved.sortConfigs)) setSortConfigs(saved.sortConfigs);

    setHasHydratedSession(true);
  }, [userId]);

  // Persist analytics state changes to sessionStorage after hydration
  useEffect(() => {
    if (!hasHydratedSession) return;
    writePersistedAnalyticsState(userId, {
      selectedCategories,
      searchQuery,
      dateFrom,
      dateTo,
      activeViewId,
      lastAppliedViewId,
      timelineGranularity,
      timelineMetricKey,
      breakdownFieldKey,
      breakdownMetricKey,
      hiddenCardKeys,
      selectedPieFieldKey,
      showDataTable,
      sortConfigs,
    });
  }, [
    userId,
    hasHydratedSession,
    selectedCategories,
    searchQuery,
    dateFrom,
    dateTo,
    activeViewId,
    lastAppliedViewId,
    timelineGranularity,
    timelineMetricKey,
    breakdownFieldKey,
    breakdownMetricKey,
    hiddenCardKeys,
    selectedPieFieldKey,
    showDataTable,
    sortConfigs,
  ]);

  const invalidateActiveView = useCallback(() => {
    setActiveViewId(null);
  }, []);

  const loadData = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    try {
      setIsLoading(true);
      setIsFetchingLogs(true);
      const [fetchedCats, fetchedLogs, fetchedViews] = await Promise.all([
        getUserCategories(userId),
        getFilteredLogs({ userId, limit: ANALYTICS_LOG_LIMIT }),
        getSavedViews(userId),
      ]);
      if (seq !== requestSeqRef.current) return;
      setCategories(fetchedCats || []);
      setLogs(fetchedLogs || []);
      setSavedViews(fetchedViews || []);
    } catch (error) {
      if (seq !== requestSeqRef.current) return;
      console.error('Failed to load analytics data:', error);
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
        setIsFetchingLogs(false);
      }
    }
  }, [userId]);

  useEffect(() => {
    loadData();
    const handleRefresh = () => loadData();
    window.addEventListener('logCreated', handleRefresh);
    window.addEventListener('categoryCreated', handleRefresh);
    return () => {
      window.removeEventListener('logCreated', handleRefresh);
      window.removeEventListener('categoryCreated', handleRefresh);
    };
  }, [loadData]);

  const buildCurrentViewPayload = useCallback(
    () => ({
      selectedCategory: selectedCategories.join(','),
      selectedCategories,
      searchQuery,
      dateFrom,
      dateTo,
      sortConfigs,
      pieFieldKey: selectedPieFieldKey,
      timelineGranularity,
      timelineMetricKey,
      breakdownFieldKey,
      breakdownMetricKey,
      hiddenCardKeys,
    }),
    [
      selectedCategories,
      searchQuery,
      dateFrom,
      dateTo,
      sortConfigs,
      selectedPieFieldKey,
      timelineGranularity,
      timelineMetricKey,
      breakdownFieldKey,
      breakdownMetricKey,
      hiddenCardKeys,
    ]
  );

  const handleSaveCurrentView = useCallback(
    async (name: string) => {
      const trimmed = name.trim();
      if (!trimmed || isSavingView) return;
      setIsSavingView(true);
      try {
        const createdView = await createSavedView({
          userId,
          name: trimmed,
          ...buildCurrentViewPayload(),
        });
        setSavedViews((prev) => [createdView, ...prev]);
        setActiveViewId(createdView.id);
        setLastAppliedViewId(createdView.id);
      } catch (error) {
        console.error('Failed to save view:', error);
      } finally {
        setIsSavingView(false);
      }
    },
    [userId, buildCurrentViewPayload, isSavingView]
  );

  const handleUpdateView = useCallback(
    async (id: string) => {
      if (isSavingView) return;
      setIsSavingView(true);
      try {
        const updatedView = await updateSavedView(id, userId, buildCurrentViewPayload());
        setSavedViews((prev) => prev.map((v) => (v.id === id ? updatedView : v)));
        setActiveViewId(updatedView.id);
        setLastAppliedViewId(updatedView.id);
      } catch (error) {
        console.error('Failed to update view:', error);
      } finally {
        setIsSavingView(false);
      }
    },
    [userId, buildCurrentViewPayload, isSavingView]
  );

  const handleRenameView = useCallback(
    async (id: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      try {
        const updatedView = await renameSavedView(id, userId, trimmed);
        setSavedViews((prev) => prev.map((v) => (v.id === id ? updatedView : v)));
      } catch (error) {
        console.error('Failed to rename view:', error);
      }
    },
    [userId]
  );

  const handleApplyView = useCallback((view: SavedAnalyticsView) => {
    setSelectedCategories(
      Array.isArray(view.selectedCategories)
        ? view.selectedCategories
        : view.selectedCategory
          ? view.selectedCategory.split(',').filter(Boolean)
          : []
    );
    setSearchQuery(view.searchQuery || '');
    setDateFrom(view.dateFrom || '');
    setDateTo(view.dateTo || '');
    setSortConfigs(
      Array.isArray(view.sortConfigs) ? (view.sortConfigs as SortConfig[]) : []
    );
    setSelectedPieFieldKey(view.pieFieldKey || '');
    setTimelineGranularity(view.timelineGranularity || 'day');
    setTimelineMetricKey(view.timelineMetricKey || '__count__');
    setBreakdownFieldKey(view.breakdownFieldKey || '');
    setBreakdownMetricKey(view.breakdownMetricKey || '');
    setHiddenCardKeys(Array.isArray(view.hiddenCardKeys) ? view.hiddenCardKeys : []);
    setActiveViewId(view.id);
    setLastAppliedViewId(view.id);
  }, []);

  useEffect(() => {
    if (!requestedViewId) {
      appliedQueryViewIdRef.current = null;
      return;
    }
    if (savedViews.length === 0 || appliedQueryViewIdRef.current === requestedViewId) {
      return;
    }
    const target = savedViews.find((v) => v.id === requestedViewId);
    if (target) {
      appliedQueryViewIdRef.current = requestedViewId;
      handleApplyView(target);
    }
  }, [requestedViewId, savedViews, handleApplyView]);

  const handleDeleteView = useCallback(
    async (id: string) => {
      const targetView = savedViews.find((v) => v.id === id) ?? null;
      try {
        await deleteSavedView(id, userId);
        setSavedViews((prev) => prev.filter((v) => v.id !== id));
        if (activeViewId === id) setActiveViewId(null);
        if (lastAppliedViewId === id) setLastAppliedViewId(null);
        if (targetView) setDeletedView(targetView);
      } catch (error) {
        console.error('Failed to delete view:', error);
      }
    },
    [userId, savedViews, activeViewId, lastAppliedViewId]
  );

  const handleUndoDelete = useCallback(async () => {
    if (!deletedView) return;
    const toRestore = deletedView;
    setDeletedView(null);
    try {
      const { id: _oldId, createdAt: _oldCreatedAt, ...payload } = toRestore;
      const restored = await restoreSavedView(userId, payload);
      setSavedViews((prev) => [restored, ...prev]);
    } catch (error) {
      console.error('Failed to restore saved view:', error);
    }
  }, [deletedView, userId]);

  const singleCategoryObj = useMemo(
    () =>
      selectedCategories.length === 1
        ? categories.find((c) => c._id === selectedCategories[0])
        : undefined,
    [categories, selectedCategories]
  );

  const getLogTimestamp = useCallback(
    (log: any): Date => new Date(log.timestamp || log.loggedAt || log.createdAt),
    []
  );

  const getLogEffectiveDate = useCallback(
    (log: any): Date => {
      if (log.attributes) {
        const dateKey = Object.keys(log.attributes).find(
          (k) => k.toLowerCase() === 'date' || k.toLowerCase().includes('date')
        );
        if (dateKey && log.attributes[dateKey]) {
          const parsedCustomDate = new Date(log.attributes[dateKey]);
          if (!isNaN(parsedCustomDate.getTime())) return parsedCustomDate;
        }
      }
      return getLogTimestamp(log);
    },
    [getLogTimestamp]
  );

  const filteredLogs = useMemo(() => {
    const selectedSet = new Set(selectedCategories);
    const q = searchQuery.trim().toLowerCase();

    let fromBound: Date | null = null;
    if (dateFrom) {
      fromBound = new Date(dateFrom);
      fromBound.setHours(0, 0, 0, 0);
    }

    let toBound: Date | null = null;
    if (dateTo) {
      toBound = new Date(dateTo);
      toBound.setHours(23, 59, 59, 999);
    }

    return logs.filter((log: any) => {
      if (selectedSet.size > 0 && (!log.categoryId || !selectedSet.has(log.categoryId))) {
        return false;
      }
      if (fromBound || toBound) {
        const logDate = getLogEffectiveDate(log);
        if (fromBound && logDate < fromBound) return false;
        if (toBound && logDate > toBound) return false;
      }
      if (q !== '') {
        const matchesText =
          log.title?.toLowerCase().includes(q) ||
          log.notes?.toLowerCase().includes(q) ||
          log.tags?.some((t: string) => t.toLowerCase().includes(q)) ||
          Object.values(log.attributes || {}).some((v) =>
            String(v).toLowerCase().includes(q)
          );
        if (!matchesText) return false;
      }
      return true;
    });
  }, [logs, selectedCategories, searchQuery, dateFrom, dateTo, getLogEffectiveDate]);

  const dynamicColumns = useMemo(
    () =>
      discoverDynamicColumns(
        singleCategoryObj,
        selectedCategories,
        categories,
        filteredLogs
      ),
    [singleCategoryObj, selectedCategories, categories, filteredLogs]
  );

  const explorerAttributeFields: ExplorerFieldOption[] = useMemo(() => {
    const fromExplorer = getAvailableExplorerFields(
      singleCategoryObj,
      filteredLogs,
      categories
    ).filter((f) => (f.kind || 'attribute') === 'attribute');
    if (fromExplorer.length > 0) return fromExplorer;

    return dynamicColumns.map((col) => ({
      key: col.key,
      label: col.label,
      kind: 'attribute' as const,
      type: col.type,
      aliases: [],
    }));
  }, [singleCategoryObj, filteredLogs, categories, dynamicColumns]);

  const getCellValue = useCallback(
    (log: any, colKey: string) => {
      if (colKey === 'title') return log.title || '';
      if (colKey === 'category') return log.categoryName || 'General';
      if (colKey === 'timestamp') return getLogTimestamp(log).getTime();
      if (colKey === 'tags') return (log.tags || []).join(', ');
      return log.attributes?.[colKey] ?? '';
    },
    [getLogTimestamp]
  );

  const handleSort = (key: string, e: React.MouseEvent) => {
    invalidateActiveView();
    setSortConfigs((prev) => {
      const existingIndex = prev.findIndex((s) => s.key === key);
      if (e.shiftKey) {
        if (existingIndex > -1) {
          const updated = [...prev];
          updated[existingIndex] = {
            key,
            direction: updated[existingIndex].direction === 'asc' ? 'desc' : 'asc',
          };
          return updated;
        }
        return [...prev, { key, direction: 'asc' }];
      }
      if (existingIndex === 0 && prev.length === 1) {
        return [{ key, direction: prev[0].direction === 'asc' ? 'desc' : 'asc' }];
      }
      return [{ key, direction: 'asc' }];
    });
  };

  void handleSort;

  const handleExplorerToggleSort = useCallback(
    (columnKey: string) => {
      invalidateActiveView();
      const mappedKey =
        columnKey === '__title__'
          ? 'title'
          : columnKey === '__tags__'
            ? 'tags'
            : columnKey === '__last_modified__'
              ? 'timestamp'
              : columnKey;

      setSortConfigs((prev) => {
        const current = prev[0];
        if (!current || current.key !== mappedKey) {
          return [{ key: mappedKey, direction: 'asc' }];
        }
        if (current.direction === 'asc') {
          return [{ key: mappedKey, direction: 'desc' }];
        }
        return [];
      });
    },
    [invalidateActiveView]
  );

  const explorerSortConfig: ExplorerSortConfig | null = useMemo(() => {
    const primary = sortConfigs[0];
    if (!primary) return null;
    const mappedColKey =
      primary.key === 'title'
        ? '__title__'
        : primary.key === 'tags'
          ? '__tags__'
          : primary.key === 'timestamp'
            ? '__last_modified__'
            : primary.key;
    return { columnKey: mappedColKey, direction: primary.direction };
  }, [sortConfigs]);

  const sortedLogs = useMemo(() => {
    if (sortConfigs.length === 0) {
      return [...filteredLogs];
    }
    const copy = [...filteredLogs];
    copy.sort((a, b) => {
      for (const config of sortConfigs) {
        const valA = getCellValue(a, config.key);
        const valB = getCellValue(b, config.key);
        const numA = parseNumeric(valA);
        const numB = parseNumeric(valB);

        const comparison =
          numA !== null && numB !== null
            ? numA - numB
            : String(valA).localeCompare(String(valB), undefined, {
                numeric: true,
                sensitivity: 'base',
              });

        if (comparison !== 0) {
          return config.direction === 'asc' ? comparison : -comparison;
        }
      }
      return 0;
    });
    return copy;
  }, [filteredLogs, sortConfigs, getCellValue]);

  // Keep draft maps synced with visible sortedLogs & explorerAttributeFields
  useEffect(() => {
    if (!showDataTable || sortedLogs.length === 0) return;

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
        for (const field of explorerAttributeFields) {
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
  }, [showDataTable, sortedLogs, explorerAttributeFields]);

  const handleLogUpdated = useCallback((mergedLog: LogItem) => {
    setLogs((prev) =>
      prev.map((item) => (item._id === mergedLog._id ? { ...item, ...mergedLog } : item))
    );
  }, []);

  const handleDeleteLog = useCallback(
    async (id: string) => {
      const deletedSnapshot = logs.find((log: any) => String(log._id) === String(id));
      const resolvedUserId = userId || deletedSnapshot?.userId || '';

      try {
        if (resolvedUserId) {
          await deleteLog(id, resolvedUserId);
        }
        setLogs((prev: any[]) => prev.filter((log) => String(log._id) !== String(id)));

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
                setLogs((prev: any[]) => [restored, ...prev]);
              } else {
                await loadData();
              }
            },
          });
        }
      } catch (err) {
        console.error('Failed to delete log in analytics:', err);
      }
    },
    [logs, userId, showUndoToast, loadData]
  );

  const commitInlineTitleUpdate = useCallback(
    async (log: LogItem, nextTitleValue: string) => {
      if (savingCellKey) return;
      const trimmed = nextTitleValue.trim();
      if (!trimmed) return;
      setSavingCellKey(`${log._id}::__title__`);
      try {
        const updated = await updateLog(log._id, userId, { title: trimmed });
        const mergedLog: LogItem = {
          ...log,
          ...(updated || {}),
          title: updated?.title ?? trimmed,
        };
        setDraftTitles((prev) => ({ ...prev, [log._id]: mergedLog.title || '' }));
        handleLogUpdated(mergedLog);
      } catch (err) {
        console.error('Failed to update title inline:', err);
      } finally {
        setSavingCellKey(null);
      }
    },
    [savingCellKey, userId, handleLogUpdated]
  );

  const commitInlineFieldUpdate = useCallback(
    async (log: LogItem, field: ExplorerFieldOption, nextRawValue: string) => {
      if (savingCellKey) return;
      const cellId = `${log._id}::${field.key}`;
      const rowCategory =
        singleCategoryObj ||
        categories.find((c) => log.categoryId && String(c._id) === String(log.categoryId));
      const { attrKey, value: currentAttrValue } = resolveLogAttribute(
        log.attributes,
        field
      );
      const editorMeta = resolveFieldEditorMeta(rowCategory, field, currentAttrValue);
      const coerced = coerceByEditorKind(nextRawValue, editorMeta, field.type);
      const updatedAttributes = {
        ...(log.attributes || {}),
        [attrKey || field.key]: coerced,
      };

      setSavingCellKey(cellId);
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
        handleLogUpdated(mergedLog);
      } catch (err) {
        console.error('Failed to update field inline:', err);
      } finally {
        setSavingCellKey(null);
      }
    },
    [savingCellKey, singleCategoryObj, categories, userId, handleLogUpdated]
  );

  const commitInlineNotesUpdate = useCallback(
    async (log: LogItem, nextNotesValue: string) => {
      if (savingCellKey) return;
      setSavingCellKey(`${log._id}::__notes__`);
      try {
        const updated = await updateLog(log._id, userId, { notes: nextNotesValue });
        const mergedLog: LogItem = {
          ...log,
          ...(updated || {}),
          notes: updated?.notes ?? nextNotesValue,
        };
        setDraftNotes((prev) => ({ ...prev, [log._id]: mergedLog.notes || '' }));
        handleLogUpdated(mergedLog);
      } catch (err) {
        console.error('Failed to update notes inline:', err);
      } finally {
        setSavingCellKey(null);
      }
    },
    [savingCellKey, userId, handleLogUpdated]
  );

  const commitInlineTagsUpdate = useCallback(
    async (log: LogItem, nextTagsRaw: string) => {
      if (savingCellKey) return;
      const parsedTags = parseTagsInput(nextTagsRaw);
      setSavingCellKey(`${log._id}::__tags__`);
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
        handleLogUpdated(mergedLog);
      } catch (err) {
        console.error('Failed to update tags inline:', err);
      } finally {
        setSavingCellKey(null);
      }
    },
    [savingCellKey, userId, handleLogUpdated]
  );

  const showCategoryColumn = selectedCategories.length !== 1;
  const isMultiCategoryScope = selectedCategories.length !== 1;

  const aggregates = useMemo(
    () => computeAggregates(dynamicColumns, filteredLogs),
    [dynamicColumns, filteredLogs]
  );

  const handleCardSortDirectionChange = useCallback(
    (direction: 'asc' | 'desc' | 'none', fallbackFieldKey?: string) => {
      invalidateActiveView();
      if (direction === 'none') {
        setSortConfigs([]);
        return;
      }
      setSortConfigs((prev) => {
        const currentKey =
          prev[0]?.key ||
          fallbackFieldKey ||
          aggregates.fieldStats[0]?.key ||
          'timestamp';
        return [{ key: currentKey, direction }];
      });
    },
    [invalidateActiveView, aggregates.fieldStats]
  );

  useEffect(() => {
    if (!hasHydratedSession || isLoading) return;
    if (aggregates.fieldStats.length === 0) return;
    if (
      !selectedPieFieldKey ||
      !aggregates.fieldStats.some((f) => f.key === selectedPieFieldKey)
    ) {
      setSelectedPieFieldKey(aggregates.fieldStats[0].key);
    }
  }, [hasHydratedSession, isLoading, aggregates.fieldStats, selectedPieFieldKey]);

  const activePieField = useMemo(
    () =>
      aggregates.fieldStats.find((f) => f.key === selectedPieFieldKey) ||
      aggregates.fieldStats[0],
    [aggregates.fieldStats, selectedPieFieldKey]
  );

  const pieSlices = useMemo(
    () =>
      buildPieSlices(
        isMultiCategoryScope,
        activePieField,
        aggregates.categoryBreakdown,
        aggregates.totalLogs
      ),
    [
      isMultiCategoryScope,
      activePieField,
      aggregates.categoryBreakdown,
      aggregates.totalLogs,
    ]
  );

  const expandedFieldStat = useMemo(() => {
    if (!expandedCard || expandedCard.cardKey !== 'field_stats') return undefined;
    return aggregates.fieldStats.find((f) => f.key === expandedCard.fieldKey);
  }, [expandedCard, aggregates.fieldStats]);

  const { modalTitle, modalSubtitle } = useMemo(() => {
    if (!expandedCard) return { modalTitle: '', modalSubtitle: undefined };
    switch (expandedCard.cardKey) {
      case 'matching_logs':
        return {
          modalTitle: 'Matching Logs',
          modalSubtitle: `${aggregates.totalLogs} matching logs across ${aggregates.categoryBreakdownCount} ${
            aggregates.categoryBreakdownCount === 1 ? 'category' : 'categories'
          }`,
        };
      case 'field_stats':
        return {
          modalTitle: expandedFieldStat?.label || 'Field Stats',
          modalSubtitle: expandedFieldStat
            ? `Sample size n = ${expandedFieldStat.count}`
            : undefined,
        };
      case 'category_share':
        return {
          modalTitle: 'Category Share',
          modalSubtitle: activePieField
            ? `Distribution by ${activePieField.label} total`
            : 'Distribution by matching log count',
        };
      case 'timeline_trend':
        return {
          modalTitle: 'Timeline Trend',
          modalSubtitle: `Grouped by ${timelineGranularity}`,
        };
      case 'field_breakdown':
        return {
          modalTitle: 'Field Breakdown',
          modalSubtitle: 'Breakdown across custom attributes and metrics',
        };
      default:
        return { modalTitle: 'Analytics Card', modalSubtitle: undefined };
    }
  }, [
    expandedCard,
    aggregates,
    expandedFieldStat,
    activePieField,
    timelineGranularity,
  ]);

  const handleExport = (format: 'csv' | 'xlsx' | 'json') => {
    exportAnalyticsLogs({
      format,
      logs: sortedLogs,
      selectedCategories,
      singleCategoryObj,
      dynamicColumns,
      showCategoryColumn,
      getLogTimestamp,
    });
  };

  const resetSortToTimestamp = () => setSortConfigs([]);
  const isFetchingAnalytics = isLoading || isFetchingLogs;

  return (
    <div className="max-w-7xl mx-auto flex flex-col space-y-4 px-2 sm:px-4 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 sm:w-5 sm:h-5 text-blue-600 shrink-0" />
          <h1 className="text-sm sm:text-xl font-bold tracking-tight text-gray-900">
            Insights & Analytics
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            disabled={isFetchingAnalytics || sortedLogs.length === 0}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white border border-blue-200 hover:bg-blue-50 text-blue-700 text-xs sm:text-sm font-semibold rounded-xl shadow-2xs transition-all cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-blue-600" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            disabled={isFetchingAnalytics || sortedLogs.length === 0}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white border border-blue-200 hover:bg-blue-50 text-blue-700 text-xs sm:text-sm font-semibold rounded-xl shadow-2xs transition-all cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-blue-600" /> XLSX
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            disabled={isFetchingAnalytics || sortedLogs.length === 0}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white border border-blue-200 hover:bg-blue-50 text-blue-700 text-xs sm:text-sm font-semibold rounded-xl shadow-2xs transition-all cursor-pointer disabled:opacity-50"
          >
            <FileJson className="w-4 h-4 text-blue-600" /> JSON
          </button>
        </div>
      </div>

      <SavedViewsBar
        views={savedViews}
        activeViewId={activeViewId}
        lastAppliedViewId={lastAppliedViewId}
        deletedView={deletedView}
        isSaving={isSavingView}
        onApplyView={handleApplyView}
        onSaveCurrentView={handleSaveCurrentView}
        onUpdateView={handleUpdateView}
        onRenameView={handleRenameView}
        onDeleteView={handleDeleteView}
        onUndoDelete={handleUndoDelete}
        onDismissUndoToast={() => setDeletedView(null)}
      />

      <AnalyticsFilters
        categories={categories}
        selectedCategories={selectedCategories}
        onToggleCategory={(id) => {
          if (!id) return;
          invalidateActiveView();
          setSelectedCategories((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
          );
          resetSortToTimestamp();
        }}
        onSelectAllCategories={() => {
          invalidateActiveView();
          setSelectedCategories(categories.map((c) => c._id).filter(Boolean));
          resetSortToTimestamp();
        }}
        onClearCategories={() => {
          invalidateActiveView();
          setSelectedCategories([]);
          resetSortToTimestamp();
        }}
        searchQuery={searchQuery}
        onSearchChange={(val) => {
          invalidateActiveView();
          setSearchQuery(val);
        }}
        dateFrom={dateFrom}
        onDateFromChange={(val) => {
          invalidateActiveView();
          setDateFrom(val);
        }}
        dateTo={dateTo}
        onDateToChange={(val) => {
          invalidateActiveView();
          setDateTo(val);
        }}
      />

      {isFetchingAnalytics && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-blue-100 bg-blue-50/70 text-blue-700 text-xs sm:text-sm font-medium"
        >
          <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
          <span>Fetching matching logs and analytics cards...</span>
        </div>
      )}

      <div className={isFetchingAnalytics ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
        <SummaryCardsSection
          isMultiCategoryScope={isMultiCategoryScope}
          totalLogs={aggregates.totalLogs}
          categoryBreakdownCount={aggregates.categoryBreakdownCount}
          categoryBreakdown={aggregates.categoryBreakdown}
          fieldStats={aggregates.fieldStats}
          pieSlices={pieSlices}
          activePieField={activePieField}
          selectedPieFieldKey={selectedPieFieldKey}
          onSelectPieField={(key) => {
            invalidateActiveView();
            setSelectedPieFieldKey(key);
          }}
          filteredLogs={filteredLogs}
          categories={categories}
          timelineGranularity={timelineGranularity}
          onTimelineGranularityChange={(val) => {
            invalidateActiveView();
            setTimelineGranularity(val);
          }}
          timelineMetricKey={timelineMetricKey}
          onTimelineMetricChange={(val) => {
            invalidateActiveView();
            setTimelineMetricKey(val);
          }}
          breakdownFieldKey={breakdownFieldKey}
          onBreakdownFieldChange={(val) => {
            invalidateActiveView();
            setBreakdownFieldKey(val);
          }}
          breakdownMetricKey={breakdownMetricKey}
          onBreakdownMetricChange={(val) => {
            invalidateActiveView();
            setBreakdownMetricKey(val);
          }}
          hiddenCardKeys={hiddenCardKeys}
          onHiddenCardKeysChange={(nextHidden) => {
            invalidateActiveView();
            setHiddenCardKeys(nextHidden);
          }}
          sortConfigs={sortConfigs}
          onCardSortDirectionChange={handleCardSortDirectionChange}
          onExpandCard={(target) => {
            setModalHoveredSliceIndex(null);
            setExpandedCard(target);
          }}
        />
      </div>

      {/* Subtle centered borderless toggle for Table of Matching Logs after all Analytics Cards */}
      <div className="flex items-center justify-center pt-1">
        <button
          type="button"
          onClick={() => setShowDataTable((prev) => !prev)}
          aria-pressed={showDataTable}
          className="inline-flex items-center gap-1.5 py-1 text-xs sm:text-sm font-medium text-gray-500 hover:text-gray-800 transition-colors cursor-pointer"
        >
          {showDataTable ? (
            <EyeOff className="w-4 h-4 text-gray-500" />
          ) : (
            <Eye className="w-4 h-4 text-blue-600" />
          )}
          <span>Table of Matching Logs</span>
          <span className="text-xs text-gray-400">
            {isFetchingAnalytics ? '(loading...)' : `(${sortedLogs.length})`}
          </span>
        </button>
      </div>

      {showDataTable &&
        (isFetchingAnalytics ? (
          <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-6 flex items-center justify-center gap-2 text-xs sm:text-sm text-blue-700">
            <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
            <span>Fetching matching logs and analytics cards...</span>
          </div>
        ) : (
          <ExplorerLogsTable
            userId={userId}
            categories={categories}
            selectedCategory={singleCategoryObj}
            sortedLogs={sortedLogs}
            activeField={null}
            selectedFieldKey=""
            attributeFields={explorerAttributeFields}
            sortConfig={explorerSortConfig}
            onToggleSort={handleExplorerToggleSort}
            onClearSort={resetSortToTimestamp}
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
            onDeleteLog={handleDeleteLog}
            onRefreshLogs={loadData}
          />
        ))}

      <CardExpandModal
        isOpen={Boolean(expandedCard)}
        title={modalTitle}
        subtitle={modalSubtitle}
        onClose={() => setExpandedCard(null)}
      >
        <ExpandedCardContent
          expandedCard={expandedCard}
          filteredLogs={filteredLogs}
          categories={categories}
          aggregates={aggregates}
          expandedFieldStat={expandedFieldStat}
          pieSlices={pieSlices}
          activePieField={activePieField}
          selectedPieFieldKey={selectedPieFieldKey}
          onSelectPieField={(key) => {
            invalidateActiveView();
            setSelectedPieFieldKey(key);
          }}
          modalHoveredSliceIndex={modalHoveredSliceIndex}
          onHoverSlice={setModalHoveredSliceIndex}
          timelineGranularity={timelineGranularity}
          onTimelineGranularityChange={(val) => {
            invalidateActiveView();
            setTimelineGranularity(val);
          }}
          timelineMetricKey={timelineMetricKey}
          onTimelineMetricChange={(val) => {
            invalidateActiveView();
            setTimelineMetricKey(val);
          }}
          breakdownFieldKey={breakdownFieldKey}
          onBreakdownFieldChange={(val) => {
            invalidateActiveView();
            setBreakdownFieldKey(val);
          }}
          breakdownMetricKey={breakdownMetricKey}
          onBreakdownMetricChange={(val) => {
            invalidateActiveView();
            setBreakdownMetricKey(val);
          }}
          sortConfigs={sortConfigs}
          onCardSortDirectionChange={handleCardSortDirectionChange}
        />
      </CardExpandModal>
    </div>
  );
}