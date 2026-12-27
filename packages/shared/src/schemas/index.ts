import { z } from 'zod';
import {
  UserRole,
  AccountType,
  TransactionType,
  TransactionStatus,
  RefundClassification,
  PaymentMethod,
  PaymentChannel,
  CreditCardNetwork,
  CreditCardRepaymentMode,
  RecurringFrequency,
  CustomFrequencyUnit,
  CUSTOM_FREQUENCY_BOUNDS,
  LendingBorrowingType,
  LendingBorrowingStatus,
  EmiStatus,
  EmiOccurrenceStatus,
} from '../constants/financial';
import { parseDateInput } from '../utils/date';

export const flexibleDateSchema = z.union([
  z.date(),
  z.string().refine(
    (val) => {
      try {
        const d = parseDateInput(val);
        return !isNaN(d.getTime());
      } catch {
        return false;
      }
    },
    { message: 'Invalid date format. Expected YYYY-MM-DD, DD/MM/YYYY, or ISO timestamp' }
  ),
]);

// ==========================================
// Generic & Pagination
// ==========================================

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

// ==========================================
// Authentication & User
// ==========================================

export const registerSchema = z.object({
  email: z.string().email('Please enter a valid email address').toLowerCase().trim(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(128, 'Password must not exceed 128 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  fullName: z.string().min(2, 'Name must be at least 2 characters').max(100).trim(),
  currency: z.string().length(3).default('INR'),
});

export const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address').toLowerCase().trim(),
  password: z.string().min(1, 'Password is required'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128)
    .regex(/[A-Z]/, 'Must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Must contain at least one number'),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100, 'Full name cannot exceed 100 characters').optional(),
  phoneNumber: z
    .union([
      z
        .string()
        .trim()
        .regex(/^\+?[0-9\s\-()]{7,20}$/, 'Please enter a valid phone number (7-20 digits)'),
      z.literal(''),
      z.null(),
    ])
    .optional(),
  currency: z.string().length(3).optional(),
  preferences: z
    .object({
      theme: z.enum(['light', 'dark', 'system']).optional(),
      dateFormat: z.string().optional(),
      notifyDueDates: z.boolean().optional(),
      notifyBudgetAlerts: z.boolean().optional(),
    })
    .optional(),
});

export const requestEmailChangeSchema = z.object({
  newEmail: z.string().email('Please enter a valid email address').toLowerCase().trim(),
});

export const verifyEmailChangeSchema = z.object({
  otp: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
});

// ==========================================
// Bank Accounts
// ==========================================

export const createBankAccountSchema = z.object({
  accountName: z.string().min(1, 'Account name is required').max(100).trim(),
  bankName: z.string().min(1, 'Bank name is required').max(100).trim(),
  accountType: z.nativeEnum(AccountType),
  accountNumberMasked: z.string().max(30).optional(),
  openingBalance: z.number().default(0),
  openingBalanceDate: flexibleDateSchema,
  currency: z.string().length(3).default('INR'),
  color: z.string().regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/).optional(),
  icon: z.string().max(50).optional(),
  isChitFundAccount: z.boolean().optional(),
  confirmReassign: z.boolean().optional(),
  notes: z.string().max(500).optional(),
});

export const updateBankAccountSchema = createBankAccountSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

// ==========================================
// Credit Cards
// ==========================================

export const createCreditCardSchema = z.object({
  cardNickname: z.string().min(1, 'Card nickname is required').max(100).trim(),
  issuingBank: z.string().min(1, 'Issuing bank is required').max(100).trim(),
  network: z.nativeEnum(CreditCardNetwork),
  lastFourDigits: z
    .string()
    .length(4, 'Last four digits must be exactly 4 digits')
    .regex(/^\d{4}$/, 'Must be numeric')
    .optional(),
  creditLimit: z.number().positive('Credit limit must be greater than 0'),
  billingCycleClosingDay: z
    .number()
    .int()
    .min(1, 'Closing day must be between 1 and 31')
    .max(31, 'Closing day must be between 1 and 31'),
  paymentDueDay: z
    .number()
    .int()
    .min(1, 'Due day must be between 1 and 31')
    .max(31, 'Due day must be between 1 and 31')
    .optional(),
  gracePeriodDays: z
    .number()
    .int('Grace period must be a whole number of days')
    .min(1, 'Grace period must be at least 1 day')
    .max(90, 'Grace period cannot exceed 90 days')
    .default(15)
    .optional(),
  openingOutstanding: z.number().min(0, 'Outstanding cannot be negative').default(0),
  openingOutstandingDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).optional(),
  annualFee: z.number().min(0).default(0),
  rewardsNotes: z.string().max(1000).optional(),
  notes: z.string().max(500).optional(),
});

export const updateCreditCardSchema = createCreditCardSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

export const creditCardRepaymentSchema = z
  .object({
    creditCardId: z.string().min(1, 'Credit card is required'),
    sourceAccountId: z.string().min(1, 'Source bank account is required'),
    repaymentMode: z.nativeEnum(CreditCardRepaymentMode).optional(),
    amount: z.number().nonnegative().optional(),
    liabilitySettled: z.number().nonnegative().optional(),
    redemptionCredit: z.number().nonnegative().default(0).optional(),
    redemptionNotes: z.string().max(200).optional(),
    isFullRepayment: z.boolean().optional(),
    date: flexibleDateSchema,
    statementId: z.string().optional(),
    notes: z.string().max(500).optional(),
    idempotencyKey: z.string().min(1, 'Idempotency key is required'),
  })
  .refine(
    (data) =>
      data.isFullRepayment ||
      data.repaymentMode === CreditCardRepaymentMode.FULL_CURRENT ||
      data.repaymentMode === CreditCardRepaymentMode.PREVIOUS_CYCLE ||
      data.repaymentMode === CreditCardRepaymentMode.STATEMENT_DUE ||
      (data.liabilitySettled !== undefined && data.liabilitySettled > 0) ||
      (data.amount !== undefined && data.amount > 0),
    {
      message: 'Repayment amount or liability settled must be positive when not paying in full or using cycle mode',
      path: ['amount'],
    }
  )
  .refine(
    (data) => {
      const settled = data.liabilitySettled ?? data.amount ?? 0;
      const credit = data.redemptionCredit ?? 0;
      return credit >= 0 && (settled === 0 || credit <= settled);
    },
    {
      message: 'Redemption credit cannot exceed liability settled amount',
      path: ['redemptionCredit'],
    }
  );

// ==========================================
// Transactions (Income & Expenses)
// ==========================================

export const baseTransactionSchema = z.object({
  type: z.nativeEnum(TransactionType),
  title: z.string().min(1, 'Title is required').max(200).trim(),
  amount: z.number().positive('Amount must be positive'),
  currency: z.string().length(3).default('INR'),
  date: flexibleDateSchema,
  category: z.string().min(1, 'Category is required'),
  categoryId: z
    .string()
    .optional()
    .transform((val) => (!val ? undefined : val)),
  subcategory: z.string().max(100).optional(),
  paymentMethod: z.nativeEnum(PaymentMethod),
  paymentChannel: z.nativeEnum(PaymentChannel),
  accountId: z
    .string()
    .optional()
    .transform((val) => (!val ? undefined : val)),
  creditCardId: z
    .string()
    .optional()
    .transform((val) => (!val ? undefined : val)),
  merchantOrRecipient: z.string().max(200).optional(),
  tags: z.array(z.string()).optional(),
  notes: z.string().max(1000).optional(),
  receiptUrl: z.string().url().optional(),
  status: z.nativeEnum(TransactionStatus).default(TransactionStatus.COMPLETED),
  idempotencyKey: z.string().optional(),
  recurringRuleId: z.string().optional(),
  occurrenceKey: z.string().optional(),
  liabilitySettled: z.number().nonnegative().optional(),
  redemptionCredit: z.number().nonnegative().optional(),
  redemptionNotes: z.string().max(200).optional(),
  originalAmount: z.number().nonnegative().optional(),
  discountAmount: z.number().nonnegative().optional(),
  discountType: z.string().max(50).optional(),
  discountNotes: z.string().max(500).optional(),
  isExcludedFromBudget: z.boolean().optional(),
  isPastRecorded: z.boolean().optional().default(false),
  originalExpenseId: z
    .string()
    .optional()
    .transform((val) => (!val ? undefined : val)),
  refundClassification: z.nativeEnum(RefundClassification).optional(),
});

export const createTransactionSchema = baseTransactionSchema.refine(
  (data) => {
    // If credit card payment method is selected, creditCardId must be provided
    if (data.paymentMethod === PaymentMethod.CREDIT_CARD) {
      return !!data.creditCardId;
    }
    // Otherwise if it's not cash/other, accountId should be provided
    if ([PaymentMethod.UPI, PaymentMethod.DEBIT_CARD, PaymentMethod.NET_BANKING, PaymentMethod.BANK_TRANSFER].includes(data.paymentMethod)) {
      return !!data.accountId;
    }
    return true;
  },
  {
    message: 'Valid bank account or credit card must be selected for the chosen payment method',
    path: ['accountId'],
  }
).refine(
  (data) => {
    // If classification is linked refund, purchase cashback, or GPay Split Close, originalExpenseId is required
    if (
      data.refundClassification === RefundClassification.LINKED_REFUND ||
      data.refundClassification === RefundClassification.PURCHASE_CASHBACK ||
      data.refundClassification === RefundClassification.GPAY_SPLIT_CLOSE
    ) {
      return !!data.originalExpenseId;
    }
    return true;
  },
  {
    message: 'An original expense must be selected for linked refunds, purchase cashback, and GPay Split Close offsets',
    path: ['originalExpenseId'],
  }
);

export const updateTransactionSchema = baseTransactionSchema.partial();

// ==========================================
// Account Transfers
// ==========================================

export const createTransferSchema = z.object({
  sourceAccountId: z.string().min(1, 'Source account is required'),
  destinationAccountId: z.string().min(1, 'Destination account is required'),
  amount: z.number().positive('Transfer amount must be positive'),
  date: flexibleDateSchema,
  notes: z.string().max(500).optional(),
  idempotencyKey: z.string().min(1, 'Idempotency key is required'),
}).refine((data) => data.sourceAccountId !== data.destinationAccountId, {
  message: 'Source and destination accounts must be different',
  path: ['destinationAccountId'],
});

// ==========================================
// Budgets
// ==========================================

export const createBudgetSchema = z.object({
  category: z.string().min(1, 'Category is required'),
  limitAmount: z.number().positive('Budget limit must be positive'),
  period: z.enum(['monthly', 'custom']).default('monthly'),
  startDate: flexibleDateSchema,
  endDate: flexibleDateSchema,
  alertThresholdPercent: z.number().min(1).max(100).default(80),
});

export const updateBudgetSchema = createBudgetSchema.partial();

// ==========================================
// Recurring Schedules
// ==========================================

const baseRecurringSchema = z.object({
  title: z.string().min(1, 'Title is required').max(200).trim(),
  amount: z.number().positive('Amount must be positive'),
  type: z.nativeEnum(TransactionType),
  category: z.string().min(1, 'Category is required'),
  frequency: z.nativeEnum(RecurringFrequency),
  customIntervalValue: z.number().int('Interval must be a whole number').positive('Interval must be positive').nullable().optional(),
  customIntervalUnit: z.nativeEnum(CustomFrequencyUnit).nullable().optional(),
  paymentMethod: z.nativeEnum(PaymentMethod),
  paymentChannel: z.nativeEnum(PaymentChannel),
  accountId: z.string().nullable().optional(),
  creditCardId: z.string().nullable().optional(),
  startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).nullable().optional(),
  endDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).nullable().optional(),
  nextExecutionDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)),
  notes: z.string().max(500).optional(),
  isActive: z.boolean().default(true),
  isFlexibleDate: z.boolean().optional(),
  status: z.enum(['active', 'completed', 'cancelled']).optional(),
});

export const createRecurringSchema = baseRecurringSchema.superRefine((data, ctx) => {
  if (data.frequency === RecurringFrequency.CUSTOM) {
    if (!data.customIntervalUnit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Custom frequency unit (Days, Weeks, or Months) is required',
        path: ['customIntervalUnit'],
      });
      return;
    }
    const bounds = CUSTOM_FREQUENCY_BOUNDS[data.customIntervalUnit];
    if (
      data.customIntervalValue === undefined ||
      data.customIntervalValue === null ||
      !Number.isInteger(data.customIntervalValue) ||
      data.customIntervalValue < bounds.min ||
      data.customIntervalValue > bounds.max
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Interval for ${data.customIntervalUnit} must be a whole number between ${bounds.min} and ${bounds.max}`,
        path: ['customIntervalValue'],
      });
    }
  }
});

export const updateRecurringSchema = baseRecurringSchema.partial();

export const executeRecurringSchema = z.object({
  occurrenceKey: z.string().optional(),
  actualAmount: z.number().positive().optional(),
  discountType: z.string().optional(),
  discountAmount: z.number().min(0).optional(),
  discountNotes: z.string().max(500).optional(),
  updateFutureAmount: z.boolean().optional(),
  futureAmount: z.number().positive().optional(),
  paymentMethod: z.nativeEnum(PaymentMethod).optional(),
  paymentChannel: z.nativeEnum(PaymentChannel).optional(),
  accountId: z.string().optional(),
  creditCardId: z.string().optional(),
  updateFuturePaymentSettings: z.boolean().optional(),
});

// ==========================================
// Module Preferences (Per-User)
// ==========================================

export const updateModulePreferencesSchema = z.object({
  expenseTracker: z.boolean().optional(),
  emi: z.boolean().optional(),
  lendingBorrowing: z.boolean().optional(),
  budget: z.boolean().optional(),
  recurringTransactions: z.boolean().optional(),
  creditCards: z.boolean().optional(),
  chitFund: z.boolean().optional(),
  investment: z.boolean().optional(),
  groceryList: z.boolean().optional(),
});

// ==========================================
// Chit Fund Schemas
// ==========================================

export const createChitFundSchema = z.object({
  name: z.string().min(1, 'Chit fund name is required').max(100).trim(),
  totalChits: z.number().int().min(1).default(20),
  defaultContributionPerChit: z.number().positive().default(5000),
  currency: z.string().length(3).default('INR'),
  collectionFrequency: z.string().default('monthly'),
  startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).optional(),
  currentPeriod: z.string().optional(),
  notes: z.string().max(500).optional(),
});

export const updateChitFundSchema = createChitFundSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const createChitFundMemberSchema = z.object({
  chitFundId: z.string().optional(),
  name: z.string().min(1, 'Member name is required').max(100).trim(),
  numberOfChits: z.number().int().min(1, 'Number of chits must be at least 1').default(1),
  contributionPerChit: z.number().positive('Contribution per chit must be positive').default(5000),
  monthlyContribution: z.number().positive('Monthly contribution must be positive').optional(),
  phone: z.string().max(30).optional(),
  email: z.string().email().optional().or(z.literal('')),
  startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).optional(),
  hasPreviouslyWon: z.boolean().optional().default(false),
  previousWinDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).optional().or(z.literal('')),
  previousWinCycle: z.string().max(20).optional().or(z.literal('')),
  previousWinNotes: z.string().max(500).optional(),
  notes: z.string().max(500).optional(),
});

export const updateChitFundMemberSchema = createChitFundMemberSchema.partial().extend({
  status: z.enum(['active', 'inactive', 'archived']).optional(),
  monthlyContribution: z.number().positive('Monthly contribution must be positive').optional(),
});

export const createChitFundCollectionSchema = z.object({
  chitFundId: z.string().optional(),
  memberId: z.string().min(1, 'Member is required'),
  collectionPeriod: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/, 'Collection period must be in YYYY-MM format'),
  chitsCovered: z.number().int().min(1).default(1),
  expectedAmount: z.number().positive('Expected amount must be positive').optional(),
  actualAmountReceived: z.number().nonnegative('Received amount cannot be negative'),
  isSeparation: z.boolean().optional().default(false),
  isAlreadyPaid: z.boolean().optional().default(false),
  sourceAccountId: z.string().optional().transform((v) => (!v ? undefined : v)),
  collectionDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)),
  receivingBankAccountId: z.string().optional().transform((v) => (!v ? undefined : v)),
  paymentMethod: z.string().default('upi'),
  reference: z.string().max(100).optional(),
  notes: z.string().max(500).optional(),
});

export const updateChitFundCollectionSchema = z.object({
  collectionPeriod: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/, 'Collection period must be in YYYY-MM format')
    .optional(),
  expectedAmount: z.number().positive('Expected amount must be positive').optional(),
  actualAmountReceived: z.number().positive('Received amount must be greater than zero').optional(),
  isAlreadyPaid: z.boolean().optional(),
  collectionDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).optional(),
  receivingBankAccountId: z.string().nullable().optional().transform((v) => (!v ? undefined : v)),
  paymentMethod: z.string().optional(),
  reference: z.string().max(100).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

export const bulkChitFundCollectionItemSchema = z.object({
  memberId: z.string().min(1, 'Member ID is required'),
  actualAmountReceived: z.number().positive('Payment amount must be greater than zero'),
  expectedAmount: z.number().positive('Expected amount must be positive').optional(),
  paymentMethod: z.string().optional(),
  receivingBankAccountId: z.string().nullable().optional().transform((v) => (!v ? undefined : v)),
  isAlreadyPaid: z.boolean().optional(),
  reference: z.string().max(100).optional(),
  notes: z.string().max(500).optional(),
});

export const bulkChitFundCollectionSchema = z.object({
  collectionPeriod: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/, 'Collection period must be in YYYY-MM format'),
  collectionDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)),
  defaultPaymentMethod: z.string().default('upi'),
  defaultReceivingBankAccountId: z.string().nullable().optional().transform((v) => (!v ? undefined : v)),
  isAlreadyPaid: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().min(6, 'Idempotency key is required').max(120),
  items: z
    .array(bulkChitFundCollectionItemSchema)
    .min(1, 'Select at least one member payment to record')
    .max(100, 'Cannot process more than 100 payments in a single batch'),
});

export const confirmWinnerSchema = z.object({
  memberId: z.string().min(1, 'Member is required'),
  alreadyPaidOut: z.boolean().optional().default(false),
  notes: z.string().max(500).optional(),
});

export const correctWinnerSchema = z.object({
  newMemberId: z.string().min(1, 'New member is required'),
  reason: z.string().min(1, 'Reason is required').max(500),
});

export const resetChitWinnerMonthSchema = z.object({
  chitFundId: z.string().optional(),
  cyclePeriod: z.string().min(1, 'Cycle period is required'),
  reason: z.string().max(500).optional(),
});

export const resetAllChitWinnersSchema = z.object({
  chitFundId: z.string().optional(),
  confirmationPhrase: z.literal('RESET WINNERS', {
    errorMap: () => ({ message: 'Confirmation phrase must be exactly "RESET WINNERS"' }),
  }),
  reason: z.string().max(500).optional(),
});

export const createChitFundPayoutSchema = z.object({
  chitFundId: z.string().optional(),
  recipientName: z.string().min(1, 'Recipient name is required').max(100).trim(),
  memberId: z.string().optional().transform((v) => (!v ? undefined : v)),
  payoutPeriod: z.string().min(1, 'Payout period is required'),
  amount: z.number().positive('Payout amount must be positive'),
  cashAmount: z.number().min(0, 'Cash amount cannot be negative').optional(),
  upiAmount: z.number().min(0, 'UPI amount cannot be negative').optional(),
  isHistorical: z.boolean().optional(),
  payoutDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)),
  sourceBankAccountId: z.string().optional().transform((v) => (!v ? undefined : v)),
  status: z.enum(['completed', 'pending']).default('completed').optional(),
  reference: z.string().max(100).optional(),
  notes: z.string().max(500).optional(),
});

export const updateChitFundPayoutSchema = createChitFundPayoutSchema.partial();

export const createChitFundAdjustmentSchema = z.object({
  chitFundId: z.string().optional(),
  amount: z.number(),
  reason: z.string().min(1, 'Reason is required').max(200).trim(),
  notes: z.string().max(500).optional(),
  date: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).optional(),
});

export const createChitFundSeparationSchema = z.object({
  chitFundId: z.string().optional(),
  sourceBankAccountId: z.string().optional(),
  amount: z.number().positive('Amount to separate must be positive'),
  date: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).optional(),
  description: z.string().max(200).optional(),
  notes: z.string().max(500).optional(),
});

// ==========================================
// Data Management & Reset Schemas
// ==========================================

export const resetTransactionsSchema = z.object({
  confirmationPhrase: z.literal('RESET MY DATA', {
    errorMap: () => ({ message: 'Confirmation phrase must be exactly "RESET MY DATA"' }),
  }),
  selectedTypes: z.array(
    z.enum([
      'income',
      'expense',
      'transfers',
      'credit_card_purchases',
      'credit_card_repayments',
      'chit_collections',
      'chit_payouts',
      'chit_reclassifications',
      'budgets',
      'recurring',
    ])
  ).min(1, 'Please select at least one transaction type to reset'),
});

export const resetAllFinancialDataSchema = z.object({
  confirmationPhrase: z.literal('RESET MY DATA', {
    errorMap: () => ({ message: 'Confirmation phrase must be exactly "RESET MY DATA"' }),
  }),
  password: z.string().optional(),
});

export const resetChitFundFinancialsSchema = z.object({
  chitFundId: z.string().optional(),
  confirmationPhrase: z.literal('RESET CHIT FINANCIALS', {
    errorMap: () => ({ message: 'Confirmation phrase must be exactly "RESET CHIT FINANCIALS"' }),
  }),
  preserveCurrentBankBalance: z.boolean().default(true).optional(),
});

export const deleteAccountPermanentlySchema = z.object({
  confirmationPhrase: z.literal('DELETE', {
    errorMap: () => ({ message: 'Confirmation phrase must be exactly "DELETE"' }),
  }),
  password: z.string().optional(),
});

export const resetLendingBorrowingSchema = z.object({
  confirmationPhrase: z.literal('RESET LENDING DATA', {
    errorMap: () => ({ message: 'Confirmation phrase must be exactly "RESET LENDING DATA"' }),
  }),
});

export const resetEmiSchema = z.object({
  confirmationPhrase: z.literal('RESET EMI DATA', {
    errorMap: () => ({ message: 'Confirmation phrase must be exactly "RESET EMI DATA"' }),
  }),
});

// ==========================================
// Lending & Borrowing Schemas
// ==========================================

export const createLendingBorrowingSchema = z.object({
  type: z.nativeEnum(LendingBorrowingType),
  personName: z.string().min(1, 'Person name is required').max(100).trim(),
  phoneNumber: z.string().max(20).optional(),
  amount: z.number().positive('Amount must be positive'),
  date: flexibleDateSchema,
  dueDate: flexibleDateSchema.optional(),
  paymentMethod: z.enum(['upi', 'cash']),
  paymentChannel: z.nativeEnum(PaymentChannel).optional(),
  bankAccountId: z.string().optional(),
  description: z.string().max(300).optional(),
  notes: z.string().max(1000).optional(),
  isHistorical: z.boolean().optional().default(false),
  accountingMode: z.enum(['historical', 'live']).optional(),
  initialSettledAmount: z.number().min(0).optional(),
}).refine(
  (data) => {
    // Only live UPI loans require a bank account. Historical loans do not move funds now.
    if (data.paymentMethod === 'upi' && !data.isHistorical && data.accountingMode !== 'historical') {
      return !!data.bankAccountId;
    }
    return true;
  },
  {
    message: 'Bank account is required when payment method is UPI for live loans',
    path: ['bankAccountId'],
  }
);

export const updateLendingBorrowingSchema = z.object({
  type: z.nativeEnum(LendingBorrowingType).optional(),
  personName: z.string().min(1).max(100).trim().optional(),
  phoneNumber: z.string().max(20).optional(),
  amount: z.number().positive('Amount must be positive').optional(),
  date: flexibleDateSchema.optional(),
  dueDate: flexibleDateSchema.optional(),
  paymentMethod: z.enum(['upi', 'cash']).optional(),
  paymentChannel: z.nativeEnum(PaymentChannel).optional(),
  bankAccountId: z.string().optional(),
  description: z.string().max(300).optional(),
  notes: z.string().max(1000).optional(),
  status: z.nativeEnum(LendingBorrowingStatus).optional(),
  isHistorical: z.boolean().optional(),
  accountingMode: z.enum(['historical', 'live']).optional(),
});

export const createLendingRepaymentSchema = z.object({
  amount: z.number().positive('Repayment amount must be positive'),
  date: flexibleDateSchema,
  paymentMethod: z.enum(['upi', 'cash']),
  paymentChannel: z.nativeEnum(PaymentChannel).optional(),
  bankAccountId: z.string().optional(),
  notes: z.string().max(500).optional(),
  isHistorical: z.boolean().optional().default(false),
}).refine(
  (data) => {
    if (data.paymentMethod === 'upi' && !data.isHistorical) {
      return !!data.bankAccountId;
    }
    return true;
  },
  {
    message: 'Bank account is required when repayment method is UPI',
    path: ['bankAccountId'],
  }
);

export const updateCashAccountSchema = z.object({
  openingBalance: z.number().min(0, 'Opening balance cannot be negative'),
  openingBalanceDate: flexibleDateSchema.optional(),
  notes: z.string().max(500).optional(),
});

export const cashAdjustmentSchema = z.object({
  type: z.enum(['set_balance', 'add_cash', 'remove_cash']),
  amount: z.number().positive('Adjustment amount must be positive'),
  date: flexibleDateSchema,
  description: z.string().max(500).optional(),
  source: z.enum(['bank_account', 'person', 'manual']).optional(),
  bankAccountId: z.string().optional(),
  personName: z.string().max(200).optional(),
});

// ==========================================
// EMI Management Schemas
// ==========================================

export const createEmiSchema = z.object({
  name: z.string().min(1, 'EMI / Loan Name is required').max(200).trim(),
  lender: z.string().min(1, 'Lender name is required').max(200).trim(),
  monthlyAmount: z.number().positive('Monthly EMI amount must be positive'),
  startDate: flexibleDateSchema,
  firstDueDate: flexibleDateSchema,
  nextEmiDate: flexibleDateSchema.optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  endDate: flexibleDateSchema,
  totalInstallments: z.number().int().positive().optional(),
  originalLoanAmount: z.number().min(0).optional(),
  outstandingPrincipal: z.number().min(0).optional(),
  loanReference: z.string().max(100).optional(),
  paymentMethod: z.nativeEnum(PaymentMethod),
  paymentChannel: z.nativeEnum(PaymentChannel).default(PaymentChannel.ONLINE),
  accountId: z.string().optional(),
  creditCardId: z.string().optional(),
  notes: z.string().max(500).optional(),
  markHistoricalPaid: z.boolean().optional().default(false),
  downPaymentAmount: z.number().min(0, 'Down payment amount cannot be negative').optional().default(0),
  downPaymentAlreadyPaid: z.boolean().optional().default(false),
  downPaymentPaymentMethod: z.nativeEnum(PaymentMethod).optional(),
  downPaymentAccountId: z.string().optional(),
  downPaymentCreditCardId: z.string().optional(),
  downPaymentDate: flexibleDateSchema.optional(),
  downPaymentNotes: z.string().max(500).optional(),
  historicalInstallments: z
    .array(
      z.object({
        occurrenceKey: z.string(),
        actualAmount: z.number().positive().optional(),
        notes: z.string().max(500).optional(),
      })
    )
    .optional(),
}).refine(
  (data) => {
    try {
      const firstDue = parseDateInput(data.firstDueDate);
      const end = parseDateInput(data.endDate);
      return end.getTime() >= firstDue.getTime();
    } catch {
      return false;
    }
  },
  {
    message: 'End date must be on or after first due date',
    path: ['endDate'],
  }
);

export const updateEmiSchema = z.object({
  name: z.string().min(1).max(200).trim().optional(),
  lender: z.string().min(1).max(200).trim().optional(),
  monthlyAmount: z.number().positive().optional(),
  endDate: flexibleDateSchema.optional(),
  nextEmiDate: flexibleDateSchema.optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  totalInstallments: z.number().int().positive().optional(),
  originalLoanAmount: z.number().min(0).optional(),
  outstandingPrincipal: z.number().min(0).optional(),
  loanReference: z.string().max(100).optional(),
  paymentMethod: z.nativeEnum(PaymentMethod).optional(),
  paymentChannel: z.nativeEnum(PaymentChannel).optional(),
  accountId: z.string().optional(),
  creditCardId: z.string().optional(),
  status: z.nativeEnum(EmiStatus).optional(),
  downPaymentAmount: z.number().min(0).optional(),
  downPaymentAlreadyPaid: z.boolean().optional(),
  downPaymentPaymentMethod: z.nativeEnum(PaymentMethod).optional(),
  downPaymentAccountId: z.string().optional(),
  downPaymentCreditCardId: z.string().optional(),
  downPaymentDate: flexibleDateSchema.optional(),
  downPaymentNotes: z.string().max(500).optional(),
  notes: z.string().max(500).optional(),
});

export const payEmiSchema = z.object({
  occurrenceKey: z.string().optional(),
  actualAmount: z.number().positive('Payment amount must be positive'),
  date: flexibleDateSchema.optional(),
  paymentMethod: z.nativeEnum(PaymentMethod),
  paymentChannel: z.nativeEnum(PaymentChannel).optional(),
  accountId: z.string().optional(),
  creditCardId: z.string().optional(),
  discountAmount: z.number().min(0).optional(),
  discountType: z.string().optional(),
  discountNotes: z.string().max(500).optional(),
  updateFuturePaymentSettings: z.boolean().optional(),
  notes: z.string().max(500).optional(),
});

export const updateHistoricalInstallmentSchema = z.object({
  actualAmount: z.number().positive('Actual amount must be positive'),
  notes: z.string().max(500).optional(),
});

// ==========================================
// Pass-Through Money Schemas
// ==========================================

export const recordPassThroughReceivedSchema = z.object({
  senderName: z.string().min(1, 'Sender name is required').max(100).trim(),
  receivedAmount: z.number().positive('Received amount must be greater than 0'),
  receivedDate: flexibleDateSchema,
  receivingBankAccountId: z.string().min(1, 'Bank account is required'),
  reference: z.string().max(100).optional(),
  notes: z.string().max(1000).optional(),
});

export const recordPassThroughSendSchema = z.object({
  recipientName: z.string().min(1, 'Recipient name is required').max(100).trim(),
  amount: z.number().positive('Amount sent must be greater than 0'),
  date: flexibleDateSchema,
  bankAccountId: z.string().min(1, 'Bank account is required'),
  reference: z.string().max(100).optional(),
  notes: z.string().max(1000).optional(),
});

// ==========================================
// To-Do Module Schemas
// ==========================================

export const createTodoListSchema = z.object({
  name: z.string().min(1, 'List name is required').max(60, 'List name cannot exceed 60 characters').trim(),
  description: z.string().max(300, 'Description cannot exceed 300 characters').optional().nullable(),
  icon: z.string().max(50).optional().nullable(),
  color: z.string().max(30).optional().nullable(),
  listType: z.enum(['standard', 'checklist']).optional().default('standard'),
});

export const updateTodoListSchema = z.object({
  name: z.string().min(1, 'List name is required').max(60).trim().optional(),
  description: z.string().max(300).optional().nullable(),
  icon: z.string().max(50).optional().nullable(),
  color: z.string().max(30).optional().nullable(),
  listType: z.enum(['standard', 'checklist']).optional(),
  position: z.number().optional(),
});

export const createTodoTaskSchema = z.object({
  listId: z.string().min(1, 'List ID is required'),
  title: z.string().min(1, 'Task title is required').max(200, 'Title cannot exceed 200 characters').trim(),
  description: z.string().max(1000, 'Notes cannot exceed 1000 characters').optional().nullable(),
  priority: z.enum(['none', 'low', 'medium', 'high']).optional().default('none'),
  dueDate: flexibleDateSchema.optional().nullable(),
  taskType: z.enum(['one_time', 'recurring']).optional().default('one_time'),
  recurrence: z.enum(['none', 'daily', 'weekly']).optional().default('none'),
  recurrenceDays: z.array(z.number().min(0).max(6)).optional().default([]),
});

export const updateTodoTaskSchema = z.object({
  listId: z.string().min(1).optional(),
  title: z.string().min(1, 'Task title is required').max(200).trim().optional(),
  description: z.string().max(1000).optional().nullable(),
  priority: z.enum(['none', 'low', 'medium', 'high']).optional(),
  dueDate: flexibleDateSchema.optional().nullable(),
  taskType: z.enum(['one_time', 'recurring']).optional(),
  recurrence: z.enum(['none', 'daily', 'weekly']).optional(),
  recurrenceDays: z.array(z.number().min(0).max(6)).optional(),
  isActive: z.boolean().optional(),
  isCompleted: z.boolean().optional(),
  position: z.number().optional(),
});

export const toggleTodoTaskSchema = z.object({
  completed: z.boolean().optional(),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Scheduled date must be YYYY-MM-DD').optional(),
});

export const reorderTodoTasksSchema = z.object({
  orderedTaskIds: z.array(z.string().min(1)),
});

// ==========================================
// Notification Preferences & Queries
// ==========================================

export const updateNotificationPreferencesSchema = z.object({
  upcomingReminders: z.boolean().optional(),
  overdueAlerts: z.boolean().optional(),
  investmentChitReminders: z.boolean().optional(),
  lendingBorrowingReminders: z.boolean().optional(),
  accountSecurityAlerts: z.boolean().optional(),
  systemNotifications: z.boolean().optional(),
  creditCardReminderDays: z.union([z.literal(1), z.literal(3), z.literal(5), z.literal(7)]).optional(),
  obligationReminderDays: z.union([z.literal(0), z.literal(1), z.literal(3), z.literal(5)]).optional(),
});

export const notificationQuerySchema = z.object({
  filter: z.enum(['all', 'unread', 'read']).optional().default('all'),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(20),
});

// ==========================================
// Financial Data Import Module Schemas
// ==========================================

export const importMappableFieldSchema = z.enum([
  'ignore',
  'date',
  'title',
  'amount',
  'incomeAmount',
  'expenseAmount',
  'type',
  'category',
  'status',
  'paymentMethod',
  'account',
  'merchant',
  'notes',
]);

export const importAnalyzeSchema = z.object({
  sessionId: z.string().min(1, 'Import session ID is required'),
  selectedSheets: z.array(z.string()).optional(),
  selectedTableIds: z.array(z.string()).optional(),
  includeSalaryColumns: z.record(z.boolean()).optional(),
  tableMappings: z.record(z.record(importMappableFieldSchema)).optional(),
  tableTypes: z.record(z.enum(['income', 'expense', 'mixed'])).optional(),
  defaultType: z.enum(['income', 'expense']).default('income'),
  defaultCategory: z.string().trim().max(100).optional(),
  categoryMappings: z.record(z.string().trim().max(100)).optional(),
  salaryDay: z.union([z.number().int().min(1).max(31), z.literal('last')]).optional(),
  yearOverride: z.number().int().min(1990).max(2100).optional().nullable(),
  defaultPastTransaction: z.boolean().optional().default(true),
  defaultPaymentMethod: z.nativeEnum(PaymentMethod).optional(),
  defaultPaymentChannel: z.nativeEnum(PaymentChannel).optional(),
  defaultAccountId: z.string().optional(),
  defaultCreditCardId: z.string().optional(),
});

export const importRowSubmissionSchema = z.object({
  rowKey: z.string().min(1).max(120),
  sheetName: z.string().max(120).default('Sheet1'),
  rowNumber: z.number().int().min(1).max(100000),
  type: z.enum(['income', 'expense']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  title: z.string().trim().min(1, 'Description is required').max(200),
  amount: z.number().positive('Amount must be greater than zero').max(1000000000),
  category: z.string().trim().min(1, 'Category is required').max(100),
  paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.OTHER),
  paymentChannel: z.nativeEnum(PaymentChannel).default(PaymentChannel.OFFLINE),
  accountId: z.string().optional().nullable(),
  creditCardId: z.string().optional().nullable(),
  merchantOrRecipient: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  isPastTransaction: z.boolean().default(true),
  paymentStatusRaw: z.string().trim().max(100).optional().nullable(),
  paymentStatusConfirmedReceived: z.boolean().optional().default(false),
  duplicateStatus: z.enum(['new', 'possible_duplicate', 'exact_duplicate']).optional(),
  duplicateOverride: z.enum(['none', 'import_anyway', 'not_duplicate']).optional().default('none'),
  fingerprint: z.string().max(128).optional(),
  isMonthlySalaryEntry: z.boolean().optional().default(false),
});

export const importCheckDuplicatesSchema = z.object({
  rows: z
    .array(
      z.object({
        rowKey: z.string().min(1).max(120),
        type: z.enum(['income', 'expense']),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
        title: z.string().max(200),
        amount: z.number().nullable(),
        category: z.string().max(100).optional(),
        accountId: z.string().optional().nullable(),
        isMonthlySalaryEntry: z.boolean().optional(),
      })
    )
    .max(2000),
});

export const importCommitSchema = z.object({
  sessionId: z.string().min(1).optional(),
  clientRequestId: z.string().min(8, 'Valid client request ID is required').max(120),
  defaultType: z.enum(['income', 'expense']).default('income'),
  filename: z.string().trim().min(1).max(255).optional(),
  fileFormat: z.enum(['xlsx', 'xls', 'csv']).optional(),
  fileSizeBytes: z.number().int().min(0).optional(),
  fileHash: z.string().max(128).optional(),
  worksheetNames: z.array(z.string()).optional(),
  totalRowsDetected: z.number().int().min(0).optional(),
  individualTransactionsDetected: z.number().int().min(0).optional(),
  summaryRowsExcluded: z.number().int().min(0).optional(),
  pendingRowsSkipped: z.number().int().min(0).optional(),
  skippedDuplicateCount: z.number().int().min(0).optional(),
  invalidCount: z.number().int().min(0).optional(),
  excludedByUserCount: z.number().int().min(0).optional(),
  rows: z.array(importRowSubmissionSchema).min(1, 'At least one transaction must be selected for import').max(2000),
  notes: z.string().trim().max(500).optional(),
});

export const importDeleteBatchSchema = z.object({
  acknowledgeEditedTransactions: z.boolean().optional().default(false),
});






