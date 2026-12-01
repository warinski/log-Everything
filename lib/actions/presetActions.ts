'use server';

import dbConnect from '@/lib/mongodb';
import { LogPreset } from '@/lib/models/LogPreset';
import { Category } from '@/lib/models/Category';
import { revalidatePath, unstable_noStore as noStore } from 'next/cache';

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
  userId: string;
  name: string;
  categoryId?: string;
  categoryName?: string;
  title: string;
  attributes?: Record<string, any>;
  notes?: string;
  tags?: string[];
}

export async function getUserPresets(userId: string) {
  noStore();
  try {
    await dbConnect();
    if (!userId) {
      throw new Error('Unauthorized: Missing user ID.');
    }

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
    await dbConnect();
    if (!data.userId) {
      throw new Error('Unauthorized: Missing user ID.');
    }
    if (!data.name || !data.name.trim()) {
      throw new Error('Preset name is required.');
    }
    if (!data.title || !data.title.trim()) {
      throw new Error('Log title is required for a preset.');
    }

    let categoryName = data.categoryName || '';
    if (data.categoryId) {
      const cat = await Category.findById(data.categoryId).lean();
      if (cat) {
        categoryName = (cat as any).name || categoryName;
      }
    }

    const cleanTags = Array.from(
      new Set(
        (data.tags || [])
          .map((t) => String(t).trim().toLowerCase().replace(/^#+/, ''))
          .filter(Boolean)
      )
    );

    const created = await LogPreset.create({
      userId: data.userId,
      name: data.name.trim(),
      categoryId: data.categoryId || undefined,
      categoryName: categoryName || undefined,
      title: data.title.trim(),
      attributes: data.attributes || {},
      notes: data.notes || '',
      tags: cleanTags,
    });

    revalidatePath('/dashboard');
    return JSON.parse(JSON.stringify(created));
  } catch (error: any) {
    console.error('Error creating preset:', error);
    throw new Error(error.message || 'Failed to create preset.');
  }
}

export async function deletePreset(presetId: string, userId: string) {
  try {
    await dbConnect();
    if (!presetId || !userId) {
      throw new Error('Missing preset ID or user ID.');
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