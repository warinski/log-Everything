'use server';

import dbConnect from '@/lib/mongodb';
import { Category, IFieldDefinition } from '@/lib/models/Category';
import { Log } from '@/lib/models/Log';
import { requireUserId } from '@/lib/auth-helpers';
import { validateCategoryPayload } from '@/lib/validation';
import {
  enforceRateLimit,
  getClientIp,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { revalidatePath, unstable_noStore as noStore } from 'next/cache';
import { Types } from 'mongoose';

interface CreateCategoryInput {
  userId?: string; // Ignored on server; always derived from session
  name: string;
  color?: string;
  icon?: string;
  defaultTags?: string[];
  fields: IFieldDefinition[];
}

interface UpdateCategoryInput {
  name?: string;
  color?: string;
  icon?: string;
  defaultTags?: string[];
  fields?: IFieldDefinition[];
}

function isValidObjectId(id?: string): id is string {
  return typeof id === 'string' && Types.ObjectId.isValid(id);
}

/**
 * Fetch all category templates belonging exclusively to the authenticated user
 */
export async function getUserCategories(_clientUserId?: string) {
  noStore(); // Prevents Next.js from caching stale categories
  try {
    const userId = await requireUserId();
    await dbConnect();

    const categories = await Category.find({ userId }).sort({ name: 1 }).lean();
    return JSON.parse(JSON.stringify(categories));
  } catch (error: any) {
    console.error('Error fetching categories:', error);
    throw new Error(error.message || 'Failed to fetch categories');
  }
}

/**
 * Create a new category template tied strictly to the authenticated user
 */
export async function createCategory(data: CreateCategoryInput) {
  try {
    const userId = await requireUserId();
    const ip = await getClientIp();
    await enforceRateLimit(
      'create-category',
      `${userId}:${ip}`,
      RATE_LIMITS.createCategory
    );
    await dbConnect();

    if (!data || typeof data !== 'object') {
      throw new Error('Invalid category payload.');
    }

    const validated = validateCategoryPayload(data as Record<string, any>, {
      partial: false,
    });

    const newCategory = await Category.create({
      userId,
      name: validated.name,
      color: validated.color || '#3B82F6',
      icon: validated.icon || '📁',
      defaultTags: validated.defaultTags ?? [],
      fields: validated.fields ?? [],
    });

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/categories');
    revalidatePath('/dashboard/analytics');

    return { success: true, categoryId: newCategory._id.toString() };
  } catch (error: any) {
    console.error('Failed to create category:', error);
    if (error.code === 11000) {
      throw new Error('A category with this name already exists.');
    }
    throw new Error(error.message || 'Could not create category template.');
  }
}

/**
 * Duplicate an existing category template for the authenticated user
 */
export async function duplicateCategory(categoryId: string, _clientUserId?: string) {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(categoryId)) {
      throw new Error('Invalid category ID.');
    }

    const sourceCategory = (await Category.findOne({ _id: categoryId, userId }).lean()) as any;
    if (!sourceCategory) {
      throw new Error('Category not found or unauthorized.');
    }

    const baseCopyName = `Copy of ${sourceCategory.name}`.trim();
    let candidateName = baseCopyName;
    let suffix = 2;

    while (await Category.exists({ userId, name: candidateName })) {
      candidateName = `${baseCopyName} (${suffix})`;
      suffix += 1;
    }

    const clonedFields = Array.isArray(sourceCategory.fields)
      ? JSON.parse(JSON.stringify(sourceCategory.fields))
      : [];

    const clonedTags = Array.isArray(sourceCategory.defaultTags)
      ? [...sourceCategory.defaultTags]
      : [];

    const duplicatedCategory = await Category.create({
      userId,
      name: candidateName,
      color: sourceCategory.color || '#3B82F6',
      icon: sourceCategory.icon || '📁',
      defaultTags: clonedTags,
      fields: clonedFields,
    });

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/categories');
    revalidatePath('/dashboard/analytics');

    return JSON.parse(JSON.stringify(duplicatedCategory));
  } catch (error: any) {
    console.error('Error duplicating category:', error);
    if (error.code === 11000) {
      throw new Error('A category with this name already exists.');
    }
    throw new Error(error.message || 'Failed to duplicate category template.');
  }
}

/**
 * Update an existing category template owned by the authenticated user
 */
export async function updateCategory(categoryId: string, data: UpdateCategoryInput) {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(categoryId)) {
      throw new Error('Invalid category ID.');
    }

    if (!data || typeof data !== 'object') {
      throw new Error('Invalid category update payload.');
    }

    const validated = validateCategoryPayload(data as Record<string, any>, {
      partial: true,
    });

    const oldCategory = await Category.findOne({ _id: categoryId, userId });
    if (!oldCategory) {
      throw new Error('Category not found or unauthorized.');
    }
    const oldFields = oldCategory.fields || [];

    const updatedCategory = await Category.findOneAndUpdate(
      { _id: categoryId, userId },
      {
        $set: {
          ...(validated.name !== undefined && { name: validated.name }),
          ...(validated.color !== undefined && { color: validated.color }),
          ...(validated.icon !== undefined && { icon: validated.icon }),
          ...(validated.defaultTags !== undefined && { defaultTags: validated.defaultTags }),
          ...(validated.fields !== undefined && { fields: validated.fields }),
        },
      },
      { new: true }
    );

    if (!updatedCategory) {
      throw new Error('Category not found or unauthorized.');
    }

    const categoryObjectId = new Types.ObjectId(categoryId);
    const logFilter = {
      userId,
      $or: [{ categoryId: categoryObjectId }, { categoryId }],
    };

    const logUpdateFields: any = {};
    if (validated.name !== undefined) logUpdateFields.categoryName = validated.name;
    if (validated.icon !== undefined) logUpdateFields.categoryIcon = validated.icon;
    if (validated.color !== undefined) logUpdateFields.categoryColor = validated.color;

    if (Object.keys(logUpdateFields).length > 0) {
      await Log.updateMany(logFilter, { $set: logUpdateFields });
    }

    if (validated.fields !== undefined) {
      const logs = await Log.find(logFilter);
      const newFields = updatedCategory.fields || [];

      for (const log of logs) {
        let attributes =
          log.attributes instanceof Map
            ? Object.fromEntries(log.attributes)
            : { ...(log.attributes || {}) };

        let hasChanges = false;
        const newAttributes: Record<string, any> = {};

        newFields.forEach((newField: any, index: number) => {
          const oldField = oldFields[index];

          const oldKeyByName =
            oldField?.name || oldField?.label?.trim().toLowerCase().replace(/\s+/g, '_');
          const newKey =
            newField.name || newField.label.trim().toLowerCase().replace(/\s+/g, '_');

          if (oldKeyByName && attributes[oldKeyByName] !== undefined) {
            newAttributes[newKey] = attributes[oldKeyByName];
            if (oldKeyByName !== newKey) hasChanges = true;
          } else if (
            oldField?.label &&
            attributes[oldField.label.trim().toLowerCase().replace(/\s+/g, '_')] !== undefined
          ) {
            const fallbackKey = oldField.label.trim().toLowerCase().replace(/\s+/g, '_');
            newAttributes[newKey] = attributes[fallbackKey];
            hasChanges = true;
          } else {
            const existingKeys = Object.keys(attributes);
            if (existingKeys[index] !== undefined && newAttributes[newKey] === undefined) {
              const guessedKey = existingKeys[index];
              newAttributes[newKey] = attributes[guessedKey];
              if (guessedKey !== newKey) hasChanges = true;
            } else if (attributes[newKey] !== undefined) {
              newAttributes[newKey] = attributes[newKey];
            }
          }
        });

        if (hasChanges || Object.keys(newAttributes).length !== Object.keys(attributes).length) {
          log.attributes = newAttributes;
          log.markModified('attributes');
          await log.save();
        }
      }
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/categories');
    revalidatePath('/dashboard/analytics');

    return JSON.parse(JSON.stringify(updatedCategory));
  } catch (error: any) {
    console.error('Error updating category:', error);
    const isDuplicateName =
      error?.code === 11000 ||
      /E11000|duplicate key/i.test(String(error?.message || ''));

    if (isDuplicateName) {
      throw new Error('A category with this name already exists.');
    }

    throw new Error(error?.message || 'Failed to update category.');
  }
}

/**
 * Delete a category template owned by the authenticated user
 * and reassign its associated logs to General Log
 */
export async function deleteCategory(categoryId: string, _clientUserId?: string) {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(categoryId)) {
      throw new Error('Invalid category ID.');
    }

    const deletedCategory = await Category.findOneAndDelete({ _id: categoryId, userId });

    if (!deletedCategory) {
      throw new Error('Category not found or unauthorized.');
    }

    const categoryObjectId = new Types.ObjectId(categoryId);

    // Reassign logs owned by this user that referenced this category to General Log
    await Log.updateMany(
      {
        userId,
        $or: [{ categoryId: categoryObjectId }, { categoryId }],
      },
      {
        $unset: { categoryId: '' },
        $set: {
          categoryName: '_General log',
          categoryIcon: '📁',
          categoryColor: '#3B82F6',
        },
      }
    );

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/categories');
    revalidatePath('/dashboard/analytics');

    return { success: true };
  } catch (error: any) {
    console.error('Error deleting category:', error);
    throw new Error(error.message || 'Failed to delete category.');
  }
}