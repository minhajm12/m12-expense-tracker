import mongoose, { Schema, Document, Model } from 'mongoose';

export interface ITodoTaskCompletion extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  taskId: mongoose.Types.ObjectId;
  scheduledDate: string; // YYYY-MM-DD
  completedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const TodoTaskCompletionSchema = new Schema<ITodoTaskCompletion>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    taskId: {
      type: Schema.Types.ObjectId,
      ref: 'TodoTask',
      required: true,
      index: true,
    },
    scheduledDate: {
      type: String,
      required: true,
      trim: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    completedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc: any, ret: Record<string, any>) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        if (ret.taskId) ret.taskId = ret.taskId.toString();
        if (ret.userId) ret.userId = ret.userId.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Unique compound index: one completion record per task per scheduled date
TodoTaskCompletionSchema.index({ taskId: 1, scheduledDate: 1 }, { unique: true });
TodoTaskCompletionSchema.index({ userId: 1, scheduledDate: 1 });
TodoTaskCompletionSchema.index({ userId: 1, taskId: 1 });

export const TodoTaskCompletion: Model<ITodoTaskCompletion> =
  mongoose.models.TodoTaskCompletion ||
  mongoose.model<ITodoTaskCompletion>('TodoTaskCompletion', TodoTaskCompletionSchema);
