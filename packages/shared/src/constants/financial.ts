export enum UserRole {
  USER = "user",
  ADMIN = "admin",
}

export enum AccountType {
  SAVINGS = "savings",
  CURRENT = "current",
  SALARY = "salary",
  CASH = "cash",
  WALLET = "wallet",
  OTHER = "other",
}

export enum TransactionType {
  INCOME = "income",
  EXPENSE = "expense",
  TRANSFER = "transfer",
  CREDIT_CARD_PAYMENT = "credit_card_payment",
  CREDIT_CARD_REFUND = "credit_card_refund",
  ADJUSTMENT = "adjustment",
  CHIT_SEPARATION = "chit_separation",
  INVESTMENT = "investment",
}

export enum TransactionStatus {
  PENDING = "pending",
  COMPLETED = "completed",
  CANCELLED = "cancelled",
}

export enum RefundClassification {
  LINKED_REFUND = "linked_refund",
  UNLINKED_REFUND = "unlinked_refund",
  PURCHASE_CASHBACK = "purchase_cashback",
  GENERAL_CASHBACK = "general_cashback",
  GPAY_SPLIT_CLOSE = "gpay_split_close",
}

export const NON_PERSONAL_INCOME_CLASSIFICATIONS = [
  RefundClassification.LINKED_REFUND,
  RefundClassification.UNLINKED_REFUND,
  RefundClassification.PURCHASE_CASHBACK,
  RefundClassification.GPAY_SPLIT_CLOSE,
] as const;

export const LINKED_OFFSET_CLASSIFICATIONS = [
  RefundClassification.LINKED_REFUND,
  RefundClassification.PURCHASE_CASHBACK,
  RefundClassification.GPAY_SPLIT_CLOSE,
] as const;

export function isRefundCategoryName(category?: string | null): boolean {
  return String(category || '').trim().toLowerCase() === 'refunds received';
}

export function isGPaySplitCloseCategory(category?: string | null): boolean {
  return String(category || '').trim().toLowerCase() === 'gpay split close';
}

export function isNonPersonalIncomeTx(tx: {
  category?: string | null;
  refundClassification?: string | null;
}): boolean {
  if (isRefundCategoryName(tx.category) || isGPaySplitCloseCategory(tx.category)) {
    return true;
  }
  return (
    tx.refundClassification === RefundClassification.LINKED_REFUND ||
    tx.refundClassification === RefundClassification.UNLINKED_REFUND ||
    tx.refundClassification === RefundClassification.PURCHASE_CASHBACK ||
    tx.refundClassification === RefundClassification.GPAY_SPLIT_CLOSE
  );
}

export enum PaymentMethod {
  UPI = "upi",
  DEBIT_CARD = "debit_card",
  CREDIT_CARD = "credit_card",
  CASH = "cash",
  NET_BANKING = "net_banking",
  BANK_TRANSFER = "bank_transfer",
  WALLET = "wallet",
  CHEQUE = "cheque",
  OTHER = "other",
}

export enum PaymentChannel {
  ONLINE = "online",
  OFFLINE = "offline",
  OTHER = "other",
}

export enum CreditCardNetwork {
  VISA = "visa",
  MASTERCARD = "mastercard",
  RUPAY = "rupay",
  AMEX = "amex",
  DINERS = "diners",
  DISCOVER = "discover",
  OTHER = "other",
}

export enum StatementStatus {
  GENERATED = "generated",
  DUE = "due",
  PAID = "paid",
  PARTIALLY_PAID = "partially_paid",
  OVERDUE = "overdue",
}

export enum CreditCardRepaymentMode {
  FULL_CURRENT = "full_current",
  PREVIOUS_CYCLE = "previous_cycle",
  STATEMENT_DUE = "statement_due",
  CUSTOM_PARTIAL = "custom_partial",
}

export enum RecurringFrequency {
  DAILY = "daily",
  WEEKLY = "weekly",
  MONTHLY = "monthly",
  QUARTERLY = "quarterly",
  YEARLY = "yearly",
  CUSTOM = "custom",
}

export enum CustomFrequencyUnit {
  DAYS = "days",
  WEEKS = "weeks",
  MONTHS = "months",
}

export const CUSTOM_FREQUENCY_BOUNDS: Record<CustomFrequencyUnit, { min: number; max: number }> = {
  [CustomFrequencyUnit.DAYS]: { min: 1, max: 365 },
  [CustomFrequencyUnit.WEEKS]: { min: 1, max: 52 },
  [CustomFrequencyUnit.MONTHS]: { min: 1, max: 120 },
};

export function isSubMonthlyRecurring(
  frequency: RecurringFrequency | string,
  customIntervalUnit?: CustomFrequencyUnit | string | null
): boolean {
  if (frequency === RecurringFrequency.DAILY || frequency === RecurringFrequency.WEEKLY) {
    return true;
  }
  if (
    frequency === RecurringFrequency.CUSTOM &&
    (customIntervalUnit === CustomFrequencyUnit.DAYS ||
      customIntervalUnit === CustomFrequencyUnit.WEEKS)
  ) {
    return true;
  }
  return false;
}

function getTzDateParts(dateInput: Date | string, timeZone = 'Asia/Kolkata'): { year: number; month: number; day: number } {
  const d = new Date(dateInput);
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  const [y, m, day] = formatted.split('-').map((n) => parseInt(n, 10));
  return { year: y, month: m, day };
}

function addMonthsClamped(year: number, month: number, day: number, monthsToAdd: number): Date {
  const totalMonths = (year * 12 + (month - 1)) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12; // 0..11
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);
  return new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay, 12, 0, 0));
}

export function computeNextRecurringDate(
  currentDate: Date | string,
  frequency: RecurringFrequency | string,
  customIntervalValue?: number | null,
  customIntervalUnit?: CustomFrequencyUnit | string | null,
  timeZone = 'Asia/Kolkata'
): Date {
  const { year, month, day } = getTzDateParts(currentDate, timeZone);
  const baseUtcMidday = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));

  switch (frequency) {
    case RecurringFrequency.DAILY:
      baseUtcMidday.setUTCDate(baseUtcMidday.getUTCDate() + 1);
      return baseUtcMidday;
    case RecurringFrequency.WEEKLY:
      baseUtcMidday.setUTCDate(baseUtcMidday.getUTCDate() + 7);
      return baseUtcMidday;
    case RecurringFrequency.MONTHLY:
      return addMonthsClamped(year, month, day, 1);
    case RecurringFrequency.QUARTERLY:
      return addMonthsClamped(year, month, day, 3);
    case RecurringFrequency.YEARLY:
      return addMonthsClamped(year, month, day, 12);
    case RecurringFrequency.CUSTOM: {
      const interval = Math.max(1, Math.floor(Number(customIntervalValue) || 1));
      if (customIntervalUnit === CustomFrequencyUnit.DAYS) {
        baseUtcMidday.setUTCDate(baseUtcMidday.getUTCDate() + interval);
        return baseUtcMidday;
      }
      if (customIntervalUnit === CustomFrequencyUnit.WEEKS) {
        baseUtcMidday.setUTCDate(baseUtcMidday.getUTCDate() + interval * 7);
        return baseUtcMidday;
      }
      return addMonthsClamped(year, month, day, interval);
    }
    default:
      return addMonthsClamped(year, month, day, 1);
  }
}

export function getRecurringOccurrenceKey(
  dateInput: Date | string,
  frequency: RecurringFrequency | string,
  customIntervalUnit?: CustomFrequencyUnit | string | null,
  timeZone = 'Asia/Kolkata'
): string {
  const { year, month, day } = getTzDateParts(dateInput, timeZone);
  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  if (isSubMonthlyRecurring(frequency, customIntervalUnit)) {
    return `${monthKey}-${String(day).padStart(2, '0')}`;
  }
  return monthKey;
}

export function formatRecurringFrequency(
  frequency: RecurringFrequency | string,
  customIntervalValue?: number | null,
  customIntervalUnit?: CustomFrequencyUnit | string | null
): string {
  switch (frequency) {
    case RecurringFrequency.DAILY:
      return 'Daily';
    case RecurringFrequency.WEEKLY:
      return 'Weekly';
    case RecurringFrequency.MONTHLY:
      return 'Monthly';
    case RecurringFrequency.QUARTERLY:
      return 'Quarterly';
    case RecurringFrequency.YEARLY:
      return 'Yearly';
    case RecurringFrequency.CUSTOM: {
      const val = Math.max(1, Math.floor(Number(customIntervalValue) || 1));
      const unit = customIntervalUnit || CustomFrequencyUnit.MONTHS;
      const singular = unit === 'days' ? 'day' : unit === 'weeks' ? 'week' : 'month';
      return val === 1 ? `Every ${singular}` : `Every ${val} ${unit}`;
    }
    default:
      return String(frequency || 'Monthly');
  }
}

export function estimateMonthlyRecurringAmount(
  amount: number,
  frequency: RecurringFrequency | string,
  customIntervalValue?: number | null,
  customIntervalUnit?: CustomFrequencyUnit | string | null
): number {
  switch (frequency) {
    case RecurringFrequency.DAILY:
      return amount * 30.4375;
    case RecurringFrequency.WEEKLY:
      return amount * 4.33;
    case RecurringFrequency.MONTHLY:
      return amount;
    case RecurringFrequency.QUARTERLY:
      return amount / 3;
    case RecurringFrequency.YEARLY:
      return amount / 12;
    case RecurringFrequency.CUSTOM: {
      const val = Math.max(1, Math.floor(Number(customIntervalValue) || 1));
      if (customIntervalUnit === CustomFrequencyUnit.DAYS) return amount * (30.4375 / val);
      if (customIntervalUnit === CustomFrequencyUnit.WEEKS) return amount * (4.33 / val);
      return amount / val;
    }
    default:
      return amount;
  }
}

export const DEFAULT_CURRENCY = "INR";

export const SUPPORTED_CURRENCIES = [
  { code: "INR", symbol: "₹", name: "Indian Rupee" },
  { code: "USD", symbol: "$", name: "US Dollar" },
  { code: "EUR", symbol: "€", name: "Euro" },
  { code: "GBP", symbol: "£", name: "British Pound" },
  { code: "AED", symbol: "د.إ", name: "UAE Dirham" },
  { code: "SGD", symbol: "S$", name: "Singapore Dollar" },
] as const;

export const DEFAULT_INCOME_CATEGORIES = [
  { name: "Salary", icon: "Briefcase", color: "#10b981" },
  { name: "Freelance income", icon: "Laptop", color: "#06b6d4" },
  { name: "Business income", icon: "Building2", color: "#3b82f6" },
  { name: "Client payments", icon: "UserCheck", color: "#6366f1" },
  { name: "Investments", icon: "TrendingUp", color: "#8b5cf6" },
  { name: "Interest", icon: "Percent", color: "#ec4899" },
  { name: "Refunds received", icon: "RotateCcw", color: "#14b8a6" },
  { name: "GPay Split Close", icon: "Users", color: "#8b5cf6" },
  { name: "Other income", icon: "PlusCircle", color: "#64748b" },
] as const;

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: "Food", icon: "Utensils", color: "#f97316" },
  { name: "Groceries", icon: "ShoppingBag", color: "#ea580c" },
  { name: "Fuel", icon: "Fuel", color: "#eab308" },
  { name: "Transportation", icon: "Car", color: "#84cc16" },
  { name: "Rent", icon: "Home", color: "#0284c7" },
  { name: "Utilities", icon: "Zap", color: "#0ea5e9" },
  { name: "Electricity", icon: "Zap", color: "#f59e0b" },
  { name: "Mobile recharge", icon: "Smartphone", color: "#06b6d4" },
  { name: "Broadband", icon: "Wifi", color: "#3b82f6" },
  { name: "Shopping", icon: "ShoppingCart", color: "#a855f7" },
  { name: "Entertainment", icon: "Film", color: "#d946ef" },
  { name: "Subscriptions", icon: "CalendarDays", color: "#ec4899" },
  { name: "Healthcare", icon: "HeartPulse", color: "#ef4444" },
  { name: "Travel", icon: "Plane", color: "#f43f5e" },
  { name: "Insurance", icon: "Shield", color: "#6366f1" },
  { name: "Education", icon: "GraduationCap", color: "#8b5cf6" },
  { name: "EMI", icon: "Landmark", color: "#d97706" },
  { name: "Chits", icon: "Coins", color: "#14b8a6" },
  { name: "Fees", icon: "Receipt", color: "#64748b" },
  { name: "Other expenses", icon: "MoreHorizontal", color: "#94a3b8" },
] as const;

export const DEFAULT_INVESTMENT_CATEGORIES = [
  { name: "CHIT", icon: "Coins", color: "#14b8a6" },
  { name: "Mutual Funds", icon: "TrendingUp", color: "#10b981" },
  { name: "Stocks", icon: "LineChart", color: "#06b6d4" },
  { name: "Fixed Deposit", icon: "Landmark", color: "#6366f1" },
  { name: "Recurring Deposit", icon: "Repeat", color: "#8b5cf6" },
  { name: "Gold", icon: "Coins", color: "#eab308" },
  { name: "Real Estate", icon: "Home", color: "#f97316" },
  { name: "Crypto", icon: "Bitcoin", color: "#ec4899" },
  { name: "PPF", icon: "Shield", color: "#14b8a6" },
  { name: "NPS", icon: "Briefcase", color: "#3b82f6" },
  { name: "Other Investments", icon: "PlusCircle", color: "#64748b" },
] as const;

export enum InvestmentType {
  RECURRING = "recurring",
  ONE_TIME = "one_time",
  CHIT = "chit",
}

export enum InvestmentStatus {
  ACTIVE = "active",
  COMPLETED = "completed",
  CANCELLED = "cancelled",
  WON = "won",
}

export enum InvestmentContributionStatus {
  DUE = "due",
  PAID = "paid",
  PAID_HISTORICAL = "paid_historical",
  SKIPPED = "skipped",
}

export enum RecurringRuleStatus {
  ACTIVE = "active",
  COMPLETED = "completed",
  CANCELLED = "cancelled",
}

export enum LendingBorrowingType {
  LENDING = "lending",
  BORROWING = "borrowing",
}

export enum LendingBorrowingStatus {
  OUTSTANDING = "outstanding",
  PARTIALLY_SETTLED = "partially_settled",
  SETTLED = "settled",
}

export enum EmiStatus {
  ACTIVE = "active",
  COMPLETED = "completed",
  ARCHIVED = "archived",
}

export enum EmiOccurrenceStatus {
  DUE = "due",
  PAID = "paid",
  OVERDUE = "overdue",
  PAID_HISTORICAL = "paid_historical",
}

