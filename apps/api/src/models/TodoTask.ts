import mongoose, { Schema, Document, Model } from 'mongoose';
import { TodoTaskPriority, TodoTaskRecurrence, TodoTaskType } from '@finora/shared';

export interface ITodoTask extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  listId: mongoose.Types.ObjectId;
  title: string;
  description?: string;
  priority: TodoTaskPriority;
  dueDate?: Date | null;
  taskType: TodoTaskType;
  recurrence: TodoTaskRecurrence;
  recurrenceDays: number[];
  isActive: boolean;
  isCompleted: boolean;
  completedAt?: Date | null;
  position: number;
  createdAt: Date;
  updatedAt: Date;
}

const TodoTaskSchema = new Schema<ITodoTask>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    listId: {
      type: Schema.Types.ObjectId,
      ref: 'TodoList',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    priority: {
      type: String,
      enum: ['none', 'low', 'medium', 'high'],
      default: 'none',
    },
    dueDate: {
      type: Date,
      default: null,
    },
    taskType: {
      type: String,
      enum: ['one_time', 'recurring'],
      default: 'one_time',
    },
    recurrence: {
      type: String,
      enum: ['none', 'daily', 'weekly'],
      default: 'none',
    },
    recurrenceDays: {
      type: [Number],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isCompleted: {
      type: Boolean,
      default: false,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    position: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc: any, ret: Record<string, any>) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        if (ret.listId) ret.listId = ret.listId.toString();
        if (ret.userId) ret.userId = ret.userId.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

TodoTaskSchema.index({ userId: 1, listId: 1, position: 1 });
TodoTaskSchema.index({ userId: 1, isActive: 1, dueDate: 1 });
TodoTaskSchema.index({ userId: 1, recurrence: 1 });

export const TodoTask: Model<ITodoTask> =
  mongoose.models.TodoTask || mongoose.model<ITodoTask>('TodoTask', TodoTaskSchema);
