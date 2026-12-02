'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { X, Trash2, AlertCircle, Calculator, Sparkles, BookmarkPlus } from 'lucide-react';
import { LogItem } from '@/components/LogCard';
import InlineFieldCalculator from '@/components/InlineFieldCalculator';
import { getUserCategories } from '@/lib/actions/categoryActions';
import {
  createPreset,
  deletePreset,
  getUserPresets,
  LogPresetItem,
} from '@/lib/actions/presetActions';

export interface CategoryTemplate {
  _id: string;
  name: string;
  color?: string;
  icon?: string;
  fields?: Array<{
    key?: string;
    name?: string;
    label?: string;
    type?: string;
    fieldType?: string;
    required: boolean;
    options?: string[];
  }>;
}

interface LogModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: CategoryTemplate[];
  presets?: LogPresetItem[];
  onPresetsChange?: (nextPresets: LogPresetItem[]) => void;
  userId: string;
  initialData?: LogItem | null;
  onSaveLog: (logData: any, isEditing: boolean, logId?: string) => Promise<void>;
  onCreateCategory: (catData: any) => Promise<any>;
  onSuccess: () => void;
  onCategoriesRefresh?: () => Promise<void> | void;
}

interface NewCategoryFieldDraft {
  label: string;
  type: string;
  required: boolean;
  optionsString?: string;
}

interface PersistedLogModalDraft {
  title: string;
  selectedCategory: string;
  notes: string;
  tagsInput: string;
  dynamicAttributes: Record<string, any>;
  selectedPresetId: string | null;
  isCreatingCategory: boolean;
  newCatName: string;
  newCatIcon: string;
  newCatColor: string;
  newFields: NewCategoryFieldDraft[];
}

const LOG_MODAL_SESSION_PREFIX = 'loggerlogger_log_modal_draft_v1:';

function getDraftModeKey(initialData?: LogItem | null): string {
  return initialData?._id ? `edit:${String(initialData._id)}` : 'create';
}

function getLogModalSessionKey(userId: string, initialData?: LogItem | null): string {
  return `${LOG_MODAL_SESSION_PREFIX}${userId || 'default'}:${getDraftModeKey(initialData)}`;
}

function readPersistedLogModalDraft(
  userId: string,
  initialData?: LogItem | null
): PersistedLogModalDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(getLogModalSessionKey(userId, initialData));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const sanitizedFields: NewCategoryFieldDraft[] = Array.isArray(parsed.newFields)
      ? parsed.newFields
          .filter((f: unknown): f is Record<string, any> => Boolean(f && typeof f === 'object'))
          .map((f: Record<string, any>): NewCategoryFieldDraft => ({
            label: typeof f.label === 'string' ? f.label : '',
            type: typeof f.type === 'string' && f.type ? f.type : 'text',
            required: typeof f.required === 'boolean' ? f.required : true,
            optionsString: typeof f.optionsString === 'string' ? f.optionsString : '',
          }))
      : [];

    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      selectedCategory:
        typeof parsed.selectedCategory === 'string' ? parsed.selectedCategory : '',
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
      tagsInput: typeof parsed.tagsInput === 'string' ? parsed.tagsInput : '',
      dynamicAttributes:
        parsed.dynamicAttributes && typeof parsed.dynamicAttributes === 'object'
          ? parsed.dynamicAttributes
          : {},
      selectedPresetId:
        typeof parsed.selectedPresetId === 'string' ? parsed.selectedPresetId : null,
      isCreatingCategory: Boolean(parsed.isCreatingCategory),
      newCatName: typeof parsed.newCatName === 'string' ? parsed.newCatName : '',
      newCatIcon:
        typeof parsed.newCatIcon === 'string' && parsed.newCatIcon ? parsed.newCatIcon : '📁',
      newCatColor:
        typeof parsed.newCatColor === 'string' && parsed.newCatColor
          ? parsed.newCatColor
          : '#3B82F6',
      newFields: sanitizedFields,
    };
  } catch {
    return null;
  }
}

function writePersistedLogModalDraft(
  userId: string,
  initialData: LogItem | null | undefined,
  draft: PersistedLogModalDraft
): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      getLogModalSessionKey(userId, initialData),
      JSON.stringify(draft)
    );
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

function clearPersistedLogModalDraft(
  userId: string,
  initialData?: LogItem | null
): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(getLogModalSessionKey(userId, initialData));
  } catch {
    // Ignore storage errors
  }
}

const getLocalDateString = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const refreshPresetDateAttributes = (
  presetAttributes: Record<string, any> | undefined,
  categoryId: string,
  allCategories: CategoryTemplate[]
): Record<string, any> => {
  const attrs =
    presetAttributes && typeof presetAttributes === 'object'
      ? { ...presetAttributes }
      : {};
  const matchingCategory = allCategories.find((c) => c._id === categoryId);
  const categoryFields: any[] = matchingCategory?.fields || [];

  const dateFieldKeys = new Set<string>();
  categoryFields.forEach((field) => {
    const fieldType = field.fieldType || field.type;
    if (fieldType === 'date') {
      if (field.key) dateFieldKeys.add(field.key);
      if (field.name) dateFieldKeys.add(field.name);
      if (field.label) {
        dateFieldKeys.add(field.label.trim().toLowerCase().replace(/\s+/g, '_'));
      }
    }
  });

  const todayStr = getLocalDateString();

  Object.keys(attrs).forEach((key) => {
    const val = attrs[key];
    const isDateField =
      dateFieldKeys.has(key) ||
      (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim()));

    if (isDateField) {
      attrs[key] = todayStr;
    }
  });

  return attrs;
};

export default function LogModal({
  isOpen,
  onClose,
  categories,
  presets,
  onPresetsChange,
  userId,
  initialData,
  onSaveLog,
  onCreateCategory,
  onSuccess,
  onCategoriesRefresh,
}: LogModalProps) {
  const [title, setTitle] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [notes, setNotes] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [dynamicAttributes, setDynamicAttributes] = useState<Record<string, any>>({});
  const [openCalcFieldKey, setOpenCalcFieldKey] = useState<string | null>(null);
  const [modalCategories, setModalCategories] = useState<CategoryTemplate[]>(categories || []);

  // Presets state (supports external presets prop or self-fetched fallback)
  const [localPresets, setLocalPresets] = useState<LogPresetItem[]>(presets || []);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [isSavingPresetForm, setIsSavingPresetForm] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [presetFeedback, setPresetFeedback] = useState<string | null>(null);

  // Category creation toggle, emoji, color, & fields state
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('📁');
  const [newCatColor, setNewCatColor] = useState('#3B82F6');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [newFields, setNewFields] = useState<NewCategoryFieldDraft[]>([]);

  // User-friendly error state
  const [formError, setFormError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const isHydratingDraftRef = useRef(false);
  const lastOpenedSessionRef = useRef<string | null>(null);

  const activePresets = presets ?? localPresets;

  const updatePresets = useCallback(
    (next: LogPresetItem[] | ((prev: LogPresetItem[]) => LogPresetItem[])) => {
      if (typeof next === 'function') {
        setLocalPresets((prev) => {
          const resolved = next(prev);
          onPresetsChange?.(resolved);
          return resolved;
        });
      } else {
        setLocalPresets(next);
        onPresetsChange?.(next);
      }
    },
    [onPresetsChange]
  );

  const syncCategoriesFromServer = useCallback(async () => {
    if (!userId) return;
    try {
      const latest = await getUserCategories(userId);
      if (Array.isArray(latest)) {
        setModalCategories(latest);
      }
    } catch (err) {
      console.error('Failed to sync categories in LogModal:', err);
    }
  }, [userId]);

  const syncPresetsFromServer = useCallback(async () => {
    if (!userId) return;
    try {
      const latest = await getUserPresets(userId);
      if (Array.isArray(latest)) {
        setLocalPresets(latest);
        onPresetsChange?.(latest);
      }
    } catch (err) {
      console.error('Failed to sync presets in LogModal:', err);
    }
  }, [userId, onPresetsChange]);

  useEffect(() => {
    setModalCategories(categories || []);
  }, [categories]);

  useEffect(() => {
    if (presets) {
      setLocalPresets(presets);
    }
  }, [presets]);

  useEffect(() => {
    if (!isOpen) {
      lastOpenedSessionRef.current = null;
      return;
    }

    syncCategoriesFromServer();
    if (!presets) {
      syncPresetsFromServer();
    }

    const handleCategoryCreated = () => {
      syncCategoriesFromServer();
      if (onCategoriesRefresh) {
        Promise.resolve(onCategoriesRefresh()).catch((err) =>
          console.error('Failed to refresh parent categories:', err)
        );
      }
    };

    window.addEventListener('categoryCreated', handleCategoryCreated);
    return () => {
      window.removeEventListener('categoryCreated', handleCategoryCreated);
    };
  }, [isOpen, presets, syncCategoriesFromServer, syncPresetsFromServer, onCategoriesRefresh]);

  useEffect(() => {
    if (!isOpen) return;
    const currentSessionId = `${userId || 'default'}:${getDraftModeKey(initialData)}`;
    if (lastOpenedSessionRef.current === currentSessionId) return;
    lastOpenedSessionRef.current = currentSessionId;

    isHydratingDraftRef.current = true;
    const savedDraft = readPersistedLogModalDraft(userId, initialData);

    if (savedDraft) {
      setTitle(savedDraft.title);
      setSelectedCategory(savedDraft.selectedCategory);
      setNotes(savedDraft.notes);
      setTagsInput(savedDraft.tagsInput);
      setDynamicAttributes(savedDraft.dynamicAttributes);
      setSelectedPresetId(savedDraft.selectedPresetId);
      setIsCreatingCategory(savedDraft.isCreatingCategory);
      setNewCatName(savedDraft.newCatName);
      setNewCatIcon(savedDraft.newCatIcon);
      setNewCatColor(savedDraft.newCatColor);
      setNewFields(savedDraft.newFields);
    } else if (initialData) {
      const rawCatId =
        typeof initialData.categoryId === 'object' && initialData.categoryId !== null
          ? (initialData.categoryId as any)._id ||
            (initialData.categoryId as any).id ||
            String(initialData.categoryId)
          : initialData.categoryId || '';
      setTitle(initialData.title || '');
      setSelectedCategory(rawCatId);
      setNotes(initialData.notes || '');
      setTagsInput(initialData.tags ? initialData.tags.join(', ') : '');
      setDynamicAttributes(initialData.attributes || {});
      setSelectedPresetId(null);
      setIsCreatingCategory(false);
      setNewCatName('');
      setNewCatIcon('📁');
      setNewCatColor('#3B82F6');
      setNewFields([]);
    } else {
      setTitle('');
      setSelectedCategory('');
      setNotes('');
      setTagsInput('');
      setDynamicAttributes({});
      setSelectedPresetId(null);
      setIsCreatingCategory(false);
      setNewCatName('');
      setNewCatIcon('📁');
      setNewCatColor('#3B82F6');
      setNewFields([]);
    }

    setIsSavingPresetForm(false);
    setPresetName('');
    setPresetFeedback(null);
    setOpenCalcFieldKey(null);
    setShowEmojiPicker(false);
    setFormError(null);

    const timer = window.setTimeout(() => {
      isHydratingDraftRef.current = false;
    }, 0);

    return () => window.clearTimeout(timer);
  }, [initialData, isOpen, userId]);

  // Persist log modal draft changes to sessionStorage while open
  useEffect(() => {
    if (!isOpen || isHydratingDraftRef.current) return;
    writePersistedLogModalDraft(userId, initialData, {
      title,
      selectedCategory,
      notes,
      tagsInput,
      dynamicAttributes,
      selectedPresetId,
      isCreatingCategory,
      newCatName,
      newCatIcon,
      newCatColor,
      newFields,
    });
  }, [
    isOpen,
    userId,
    initialData,
    title,
    selectedCategory,
    notes,
    tagsInput,
    dynamicAttributes,
    selectedPresetId,
    isCreatingCategory,
    newCatName,
    newCatIcon,
    newCatColor,
    newFields,
  ]);

  const matchingPresets = useMemo(() => {
    if (!selectedCategory) return activePresets;
    return activePresets.filter(
      (p) => String(p.categoryId || '') === String(selectedCategory)
    );
  }, [activePresets, selectedCategory]);

  if (!isOpen) return null;

  const sortedCategories = [...modalCategories].sort((a, b) =>
    (a.name || '').localeCompare(b.name || '')
  );
  const activeCategoryTemplate = sortedCategories.find((c) => c._id === selectedCategory);

  const handleApplyPreset = (preset: LogPresetItem) => {
    const nextCategoryId = preset.categoryId ? String(preset.categoryId) : '';
    setSelectedCategory(nextCategoryId);
    setTitle(preset.title || '');
    setNotes(preset.notes || '');
    setTagsInput(Array.isArray(preset.tags) ? preset.tags.join(', ') : '');
    setDynamicAttributes(
      refreshPresetDateAttributes(preset.attributes, nextCategoryId, modalCategories)
    );
    setSelectedPresetId(preset._id);
    setOpenCalcFieldKey(null);
    setPresetFeedback(null);
    if (formError) setFormError(null);
  };

  const handleDeletePresetChip = async (e: React.MouseEvent, presetId: string) => {
    e.stopPropagation();
    try {
      await deletePreset(presetId, userId);
      updatePresets((prev) => prev.filter((p) => p._id !== presetId));
      if (selectedPresetId === presetId) {
        setSelectedPresetId(null);
      }
    } catch (err) {
      console.error('Failed to delete preset:', err);
    }
  };

  const handleSaveCurrentAsPreset = async () => {
    const cleanName = presetName.trim() || title.trim();
    const cleanTitle = title.trim() || cleanName;
    if (!cleanName || !cleanTitle || isSavingPreset) return;

    try {
      setIsSavingPreset(true);
      setPresetFeedback(null);
      const parsedTags = tagsInput
        ? tagsInput
            .split(',')
            .map((t) => t.trim().replace(/^#/, ''))
            .filter(Boolean)
        : [];

      const created = await createPreset({
        userId,
        name: cleanName,
        categoryId: selectedCategory || undefined,
        categoryName: activeCategoryTemplate?.name || 'General',
        title: cleanTitle,
        notes: notes.trim(),
        tags: parsedTags,
        attributes: dynamicAttributes,
      });

      updatePresets((prev) => [created, ...prev]);
      setSelectedPresetId(created._id);
      setPresetName('');
      setIsSavingPresetForm(false);
      setPresetFeedback(`Saved preset "${created.name}"`);
    } catch (err) {
      console.error('Failed to save preset:', err);
      setPresetFeedback('Could not save preset');
    } finally {
      setIsSavingPreset(false);
    }
  };

  const handleAddFieldToNewCategory = () => {
    setNewFields([
      ...newFields,
      { label: '', type: 'text', required: true, optionsString: '' },
    ]);
  };

  const handleRemoveFieldFromNewCategory = (index: number) => {
    setNewFields(newFields.filter((_, i) => i !== index));
  };

  const handleSaveNewCategory = async () => {
    setFormError(null);
    if (!newCatName.trim()) {
      setFormError('Category name is required.');
      return;
    }

    try {
      setIsLoading(true);
      const formattedFields = newFields.map((f: NewCategoryFieldDraft) => ({
        name: f.label.trim().toLowerCase().replace(/\s+/g, '_'),
        label: f.label.trim(),
        fieldType: f.type,
        required: f.required,
        options:
          f.type === 'select' && f.optionsString
            ? f.optionsString
                .split(',')
                .map((o: string) => o.trim())
                .filter(Boolean)
            : undefined,
      }));

      const createdResult = await onCreateCategory({
        userId,
        name: newCatName.trim(),
        icon: newCatIcon,
        color: newCatColor,
        fields: formattedFields,
      });

      const createdId = createdResult?.categoryId || createdResult?._id;
      if (createdId) {
        setModalCategories((prev) => {
          if (prev.some((c) => c._id === createdId)) return prev;
          return [
            ...prev,
            {
              _id: createdId,
              name: newCatName.trim(),
              icon: newCatIcon,
              color: newCatColor,
              fields: formattedFields,
            },
          ];
        });
        setSelectedCategory(createdId);
      }

      setNewCatName('');
      setNewCatIcon('📁');
      setNewCatColor('#3B82F6');
      setNewFields([]);
      setIsCreatingCategory(false);
      setShowEmojiPicker(false);

      await syncCategoriesFromServer();
      if (onCategoriesRefresh) {
        await onCategoriesRefresh();
      }
      window.dispatchEvent(new CustomEvent('categoryCreated'));
      onSuccess();
    } catch (err: any) {
      console.error('Failed to create category:', err);
      if (err.message && err.message.includes('already exists')) {
        setFormError('A category with this name already exists.');
      } else {
        setFormError(err.message || 'Could not create category template.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingCategory) {
      setFormError(
        'Please save or cancel your new category template before creating the log.'
      );
      return;
    }
    setFormError(null);

    // Input Validation: Check Title
    if (!title.trim()) {
      setFormError('Title is required for log entries.');
      return;
    }

    // Input Validation: Check Required Dynamic Attributes
    if (activeCategoryTemplate?.fields && activeCategoryTemplate.fields.length > 0) {
      for (const field of activeCategoryTemplate.fields) {
        if (field.required) {
          const fieldLabel = field.label || field.name || 'Field';
          const fieldKey = field.name || fieldLabel.toLowerCase().replace(/\s+/g, '_');
          const val = dynamicAttributes[fieldKey];
          if (val === undefined || val === null || String(val).trim() === '') {
            setFormError(`"${fieldLabel}" is a required field.`);
            return;
          }
        }
      }
    }

    setIsLoading(true);

    try {
      const tags = tagsInput
        ? tagsInput
            .split(',')
            .map((t) => t.trim().replace(/^#/, ''))
            .filter(Boolean)
        : [];

      const logData = {
        userId,
        categoryId: selectedCategory || undefined,
        categoryName: activeCategoryTemplate?.name || 'General',
        categoryIcon: activeCategoryTemplate?.icon || '📁',
        categoryColor: activeCategoryTemplate?.color || '#3B82F6',
        title: title.trim(),
        notes: notes.trim(),
        tags,
        attributes: dynamicAttributes,
        timestamp: new Date(),
      };

      await onSaveLog(logData, Boolean(initialData), initialData?._id);
      clearPersistedLogModalDraft(userId, initialData);
      window.dispatchEvent(new CustomEvent('logCreated'));
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Failed to save log:', err);
      setFormError(err.message || 'Failed to save log entry.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl flex flex-col max-h-[90vh] overflow-hidden my-auto box-border">
        {/* Modal Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-blue-100 flex items-center justify-between bg-white shrink-0">
          <h2 className="text-sm sm:text-base font-bold text-blue-950 uppercase tracking-wider">
            {initialData ? 'Edit Log Entry' : 'New Log Entry'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-1 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 box-border">
          {/* User-Friendly Error Banner */}
          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700 font-medium">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Category Selection / Creation Section */}
          {!isCreatingCategory ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider">
                    Category Template
                  </label>
                </div>

                <select
                  value={selectedCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setSelectedCategory(nextCat);
                    setDynamicAttributes({});
                    setOpenCalcFieldKey(null);
                    if (
                      selectedPresetId &&
                      String(
                        activePresets.find((p) => p._id === selectedPresetId)?.categoryId ||
                          ''
                      ) !== nextCat
                    ) {
                      setSelectedPresetId(null);
                    }
                    if (formError) setFormError(null);
                  }}
                  style={{ fontSize: '16px' }}
                  className="w-full px-3.5 py-2.5 bg-white border border-blue-100 rounded-xl text-gray-900 focus:outline-none focus:border-blue-500 text-xs sm:text-sm cursor-pointer"
                >
                  <option value="">General (Default)</option>
                  {sortedCategories.map((cat) => (
                    <option key={cat._id} value={cat._id}>
                      {cat.icon ? `${cat.icon} ${cat.name}` : cat.name}
                    </option>
                  ))}
                </select>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingCategory(true);
                      setOpenCalcFieldKey(null);
                      setFormError(null);
                    }}
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    + Create New Category
                  </button>
                </div>
              </div>

              {/* Quick Presets Box placed directly under "+ Create New Category" */}
              {!initialData && (
                <div className="p-3 bg-blue-50/50 border border-blue-100 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-950 uppercase tracking-wider">
                      <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>
                        Quick Presets
                        {activeCategoryTemplate ? ` · ${activeCategoryTemplate.name}` : ''}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsSavingPresetForm((prev) => !prev);
                        setPresetName(title.trim());
                        setPresetFeedback(null);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>Save current inputs as preset</span>
                    </button>
                  </div>

                  {matchingPresets.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {matchingPresets.map((preset) => {
                        const isSelected = selectedPresetId === preset._id;
                        return (
                          <div
                            key={preset._id}
                            className={`inline-flex items-center rounded-xl border text-xs font-medium transition-colors ${
                              isSelected
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-gray-700 border-blue-100 hover:border-blue-300 hover:bg-blue-50/60'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(preset)}
                              title={`Fill form with "${preset.title}"`}
                              className="px-2.5 py-1 text-left cursor-pointer"
                            >
                              {preset.name}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => void handleDeletePresetChip(e, preset._id)}
                              title={`Delete preset "${preset.name}"`}
                              aria-label={`Delete preset ${preset.name}`}
                              className={`pr-1.5 pl-0.5 py-1 opacity-60 hover:opacity-100 cursor-pointer ${
                                isSelected ? 'text-white' : 'text-gray-400 hover:text-red-600'
                              }`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] text-gray-500">
                      {selectedCategory
                        ? 'No presets for this category yet.'
                        : 'No presets saved yet. Fill in fields below and save as a preset.'}
                    </p>
                  )}

                  {isSavingPresetForm && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        placeholder="Preset name (e.g. Morning Run)"
                        value={presetName}
                        onChange={(e) => setPresetName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveCurrentAsPreset();
                          }
                        }}
                        style={{ fontSize: '16px' }}
                        className="flex-1 min-w-0 px-3 py-1.5 bg-white border border-blue-100 rounded-xl text-xs sm:text-sm text-gray-900 focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        disabled={isSavingPreset || (!presetName.trim() && !title.trim())}
                        onClick={() => void handleSaveCurrentAsPreset()}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {isSavingPreset ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  )}

                  {presetFeedback && (
                    <p className="text-[11px] font-medium text-emerald-700">{presetFeedback}</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Inline Category Creator */
            <div className="p-4 bg-blue-50/40 border border-blue-100 rounded-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-blue-100 pb-2">
                <span className="text-xs font-bold text-blue-900 uppercase tracking-wider">
                  New Category Template
                </span>
              </div>

              <div className="flex items-center gap-2 relative">
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                    style={{ fontSize: '20px' }}
                    className="w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center bg-white border border-blue-100 rounded-xl hover:bg-gray-50 cursor-pointer shadow-2xs"
                  >
                    {newCatIcon}
                  </button>

                  {showEmojiPicker && (
                    <div className="absolute left-0 mt-2 p-2 bg-white border border-blue-100 rounded-xl shadow-xl grid grid-cols-5 gap-1.5 z-30 w-64 max-h-60 overflow-y-auto">
                      {[
                        '📁', '💼', '🏃‍♂️', '💰', '🎯', '📚', '⚡', '💡', '🔥', '🍎',
                        '💻', '🛠️', '🎨', '✈️', '🛒', '🧘‍♂️', '🚀', '⭐', '❤️', '📅',
                        '⛽', '💇‍♂️', '🛌', '⏰', '🧹', '🔧', '🍿', '🙏', '🍔', '💧',
                        '💊', '☕', '🚗', '🧠', '📊', '📈', '🏠', '🎮', '🎵',
                        '🐶', '🐱', '☀️', '🌙', '🎁', '📌', '🏋️‍♂️', '🥗', '🍻',
                      ]
                        .filter((emoji, index, self) => self.indexOf(emoji) === index)
                        .map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => {
                              setNewCatIcon(emoji);
                              setShowEmojiPicker(false);
                            }}
                            className="h-9 flex items-center justify-center hover:bg-blue-50 rounded-lg text-xl transition-colors cursor-pointer"
                          >
                            {emoji}
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                <input
                  type="text"
                  required
                  placeholder="Category Name..."
                  value={newCatName}
                  onChange={(e) => {
                    setNewCatName(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  style={{ fontSize: '16px' }}
                  className="flex-1 min-w-0 px-3 py-2.5 bg-white border border-blue-100 rounded-xl text-gray-900 focus:outline-none focus:border-blue-500 text-xs sm:text-sm"
                />

                <div className="relative w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center shrink-0">
                  <input
                    type="color"
                    value={newCatColor}
                    onChange={(e) => setNewCatColor(e.target.value)}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                  />
                  <div
                    className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border-2 border-white shadow-sm"
                    style={{ backgroundColor: newCatColor }}
                  />
                </div>
              </div>

              {/* Custom Fields Section */}
              <div className="space-y-3 pt-2">
                <div className="space-y-0.5">
                  <span className="text-xs font-bold text-gray-700 uppercase tracking-wider block">
                    Custom Fields & Types
                  </span>
                  <p className="text-[11px] text-gray-500">
                    Define the attributes you want to track for this category.
                  </p>
                </div>

                {newFields.map((field, idx) => (
                  <div
                    key={idx}
                    className="p-3 bg-white border border-blue-100 rounded-xl space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        required
                        placeholder="Field Label (e.g. Status)"
                        value={field.label}
                        onChange={(e) => {
                          const updated = [...newFields];
                          updated[idx].label = e.target.value;
                          setNewFields(updated);
                        }}
                        style={{ fontSize: '16px' }}
                        className="flex-1 min-w-0 px-3 py-2 bg-white border border-blue-100 rounded-lg text-xs"
                      />
                      <select
                        value={field.type}
                        onChange={(e) => {
                          const updated = [...newFields];
                          updated[idx].type = e.target.value;
                          setNewFields(updated);
                        }}
                        style={{ fontSize: '16px' }}
                        className="w-28 sm:w-32 px-2 py-2 bg-white border border-blue-100 rounded-lg text-xs cursor-pointer shrink-0"
                      >
                        <option value="text">Text</option>
                        <option value="number">Number</option>
                        <option value="currency">Currency</option>
                        <option value="time">Time</option>
                        <option value="select">Dropdown</option>
                        <option value="checkbox">Checkbox</option>
                        <option value="date">Date</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemoveFieldFromNewCategory(idx)}
                        className="text-red-500 hover:text-red-700 p-1 cursor-pointer shrink-0"
                        title="Remove Field"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-0.5">
                      <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={field.required}
                          onChange={(e) => {
                            const updated = [...newFields];
                            updated[idx].required = e.target.checked;
                            setNewFields(updated);
                          }}
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                        />
                        <span>Required</span>
                      </label>
                    </div>

                    {field.type === 'select' && (
                      <div>
                        <input
                          type="text"
                          placeholder="Options (comma separated, e.g. Low, Medium, High)"
                          value={field.optionsString || ''}
                          onChange={(e) => {
                            const updated = [...newFields];
                            updated[idx].optionsString = e.target.value;
                            setNewFields(updated);
                          }}
                          style={{ fontSize: '16px' }}
                          className="w-full px-3 py-1.5 bg-blue-50/50 border border-blue-100 rounded-lg text-xs text-gray-800 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    )}
                  </div>
                ))}

                <button
                  type="button"
                  onClick={handleAddFieldToNewCategory}
                  className="w-full py-2.5 border-2 border-dashed border-blue-200 hover:border-blue-400 rounded-xl text-xs font-semibold text-blue-600 hover:bg-blue-50/50 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  + Add Field
                </button>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingCategory(false)}
                  className="px-3 py-1.5 border border-blue-100 rounded-lg text-xs text-gray-600 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveNewCategory}
                  disabled={isLoading}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Save Template
                </button>
              </div>
            </div>
          )}

          {/* Title Input (Required) */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider">
              Title <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Morning Jog or API Deployment"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (formError) setFormError(null);
              }}
              style={{ fontSize: '16px' }}
              className="w-full px-3.5 py-2.5 bg-white border border-blue-100 rounded-xl text-gray-900 focus:outline-none focus:border-blue-500 text-xs sm:text-sm"
            />
          </div>

          {/* Dynamic Specialized Fields (if category selected) */}
          {activeCategoryTemplate?.fields && activeCategoryTemplate.fields.length > 0 && (
            <div className="space-y-3 p-4 bg-blue-50/40 border border-blue-100 rounded-2xl">
              <span className="text-xs font-bold text-blue-950 uppercase tracking-wider block">
                {activeCategoryTemplate.name} Attributes
              </span>

              {activeCategoryTemplate.fields.map((field: any) => {
                const fieldLabel = field.label || field.name || 'Field';
                const fieldKey = field.name || fieldLabel.toLowerCase().replace(/\s+/g, '_');
                const fieldType = field.fieldType || field.type || 'text';
                const supportsCalc = fieldType === 'number' || fieldType === 'currency';
                const isCalcOpen = openCalcFieldKey === fieldKey;

                return (
                  <div key={fieldKey} className="space-y-1">
                    <label className="block text-xs font-semibold text-gray-700">
                      {fieldLabel}{' '}
                      {field.required && <span className="text-red-500">*</span>}
                    </label>

                    {fieldType === 'checkbox' || fieldType === 'boolean' ? (
                      <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(dynamicAttributes[fieldKey])}
                          onChange={(e) => {
                            setDynamicAttributes({
                              ...dynamicAttributes,
                              [fieldKey]: e.target.checked,
                            });
                            if (formError) setFormError(null);
                          }}
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                        />
                        Yes / True
                      </label>
                    ) : fieldType === 'select' && field.options ? (
                      <select
                        value={dynamicAttributes[fieldKey] || ''}
                        onChange={(e) => {
                          setDynamicAttributes({
                            ...dynamicAttributes,
                            [fieldKey]: e.target.value,
                          });
                          if (formError) setFormError(null);
                        }}
                        style={{ fontSize: '16px' }}
                        className="w-full px-3.5 py-2 bg-white border border-blue-100 rounded-xl text-xs sm:text-sm cursor-pointer"
                      >
                        <option value="">Select option...</option>
                        {field.options.map((opt: string) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : supportsCalc ? (
                      <>
                        <div className="relative flex items-center">
                          <input
                            type={fieldType === 'currency' ? 'text' : 'number'}
                            step={fieldType === 'number' ? 'any' : undefined}
                            required={field.required}
                            value={
                              dynamicAttributes[fieldKey] !== undefined
                                ? dynamicAttributes[fieldKey]
                                : ''
                            }
                            onChange={(e) => {
                              setDynamicAttributes({
                                ...dynamicAttributes,
                                [fieldKey]: e.target.value,
                              });
                              if (formError) setFormError(null);
                            }}
                            style={{ fontSize: '16px' }}
                            className="w-full pl-3.5 pr-10 py-2 bg-white border border-blue-100 focus:border-blue-500 focus:outline-none rounded-xl text-xs sm:text-sm"
                            placeholder={`Enter ${fieldLabel.toLowerCase()}...`}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setOpenCalcFieldKey((prev) =>
                                prev === fieldKey ? null : fieldKey
                              )
                            }
                            title={`Toggle calculator for ${fieldLabel}`}
                            aria-label={`Toggle calculator for ${fieldLabel}`}
                            className={`absolute right-2 p-1.5 rounded-lg transition-colors cursor-pointer ${
                              isCalcOpen
                                ? 'bg-blue-100 text-blue-700'
                                : 'text-gray-400 hover:text-blue-600 hover:bg-blue-50'
                            }`}
                          >
                            <Calculator className="w-4 h-4" />
                          </button>
                        </div>

                        {isCalcOpen && (
                          <InlineFieldCalculator
                            fieldLabel={fieldLabel}
                            initialValue={dynamicAttributes[fieldKey]}
                            isCurrency={fieldType === 'currency'}
                            onApply={(resultValue) => {
                              const formattedValue =
                                fieldType === 'currency'
                                  ? resultValue.toLocaleString('en-US', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })
                                  : resultValue;
                              setDynamicAttributes((prev) => ({
                                ...prev,
                                [fieldKey]: formattedValue,
                              }));
                              if (formError) setFormError(null);
                            }}
                            onClose={() => setOpenCalcFieldKey(null)}
                          />
                        )}
                      </>
                    ) : (
                      <input
                        type={
                          fieldType === 'date'
                            ? 'date'
                            : fieldType === 'time'
                              ? 'time'
                              : 'text'
                        }
                        required={field.required}
                        value={
                          dynamicAttributes[fieldKey] !== undefined
                            ? dynamicAttributes[fieldKey]
                            : ''
                        }
                        onChange={(e) => {
                          setDynamicAttributes({
                            ...dynamicAttributes,
                            [fieldKey]: e.target.value,
                          });
                          if (formError) setFormError(null);
                        }}
                        style={{ fontSize: '16px' }}
                        className="w-full px-3.5 py-2 bg-white border border-blue-100 rounded-xl text-xs sm:text-sm"
                        placeholder={`Enter ${fieldLabel.toLowerCase()}...`}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Tags */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider">
              Tags (comma separated)
            </label>
            <input
              type="text"
              placeholder="e.g. health, cardio, urgent"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              style={{ fontSize: '16px' }}
              className="w-full px-3.5 py-2.5 bg-white border border-blue-100 rounded-xl text-gray-900 focus:outline-none focus:border-blue-500 text-xs sm:text-sm"
            />
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider">
              Notes / Details
            </label>
            <textarea
              rows={3}
              placeholder="Add optional notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              style={{ fontSize: '16px' }}
              className="w-full px-3.5 py-2.5 bg-white border border-blue-100 rounded-xl text-gray-900 focus:outline-none focus:border-blue-500 text-xs sm:text-sm resize-none"
            />
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 sm:px-6 py-4 border-t border-blue-100 bg-white flex justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-blue-100 rounded-xl font-medium text-xs text-gray-600 hover:bg-gray-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isLoading || isCreatingCategory}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoading ? 'Saving...' : initialData ? 'Save Changes' : 'Create Log'}
          </button>
        </div>
      </div>
    </div>
  );
}