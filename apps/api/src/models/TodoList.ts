import mongoose, { Schema, Document, Model } from 'mongoose';
import { TodoListType } from '@finora/shared';

export interface ITodoList extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  listType: TodoListType;
  position: number;
  createdAt: Date;
  updatedAt: Date;
}

const TodoListSchema = new Schema<ITodoList>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    icon: {
      type: String,
      trim: true,
      default: 'list',
    },
    color: {
      type: String,
      trim: true,
      default: 'zinc',
    },
    listType: {
      type: String,
      enum: ['standard', 'checklist'],
      default: 'standard',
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
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

TodoListSchema.index({ userId: 1, name: 1 });
TodoListSchema.index({ userId: 1, position: 1 });

export const TodoList: Model<ITodoList> =
  mongoose.models.TodoList || mongoose.model<ITodoList>('TodoList', TodoListSchema);
