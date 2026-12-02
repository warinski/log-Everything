'use server';

import dbConnect from '@/lib/mongodb';
import { LogPreset } from '@/lib/models/LogPreset';
import { Category } from '@/lib/models/Category';
import { requireUserId } from '@/lib/auth-helpers';
import {
  sanitizeLogAttributes,
  sanitizeString,
  sanitizeTags,
} from '@/lib/validation';
import {
  enforceRateLimit,
  getClientIp,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { revalidatePath, unstable_noStore as noStore } from 'next/cache';
import { Types } from 'mongoose';

export interface LogPresetItem {
  _id: string;
  userId: string;
  name: string;
  categoryId?: string;
  categoryName?: string;
  title: string;
  attributes?: Record<string, any>;
  notes?: string;
  tags?: string[];
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface CreatePresetInput {
  userId?: string; // Ignored on server; always derived from session
  name: string;
  categoryId?: string;
  categoryName?: string;
  title: string;
  attributes?: Record<string, any>;
  notes?: string;
  tags?: string[];
}

function isValidObjectId(id?: string): id is string {
  return typeof id === 'string' && Types.ObjectId.isValid(id);
}

export async function getUserPresets(_clientUserId?: string) {
  noStore();
  try {
    const userId = await requireUserId();
    await dbConnect();

    const presets = await LogPreset.find({ userId })
      .sort({ updatedAt: -1 })
      .lean();

    return JSON.parse(JSON.stringify(presets));
  } catch (error: any) {
    console.error('Error fetching presets:', error);
    throw new Error(error.message || 'Failed to fetch presets.');
  }
}

export async function createPreset(data: CreatePresetInput) {
  try {
    const userId = await requireUserId();
    const ip = await getClientIp();
    await enforceRateLimit(
      'create-preset',
      `${userId}:${ip}`,
      RATE_LIMITS.createPreset
    );
    await dbConnect();

    if (!data || typeof data !== 'object') {
      throw new Error('Invalid preset payload.');
    }

    const cleanName = sanitizeString(data.name, {
      maxLength: 100,
      fieldLabel: 'Preset name',
    });

    const cleanTitle = sanitizeString(data.title, {
      maxLength: 200,
      fieldLabel: 'Log title',
    });

    const cleanNotes =
      data.notes !== undefined
        ? sanitizeString(data.notes, {
            maxLength: 5000,
            allowEmpty: true,
            fieldLabel: 'Notes',
          })
        : '';

    const cleanTags = sanitizeTags(data.tags);

    let categoryId: string | undefined;
    let categoryName =
      data.categoryName !== undefined && data.categoryName !== ''
        ? sanitizeString(data.categoryName, {
            maxLength: 80,
            fieldLabel: 'Category name',
          })
        : '';
    let categoryFields: any[] = [];

    if (data.categoryId) {
      if (!isValidObjectId(data.categoryId)) {
        throw new Error('Invalid category ID.');
      }
      const cat = (await Category.findOne({ _id: data.categoryId, userId }).lean()) as any;
      if (!cat) {
        throw new Error('Category not found or unauthorized.');
      }
      categoryId = String(cat._id);
      categoryName = cat.name || categoryName;
      categoryFields = Array.isArray(cat.fields) ? cat.fields : [];
    }

    const cleanAttributes = sanitizeLogAttributes(data.attributes ?? {}, categoryFields, {
      enforceRequired: false,
    });

    const created = await LogPreset.create({
      userId,
      name: cleanName,
      categoryId,
      categoryName: categoryName || undefined,
      title: cleanTitle,
      attributes: cleanAttributes,
      notes: cleanNotes,
      tags: cleanTags,
    });

    revalidatePath('/dashboard');
    return JSON.parse(JSON.stringify(created));
  } catch (error: any) {
    console.error('Error creating preset:', error);
    throw new Error(error.message || 'Failed to create preset.');
  }
}

export async function deletePreset(presetId: string, _clientUserId?: string) {
  try {
    const userId = await requireUserId();
    await dbConnect();

    if (!isValidObjectId(presetId)) {
      throw new Error('Invalid preset ID.');
    }

    const deleted = await LogPreset.findOneAndDelete({ _id: presetId, userId });
    if (!deleted) {
      throw new Error('Preset not found or unauthorized.');
    }

    revalidatePath('/dashboard');
    return { success: true };
  } catch (error: any) {
    console.error('Error deleting preset:', error);
    throw new Error(error.message || 'Failed to delete preset.');
  }
}