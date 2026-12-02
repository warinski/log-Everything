'use server';

import { revalidatePath } from 'next/cache';
import { Types } from 'mongoose';
import dbConnect from '@/lib/mongodb';
import { SavedView } from '@/lib/models/SavedView';
import { SavedAnalyticsView } from '@/lib/analytics/savedViews';
import { requireUserId } from '@/lib/auth-helpers';
import { sanitizeString } from '@/lib/validation';
import {
  enforceRateLimit,
  getClientIp,
  RATE_LIMITS,
} from '@/lib/rate-limit';

const ALLOWED_GRANULARITIES = new Set(['day', 'week', 'month']);
const ALLOWED_DIRECTIONS = new Set(['asc', 'desc']);
const MAX_ARRAY_ITEMS = 50;

export interface SaveViewInput {
  userId?: string; // Ignored on server; always derived from session
  name: string;
  selectedCategory?: string;
  selectedCategories?: string[];
  searchQuery: string;
  dateFrom: string;
  dateTo: string;
  sortConfigs: SavedAnalyticsView['sortConfigs'];
  pieFieldKey?: string;
  timelineGranularity?: SavedAnalyticsView['timelineGranularity'];
  timelineMetricKey?: string;
  breakdownFieldKey?: string;
  breakdownMetricKey?: string;
  hiddenCardKeys?: SavedAnalyticsView['hiddenCardKeys'];
}

function isValidObjectId(id?: string): id is string {
  return typeof id === 'string' && Types.ObjectId.isValid(id);
}

function sanitizeStringList(list: unknown, label: string, maxLen = 100): string[] {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) {
    throw new Error(`${label} must be an array.`);
  }
  if (list.length > MAX_ARRAY_ITEMS) {
    throw new Error(`${label} exceeds maximum item limit.`);
  }
  return list
    .map((item) =>
      sanitizeString(item, {
        maxLength: maxLen,
        allowEmpty: false,
        fieldLabel: label,
      })
    )
    .filter(Boolean);
}

function sanitizeSortConfigs(
  sortConfigs: unknown
): SavedAnalyticsView['sortConfigs'] {
  if (
    sortConfigs === undefined ||
    sortConfigs === null ||
    (Array.isArray(sortConfigs) && sortConfigs.length === 0)
  ) {
    return [{ key: 'timestamp', direction: 'desc' }];
  }
  if (!Array.isArray(sortConfigs)) {
    throw new Error('Sort configuration must be an array.');
  }
  if (sortConfigs.length > 10) {
    throw new Error('Too many sort rules.');
  }

  return sortConfigs.map((entry: any) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error('Invalid sort rule.');
    }
    const key = sanitizeString(entry.key, {
      maxLength: 100,
      fieldLabel: 'Sort field key',
    });
    const direction = String(entry.direction || '').toLowerCase();
    if (!ALLOWED_DIRECTIONS.has(direction)) {
      throw new Error('Invalid sort direction.');
    }
    return {
      key,
      direction: direction as 'asc' | 'desc',
    };
  });
}

function validateViewState(data: Partial<SaveViewInput>) {
  const selectedCategory =
    data.selectedCategory !== undefined && data.selectedCategory !== ''
      ? sanitizeString(data.selectedCategory, {
          maxLength: 100,
          fieldLabel: 'Selected category',
        })
      : '';

  const selectedCategories = sanitizeStringList(
    data.selectedCategories,
    'Selected categories',
    100
  );

  const searchQuery =
    data.searchQuery !== undefined
      ? sanitizeString(data.searchQuery, {
          maxLength: 300,
          allowEmpty: true,
          fieldLabel: 'Search query',
        })
      : '';

  const dateFrom =
    data.dateFrom !== undefined
      ? sanitizeString(data.dateFrom, {
          maxLength: 40,
          allowEmpty: true,
          fieldLabel: 'Start date',
        })
      : '';

  const dateTo =
    data.dateTo !== undefined
      ? sanitizeString(data.dateTo, {
          maxLength: 40,
          allowEmpty: true,
          fieldLabel: 'End date',
        })
      : '';

  const sortConfigs = sanitizeSortConfigs(data.sortConfigs);

  const pieFieldKey =
    data.pieFieldKey !== undefined && data.pieFieldKey !== ''
      ? sanitizeString(data.pieFieldKey, {
          maxLength: 100,
          fieldLabel: 'Pie field key',
        })
      : '';

  const rawGranularity = data.timelineGranularity ?? 'day';
  if (!ALLOWED_GRANULARITIES.has(rawGranularity)) {
    throw new Error('Invalid timeline granularity.');
  }
  const timelineGranularity =
    rawGranularity as SavedAnalyticsView['timelineGranularity'];

  const timelineMetricKey =
    data.timelineMetricKey !== undefined && data.timelineMetricKey !== ''
      ? sanitizeString(data.timelineMetricKey, {
          maxLength: 100,
          fieldLabel: 'Timeline metric key',
        })
      : '__count__';

  const breakdownFieldKey =
    data.breakdownFieldKey !== undefined && data.breakdownFieldKey !== ''
      ? sanitizeString(data.breakdownFieldKey, {
          maxLength: 100,
          fieldLabel: 'Breakdown field key',
        })
      : '';

  const breakdownMetricKey =
    data.breakdownMetricKey !== undefined && data.breakdownMetricKey !== ''
      ? sanitizeString(data.breakdownMetricKey, {
          maxLength: 100,
          fieldLabel: 'Breakdown metric key',
        })
      : '';

  const hiddenCardKeys = sanitizeStringList(
    data.hiddenCardKeys,
    'Hidden card keys',
    100
  ) as SavedAnalyticsView['hiddenCardKeys'];

  return {
    selectedCategory,
    selectedCategories,
    searchQuery,
    dateFrom,
    dateTo,
    sortConfigs,
    pieFieldKey,
    timelineGranularity,
    timelineMetricKey,
    breakdownFieldKey,
    breakdownMetricKey,
    hiddenCardKeys,
  };
}

function serializeView(doc: any): SavedAnalyticsView {
  const plain = JSON.parse(JSON.stringify(doc));
  return {
    ...plain,
    id: plain._id ? String(plain._id) : plain.id,
  };
}

export async function getSavedViews(_clientUserId?: string): Promise<SavedAnalyticsView[]> {
  try {
    const userId = await requireUserId();
    await dbConnect();
    const docs = await SavedView.find({ userId }).sort({ createdAt: -1 }).lean();
    return docs.map(serializeView);
  } catch (error: any) {
    console.error('Error fetching saved views:', error);
    throw new Error(error.message || 'Failed to fetch saved views.');
  }
}

export async function createSavedView(data: SaveViewInput): Promise<SavedAnalyticsView> {
  try {
    const userId = await requireUserId();
    const ip = await getClientIp();
    await enforceRateLimit(
      'create-saved-view',
      `${userId}:${ip}`,
      RATE_LIMITS.createSavedView
    );
    await dbConnect();

    if (!data || typeof data !== 'object') {
      throw new Error('Invalid saved view payload.');
    }

    const trimmedName = sanitizeString(data.name, {
      maxLength: 100,
      fieldLabel: 'View name',
    });

    const state = validateViewState(data);

    const created = await SavedView.create({
      userId,
      name: trimmedName,
      ...state,
    });

    revalidatePath('/dashboard/analytics');
    revalidatePath('/dashboard/saved-views');
    return serializeView(created);
  } catch (error: any) {
    console.error('Error creating saved view:', error);
    throw new Error(error.message || 'Failed to save view.');
  }
}

export async function updateSavedView(
  viewId: string,
  _clientUserIdOrData?: string | Omit<SaveViewInput, 'userId' | 'name'>,
  maybeData?: Omit<SaveViewInput, 'userId' | 'name'>
): Promise<SavedAnalyticsView> {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(viewId)) {
      throw new Error('Invalid view ID.');
    }

    const data =
      (typeof _clientUserIdOrData === 'string' ? maybeData : _clientUserIdOrData) ||
      ({} as Omit<SaveViewInput, 'userId' | 'name'>);

    const state = validateViewState(data);

    const updated = await SavedView.findOneAndUpdate(
      { _id: viewId, userId },
      { $set: state },
      { new: true }
    ).lean();

    if (!updated) {
      throw new Error('Saved view not found or unauthorized.');
    }

    revalidatePath('/dashboard/analytics');
    revalidatePath('/dashboard/saved-views');
    return serializeView(updated);
  } catch (error: any) {
    console.error('Error updating saved view:', error);
    throw new Error(error.message || 'Failed to update saved view.');
  }
}

export async function renameSavedView(
  viewId: string,
  _clientUserIdOrNewName?: string,
  maybeNewName?: string
): Promise<SavedAnalyticsView> {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(viewId)) {
      throw new Error('Invalid view ID.');
    }

    const newName =
      typeof _clientUserIdOrNewName === 'string' && maybeNewName !== undefined
        ? maybeNewName
        : _clientUserIdOrNewName;

    const trimmedName = sanitizeString(newName, {
      maxLength: 100,
      fieldLabel: 'View name',
    });

    const updated = await SavedView.findOneAndUpdate(
      { _id: viewId, userId },
      { $set: { name: trimmedName } },
      { new: true }
    ).lean();

    if (!updated) {
      throw new Error('Saved view not found or unauthorized.');
    }

    revalidatePath('/dashboard/analytics');
    revalidatePath('/dashboard/saved-views');
    return serializeView(updated);
  } catch (error: any) {
    console.error('Error renaming saved view:', error);
    throw new Error(error.message || 'Failed to rename saved view.');
  }
}

export async function deleteSavedView(
  viewId: string,
  _clientUserId?: string
): Promise<{ success: boolean }> {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(viewId)) {
      throw new Error('Invalid view ID.');
    }

    const deleted = await SavedView.findOneAndDelete({ _id: viewId, userId });
    if (!deleted) {
      throw new Error('Saved view not found or unauthorized.');
    }

    revalidatePath('/dashboard/analytics');
    revalidatePath('/dashboard/saved-views');
    return { success: true };
  } catch (error: any) {
    console.error('Error deleting saved view:', error);
    throw new Error(error.message || 'Failed to delete saved view.');
  }
}

export async function restoreSavedView(
  _clientUserIdOrView?: string | Omit<SavedAnalyticsView, 'id' | 'createdAt'>,
  maybeView?: Omit<SavedAnalyticsView, 'id' | 'createdAt'>
): Promise<SavedAnalyticsView> {
  try {
    const userId = await requireUserId();
    await dbConnect();

    const view =
      typeof _clientUserIdOrView === 'string' ? maybeView : _clientUserIdOrView;

    if (!view || typeof view !== 'object') {
      throw new Error('View data is required.');
    }

    const trimmedName = sanitizeString(view.name, {
      maxLength: 100,
      fieldLabel: 'View name',
    });

    const state = validateViewState(view);

    const restored = await SavedView.create({
      userId,
      name: trimmedName,
      ...state,
    });

    revalidatePath('/dashboard/analytics');
    revalidatePath('/dashboard/saved-views');
    return serializeView(restored);
  } catch (error: any) {
    console.error('Error restoring saved view:', error);
    throw new Error(error.message || 'Failed to restore saved view.');
  }
}