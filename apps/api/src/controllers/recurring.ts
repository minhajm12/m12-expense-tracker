import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { RecurringTransaction } from '../models/RecurringTransaction';
import { RecurringOccurrence } from '../models/RecurringOccurrence';
import { Transaction } from '../models/Transaction';
import { BankAccount } from '../models/BankAccount';
import { CreditCard } from '../models/CreditCard';
import {
  createRecurringSchema,
  updateRecurringSchema,
  TransactionType,
  TransactionStatus,
  RecurringFrequency,
  CustomFrequencyUnit,
  CUSTOM_FREQUENCY_BOUNDS,
  PaymentMethod,
  PaymentChannel,
  computeNextRecurringDate,
  getRecurringOccurrenceKey,
  isSubMonthlyRecurring,
  toCents,
  fromCents,
  safeSubtract,
  parseDateInput,
} from '@finora/shared';
import { AppError } from '../utils/api-response';
import {
  recalculateAccountBalance,
  recalculateCreditCardOutstanding,
  calculatePersonalCashInHand,
} from '../services/financial';

export function getCycleKey(dateInput: Date | string = new Date(), timeZone: string = 'Asia/Kolkata'): string {
  const d = new Date(dateInput);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  });
  return formatter.format(d);
}

function validateCustomFrequencyFields(
  frequency: RecurringFrequency,
  customIntervalValue?: number | null,
  customIntervalUnit?: CustomFrequencyUnit | string | null
): void {
  if (frequency !== RecurringFrequency.CUSTOM) return;
  if (
    !customIntervalUnit ||
    !Object.values(CustomFrequencyUnit).includes(customIntervalUnit as CustomFrequencyUnit)
  ) {
    throw new AppError(
      'Custom frequency unit (days, weeks, or months) is required',
      400,
      'INVALID_CUSTOM_FREQUENCY_UNIT'
    );
  }
  const unit = customIntervalUnit as CustomFrequencyUnit;
  const bounds = CUSTOM_FREQUENCY_BOUNDS[unit];
  if (
    typeof customIntervalValue !== 'number' ||
    !Number.isInteger(customIntervalValue) ||
    customIntervalValue < bounds.min ||
    customIntervalValue > bounds.max
  ) {
    throw new AppError(
      `Custom interval for ${unit} must be a whole number between ${bounds.min} and ${bounds.max}`,
      400,
      'INVALID_CUSTOM_FREQUENCY_VALUE'
    );
  }
}

export const getRecurringRules = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const rules = await RecurringTransaction.find({ userId })
      .sort({ nextExecutionDate: 1 })
      .lean();

    const currentMonthKey = getCycleKey(new Date(), 'Asia/Kolkata');
    const ruleIds = rules.map((r) => r._id);
    const ruleCycleKeys = Array.from(
      new Set(
        rules.map((r) =>
          getRecurringOccurrenceKey(r.nextExecutionDate, r.frequency, r.customIntervalUnit, 'Asia/Kolkata')
        )
      )
    );

    const occurrences =
      ruleIds.length > 0
        ? await RecurringOccurrence.find({
            userId,
            recurringRuleId: { $in: ruleIds },
            $or: [
              { occurrenceKey: currentMonthKey },
              { occurrenceKey: { $in: ruleCycleKeys } },
            ],
          })
            .select('recurringRuleId occurrenceKey status transactionId')
            .lean()
        : [];

    const occMapByRuleAndKey = new Map<string, any>();
    for (const occ of occurrences) {
      occMapByRuleAndKey.set(`${occ.recurringRuleId.toString()}:${occ.occurrenceKey}`, occ);
    }

    const rulesData = rules.map((r: any) => {
      const obj: any = {
        ...r,
        id: r._id.toString(),
        userId: r.userId.toString(),
        accountId: r.accountId ? r.accountId.toString() : undefined,
        creditCardId: r.creditCardId ? r.creditCardId.toString() : undefined,
        destinationAccountId: r.destinationAccountId
          ? r.destinationAccountId.toString()
          : undefined,
      };
      delete obj._id;
      delete obj.__v;
      const isSubMonthly = isSubMonthlyRecurring(r.frequency, r.customIntervalUnit);
      const activeKey = isSubMonthly
        ? getRecurringOccurrenceKey(r.nextExecutionDate, r.frequency, r.customIntervalUnit, 'Asia/Kolkata')
        : currentMonthKey;
      const occ = occMapByRuleAndKey.get(`${r._id.toString()}:${activeKey}`);
      const isLogged = occ?.status === 'LOGGED';
      const isSkipped = occ?.status === 'SKIPPED';
      obj.isLoggedForCurrentMonth = isLogged;
      obj.isSkippedForCurrentMonth = isSkipped;
      obj.currentMonthCycleKey = activeKey;
      obj.currentMonthOccurrenceStatus = occ?.status || 'DUE';
      obj.currentMonthTransactionId = occ?.transactionId ? occ.transactionId.toString() : undefined;
      return obj;
    });

    res.status(200).json({
      success: true,
      data: rulesData,
    });
  } catch (err) {
    next(err);
  }
};

export const getRecurringRuleById = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid recurring rule ID', 400, 'INVALID_ID');
    }

    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const rule = await RecurringTransaction.findOne({ _id: id, userId });

    if (!rule) {
      throw new AppError('Recurring schedule not found', 404, 'NOT_FOUND');
    }

    res.status(200).json({
      success: true,
      data: rule,
    });
  } catch (err) {
    next(err);
  }
};

export const createRecurringRule = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const validatedData = createRecurringSchema.parse(req.body);
    const userId = new mongoose.Types.ObjectId(req.user!._id);

    validateCustomFrequencyFields(
      validatedData.frequency,
      validatedData.customIntervalValue,
      validatedData.customIntervalUnit
    );

    const rule = await RecurringTransaction.create({
      userId,
      title: validatedData.title,
      amount: validatedData.amount,
      type: validatedData.type,
      category: validatedData.category,
      frequency: validatedData.frequency,
      customIntervalValue:
        validatedData.frequency === RecurringFrequency.CUSTOM
          ? validatedData.customIntervalValue ?? undefined
          : undefined,
      customIntervalUnit:
        validatedData.frequency === RecurringFrequency.CUSTOM
          ? validatedData.customIntervalUnit ?? undefined
          : undefined,
      paymentMethod: validatedData.paymentMethod,
      paymentChannel: validatedData.paymentChannel,
      accountId:
        validatedData.paymentMethod === PaymentMethod.CREDIT_CARD ||
        validatedData.paymentMethod === PaymentMethod.CASH
          ? undefined
          : validatedData.accountId
          ? new mongoose.Types.ObjectId(validatedData.accountId)
          : undefined,
      creditCardId:
        validatedData.paymentMethod === PaymentMethod.CREDIT_CARD && validatedData.creditCardId
          ? new mongoose.Types.ObjectId(validatedData.creditCardId)
          : undefined,
      startDate: validatedData.startDate ? parseDateInput(validatedData.startDate) : undefined,
      endDate: validatedData.endDate ? parseDateInput(validatedData.endDate) : undefined,
      nextExecutionDate: parseDateInput(validatedData.nextExecutionDate),
      notes: validatedData.notes,
      isActive: validatedData.isActive ?? true,
      status: validatedData.status ?? 'active',
      isFlexibleDate: validatedData.isFlexibleDate ?? false,
    });

    const initialCycleKey = getRecurringOccurrenceKey(
      rule.nextExecutionDate,
      rule.frequency,
      rule.customIntervalUnit,
      'Asia/Kolkata'
    );
    await RecurringOccurrence.findOneAndUpdate(
      { recurringRuleId: rule._id, occurrenceKey: initialCycleKey },
      {
        $setOnInsert: {
          userId,
          recurringRuleId: rule._id,
          occurrenceKey: initialCycleKey,
          scheduledDate: rule.nextExecutionDate,
          status: 'DUE',
          originalAmount: rule.amount,
        },
      },
      { upsert: true }
    );

    res.status(201).json({
      success: true,
      data: rule,
      message: 'Recurring schedule created successfully',
    });
  } catch (err) {
    next(err);
  }
};

export const updateRecurringRule = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid recurring rule ID', 400, 'INVALID_ID');
    }

    const validatedData = updateRecurringSchema.parse(req.body);
    const userId = new mongoose.Types.ObjectId(req.user!._id);

    const existingRule = await RecurringTransaction.findOne({ _id: id, userId });
    if (!existingRule) {
      throw new AppError('Recurring schedule not found', 404, 'NOT_FOUND');
    }

    const previousCycleKey = getRecurringOccurrenceKey(
      existingRule.nextExecutionDate,
      existingRule.frequency,
      existingRule.customIntervalUnit,
      'Asia/Kolkata'
    );

    const effectiveFrequency = validatedData.frequency ?? existingRule.frequency;
    const effectiveIntervalValue =
      effectiveFrequency === RecurringFrequency.CUSTOM
        ? validatedData.customIntervalValue !== undefined
          ? validatedData.customIntervalValue
          : existingRule.customIntervalValue
        : undefined;
    const effectiveIntervalUnit =
      effectiveFrequency === RecurringFrequency.CUSTOM
        ? validatedData.customIntervalUnit !== undefined
          ? validatedData.customIntervalUnit
          : existingRule.customIntervalUnit
        : undefined;

    validateCustomFrequencyFields(effectiveFrequency, effectiveIntervalValue, effectiveIntervalUnit);

    // Determine effective payment method and clean up mutually exclusive account/card links
    const effectivePaymentMethod = validatedData.paymentMethod ?? existingRule.paymentMethod;
    const updateFields: Record<string, any> = {};
    const unsetFields: Record<string, 1> = {};

    if (validatedData.title !== undefined) updateFields.title = validatedData.title;
    if (validatedData.amount !== undefined) updateFields.amount = validatedData.amount;
    if (validatedData.type !== undefined) updateFields.type = validatedData.type;
    if (validatedData.category !== undefined) updateFields.category = validatedData.category;
    if (validatedData.frequency !== undefined) updateFields.frequency = validatedData.frequency;
    if (effectiveFrequency === RecurringFrequency.CUSTOM) {
      updateFields.customIntervalValue = effectiveIntervalValue;
      updateFields.customIntervalUnit = effectiveIntervalUnit;
    } else if (validatedData.frequency !== undefined) {
      unsetFields.customIntervalValue = 1;
      unsetFields.customIntervalUnit = 1;
    }
    if (validatedData.paymentMethod !== undefined) updateFields.paymentMethod = validatedData.paymentMethod;
    if (validatedData.paymentChannel !== undefined) updateFields.paymentChannel = validatedData.paymentChannel;

    if (effectivePaymentMethod === PaymentMethod.CREDIT_CARD) {
      unsetFields.accountId = 1;
      if (validatedData.creditCardId !== undefined) {
        if (validatedData.creditCardId) {
          updateFields.creditCardId = new mongoose.Types.ObjectId(validatedData.creditCardId);
        } else {
          unsetFields.creditCardId = 1;
        }
      }
    } else if (effectivePaymentMethod === PaymentMethod.CASH) {
      unsetFields.creditCardId = 1;
      if (validatedData.accountId === null || validatedData.accountId === '') {
        unsetFields.accountId = 1;
      } else if (validatedData.accountId !== undefined) {
        updateFields.accountId = new mongoose.Types.ObjectId(validatedData.accountId);
      } else {
        unsetFields.accountId = 1;
      }
    } else {
      unsetFields.creditCardId = 1;
      if (validatedData.accountId !== undefined) {
        if (validatedData.accountId) {
          updateFields.accountId = new mongoose.Types.ObjectId(validatedData.accountId);
        } else {
          unsetFields.accountId = 1;
        }
      }
    }

    if (validatedData.startDate !== undefined) {
      if (validatedData.startDate) {
        updateFields.startDate = parseDateInput(validatedData.startDate);
      } else {
        unsetFields.startDate = 1;
      }
    }
    if (validatedData.endDate !== undefined) {
      if (validatedData.endDate) {
        updateFields.endDate = parseDateInput(validatedData.endDate);
      } else {
        unsetFields.endDate = 1;
      }
    }
    if (validatedData.nextExecutionDate !== undefined) {
      updateFields.nextExecutionDate = parseDateInput(validatedData.nextExecutionDate);
    }
    if (validatedData.notes !== undefined) updateFields.notes = validatedData.notes;
    if (validatedData.isFlexibleDate !== undefined) {
      updateFields.isFlexibleDate = validatedData.isFlexibleDate;
    }

    if (validatedData.isActive !== undefined) {
      updateFields.isActive = validatedData.isActive;
    }
    if (validatedData.status !== undefined) {
      updateFields.status = validatedData.status;
      if (validatedData.status === 'completed' || validatedData.status === 'cancelled') {
        updateFields.isActive = false;
      } else if (validatedData.status === 'active' && validatedData.isActive === undefined) {
        updateFields.isActive = true;
      }
    }

    const updateOp: Record<string, any> = {};
    if (Object.keys(updateFields).length > 0) updateOp.$set = updateFields;
    if (Object.keys(unsetFields).length > 0) updateOp.$unset = unsetFields;

    const rule = await RecurringTransaction.findOneAndUpdate(
      { _id: id, userId },
      updateOp,
      { new: true }
    );

    if (!rule) {
      throw new AppError('Recurring schedule not found', 404, 'NOT_FOUND');
    }

    // Safely synchronize unfulfilled DUE occurrences ONLY (never touch LOGGED/SKIPPED or historical Transactions)
    const nextCycleKey = getRecurringOccurrenceKey(
      rule.nextExecutionDate,
      rule.frequency,
      rule.customIntervalUnit,
      'Asia/Kolkata'
    );
    const isStopped = rule.status === 'completed' || rule.status === 'cancelled';

    if (isStopped) {
      await RecurringOccurrence.deleteMany({
        recurringRuleId: rule._id,
        userId,
        status: 'DUE',
      });
    } else if (rule.isActive) {
      if (previousCycleKey !== nextCycleKey) {
        await RecurringOccurrence.deleteOne({
          recurringRuleId: rule._id,
          userId,
          occurrenceKey: previousCycleKey,
          status: 'DUE',
        });
      }

      // If an unfulfilled DUE occurrence already exists for nextCycleKey, sync scheduledDate/originalAmount
      const updatedDue = await RecurringOccurrence.findOneAndUpdate(
        {
          recurringRuleId: rule._id,
          userId,
          occurrenceKey: nextCycleKey,
          status: 'DUE',
        },
        {
          $set: {
            scheduledDate: rule.nextExecutionDate,
            originalAmount: rule.amount,
          },
        }
      );

      if (!updatedDue) {
        await RecurringOccurrence.findOneAndUpdate(
          { recurringRuleId: rule._id, occurrenceKey: nextCycleKey },
          {
            $setOnInsert: {
              userId,
              recurringRuleId: rule._id,
              occurrenceKey: nextCycleKey,
              scheduledDate: rule.nextExecutionDate,
              status: 'DUE',
              originalAmount: rule.amount,
            },
          },
          { upsert: true }
        );
      }
    }

    res.status(200).json({
      success: true,
      data: rule,
      message: 'Recurring schedule updated successfully',
    });
  } catch (err) {
    next(err);
  }
};

export const deleteRecurringRule = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid recurring rule ID', 400, 'INVALID_ID');
    }

    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const rule = await RecurringTransaction.findOneAndDelete({ _id: id, userId });

    if (!rule) {
      throw new AppError('Recurring schedule not found', 404, 'NOT_FOUND');
    }

    // Clean up occurrences for this rule
    await RecurringOccurrence.deleteMany({ recurringRuleId: id, userId });

    res.status(200).json({
      success: true,
      message: 'Recurring schedule deleted successfully',
    });
  } catch (err) {
    next(err);
  }
};

export const executeRecurringRule = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid recurring rule ID', 400, 'INVALID_ID');
    }

    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const rule = await RecurringTransaction.findOne({ _id: id, userId });

    if (!rule) {
      throw new AppError('Recurring schedule not found', 404, 'NOT_FOUND');
    }

    // Determine target cycleKey (e.g. "2026-10" in Asia/Kolkata)
    const {
      occurrenceKey,
      actualAmount,
      discountType,
      discountAmount,
      discountNotes,
      updateFutureAmount,
      futureAmount,
      paymentMethod,
      paymentChannel,
      accountId,
      creditCardId,
      updateFuturePaymentSettings,
      updateDefaultPaymentSettings,
    } = req.body || {};

    const cycleKey =
      occurrenceKey ||
      getRecurringOccurrenceKey(
        rule.nextExecutionDate,
        rule.frequency,
        rule.customIntervalUnit,
        'Asia/Kolkata'
      );

    // 1. Check if an occurrence for this rule and cycleKey is already LOGGED
    const existingLogged = await RecurringOccurrence.findOne({
      recurringRuleId: rule._id,
      occurrenceKey: cycleKey,
      status: 'LOGGED',
    });

    if (existingLogged) {
      throw new AppError(
        `An active transaction for this recurring schedule has already been logged for ${cycleKey}.`,
        400,
        'RECURRING_OCCURRENCE_ALREADY_LOGGED'
      );
    }

    // 2. Check if a transaction for this rule & cycleKey already exists
    const existingTx = await Transaction.findOne({
      recurringRuleId: rule._id,
      occurrenceKey: cycleKey,
    });
    if (existingTx) {
      throw new AppError(
        `A transaction for this recurring schedule has already been posted for ${cycleKey}.`,
        400,
        'TRANSACTION_ALREADY_EXISTS'
      );
    }

    // Determine actual amount to post and discount audit data
    const originalAmount = rule.amount;
    const finalAmount =
      typeof actualAmount === 'number' && actualAmount > 0 ? actualAmount : rule.amount;
    const calculatedDiscount =
      typeof discountAmount === 'number' && discountAmount >= 0
        ? discountAmount
        : originalAmount > finalAmount
        ? safeSubtract(originalAmount, finalAmount)
        : 0;

    // Dynamically resolve payment method and destination account/card
    const effectivePaymentMethod = (paymentMethod || rule.paymentMethod) as PaymentMethod;
    let effectiveAccountId: mongoose.Types.ObjectId | undefined = undefined;
    let effectiveCreditCardId: mongoose.Types.ObjectId | undefined = undefined;
    let effectivePaymentChannel = paymentChannel || rule.paymentChannel || PaymentChannel.ONLINE;

    if (effectivePaymentMethod === PaymentMethod.CREDIT_CARD) {
      const cardId = creditCardId || (rule.creditCardId ? rule.creditCardId.toString() : undefined);
      if (!cardId) {
        throw new AppError('Credit card is required when paying with Credit Card', 400, 'CREDIT_CARD_REQUIRED');
      }
      effectiveCreditCardId = new mongoose.Types.ObjectId(cardId);
      effectiveAccountId = undefined;
      effectivePaymentChannel = paymentChannel || PaymentChannel.ONLINE;
    } else if (effectivePaymentMethod === PaymentMethod.CASH) {
      effectiveAccountId = undefined;
      effectiveCreditCardId = undefined;
      effectivePaymentChannel = PaymentChannel.OFFLINE;
    } else {
      // Bank / UPI / Net Banking / Debit Card
      const accId = accountId || (rule.accountId ? rule.accountId.toString() : undefined);
      if (!accId) {
        throw new AppError('Bank account is required when paying with UPI / Bank Account', 400, 'ACCOUNT_REQUIRED');
      }
      effectiveAccountId = new mongoose.Types.ObjectId(accId);
      effectiveCreditCardId = undefined;
      if (effectivePaymentMethod === PaymentMethod.UPI) {
        effectivePaymentChannel = paymentChannel || PaymentChannel.ONLINE;
      }
    }

    const combinedNotes = [
      `Recurring ${rule.frequency} execution: ${rule.notes || ''}`.trim(),
      discountNotes ? `Offer/Discount: ${discountNotes}` : null,
      calculatedDiscount > 0 ? `(Configured: ₹${originalAmount}, Discount: ₹${calculatedDiscount})` : null,
    ]
      .filter(Boolean)
      .join(' | ');

    // 3. Create the actual manual transaction linked to this recurring schedule
    const tx = await Transaction.create({
      userId,
      title: rule.title,
      amount: finalAmount,
      originalAmount,
      discountAmount: calculatedDiscount,
      discountType: discountType || (calculatedDiscount > 0 ? 'custom' : 'none'),
      discountNotes: discountNotes || undefined,
      type: rule.type,
      category: rule.category,
      paymentMethod: effectivePaymentMethod,
      paymentChannel: effectivePaymentChannel,
      accountId: effectiveAccountId,
      creditCardId: effectiveCreditCardId,
      destinationAccountId: rule.destinationAccountId,
      recurringRuleId: rule._id,
      occurrenceKey: cycleKey,
      date: new Date(),
      status: TransactionStatus.COMPLETED,
      notes: combinedNotes,
    });

    // 4. Mark or upsert RecurringOccurrence as LOGGED with full discount and payment audit metadata
    await RecurringOccurrence.findOneAndUpdate(
      { recurringRuleId: rule._id, occurrenceKey: cycleKey },
      {
        $set: {
          userId,
          recurringRuleId: rule._id,
          occurrenceKey: cycleKey,
          scheduledDate: rule.nextExecutionDate,
          status: 'LOGGED',
          transactionId: tx._id,
          loggedAt: new Date(),
          originalAmount,
          actualAmount: finalAmount,
          discountAmount: calculatedDiscount,
          discountType: discountType || (calculatedDiscount > 0 ? 'custom' : 'none'),
          discountNotes: discountNotes || undefined,
          paymentMethod: effectivePaymentMethod,
          paymentChannel: effectivePaymentChannel,
          accountId: effectiveAccountId,
          creditCardId: effectiveCreditCardId,
        },
      },
      { upsert: true, new: true }
    );

    // 5. Authoritatively update balances using decimal-safe accounting services
    if (effectiveAccountId) {
      await recalculateAccountBalance(effectiveAccountId, userId);
    }
    if (rule.destinationAccountId) {
      await recalculateAccountBalance(rule.destinationAccountId, userId);
    }
    if (effectiveCreditCardId) {
      await recalculateCreditCardOutstanding(effectiveCreditCardId, userId);
    }
    if (effectivePaymentMethod === PaymentMethod.CASH) {
      await calculatePersonalCashInHand(userId);
    }

    // 6. Advance the nextExecutionDate and optionally update rule defaults for future occurrences
    const nextDate = computeNextRecurringDate(
      rule.nextExecutionDate,
      rule.frequency,
      rule.customIntervalValue,
      rule.customIntervalUnit,
      'Asia/Kolkata'
    );
    rule.lastExecutedAt = new Date();
    rule.nextExecutionDate = nextDate;
    if (updateFutureAmount && typeof futureAmount === 'number' && futureAmount > 0) {
      rule.amount = futureAmount;
    }

    const shouldUpdateFuturePaymentSettings = Boolean(updateFuturePaymentSettings || updateDefaultPaymentSettings);
    if (shouldUpdateFuturePaymentSettings) {
      rule.paymentMethod = effectivePaymentMethod;
      rule.paymentChannel = effectivePaymentChannel;
      rule.accountId = effectiveAccountId;
      rule.creditCardId = effectiveCreditCardId;
    }

    const reachedEndDate = Boolean(rule.endDate && nextDate.getTime() > new Date(rule.endDate).getTime());
    if (reachedEndDate) {
      rule.status = 'completed';
      rule.isActive = false;
    }

    await rule.save();

    // 7. Ensure next occurrence exists in DUE status (unless schedule has ended)
    if (!reachedEndDate) {
      const nextCycleKey = getRecurringOccurrenceKey(
        nextDate,
        rule.frequency,
        rule.customIntervalUnit,
        'Asia/Kolkata'
      );
      await RecurringOccurrence.findOneAndUpdate(
        { recurringRuleId: rule._id, occurrenceKey: nextCycleKey },
        {
          $setOnInsert: {
            userId,
            recurringRuleId: rule._id,
            occurrenceKey: nextCycleKey,
            scheduledDate: nextDate,
            status: 'DUE',
            originalAmount: rule.amount,
          },
        },
        { upsert: true }
      );
    }

    res.status(200).json({
      success: true,
      data: {
        transaction: tx,
        recurringRule: rule,
      },
      message: 'Recurring transaction executed and posted successfully',
    });
  } catch (err) {
    next(err);
  }
};

export const skipRecurringOccurrence = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid recurring rule ID', 400, 'INVALID_ID');
    }

    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const rule = await RecurringTransaction.findOne({ _id: id, userId });

    if (!rule) {
      throw new AppError('Recurring schedule not found', 404, 'NOT_FOUND');
    }

    const { occurrenceKey } = req.body || {};
    const cycleKey =
      occurrenceKey ||
      getRecurringOccurrenceKey(
        rule.nextExecutionDate,
        rule.frequency,
        rule.customIntervalUnit,
        'Asia/Kolkata'
      );

    // Check if an occurrence for this rule and cycleKey is already LOGGED
    const existingLogged = await RecurringOccurrence.findOne({
      recurringRuleId: rule._id,
      occurrenceKey: cycleKey,
      status: 'LOGGED',
    });

    if (existingLogged) {
      throw new AppError(
        `Cannot skip an installment that has already been logged/paid for ${cycleKey}.`,
        400,
        'CANNOT_SKIP_PAID_OCCURRENCE'
      );
    }

    // Mark as SKIPPED
    const skippedOccurrence = await RecurringOccurrence.findOneAndUpdate(
      { recurringRuleId: rule._id, occurrenceKey: cycleKey },
      {
        $set: {
          userId,
          recurringRuleId: rule._id,
          occurrenceKey: cycleKey,
          scheduledDate: rule.nextExecutionDate,
          status: 'SKIPPED',
          originalAmount: rule.amount,
        },
      },
      { upsert: true, new: true }
    );

    // Advance rule.nextExecutionDate to next cycle if the cycleKey matches rule's current nextExecutionDate
    const currentRuleCycleKey = getRecurringOccurrenceKey(
      rule.nextExecutionDate,
      rule.frequency,
      rule.customIntervalUnit,
      'Asia/Kolkata'
    );
    if (cycleKey === currentRuleCycleKey) {
      const nextDate = computeNextRecurringDate(
        rule.nextExecutionDate,
        rule.frequency,
        rule.customIntervalValue,
        rule.customIntervalUnit,
        'Asia/Kolkata'
      );
      rule.nextExecutionDate = nextDate;
      const reachedEndDate = Boolean(rule.endDate && nextDate.getTime() > new Date(rule.endDate).getTime());
      if (reachedEndDate) {
        rule.status = 'completed';
        rule.isActive = false;
      }
      await rule.save();

      // Ensure next cycle occurrence exists as DUE (unless past endDate)
      if (!reachedEndDate) {
        const nextCycleKey = getRecurringOccurrenceKey(
          nextDate,
          rule.frequency,
          rule.customIntervalUnit,
          'Asia/Kolkata'
        );
        await RecurringOccurrence.findOneAndUpdate(
          { recurringRuleId: rule._id, occurrenceKey: nextCycleKey },
          {
            $setOnInsert: {
              userId,
              recurringRuleId: rule._id,
              occurrenceKey: nextCycleKey,
              scheduledDate: nextDate,
              status: 'DUE',
              originalAmount: rule.amount,
            },
          },
          { upsert: true }
        );
      }
    }

    res.status(200).json({
      success: true,
      data: {
        occurrence: skippedOccurrence,
        recurringRule: rule,
      },
      message: 'Recurring payment skipped for this month. No balance has been debited.',
    });
  } catch (err) {
    next(err);
  }
};

export const completeRecurringRule = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid recurring rule ID', 400, 'INVALID_ID');
    }

    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const rule = await RecurringTransaction.findOneAndUpdate(
      { _id: id, userId },
      {
        $set: {
          status: 'completed',
          isActive: false,
        },
      },
      { new: true }
    );

    if (!rule) {
      throw new AppError('Recurring schedule not found', 404, 'NOT_FOUND');
    }

    // Clean up future unfulfilled DUE occurrences for this rule so they don't appear in upcoming payments
    await RecurringOccurrence.deleteMany({
      recurringRuleId: rule._id,
      userId,
      status: 'DUE',
    });

    res.status(200).json({
      success: true,
      data: rule,
      message: 'Recurring schedule marked as completed.',
    });
  } catch (err) {
    next(err);
  }
};

export const cancelRecurringRule = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid recurring rule ID', 400, 'INVALID_ID');
    }

    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const rule = await RecurringTransaction.findOneAndUpdate(
      { _id: id, userId },
      {
        $set: {
          status: 'cancelled',
          isActive: false,
        },
      },
      { new: true }
    );

    if (!rule) {
      throw new AppError('Recurring schedule not found', 404, 'NOT_FOUND');
    }

    // Clean up future unfulfilled DUE occurrences for this rule so they don't appear in upcoming payments
    await RecurringOccurrence.deleteMany({
      recurringRuleId: rule._id,
      userId,
      status: 'DUE',
    });

    res.status(200).json({
      success: true,
      data: rule,
      message: 'Recurring schedule cancelled successfully.',
    });
  } catch (err) {
    next(err);
  }
};
