import {
  UserRole,
  AccountType,
  TransactionType,
  TransactionStatus,
  RefundClassification,
  PaymentMethod,
  PaymentChannel,
  CreditCardNetwork,
  StatementStatus,
  CreditCardRepaymentMode,
  RecurringFrequency,
  LendingBorrowingType,
  LendingBorrowingStatus,
  EmiStatus,
  EmiOccurrenceStatus,
  InvestmentType,
  InvestmentStatus,
  InvestmentContributionStatus,
  RecurringRuleStatus,
} from '../constants/financial';

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta?: {
    timestamp: string;
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
    hasMore?: boolean;
    [key: string]: unknown;
  };
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
  transactions?: T;
}

export interface ModulePreferences {
  expenseTracker: boolean;
  emi: boolean;
  lendingBorrowing: boolean;
  budget: boolean;
  recurringTransactions: boolean;
  creditCards: boolean;
  chitFund: boolean;
  investment: boolean;
  groceryList: boolean;
}

export const DEFAULT_MODULE_PREFERENCES: ModulePreferences = {
  expenseTracker: true,
  emi: true,
  lendingBorrowing: true,
  budget: true,
  recurringTransactions: true,
  creditCards: true,
  chitFund: true,
  investment: true,
  groceryList: true,
};

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  phoneNumber?: string;
  role: UserRole;
  currency: string;
  isActive: boolean;
  isEmailVerified?: boolean;
  isOnboardingCompleted?: boolean;
  hasProfileImage?: boolean;
  profileImageUrl?: string | null;
  profileImageUpdatedAt?: string | null;
  pendingEmail?: string | null;
  createdAt: string;
  updatedAt: string;
  preferences?: {
    theme?: 'light' | 'dark' | 'system';
    dateFormat?: string;
    notifyDueDates?: boolean;
    notifyBudgetAlerts?: boolean;
    notifications?: NotificationPreferences;
  };
  modulePreferences?: ModulePreferences;
}

export interface BankAccount {
  id: string;
  userId: string;
  accountName: string;
  bankName: string;
  accountType: AccountType;
  accountNumberMasked?: string;
  openingBalance: number;
  openingBalanceDate: string;
  currentBalance: number;
  currency: string;
  color?: string;
  icon?: string;
  isChitFundAccount?: boolean;
  isActive: boolean;
  isArchived: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreditCard {
  id: string;
  userId: string;
  cardNickname: string;
  issuingBank: string;
  network: CreditCardNetwork;
  lastFourDigits?: string;
  creditLimit: number;
  billingCycleClosingDay: number;
  paymentDueDay: number;
  gracePeriodDays?: number;
  openingOutstanding: number;
  openingOutstandingDate: string;
  currentOutstanding: number;
  availableCredit: number;
  annualFee: number;
  rewardsNotes?: string;
  isActive: boolean;
  isArchived: boolean;
  notes?: string;
  previousCycleOutstanding?: number;
  ongoingCycleOutstanding?: number;
  latestStatementAmount?: number;
  latestStatementDueDate?: string;
  latestStatementRemaining?: number;
  latestStatementStatus?: StatementStatus;
  previousClosingDate?: string;
  previousPaymentDueDate?: string;
  nextClosingDate?: string;
  nextPaymentDueDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionCategory {
  id: string;
  userId?: string; // null if system default
  name: string;
  type: 'income' | 'expense' | 'investment';
  icon?: string;
  color?: string;
  subcategories?: string[];
  isCustom: boolean;
  isEnabled?: boolean;
  isProtected?: boolean;
}

export interface Transaction {
  id: string;
  userId: string;
  type: TransactionType;
  title: string;
  amount: number; // Stored in major units (e.g. 100.50) but calculated server-side with decimal safety
  currency: string;
  date: string;
  category: string;
  categoryId?: string;
  subcategory?: string;
  paymentMethod: PaymentMethod;
  paymentChannel: PaymentChannel;
  accountId?: string;
  creditCardId?: string;
  destinationAccountId?: string; // For transfers
  merchantOrRecipient?: string;
  tags?: string[];
  notes?: string;
  receiptUrl?: string;
  status: TransactionStatus;
  idempotencyKey?: string;
  statementId?: string;
  transferTransactionId?: string;
  recurringRuleId?: string;
  occurrenceKey?: string;
  emiRuleId?: string;
  emiOccurrenceId?: string;
  liabilitySettled?: number;
  redemptionCredit?: number;
  redemptionNotes?: string;
  originalAmount?: number;
  discountAmount?: number;
  discountType?: string;
  discountNotes?: string;
  isExcludedFromBudget?: boolean;
  isPastRecorded?: boolean;
  originalExpenseId?: string;
  refundClassification?: RefundClassification;
  importBatchId?: string;
  importSource?: 'manual' | 'spreadsheet_import';
  importSheetName?: string;
  importRowNumber?: number;
  importOriginalStatus?: string;
  importBalanceEffectApplied?: boolean;
  importEditedAfterImport?: boolean;
  netExpense?: number;
  totalRefunded?: number;
  remainingRefundable?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreditCardStatement {
  id: string;
  userId: string;
  creditCardId: string;
  periodStart: string;
  periodEnd: string;
  closingDate: string;
  dueDate: string;
  openingBalance: number;
  newPurchases: number;
  feesAndCharges: number;
  paymentsReceived: number;
  refundsAndCredits: number;
  statementBalance: number;
  minimumAmountDue: number;
  amountPaid?: number;
  remainingBalance?: number;
  status: StatementStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreditCardCycleInfo {
  cycleId: string;
  cycleLabel: string;
  periodStart: string;
  periodEnd: string;
  closingDate: string;
  dueDate?: string;
  isCurrentCycle: boolean;
  statementId?: string;
  statementAmount?: number;
  amountPaid?: number;
  remainingDue?: number;
  status?: StatementStatus;
  transactions: Transaction[];
}

export interface CreditCardDetailResponse {
  card: CreditCard;
  totalOutstanding: number;
  previousCycleOutstanding: number;
  ongoingCycleOutstanding: number;
  availableCredit: number;
  creditLimit: number;
  utilization: number;
  latestStatement?: CreditCardStatement;
  nextPaymentDue?: {
    amount: number;
    dueDate: string;
    isOverdue: boolean;
  };
  cycles: CreditCardCycleInfo[];
  statements: CreditCardStatement[];
  recentPayments: Transaction[];
}

export interface CreditCardRepayment {
  id: string;
  userId: string;
  creditCardId: string;
  sourceAccountId: string;
  amount: number;
  date: string;
  statementId?: string;
  notes?: string;
  idempotencyKey?: string;
  status: TransactionStatus;
  createdAt: string;
}

export interface Budget {
  id: string;
  userId: string;
  category: string; // "ALL" for overall or category name
  limitAmount: number;
  period: 'monthly' | 'custom';
  startDate: string;
  endDate: string;
  spentAmount: number;
  remainingAmount: number;
  alertThresholdPercent: number; // default 80
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringRule {
  id: string;
  userId: string;
  title: string;
  amount: number;
  type: TransactionType;
  category: string;
  frequency: RecurringFrequency;
  customIntervalValue?: number;
  customIntervalUnit?: 'days' | 'weeks' | 'months';
  paymentMethod: PaymentMethod;
  paymentChannel: PaymentChannel;
  accountId?: string;
  creditCardId?: string;
  startDate?: string;
  endDate?: string;
  nextExecutionDate: string;
  lastExecutedAt?: string;
  autoCreate?: boolean;
  isActive: boolean;
  status?: 'active' | 'completed' | 'cancelled';
  isFlexibleDate?: boolean;
  notes?: string;
  isLoggedForCurrentMonth?: boolean;
  isSkippedForCurrentMonth?: boolean;
  currentMonthCycleKey?: string;
  currentMonthOccurrenceStatus?: 'DUE' | 'LOGGED' | 'SKIPPED';
  currentMonthTransactionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardSummary {
  monthlyIncome: number;
  monthlyExpenses: number;
  netCashFlow: number;
  totalBankBalances: number;
  totalCreditCardOutstanding: number;
  totalAvailableCredit: number;
  savings: number;
  savingsRate: number;
  upcomingDueDatesCount: number;
  currency: string;
  period: string;
}

// ==========================================
// Chit Fund Management
// ==========================================

export interface ChitFund {
  id: string;
  userId: string;
  name: string;
  totalChits: number;
  defaultContributionPerChit: number;
  currency: string;
  collectionFrequency: string;
  startDate: string;
  currentPeriod: string;
  designatedBankAccountId?: string;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChitFundMember {
  id: string;
  userId: string;
  chitFundId: string;
  name: string;
  numberOfChits: number;
  contributionPerChit: number;
  totalExpectedPerPeriod: number;
  phone?: string;
  email?: string;
  startDate: string;
  status: 'active' | 'inactive' | 'archived';
  hasPreviouslyWon?: boolean;
  previousWinDate?: string;
  previousWinCycle?: string;
  previousWinNotes?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChitFundCollection {
  id: string;
  userId: string;
  chitFundId: string;
  memberId: string;
  memberName?: string;
  collectionPeriod: string;
  chitsCovered: number;
  expectedAmount: number;
  actualAmountReceived: number;
  outstandingAmount?: number;
  isSeparation?: boolean;
  isAlreadyPaid?: boolean;
  sourceAccountId?: string;
  transactionId?: string;
  collectionDate: string;
  receivingBankAccountId?: string;
  receivingAccountName?: string;
  paymentMethod: string;
  reference?: string;
  notes?: string;
  status: 'completed' | 'partial' | 'pending';
  createdAt: string;
  updatedAt: string;
}

export type ChitFundCycleStatus = 'upcoming' | 'collecting' | 'winner_selected' | 'payout_pending' | 'completed';

export interface ChitFundCycle {
  id: string;
  userId: string;
  chitFundId: string;
  cyclePeriod: string; // e.g. "2026-10"
  year: number;
  month: number;
  prizeTakingDate: string;
  rolloverDate: string;
  status: ChitFundCycleStatus;
  winnerMemberId?: string;
  winnerMemberName?: string;
  winnerConfirmedAt?: string;
  winnerNotes?: string;
  payoutId?: string;
  payoutStatus?: 'none' | 'pending' | 'completed';
  payoutAmount?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChitFundSpinnerResult {
  cyclePeriod: string;
  selectedMember: {
    id: string;
    name: string;
    numberOfChits: number;
    contributionPerChit: number;
    totalExpectedPerPeriod: number;
  };
  eligibleMembers: Array<{
    id: string;
    name: string;
    numberOfChits: number;
    contributionPerChit: number;
    totalExpectedPerPeriod: number;
  }>;
  eligibleCount: number;
  generatedAt: string;
}

export interface ChitFundCycleDetails extends ChitFundCycle {
  totalExpectedCollection: number;
  totalCollected: number;
  totalSeparated: number;
  outstandingCollection: number;
  totalCashCollected?: number;
  totalUpiCollected?: number;
  fullyPaidMembersCount?: number;
  partialMembersCount?: number;
  unpaidMembersCount?: number;
  membersCount: number;
  collectionsCount: number;
  isRolloverDone: boolean;
}

export interface ChitFundPayout {
  id: string;
  userId: string;
  chitFundId: string;
  recipientName: string;
  memberId?: string;
  payoutPeriod: string;
  amount: number;
  cashAmount?: number;
  upiAmount?: number;
  isHistorical?: boolean;
  payoutDate: string;
  sourceBankAccountId?: string;
  sourceAccountName?: string;
  reference?: string;
  notes?: string;
  status: 'completed' | 'pending';
  createdAt: string;
  updatedAt: string;
}

export interface ChitFundAdjustment {
  id: string;
  userId: string;
  chitFundId: string;
  entryType?: 'adjustment' | 'separation';
  bankAccountId?: string;
  amount: number;
  reason: string;
  notes?: string;
  date: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChitFundSeparation {
  id: string;
  userId: string;
  chitFundId: string;
  bankAccountId?: string;
  amount: number;
  reason: string;
  notes?: string;
  date: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChitFundSummary {
  totalActiveMembers: number;
  totalActiveChits: number;
  expectedCollectionPerPeriod: number;
  actualCollectionForPeriod: number;
  outstandingForPeriod: number;
  totalChitFundMoneyHeld: number;
  chitFundsHeldInBank?: number;
  cashInHandChitFunds?: number;
  totalPayouts: number;
  totalPendingPayouts?: number;
  designatedAccountId?: string;
  designatedAccountName?: string;
  designatedAccountBalance?: number;
  personalAvailableBalance?: number;
  discrepancy?: number;
  currentPeriod?: string;
  activeCycleInfo?: any;
  winnerInfo?: any;
  cyclePaymentBreakdown?: {
    totalExpected: number;
    totalCollected: number;
    remainingDue: number;
    totalCash: number;
    totalUpi: number;
    fullyPaidCount: number;
    partialCount: number;
    unpaidCount: number;
  };
}

export type ChitMemberCyclePaymentStatus = 'pending' | 'partial' | 'completed' | 'overpaid';

export interface ChitReconciliationPaymentDetail {
  id: string;
  amount: number;
  paymentMethod: string;
  collectionDate: string;
  collectionPeriod: string;
  receivingBankAccountId?: string;
  receivingAccountName?: string;
  isAlreadyPaid?: boolean;
  isSeparation?: boolean;
  reference?: string;
  notes?: string;
  status: string;
}

export interface ChitMemberReconciliationRow {
  memberId: string;
  memberName: string;
  phone?: string;
  numberOfChits: number;
  expected: number;
  received: number;
  outstanding: number;
  overpaidAmount: number;
  status: ChitMemberCyclePaymentStatus;
  cashPaid: number;
  upiPaid: number;
  paymentsCount: number;
  payments: ChitReconciliationPaymentDetail[];
}

export interface ChitReconciliationCycleSummary {
  period: string;
  totalMembers: number;
  totalExpected: number;
  totalCollected: number;
  totalOutstanding: number;
  totalCash: number;
  totalUpi: number;
  fullyPaidCount: number;
  partialCount: number;
  pendingCount: number;
  overpaidCount: number;
}

export interface BulkChitCollectionResponse {
  alreadyProcessed: boolean;
  batchId: string;
  collectionPeriod: string;
  recordedCount: number;
  totalAmountCollected: number;
  totalCashCollected: number;
  totalUpiCollected: number;
  affectedAccountIds: string[];
  collections: ChitFundCollection[];
}

export type ResetTransactionType =
  | 'income'
  | 'expense'
  | 'transfers'
  | 'credit_card_purchases'
  | 'credit_card_repayments'
  | 'chit_collections'
  | 'chit_payouts'
  | 'chit_reclassifications'
  | 'budgets'
  | 'recurring';

export interface ResetTransactionsRequest {
  confirmationPhrase: 'RESET MY DATA';
  selectedTypes: ResetTransactionType[];
}

export interface ResetAllFinancialDataRequest {
  confirmationPhrase: 'RESET MY DATA';
  password?: string;
}

export interface LendingRepayment {
  id?: string;
  _id?: string;
  amount: number;
  date: string;
  paymentMethod: 'upi' | 'cash';
  paymentChannel?: PaymentChannel;
  bankAccountId?: string;
  bankAccountName?: string;
  notes?: string;
  isHistorical?: boolean;
  createdAt?: string;
}

export interface LendingBorrowing {
  id: string;
  _id?: string;
  userId: string;
  type: LendingBorrowingType;
  personName: string;
  phoneNumber?: string;
  amount: number;
  date: string;
  dueDate?: string;
  paymentMethod: 'upi' | 'cash';
  paymentChannel?: PaymentChannel;
  bankAccountId?: string;
  bankAccountName?: string;
  description?: string;
  notes?: string;
  status: LendingBorrowingStatus;
  settledAmount: number;
  outstandingAmount: number;
  isHistorical?: boolean;
  accountingMode?: 'historical' | 'live';
  repayments: LendingRepayment[];
  createdAt: string;
  updatedAt: string;
}

export interface LendingBorrowingSummary {
  totalLent: number;
  lentReceivedBack: number;
  outstandingLending: number;
  totalBorrowed: number;
  borrowedRepaid: number;
  outstandingBorrowing: number;
  activeRecordsCount: number;
  settledRecordsCount: number;
}

export interface PersonalCashAdjustment {
  id?: string;
  _id?: string;
  type: 'set_balance' | 'add_cash' | 'remove_cash';
  amount: number;
  date: string;
  description?: string;
  createdAt?: string;
}

export interface CashAccount {
  id: string;
  userId: string;
  openingBalance: number;
  openingBalanceDate: string;
  currentBalance: number;
  currency: string;
  notes?: string;
  adjustments?: PersonalCashAdjustment[];
  createdAt: string;
  updatedAt: string;
}

export interface TotalCashSummary {
  totalBankBalance: number;
  designatedBankAccountId?: string;
  designatedBankAccountName?: string;
  isChitAccountConfigured: boolean;
  designatedBankBalance: number;
  chitReserveHeldInBank: number;
  personalAvailableBalanceChitBank: number;
  otherBankBalances: number;
  totalPersonalAvailableBalance: number;
  cashInHand: number;
  personalCashInHand: number;
  openingCashBalance: number;
  latestAdjustmentDate?: string;
  outstandingLending: number;
  totalAvailableMoney: number;
  totalFinancialAssetsTracked: number;
  personalBorrowingOutstanding: number;
  creditCardOutstanding: number;
  totalOutstandingDebt: number;
  outstandingBorrowing: number;
  netTrackedPosition: number;
  heldPassThroughFunds?: number;
  accounts: BankAccount[];
  adjustments?: PersonalCashAdjustment[];
}

export interface RecurringOccurrence {
  id?: string;
  _id?: string;
  userId: string;
  recurringRuleId: string;
  occurrenceKey: string;
  scheduledDate: string;
  status: 'DUE' | 'LOGGED' | 'SKIPPED';
  transactionId?: string;
  loggedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface EmiRule {
  id: string;
  userId: string;
  name: string;
  lender: string;
  monthlyAmount: number;
  startDate: string;
  firstDueDate: string;
  dueDay: number;
  endDate: string;
  nextEmiDate?: string;
  totalInstallments: number;
  originalLoanAmount?: number;
  outstandingPrincipal?: number;
  loanReference?: string;
  paymentMethod: PaymentMethod;
  paymentChannel: PaymentChannel;
  accountId?: string;
  creditCardId?: string;
  status: EmiStatus;
  notes?: string;
  downPaymentAmount?: number;
  downPaymentAlreadyPaid?: boolean;
  downPaymentPaymentMethod?: PaymentMethod;
  downPaymentAccountId?: string;
  downPaymentCreditCardId?: string;
  downPaymentDate?: string;
  downPaymentTransactionId?: string;
  downPaymentStatus?: 'paid' | 'paid_historical' | 'not_paid';
  downPaymentNotes?: string;
  paidInstallmentsCount?: number;
  historicalPaidInstallmentsCount?: number;
  normalPaidInstallmentsCount?: number;
  remainingInstallmentsCount?: number;
  overdueInstallmentsCount?: number;
  totalScheduledAmount?: number;
  totalPaidAmount?: number;
  remainingAmount?: number;
  nextDueDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmiOccurrence {
  id: string;
  userId: string;
  emiRuleId: string;
  occurrenceKey: string; // "YYYY-MM"
  installmentNumber: number;
  dueDate: string;
  expectedAmount: number;
  actualAmountPaid?: number;
  paymentMethod?: PaymentMethod;
  paymentChannel?: PaymentChannel;
  cashSource?: 'tracked_personal_cash' | 'untracked_cash';
  accountId?: string;
  creditCardId?: string;
  status: EmiOccurrenceStatus;
  isHistorical?: boolean;
  transactionId?: string;
  paidAt?: string;
  discountAmount?: number;
  discountType?: string;
  discountNotes?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmiSummary {
  activeEmisCount: number;
  completedEmisCount: number;
  estimatedMonthlyOutflow: number;
  nextEmiDue?: {
    emiRuleId: string;
    emiName: string;
    lender: string;
    dueDate: string;
    amount: number;
    occurrenceKey: string;
  } | null;
  totalRemainingAmount: number;
}

export interface UpcomingPaymentItem {
  id: string;
  title: string;
  type: 'recurring' | 'emi' | 'investment';
  category?: string;
  dueDate: string;
  expectedAmount: number;
  actualAmount?: number;
  status: 'paid' | 'unpaid' | 'skipped';
  ruleId: string;
  occurrenceKey: string;
  occurrenceId?: string;
  paymentMethod?: PaymentMethod;
  accountId?: string;
  creditCardId?: string;
  isOverdue?: boolean;
  isFlexibleDate?: boolean;
  isExternalChit?: boolean;
  isWon?: boolean;
}

export interface UpcomingPaymentForecast {
  month: string; // YYYY-MM
  totalExpectedPayments: number;
  recurringPaymentsRemaining: number;
  emiPaymentsRemaining: number;
  investmentPaymentsRemaining: number;
  totalPaid: number;
  remainingAmountNeeded: number;
  items: UpcomingPaymentItem[];
}

export interface InvestmentItem {
  id: string;
  userId: string;
  name: string;
  category: string;
  investmentType: InvestmentType;
  initialAmount: number;
  startDate: string;
  endDate?: string;
  durationMonths?: number;
  monthlyContribution: number;
  isMonthlyPaymentEnabled: boolean;
  paymentMethod?: PaymentMethod;
  accountId?: string;
  creditCardId?: string;
  status: InvestmentStatus;
  notes?: string;
  // External Chit fields
  isExternalChit: boolean;
  chitName?: string;
  isWon: boolean;
  winningDate?: string;
  payoutAmount?: number;
  isHistoricalPayout?: boolean;
  payoutDestinationType?: 'bank' | 'cash';
  payoutAccountId?: string;
  payoutTransactionId?: string;
  payoutNotes?: string;
  // Computed summary fields
  totalInvested?: number;
  totalHistoricalContributed?: number;
  totalActualContributed?: number;
  totalContributionsInvested?: number;
  remainingContributionCommitment?: number;
  outstandingContributions?: number;
  netChitCashFlow?: number;
  totalPaidThisMonth?: number;
  totalScheduledMonths?: number;
  paidMonthsCount?: number;
  unpaidMonthsCount?: number;
  remainingScheduledAmount?: number;
  nextDueCycle?: string;
  nextDueDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvestmentContributionItem {
  id: string;
  userId: string;
  investmentId: string;
  cycleKey: string; // YYYY-MM
  installmentNumber?: number;
  scheduledDate: string;
  expectedAmount: number;
  actualAmount?: number;
  paidAt?: string;
  status: InvestmentContributionStatus;
  isHistorical: boolean;
  paymentMethod?: PaymentMethod;
  paymentChannel?: PaymentChannel;
  cashSource?: 'tracked_personal_cash' | 'untracked_cash';
  accountId?: string;
  creditCardId?: string;
  transactionId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvestmentDashboardData {
  totalHistoricalInvested: number;
  totalInvestedThisMonth: number;
  activeInvestmentsCount: number;
  completedInvestmentsCount: number;
  wonChitsCount: number;
  categoryBreakdown: Array<{
    category: string;
    totalAmount: number;
    count: number;
    percentage: number;
  }>;
  monthlyContributions: Array<{
    month: string;
    amount: number;
    count: number;
  }>;
  investments: InvestmentItem[];
  upcomingPayments: UpcomingPaymentItem[];
}

export interface InvestmentReportData {
  totalInvested: number;
  monthlyContributions: Array<{
    month: string;
    amount: number;
    count: number;
  }>;
  categoryBreakdown: Array<{
    category: string;
    totalAmount: number;
    count: number;
    percentage: number;
  }>;
  fundingSourceBreakdown: Array<{
    source: string;
    amount: number;
    count: number;
    percentage: number;
  }>;
  transactions: Array<{
    id: string;
    title: string;
    amount: number;
    date: string;
    category: string;
    subcategory?: string;
    paymentMethod: string;
    fundingSource: string;
    notes?: string;
  }>;
}

export interface FinancialReportData {
  period: {
    startDate: string;
    endDate: string;
  };
  summary: {
    totalIncome: number;
    totalExpenses: number;
    totalInvestments?: number;
    netCashFlow: number;
    savingsRate: number;
    transactionCount: number;
    creditCardSpend: number;
    recurringExpenses: number;
    emiExpenses: number;
    nonRecurringExpenses: number;
    creditCardRepayments?: number;
    recurringInvestments?: number;
  };
  investments?: InvestmentReportData;
  forecast?: {
    upcomingRecurring: number;
    upcomingEmi: number;
    totalProjectedExpenses: number;
    projectedNetCashFlow: number;
  };
  categoryBreakdown: Array<{
    category: string;
    totalAmount: number;
    transactionCount: number;
    percentage: number;
  }>;
  monthlyTrends: Array<{
    month: string;
    income: number;
    expenses: number;
    investments?: number;
    net: number;
  }>;
  paymentMethodBreakdown: Array<{
    method: string;
    amount: number;
    count: number;
  }>;
  channelBreakdown: Array<{
    channel: string;
    amount: number;
    count: number;
  }>;
}

// Monthly Expenses Reporting Types
export interface MonthlyExpenseTransaction {
  id: string;
  title: string;
  amount: number;
  date: string;
  category: string;
  paymentMethod: string;
  paymentChannel?: string;
  accountName?: string;
  merchantOrRecipient?: string;
  notes?: string;
  isPastRecorded?: boolean;
  grossAmount?: number;
  refundAmount?: number;
  netAmount?: number;
  originalExpenseId?: string;
  refundClassification?: string;
  refunds?: Array<{
    id: string;
    title: string;
    amount: number;
    date: string;
    paymentMethod?: string;
    refundClassification?: string;
  }>;
}

export interface MonthlyExpenseCategoryBreakdown {
  category: string;
  amount: number;
  grossAmount?: number;
  refundAmount?: number;
  netAmount?: number;
  transactionCount: number;
  percentage: number;
  isConfigured?: boolean;
  icon?: string;
  color?: string;
  transactions?: MonthlyExpenseTransaction[];
}

export interface MonthlyExpensesReportData {
  month: string;
  monthLabel: string;
  totalExpenses: number;
  grossExpenses?: number;
  linkedRefunds?: number;
  unlinkedRefunds?: number;
  netExpenses?: number;
  totalActualExpense?: number;
  configuredCategories?: string[];
  actualExpenseCategories?: Array<{
    category: string;
    amount: number;
    grossAmount?: number;
    refundAmount?: number;
    netAmount?: number;
    transactionCount: number;
    percentage?: number;
    isConfigured: boolean;
    icon?: string;
    color?: string;
    previousAmount?: number;
    prevTransactionCount?: number;
    difference?: number;
    percentageChange?: number | null;
    isNewSpending?: boolean;
    trend?: 'increase' | 'decrease' | 'neutral' | 'new';
  }>;
  transactionCount: number;
  highestCategory: {
    name: string;
    amount: number;
  } | null;
  averageDailySpend: number;
  daysInMonth: number;
  categoryBreakdown: MonthlyExpenseCategoryBreakdown[];
  dailySpendingTrend: Array<{
    day: number;
    date: string;
    amount: number;
  }>;
  largestExpenses: MonthlyExpenseTransaction[];
  allTransactions?: MonthlyExpenseTransaction[];
  previousMonthComparison?: {
    previousMonth: string;
    previousMonthLabel?: string;
    previousTotal: number;
    changeAmount: number;
    changePercentage: number | null;
  };
}

// Monthly Income Reporting Types
export interface MonthlyIncomeCategoryBreakdown {
  category: string;
  amount: number;
  transactionCount: number;
  percentage: number;
  isConfigured: boolean;
  previousAmount?: number;
  prevTransactionCount?: number;
  difference?: number;
  percentageChange?: number | null;
  isNewIncome?: boolean;
  trend?: 'increase' | 'decrease' | 'neutral' | 'new';
  transactions?: Array<{
    id: string;
    title: string;
    amount: number;
    date: string;
    category?: string;
    paymentMethod: string;
    accountName?: string;
    merchantOrRecipient?: string;
    isPastRecorded?: boolean;
  }>;
}

export interface MonthlyIncomeReportData {
  month: string;
  monthLabel: string;
  totalMonthlyIncome: number;
  allIncomeTotal: number;
  salaryIncome: number;
  freelanceIncome: number;
  otherSelectedIncome: number;
  qualifyingTransactionCount: number;
  configuredCategories: string[];
  categoryBreakdown: MonthlyIncomeCategoryBreakdown[];
  previousMonthComparison?: {
    previousMonth: string;
    previousMonthLabel?: string;
    previousTotal: number;
    changeAmount: number;
    changePercentage: number | null;
  };
  trend: Array<{
    month: string;
    income: number;
  }>;
  totalRefundsReceived?: number;
  transactionCount?: number;
  highestCategory?: { name: string; amount: number } | null;
  averageDailyIncome?: number;
  daysInMonth?: number;
  dailyIncomeTrend?: Array<{ day: number; date: string; amount: number }>;
  largestIncomeEntries?: Array<{
    id: string;
    title: string;
    amount: number;
    date: string;
    category: string;
    paymentMethod: string;
    accountName?: string;
    merchantOrRecipient?: string;
    isPastRecorded?: boolean;
  }>;
  allTransactions?: Array<{
    id: string;
    title: string;
    amount: number;
    date: string;
    category: string;
    paymentMethod: string;
    accountName?: string;
    merchantOrRecipient?: string;
    isPastRecorded?: boolean;
  }>;
}

export interface CategoryMonthlyComparison {
  previousMonthKey: string;
  previousMonthLabel: string;
  previousMonthAmount: number;
  currentMonthKey: string;
  currentMonthLabel: string;
  currentMonthAmount: number;
  difference: number;
  percentageChange: number | null;
  isNew: boolean;
  trend: 'increase' | 'decrease' | 'neutral' | 'new';
}

// Refund & Cashback Types
export interface LinkedRefundItem {
  id: string;
  title: string;
  amount: number;
  date: string;
  paymentMethod: PaymentMethod | string;
  refundClassification: RefundClassification;
  notes?: string;
  isPastRecorded?: boolean;
}

export interface ExpenseRefundContext {
  originalExpenseId: string;
  originalTitle: string;
  originalCategory: string;
  originalDate: string;
  originalAmount: number;
  totalRefunded: number;
  remainingRefundable: number;
  netAmount: number;
  expense: {
    id: string;
    title: string;
    category: string;
    date: string;
    amount: number;
    paymentMethod: string;
    totalRefunded: number;
    remainingRefundable: number;
    netExpense: number;
    merchantOrRecipient?: string;
  };
  refunds: LinkedRefundItem[];
}

export interface RefundableExpenseItem {
  id: string;
  title: string;
  amount: number;
  date: string;
  category: string;
  paymentMethod: string;
  totalRefunded: number;
  remainingRefundable: number;
  merchant?: string;
  merchantOrRecipient?: string;
}

// Pass-Through Money Types
export type PassThroughStatus = 'pending' | 'partially_sent' | 'completed';

export interface PassThroughSendItem {
  id: string;
  recipientName: string;
  amount: number;
  date: string;
  bankAccountId: string;
  bankAccountName?: string;
  reference?: string;
  notes?: string;
  createdAt: string;
}

export interface PassThroughRecordItem {
  id: string;
  userId: string;
  senderName: string;
  receivedAmount: number;
  receivedDate: string;
  receivingBankAccountId: string;
  receivingBankAccountName?: string;
  reference?: string;
  notes?: string;
  totalSentAmount: number;
  outstandingAmount: number;
  status: PassThroughStatus;
  sends: PassThroughSendItem[];
  createdAt: string;
  updatedAt: string;
}

export interface PassThroughOverview {
  totalReceived: number;
  totalSent: number;
  totalOutstanding: number;
  openCount: number;
  completedCount: number;
}

// ==========================================
// To-Do Module Types
// ==========================================

export type TodoListType = 'standard' | 'checklist';
export type TodoTaskType = 'one_time' | 'recurring';
export type TodoTaskPriority = 'none' | 'low' | 'medium' | 'high';
export type TodoTaskRecurrence = 'none' | 'daily' | 'weekly';

export interface TodoList {
  id: string;
  userId: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  listType: TodoListType;
  position: number;
  totalTaskCount?: number;
  completedTaskCount?: number;
  pendingTaskCount?: number;
  completionPercentage?: number;
  createdAt: string;
  updatedAt: string;
}

export interface TodoTask {
  id: string;
  userId: string;
  listId: string;
  listName?: string;
  listIcon?: string;
  listColor?: string;
  listType?: TodoListType;
  title: string;
  description?: string;
  priority: TodoTaskPriority;
  dueDate?: string | null;
  taskType: TodoTaskType;
  recurrence: TodoTaskRecurrence;
  recurrenceDays?: number[]; // [0=Sun, 1=Mon, ..., 6=Sat]
  isActive: boolean;
  isCompleted: boolean;
  completedAt?: string | null;
  scheduledDate?: string; // YYYY-MM-DD
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface TodoTaskCompletion {
  id: string;
  userId: string;
  taskId: string;
  scheduledDate: string; // YYYY-MM-DD
  completedAt: string;
  createdAt: string;
}

export interface TodoSummary {
  pendingTodayCount: number;
  completedTodayCount: number;
  overdueCount: number;
  totalListsCount: number;
  previewTodayTasks: TodoTask[];
}

// ==========================================
// GROCERY LIST TYPES
// ==========================================

export interface GroceryItem {
  id: string;
  name: string;
  quantity?: string;
  isPurchased: boolean;
  purchasedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface GroceryListResponse {
  list: {
    id: string;
    name: string;
    listType: string;
    totalCount: number;
    pendingCount: number;
    purchasedCount: number;
  };
  items: GroceryItem[];
  totalCount: number;
  pendingCount: number;
  purchasedCount: number;
}

// ==========================================
// CENTRALIZED NOTIFICATION TYPES
// ==========================================

export type NotificationType =
  | 'reminder'
  | 'overdue'
  | 'payment'
  | 'investment'
  | 'security'
  | 'account'
  | 'system';

export type NotificationPriority = 'low' | 'medium' | 'high' | 'critical';

export type NotificationStatus = 'active' | 'resolved' | 'archived';

export type NotificationSourceModule =
  | 'credit_cards'
  | 'emi'
  | 'investments'
  | 'chit_fund'
  | 'lending_borrowing'
  | 'recurring'
  | 'budgets'
  | 'profile'
  | 'security'
  | 'system';

export interface NotificationPreferences {
  upcomingReminders: boolean;
  overdueAlerts: boolean;
  investmentChitReminders: boolean;
  lendingBorrowingReminders: boolean;
  accountSecurityAlerts: boolean;
  systemNotifications: boolean;
  creditCardReminderDays: 1 | 3 | 5 | 7;
  obligationReminderDays: 0 | 1 | 3 | 5;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  upcomingReminders: true,
  overdueAlerts: true,
  investmentChitReminders: true,
  lendingBorrowingReminders: true,
  accountSecurityAlerts: true,
  systemNotifications: true,
  creditCardReminderDays: 5,
  obligationReminderDays: 3,
};

export interface NotificationItem {
  id: string;
  type: NotificationType;
  category: string;
  title: string;
  message: string;
  priority: NotificationPriority;
  sourceModule: NotificationSourceModule;
  sourceRecordId?: string | null;
  actionUrl?: string | null;
  isRead: boolean;
  readAt?: string | null;
  status: NotificationStatus;
  resolvedAt?: string | null;
  scheduledFor?: string | null;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationListResponse {
  notifications: NotificationItem[];
  unreadCount: number;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
}

// ==========================================
// Advanced Time-Series Analytics Types
// ==========================================

export type AnalyticsTimeMode = 'year' | 'month' | 'all' | 'custom';
export type AnalyticsGranularity = 'day' | 'week' | 'month' | 'year';

export interface AnalyticsCategoryMeta {
  id: string;
  name: string;
  color: string;
  icon?: string;
  isEnabled: boolean;
  total: number;
  gross?: number;
  refunds?: number;
  transactionCount: number;
  percentage: number;
}

export interface AnalyticsSeriesPoint {
  key: string;
  label: string;
  total: number;
  gross?: number;
  refunds?: number;
  activeTotal?: number;
  allIncoming?: number;
  comparisonTotal?: number;
  transactionCount: number;
  categories: Record<string, number>;
}

export interface AnalyticsTrendSummary {
  total: number;
  gross: number;
  refunds: number;
  unlinkedRefunds: number;
  activeTotal?: number;
  allIncoming?: number;
  averagePerMonth: number | null;
  averagePerBucket: number;
  highestBucket: { key: string; label: string; amount: number } | null;
  highestCategory: { id: string; name: string; amount: number } | null;
  transactionCount: number;
  monthCount: number;
  comparisonTotal?: number;
  comparisonDifference?: number;
  comparisonPercentage?: number | null;
}

export interface TrendAnalyticsResponse {
  type: 'income' | 'expense';
  mode: AnalyticsTimeMode;
  granularity: AnalyticsGranularity;
  year?: number;
  month?: string;
  compareYear?: number | null;
  startDate: string;
  endDate: string;
  rangeLabel: string;
  selectedCategory: { id: string; name: string } | null;
  selectedCategories: Array<{ id: string; name: string }>;
  availableYears: number[];
  categories: AnalyticsCategoryMeta[];
  allCategoryOptions: Array<{
    id: string;
    name: string;
    color: string;
    icon?: string;
    isEnabled: boolean;
    hasData: boolean;
  }>;
  topCategoryIds: string[];
  totalCategoriesWithData: number;
  shownCategoriesCount: number;
  series: AnalyticsSeriesPoint[];
  summary: AnalyticsTrendSummary;
}

// ==========================================
// Financial Data Import Module Types
// ==========================================

export type ImportFileFormat = 'xlsx' | 'xls' | 'csv';
export type ImportDefaultType = 'income' | 'expense';
export type ImportTableClassification = 'transactions' | 'summary_matrix' | 'summary';
export type ImportDuplicateStatus = 'new' | 'possible_duplicate' | 'exact_duplicate';
export type ImportPaymentStatusClass = 'received' | 'pending' | 'unknown';
export type ImportValidationStatus = 'valid' | 'invalid' | 'pending';
export type ImportBatchStatus = 'processing' | 'completed' | 'failed' | 'deleting' | 'deleted';

export type ImportMappableField =
  | 'ignore'
  | 'date'
  | 'title'
  | 'amount'
  | 'incomeAmount'
  | 'expenseAmount'
  | 'type'
  | 'category'
  | 'status'
  | 'paymentMethod'
  | 'account'
  | 'merchant'
  | 'notes';

export interface ImportColumnMapping {
  [columnIndex: string]: ImportMappableField;
}

export interface ImportSummaryColumnInfo {
  colIndex: number;
  header: string;
  action: 'extract_monthly_entry' | 'exclude_total' | 'exclude_duplicate_stream' | 'exclude_formula' | 'month_label';
  reason: string;
  inferredCategory?: string;
  nonEmptyCount: number;
  formulaCount: number;
}

export interface ImportDetectedTable {
  id: string;
  sheetName: string;
  title: string;
  classification: ImportTableClassification;
  classificationReason: string;
  defaultInclude: boolean;
  colStart: number;
  colEnd: number;
  headerRow: number;
  dataRowCount: number;
  headers: Array<{
    index: number;
    label: string;
    suggestedField: ImportMappableField;
    sampleValues: string[];
    isMerged?: boolean;
    mergeRange?: string; // e.g. "A:C" or "B:C"
    colStart?: number;
    colEnd?: number;
  }>;
  sampleRows: string[][];
  detectedMapping: ImportColumnMapping;
  detectedType: ImportDefaultType | 'mixed';
  monthSectionCount: number;
  formulaCellCount: number;
  summaryColumns?: ImportSummaryColumnInfo[];
  detectedYear?: number | null;
}

export interface ImportParsedSheet {
  name: string;
  rowCount: number;
  colCount: number;
  detectedYear: number | null;
  tables: ImportDetectedTable[];
  isEmpty: boolean;
}

export interface ImportPreviousFileMatch {
  batchId: string;
  batchCode: string;
  originalFilename: string;
  importedAt: string;
  importedCount: number;
  status: ImportBatchStatus;
}

export interface ImportParseResponse {
  sessionId: string;
  expiresAt: string;
  fileInfo: {
    filename: string;
    format: ImportFileFormat;
    sizeBytes: number;
    fileHash: string;
  };
  defaultType: ImportDefaultType;
  totalRowsDetected: number;
  sheets: ImportParsedSheet[];
  detectedSpreadsheetCategories: string[];
  previousBatchMatch: ImportPreviousFileMatch | null;
  warnings: string[];
}

export interface ImportDuplicateMatchInfo {
  existingId: string;
  source: 'database' | 'intra_file';
  title: string;
  amount: number;
  date: string; // YYYY-MM-DD
  type: 'income' | 'expense';
  category: string;
  paymentMethod?: string;
  accountId?: string;
  accountName?: string;
  creditCardId?: string;
  creditCardName?: string;
  isPastRecorded?: boolean;
  importBatchId?: string;
  matchReason: string;
  similarityScore: number; // 0..100
}

export interface ImportExcludedRow {
  rowKey: string;
  sheetName: string;
  rowNumber: number;
  tableId: string;
  reason: string;
  rawSummary: string;
  amount?: number | null;
  category?: string;
}

export interface ImportCandidateRow {
  rowKey: string;
  sheetName: string;
  rowNumber: number;
  tableId: string;
  tableTitle: string;
  type: 'income' | 'expense';
  date: string | null; // YYYY-MM-DD
  rawDate?: string;
  isSuggestedDate: boolean;
  suggestedDateReason?: string;
  title: string;
  amount: number | null;
  rawAmount?: string;
  category: string;
  categoryId?: string;
  rawCategory?: string;
  categoryValid: boolean;
  paymentStatusRaw?: string;
  paymentStatusClass: ImportPaymentStatusClass;
  paymentMethod: PaymentMethod;
  paymentChannel: PaymentChannel;
  accountId?: string;
  creditCardId?: string;
  merchantOrRecipient?: string;
  notes?: string;
  isPastTransaction: boolean;
  selected: boolean;
  excludedByUser: boolean;
  duplicateStatus: ImportDuplicateStatus;
  duplicateOverride?: 'none' | 'import_anyway' | 'not_duplicate';
  duplicateMatch?: ImportDuplicateMatchInfo | null;
  validationStatus: ImportValidationStatus;
  validationErrors: string[];
  fingerprint: string;
  isMonthlySalaryEntry?: boolean;
}

export interface ImportAnalyzeSummary {
  totalSpreadsheetRows: number;
  individualTransactionsDetected: number;
  summaryRowsExcluded: number;
  newCount: number;
  possibleDuplicateCount: number;
  exactDuplicateCount: number;
  pendingCount: number;
  invalidCount: number;
  selectedCount: number;
  selectedPastCount: number;
  selectedNormalCount: number;
  totalSelectedAmount: number;
  excludedSummaryTotal: number;
}

export interface ImportAnalyzeResponse {
  sessionId: string;
  rows: ImportCandidateRow[];
  excludedSummaryRows: ImportExcludedRow[];
  detectedSpreadsheetCategories: string[];
  summary: ImportAnalyzeSummary;
  warnings: string[];
}

export interface ImportBalanceEffectSummaryItem {
  targetType: 'bank_account' | 'credit_card' | 'cash';
  targetId?: string;
  targetName: string;
  netAmount: number;
  transactionCount: number;
}

export interface ImportBatchRecord {
  id: string;
  userId: string;
  batchCode: string;
  originalFilename: string;
  fileFormat: ImportFileFormat;
  fileSizeBytes: number;
  defaultTransactionType: 'income' | 'expense' | 'mixed';
  transactionTypes: Array<'income' | 'expense'>;
  worksheetNames: string[];
  totalRowsDetected: number;
  individualTransactionsDetected: number;
  summaryRowsExcluded: number;
  pendingRowsSkipped: number;
  importedCount: number;
  skippedDuplicateCount: number;
  invalidCount: number;
  excludedByUserCount: number;
  pastTransactionCount: number;
  normalTransactionCount: number;
  totalImportedAmount: number;
  totalPastAmount: number;
  totalNormalAmount: number;
  status: ImportBatchStatus;
  failureReason?: string;
  atomicityMode?: 'mongodb_transaction' | 'compensating_rollback';
  balanceEffectsSummary: ImportBalanceEffectSummaryItem[];
  importedAt: string;
  deletedAt?: string;
  deletionSummary?: {
    deletedTransactionCount: number;
    pastDeletedCount: number;
    normalDeletedCount: number;
    reversedTargets: string[];
  };
  sourceMetadata?: {
    detectedLayout?: string;
    salaryRowsImported?: number;
    notes?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ImportCommitResponse {
  batch: ImportBatchRecord;
  alreadyProcessed: boolean;
  importedCount: number;
  pastTransactionCount: number;
  normalTransactionCount: number;
  skippedDuplicateCount: number;
  invalidCount: number;
  excludedByUserCount: number;
  pendingRowsSkipped: number;
  totalImportedAmount: number;
  balanceEffectsSummary: ImportBalanceEffectSummaryItem[];
}

export interface ImportBatchDeletionDependency {
  transactionId: string;
  title: string;
  amount: number;
  date: string;
  reason: string;
  dependencyType:
    | 'linked_refund'
    | 'investment_contribution'
    | 'investment_payout'
    | 'emi_occurrence'
    | 'recurring_occurrence'
    | 'chit_collection'
    | 'cash_adjustment'
    | 'edited_after_import';
  blocking: boolean;
}

export interface ImportBatchDeletionPreview {
  batch: ImportBatchRecord;
  transactionCount: number;
  pastTransactionCount: number;
  normalTransactionCount: number;
  estimatedReversals: ImportBalanceEffectSummaryItem[];
  blockingDependencies: ImportBatchDeletionDependency[];
  editedTransactions: ImportBatchDeletionDependency[];
  canDelete: boolean;
}






