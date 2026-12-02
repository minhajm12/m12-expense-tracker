import mongoose, { Schema, Document, Model } from 'mongoose';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { UserRole, NotificationPreferences, DEFAULT_NOTIFICATION_PREFERENCES } from '@finora/shared';

export interface IUserPreferences {
  theme: 'light' | 'dark' | 'system';
  dateFormat: string;
  notifyDueDates: boolean;
  notifyBudgetAlerts: boolean;
  incomeCategories?: string[];
  expenseCategories?: string[];
  notifications?: NotificationPreferences;
}

export interface IModulePreferences {
  expenseTracker: boolean;
  emi: boolean;
  lendingBorrowing: boolean;
  budget: boolean;
  recurringTransactions: boolean;
  creditCards: boolean;
  chitFund: boolean;
  investment: boolean;
  groceryList?: boolean;
}

export interface IUser extends Document {
  _id: mongoose.Types.ObjectId;
  email: string;
  password?: string;
  fullName: string;
  phoneNumber?: string;
  role: UserRole;
  currency: string;
  isActive: boolean;
  tokenVersion: number;
  profileImageId?: mongoose.Types.ObjectId | null;
  profileImageMimeType?: string | null;
  profileImageUpdatedAt?: Date | null;
  pendingEmail?: string | null;
  pendingEmailOtpHash?: string | null;
  pendingEmailOtpExpires?: Date | null;
  pendingEmailAttempts?: number;
  pendingEmailLastSentAt?: Date | null;
  passwordResetToken?: string;
  passwordResetExpires?: Date;
  passwordResetOtpHash?: string;
  passwordResetOtpExpires?: Date;
  passwordResetAttempts?: number;
  passwordResetLastSentAt?: Date;
  isEmailVerified: boolean;
  isOnboardingCompleted: boolean;
  emailVerificationOtpHash?: string;
  emailVerificationOtpExpires?: Date;
  emailVerificationAttempts?: number;
  emailVerificationLastSentAt?: Date;
  preferences: IUserPreferences;
  modulePreferences: IModulePreferences;
  createdAt: Date;
  updatedAt: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
  createPasswordResetToken(): string;
}

const UserPreferencesSchema = new Schema<IUserPreferences>(
  {
    theme: {
      type: String,
      enum: ['light', 'dark', 'system'],
      default: 'light',
    },
    dateFormat: {
      type: String,
      default: 'YYYY-MM-DD',
    },
    notifyDueDates: {
      type: Boolean,
      default: true,
    },
    notifyBudgetAlerts: {
      type: Boolean,
      default: true,
    },
    incomeCategories: {
      type: [String],
      default: ['Salary', 'Freelance income'],
    },
    expenseCategories: {
      type: [String],
      default: [],
    },
    notifications: {
      upcomingReminders: { type: Boolean, default: DEFAULT_NOTIFICATION_PREFERENCES.upcomingReminders },
      overdueAlerts: { type: Boolean, default: DEFAULT_NOTIFICATION_PREFERENCES.overdueAlerts },
      investmentChitReminders: { type: Boolean, default: DEFAULT_NOTIFICATION_PREFERENCES.investmentChitReminders },
      lendingBorrowingReminders: { type: Boolean, default: DEFAULT_NOTIFICATION_PREFERENCES.lendingBorrowingReminders },
      accountSecurityAlerts: { type: Boolean, default: DEFAULT_NOTIFICATION_PREFERENCES.accountSecurityAlerts },
      systemNotifications: { type: Boolean, default: DEFAULT_NOTIFICATION_PREFERENCES.systemNotifications },
      creditCardReminderDays: { type: Number, enum: [1, 3, 5, 7], default: DEFAULT_NOTIFICATION_PREFERENCES.creditCardReminderDays },
      obligationReminderDays: { type: Number, enum: [0, 1, 3, 5], default: DEFAULT_NOTIFICATION_PREFERENCES.obligationReminderDays },
    },
  },
  { _id: false }
);

const ModulePreferencesSchema = new Schema<IModulePreferences>(
  {
    expenseTracker: {
      type: Boolean,
      default: true,
    },
    emi: {
      type: Boolean,
      default: true,
    },
    lendingBorrowing: {
      type: Boolean,
      default: true,
    },
    budget: {
      type: Boolean,
      default: true,
    },
    recurringTransactions: {
      type: Boolean,
      default: true,
    },
    creditCards: {
      type: Boolean,
      default: true,
    },
    chitFund: {
      type: Boolean,
      default: true,
    },
    investment: {
      type: Boolean,
      default: true,
    },
    groceryList: {
      type: Boolean,
      default: true,
    },
  },
  { _id: false }
);

const UserSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: [true, 'Email address is required'],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters long'],
      select: false,
    },
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      maxlength: [100, 'Full name cannot exceed 100 characters'],
    },
    phoneNumber: {
      type: String,
      trim: true,
      maxlength: [25, 'Phone number cannot exceed 25 characters'],
      default: undefined,
    },
    role: {
      type: String,
      enum: Object.values(UserRole),
      default: UserRole.USER,
      index: true,
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true,
      minlength: 3,
      maxlength: 3,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    profileImageId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    profileImageMimeType: {
      type: String,
      default: null,
      select: false,
    },
    profileImageUpdatedAt: {
      type: Date,
      default: null,
    },
    pendingEmail: {
      type: String,
      lowercase: true,
      trim: true,
      default: null,
    },
    pendingEmailOtpHash: {
      type: String,
      select: false,
    },
    pendingEmailOtpExpires: {
      type: Date,
      select: false,
    },
    pendingEmailAttempts: {
      type: Number,
      default: 0,
      select: false,
    },
    pendingEmailLastSentAt: {
      type: Date,
      select: false,
    },
    passwordResetToken: {
      type: String,
      select: false,
    },
    passwordResetExpires: {
      type: Date,
      select: false,
    },
    passwordResetOtpHash: {
      type: String,
      select: false,
    },
    passwordResetOtpExpires: {
      type: Date,
      select: false,
    },
    passwordResetAttempts: {
      type: Number,
      default: 0,
      select: false,
    },
    passwordResetLastSentAt: {
      type: Date,
      select: false,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
      index: true,
    },
    isOnboardingCompleted: {
      type: Boolean,
      default: false,
    },
    emailVerificationOtpHash: {
      type: String,
      select: false,
    },
    emailVerificationOtpExpires: {
      type: Date,
      select: false,
    },
    emailVerificationAttempts: {
      type: Number,
      default: 0,
      select: false,
    },
    emailVerificationLastSentAt: {
      type: Date,
      select: false,
    },
    preferences: {
      type: UserPreferencesSchema,
      default: () => ({}),
    },
    modulePreferences: {
      type: ModulePreferencesSchema,
      default: () => ({
        expenseTracker: true,
        emi: true,
        lendingBorrowing: true,
        budget: true,
        recurringTransactions: true,
        creditCards: true,
        chitFund: true,
        investment: true,
        groceryList: true,
      }),
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret: Record<string, any>) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        delete ret._id;
        delete ret.__v;
        delete ret.password;
        delete ret.passwordResetToken;
        delete ret.passwordResetExpires;
        delete ret.passwordResetOtpHash;
        delete ret.passwordResetOtpExpires;
        delete ret.passwordResetAttempts;
        delete ret.passwordResetLastSentAt;
        delete ret.emailVerificationOtpHash;
        delete ret.emailVerificationOtpExpires;
        delete ret.emailVerificationAttempts;
        delete ret.emailVerificationLastSentAt;
        delete ret.pendingEmailOtpHash;
        delete ret.pendingEmailOtpExpires;
        delete ret.pendingEmailAttempts;
        delete ret.pendingEmailLastSentAt;
        delete ret.profileImageMimeType;
        delete ret.tokenVersion;

        const hasImage = Boolean(ret.profileImageId);
        const imageTimestamp = ret.profileImageUpdatedAt
          ? new Date(ret.profileImageUpdatedAt).getTime()
          : null;
        ret.hasProfileImage = hasImage;
        ret.profileImageUrl = hasImage
          ? `/api/v1/auth/profile-image${imageTimestamp ? `?v=${imageTimestamp}` : ''}`
          : null;
        delete ret.profileImageId;

        if (ret.isEmailVerified === undefined) ret.isEmailVerified = true;
        if (ret.isOnboardingCompleted === undefined) ret.isOnboardingCompleted = true;
        const mp = ret.modulePreferences || {};
        ret.modulePreferences = {
          expenseTracker: mp.expenseTracker !== false,
          emi: mp.emi !== false,
          lendingBorrowing: mp.lendingBorrowing !== false,
          budget: mp.budget !== false,
          recurringTransactions: mp.recurringTransactions !== false,
          creditCards: mp.creditCards !== false,
          chitFund: mp.chitFund !== false,
          investment: mp.investment !== false,
          groceryList: mp.groceryList !== false,
        };
        return ret;
      },
    },
  }
);

// Pre-save password hashing hook with 12 bcrypt salt rounds
UserSchema.pre('save', async function (next) {
  if (!this.isModified('password') || !this.password) {
    return next();
  }

  try {
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (err: unknown) {
    next(err as Error);
  }
});

// Compare candidated password with stored bcrypt hash
UserSchema.methods.comparePassword = async function (candidatePassword: string): Promise<boolean> {
  if (!this.password) return false;
  return bcrypt.compare(candidatePassword, this.password);
};

// Generate cryptographically random reset token and store hash
UserSchema.methods.createPasswordResetToken = function (): string {
  const resetToken = crypto.randomBytes(32).toString('hex');

  this.passwordResetToken = crypto
    .createHash('sha256')
    .update(resetToken)
    .digest('hex');

  // Token valid for 1 hour
  this.passwordResetExpires = new Date(Date.now() + 60 * 60 * 1000);

  return resetToken;
};

export const User: Model<IUser> = mongoose.models.User || mongoose.model<IUser>('User', UserSchema);
