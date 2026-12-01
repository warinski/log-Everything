import { Schema, model, models, Document, Types } from 'mongoose';

export interface ILogPreset extends Document {
  userId: string;
  name: string;
  categoryId?: Types.ObjectId;
  categoryName?: string;
  title: string;
  attributes: Record<string, any>;
  notes?: string;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

const LogPresetSchema = new Schema<ILogPreset>(
  {
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category' },
    categoryName: { type: String, trim: true },
    title: { type: String, required: true, trim: true },
    attributes: { type: Schema.Types.Mixed, default: {} },
    notes: { type: String, default: '' },
    tags: [{ type: String }],
  },
  { timestamps: true }
);

LogPresetSchema.index({ userId: 1, categoryId: 1, updatedAt: -1 });
LogPresetSchema.index({ userId: 1, updatedAt: -1 });

export const LogPreset =
  models.LogPreset || model<ILogPreset>('LogPreset', LogPresetSchema);