'use server';

import dbConnect from '@/lib/mongodb';
import { Log } from '@/lib/models/Log';
import { Category } from '@/lib/models/Category';
import { requireUserId } from '@/lib/auth-helpers';
import { validateLogPayload } from '@/lib/validation';
import {
  enforceRateLimit,
  getClientIp,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { revalidatePath } from 'next/cache';
import { Types } from 'mongoose';

interface CreateLogInput {
  userId?: string; // Ignored on server; always derived from session
  categoryId?: string;
  categoryName?: string;
  categoryIcon?: string;
  categoryColor?: string;
  title: string;
  notes?: string;
  tags?: string[];
  attributes?: Record<string, any>;
  timestamp?: Date;
}

const LOG_PROJECTION =
  'userId categoryId categoryName categoryIcon categoryColor title tags notes attributes timestamp createdAt updatedAt';

const DEFAULT_LOG_LIMIT = 200;
const MAX_LOG_LIMIT = 500;

function normalizeLimit(limit?: number, hasSearchQuery = false): number {
  if (typeof limit === 'number' && Number.isFinite(limit) && limit > 0) {
    return Math.min(Math.floor(limit), MAX_LOG_LIMIT);
  }
  return hasSearchQuery ? MAX_LOG_LIMIT : DEFAULT_LOG_LIMIT;
}

function isValidObjectId(id?: string): id is string {
  return typeof id === 'string' && Types.ObjectId.isValid(id);
}

function matchesSearchQuery(log: any, rawQuery: string, matchingCategoryIds: Set<string>): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  // 1. Category template name or custom field name matched on the user's Category
  if (log.categoryId && matchingCategoryIds.has(String(log.categoryId))) {
    return true;
  }

  // 2. Category name stored directly on the log
  if (typeof log.categoryName === 'string' && log.categoryName.toLowerCase().includes(q)) {
    return true;
  }

  // 3. Log title
  if (typeof log.title === 'string' && log.title.toLowerCase().includes(q)) {
    return true;
  }

  // 4. Log notes
  if (typeof log.notes === 'string' && log.notes.toLowerCase().includes(q)) {
    return true;
  }

  // 5. Tags
  if (Array.isArray(log.tags) && log.tags.some((tag: unknown) => String(tag).toLowerCase().includes(q))) {
    return true;
  }

  // 6. Dynamic attributes (both field keys/names and field values)
  if (log.attributes && typeof log.attributes === 'object') {
    for (const [key, val] of Object.entries(log.attributes)) {
      const normalizedKey = key.replace(/_/g, ' ').toLowerCase();
      if (key.toLowerCase().includes(q) || normalizedKey.includes(q)) {
        return true;
      }
      if (val !== undefined && val !== null && String(val).toLowerCase().includes(q)) {
        return true;
      }
    }
  }

  return false;
}

export async function createLog(data: CreateLogInput) {
  try {
    const userId = await requireUserId();
    const ip = await getClientIp();
    await enforceRateLimit('create-log', `${userId}:${ip}`, RATE_LIMITS.createLog);
    await dbConnect();

    if (!data || typeof data !== 'object') {
      throw new Error('Invalid log payload.');
    }

    let categoryId: string | undefined;
    let categoryName = data.categoryName || undefined;
    let categoryIcon = data.categoryIcon || '';
    let categoryColor = data.categoryColor || '';
    let categoryFields: any[] = [];

    if (data.categoryId) {
      if (!isValidObjectId(data.categoryId)) {
        throw new Error('Invalid category ID.');
      }
      const category = (await Category.findOne({ _id: data.categoryId, userId }).lean()) as any;
      if (!category) {
        throw new Error('Category not found or unauthorized.');
      }
      categoryId = String(category._id);
      categoryName = category.name || categoryName;
      categoryIcon = category.icon || '';
      categoryColor = category.color || '';
      categoryFields = Array.isArray(category.fields) ? category.fields : [];
    }

    const validated = validateLogPayload(data as Record<string, any>, categoryFields, {
      partial: false,
    });

    const newLog = await Log.create({
      userId,
      categoryId,
      categoryName: validated.categoryName ?? categoryName,
      categoryIcon,
      categoryColor,
      title: validated.title,
      notes: validated.notes ?? '',
      tags: validated.tags ?? [],
      attributes: validated.attributes ?? {},
      timestamp: validated.timestamp ?? new Date(),
    } as any);

    revalidatePath('/dashboard');
    return JSON.parse(JSON.stringify(newLog));
  } catch (error: any) {
    console.error('Error creating log:', error);
    throw new Error(error.message || 'Failed to create log.');
  }
}

export async function updateLog(
  logId: string,
  _clientUserIdOrData?: string | Partial<CreateLogInput>,
  maybeData?: Partial<CreateLogInput>
) {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(logId)) {
      throw new Error('Invalid log ID.');
    }

    const existingLog = (await Log.findOne({ _id: logId, userId }).lean()) as any;
    if (!existingLog) {
      throw new Error('Log not found or unauthorized.');
    }

    // Support both updateLog(logId, data) and legacy updateLog(logId, userId, data)
    const rawData = (
      typeof _clientUserIdOrData === 'string' ? maybeData : _clientUserIdOrData
    ) || {};

    const { userId: _ignoredUserId, ...safeData } = rawData as Partial<CreateLogInput>;

    let categoryId: string | undefined = existingLog.categoryId
      ? String(existingLog.categoryId)
      : undefined;
    let categoryIcon = safeData.categoryIcon ?? existingLog.categoryIcon ?? '';
    let categoryColor = safeData.categoryColor ?? existingLog.categoryColor ?? '';
    let categoryName = safeData.categoryName ?? existingLog.categoryName;
    let categoryFields: any[] = [];

    const targetCategoryId =
      safeData.categoryId !== undefined ? safeData.categoryId : categoryId;

    if (targetCategoryId) {
      if (!isValidObjectId(targetCategoryId)) {
        throw new Error('Invalid category ID.');
      }
      const category = (await Category.findOne({ _id: targetCategoryId, userId }).lean()) as any;
      if (!category) {
        throw new Error('Category not found or unauthorized.');
      }
      categoryId = String(category._id);
      if (safeData.categoryId !== undefined) {
        categoryName = category.name || categoryName;
        categoryIcon = category.icon || '';
        categoryColor = category.color || '';
      }
      categoryFields = Array.isArray(category.fields) ? category.fields : [];
    }

    const validated = validateLogPayload(safeData as Record<string, any>, categoryFields, {
      partial: true,
    });

    const now = new Date();
    const updateFields: Record<string, any> = {
      ...validated,
      categoryName,
      categoryIcon,
      categoryColor,
      updatedAt: now,
      timestamp: now,
    };

    if (safeData.categoryId !== undefined) {
      updateFields.categoryId = categoryId;
    }

    const updatedLog = await Log.findOneAndUpdate(
      { _id: logId, userId },
      { $set: updateFields } as any,
      { new: true }
    );

    if (!updatedLog) {
      throw new Error('Log not found or unauthorized.');
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/analytics');
    return JSON.parse(JSON.stringify(updatedLog));
  } catch (error: any) {
    console.error('Error updating log:', error);
    throw new Error(error.message || 'Failed to update log.');
  }
}

/**
 * Duplicate an existing log entry owned by the current user
 */
export async function duplicateLog(logId: string, _clientUserId?: string) {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(logId)) {
      throw new Error('Invalid log ID.');
    }

    const sourceLog = (await Log.findOne({ _id: logId, userId }).lean()) as any;
    if (!sourceLog) {
      throw new Error('Log not found or unauthorized.');
    }

    const duplicatedData = {
      userId,
      categoryId: sourceLog.categoryId || undefined,
      categoryName: sourceLog.categoryName || '',
      categoryIcon: sourceLog.categoryIcon || '',
      categoryColor: sourceLog.categoryColor || '',
      title: `Copy of ${sourceLog.title}`,
      notes: sourceLog.notes || '',
      tags: Array.isArray(sourceLog.tags) ? [...sourceLog.tags] : [],
      attributes:
        sourceLog.attributes && typeof sourceLog.attributes === 'object'
          ? { ...sourceLog.attributes }
          : {},
      timestamp: new Date(),
    };

    const newLog = await Log.create(duplicatedData as any);

    revalidatePath('/dashboard');
    return JSON.parse(JSON.stringify(newLog));
  } catch (error: any) {
    console.error('Error duplicating log:', error);
    throw new Error(error.message || 'Failed to duplicate log.');
  }
}

export async function getFilteredLogs({
  categoryId,
  tags,
  searchQuery,
  limit,
}: {
  userId?: string; // Ignored on server; always derived from session
  categoryId?: string;
  tags?: string[];
  searchQuery?: string;
  limit?: number;
} = {}) {
  try {
    const userId = await requireUserId();
    await dbConnect();

    const query: any = { userId };

    if (categoryId) {
      if (!isValidObjectId(categoryId)) {
        return [];
      }
      query.categoryId = new Types.ObjectId(categoryId);
    }

    if (tags && tags.length > 0) {
      query.tags = { $all: tags };
    }

    const hasSearch = Boolean(searchQuery && searchQuery.trim() !== '');
    const effectiveLimit = normalizeLimit(limit, hasSearch);

    const logs = await Log.find(query)
      .select(LOG_PROJECTION)
      .sort({ timestamp: -1, createdAt: -1 })
      .limit(effectiveLimit)
      .lean();

    if (!hasSearch) {
      return JSON.parse(JSON.stringify(logs));
    }

    const q = searchQuery!.trim().toLowerCase();
    const userCategories = (await Category.find({ userId })
      .select('name fields.label fields.name')
      .lean()) as any[];
    const matchingCategoryIds = new Set<string>();

    for (const cat of userCategories) {
      const catNameMatch = typeof cat.name === 'string' && cat.name.toLowerCase().includes(q);
      const fieldMatch =
        Array.isArray(cat.fields) &&
        cat.fields.some((f: any) => {
          const label = typeof f.label === 'string' ? f.label.toLowerCase() : '';
          const fname = typeof f.name === 'string' ? f.name.toLowerCase() : '';
          return label.includes(q) || fname.includes(q);
        });

      if (catNameMatch || fieldMatch) {
        matchingCategoryIds.add(String(cat._id));
      }
    }

    const filteredLogs = logs.filter((log: any) =>
      matchesSearchQuery(log, searchQuery!, matchingCategoryIds)
    );

    return JSON.parse(JSON.stringify(filteredLogs));
  } catch (error: any) {
    console.error('Error fetching filtered logs:', error);
    throw new Error(error.message || 'Failed to fetch filtered logs.');
  }
}

export async function deleteLog(logId: string, _clientUserId?: string) {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(logId)) {
      throw new Error('Invalid log ID.');
    }

    const deleted = await Log.findOneAndDelete({ _id: logId, userId });
    if (!deleted) {
      throw new Error('Log not found or unauthorized.');
    }

    revalidatePath('/dashboard');
    return { success: true };
  } catch (error: any) {
    console.error('Error deleting log:', error);
    throw new Error(error.message || 'Failed to delete log.');
  }
}

/**
 * Updates all logs owned by the current user that reference a specific category
 * when the category template is renamed or restyled.
 */
export async function updateCategoryNameInLogs(
  categoryId: string,
  newCategoryName: string,
  newCategoryIcon?: string,
  newCategoryColor?: string
) {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(categoryId)) {
      throw new Error('Invalid category ID.');
    }

    const category = await Category.findOne({ _id: categoryId, userId }).lean();
    if (!category) {
      throw new Error('Category not found or unauthorized.');
    }

    await Log.updateMany(
      { categoryId: new Types.ObjectId(categoryId), userId },
      {
        $set: {
          categoryName: newCategoryName,
          ...(newCategoryIcon !== undefined && { categoryIcon: newCategoryIcon }),
          ...(newCategoryColor !== undefined && { categoryColor: newCategoryColor }),
        },
      }
    );

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/analytics');
    return { success: true };
  } catch (error: any) {
    console.error('Error updating category name in logs:', error);
    throw new Error(error.message || 'Failed to update category name in logs.');
  }
}