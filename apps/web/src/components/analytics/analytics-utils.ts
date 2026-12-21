import { formatCurrency } from '@finora/shared';

/**
 * Restrained M12 chart color palette anchored around purple accent,
 * high-contrast neutral compatibility, and distinct category series.
 */
export const M12_CATEGORY_SERIES_COLORS = [
  '#8B5CF6', // Primary Purple
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#3B82F6', // Slate Blue
  '#EC4899', // Rose Pink
  '#06B6D4', // Cyan
  '#A78BFA', // Soft Lavender
  '#EF4444', // Crimson
  '#14B8A6', // Teal
  '#84CC16', // Lime
] as const;

export const M12_INCOME_COLORS = {
  total: '#8B5CF6', // Primary Purple accent
  active: '#10B981', // Emerald for configured active categories
  allIncoming: '#38BDF8', // Muted sky for gross inflows including refunds
  comparison: '#71717A', // Neutral zinc dashed line for previous year
};

export const M12_EXPENSE_COLORS = {
  net: '#8B5CF6', // Primary Purple accent for authoritative Net Expense
  gross: '#F43F5E', // Soft crimson for Gross Expense
  refunds: '#10B981', // Emerald for Refunds
  comparison: '#71717A', // Neutral zinc dashed line for previous year
};

/**
 * Compact Indian-number Y-axis tick formatter (₹0, ₹5k, ₹1.5L, ₹2Cr)
 */
export function formatIndianAxisTick(value: number): string {
  if (!Number.isFinite(value)) return '₹0';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 10000000) {
    const cr = abs / 10000000;
    return `${sign}₹${cr % 1 === 0 ? cr.toFixed(0) : cr.toFixed(1)}Cr`;
  }
  if (abs >= 100000) {
    const l = abs / 100000;
    return `${sign}₹${l % 1 === 0 ? l.toFixed(0) : l.toFixed(1)}L`;
  }
  if (abs >= 1000) {
    const k = abs / 1000;
    return `${sign}₹${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

export function formatRupeesWhole(value: number): string {
  if (!Number.isFinite(value)) return formatCurrency(0);
  const hasPaise = Math.abs(value % 1) > 0.001;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0,
  }).format(value);
}

/**
 * Sanitizes a category key into a CSS-variable-safe token for ChartConfig.
 */
export function toSeriesToken(prefix: string, index: number): string {
  return `${prefix}_${index}`;
}
