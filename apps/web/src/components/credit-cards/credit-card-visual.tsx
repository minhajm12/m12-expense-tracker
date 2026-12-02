'use client';

import React from 'react';
import { Wifi } from 'lucide-react';
import { CreditCard, CreditCardNetwork } from '@finora/shared';
import { cn } from '@/lib/utils';

type CardVisualVariant = 'obsidian' | 'violet' | 'graphite';

const CARD_VARIANTS: Record<
  CardVisualVariant,
  {
    surface: string;
    highlightArc: string;
    glowOrbPrimary: string;
    glowOrbSecondary: string;
    bankText: string;
    border: string;
  }
> = {
  obsidian: {
    surface: 'bg-gradient-to-br from-[#0d0d12] via-[#060609] to-[#130d21]',
    highlightArc: 'from-white/[0.08] via-purple-400/[0.06] to-transparent',
    glowOrbPrimary: 'bg-purple-600/20',
    glowOrbSecondary: 'bg-white/[0.05]',
    bankText: 'text-purple-300',
    border: 'border-white/15',
  },
  violet: {
    surface: 'bg-gradient-to-br from-[#231142] via-[#120926] to-[#08070d]',
    highlightArc: 'from-purple-300/[0.12] via-white/[0.05] to-transparent',
    glowOrbPrimary: 'bg-purple-400/20',
    glowOrbSecondary: 'bg-purple-300/10',
    bankText: 'text-purple-200',
    border: 'border-purple-400/25',
  },
  graphite: {
    surface: 'bg-gradient-to-br from-[#17171f] via-[#0b0b10] to-[#1c132b]',
    highlightArc: 'from-white/[0.10] via-slate-300/[0.04] to-transparent',
    glowOrbPrimary: 'bg-purple-500/15',
    glowOrbSecondary: 'bg-slate-300/10',
    bankText: 'text-slate-200',
    border: 'border-white/15',
  },
};

const VARIANT_ORDER: CardVisualVariant[] = ['obsidian', 'violet', 'graphite'];

function getDeterministicVariant(cardId: string, fallbackIndex = 0): CardVisualVariant {
  if (!cardId) return VARIANT_ORDER[fallbackIndex % VARIANT_ORDER.length];
  let hash = 0;
  for (let i = 0; i < cardId.length; i += 1) {
    hash = (hash * 31 + cardId.charCodeAt(i)) >>> 0;
  }
  return VARIANT_ORDER[(hash + fallbackIndex) % VARIANT_ORDER.length];
}

function EmvChip({ subtle = false }: { subtle?: boolean }) {
  return (
    <div
      className={cn(
        'relative h-7 w-10 rounded-[6px] border shadow-inner overflow-hidden shrink-0',
        subtle
          ? 'bg-gradient-to-br from-slate-200 via-slate-300 to-slate-400 border-white/40'
          : 'bg-gradient-to-br from-zinc-200 via-zinc-300 to-zinc-500 border-white/40'
      )}
      aria-hidden="true"
    >
      <div className="absolute inset-[3px] rounded-[3px] border border-black/25 grid grid-cols-3 grid-rows-3 gap-[1px]">
        <div className="border-r border-b border-black/20" />
        <div className="border-r border-b border-black/20" />
        <div className="border-b border-black/20" />
        <div className="border-r border-b border-black/20" />
        <div className="border-r border-b border-black/20 bg-black/[0.06]" />
        <div className="border-b border-black/20" />
        <div className="border-r border-black/20" />
        <div className="border-r border-black/20" />
        <div />
      </div>
    </div>
  );
}

function NetworkBrandMark({ network }: { network: CreditCardNetwork | string }) {
  const norm = String(network || '').toLowerCase();

  if (norm === CreditCardNetwork.VISA || norm === 'visa') {
    return (
      <span
        className="font-sans font-extrabold italic tracking-tight text-white/95 text-lg leading-none select-none drop-shadow-sm"
        aria-label="Visa"
      >
        VISA
      </span>
    );
  }

  if (norm === CreditCardNetwork.MASTERCARD || norm === 'mastercard') {
    return (
      <div className="flex items-center select-none" aria-label="Mastercard">
        <span className="h-5 w-5 rounded-full bg-[#EB001B]/90 inline-block shadow-sm" />
        <span className="h-5 w-5 rounded-full bg-[#F79E1B]/85 -ml-2 inline-block shadow-sm" />
      </div>
    );
  }

  if (norm === CreditCardNetwork.RUPAY || norm === 'rupay') {
    return (
      <span
        className="font-sans font-bold italic tracking-tight text-white/95 text-sm leading-none select-none"
        aria-label="RuPay"
      >
        Ru<span className="text-purple-300">Pay</span>
      </span>
    );
  }

  if (norm === CreditCardNetwork.AMEX || norm === 'amex') {
    return (
      <span
        className="rounded border border-white/30 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-widest text-white uppercase select-none"
        aria-label="American Express"
      >
        AMEX
      </span>
    );
  }

  return (
    <span className="rounded border border-white/25 bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-white/90 uppercase select-none">
      {network}
    </span>
  );
}

export interface CreditCardVisualProps {
  card: CreditCard;
  cardholderName?: string | null;
  variantIndex?: number;
  size?: 'sm' | 'lg';
  className?: string;
  onClick?: () => void;
}

export function CreditCardVisual({
  card,
  cardholderName,
  variantIndex = 0,
  size = 'sm',
  className,
  onClick,
}: CreditCardVisualProps) {
  const variantKey = getDeterministicVariant(card.id, variantIndex);
  const styles = CARD_VARIANTS[variantKey];
  const last4 = card.lastFourDigits ? card.lastFourDigits.slice(-4) : '••••';
  const holderDisplay = (cardholderName || card.cardNickname || 'M12 Cardholder').trim();

  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={cn(
        'relative overflow-hidden rounded-2xl text-white border shadow-lg transition-all duration-200 select-none',
        'aspect-[1.6/1] min-h-[175px] w-full flex flex-col justify-between',
        size === 'lg' ? 'p-5 sm:p-6' : 'p-4 xsm:p-5',
        styles.surface,
        styles.border,
        onClick && 'cursor-pointer hover:-translate-y-0.5 hover:border-purple-400/50 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-purple-500/60',
        className
      )}
    >
      {/* Layered geometric background curve & controlled glass lighting (inspired by design references) */}
      <div
        className={cn(
          'pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full blur-2xl',
          styles.glowOrbPrimary
        )}
        aria-hidden="true"
      />
      <div
        className={cn(
          'pointer-events-none absolute -left-10 -bottom-12 h-36 w-36 rounded-full blur-xl',
          styles.glowOrbSecondary
        )}
        aria-hidden="true"
      />
      <div
        className={cn(
          'pointer-events-none absolute -right-10 -top-24 h-56 w-72 rounded-[100%] bg-gradient-to-b opacity-80',
          styles.highlightArc
        )}
        aria-hidden="true"
      />
      {/* Subtle concentric precision curves */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.12]"
        viewBox="0 0 400 250"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <circle cx="340" cy="40" r="110" fill="none" stroke="white" strokeWidth="0.7" />
        <circle cx="340" cy="40" r="145" fill="none" stroke="white" strokeWidth="0.6" />
        <circle cx="340" cy="40" r="180" fill="none" stroke="white" strokeWidth="0.5" />
      </svg>

      {/* Top Section: Issuing Bank / Card Name & Contactless Indicator */}
      <div className="relative z-10 flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className={cn('text-[10px] font-semibold uppercase tracking-[0.18em] truncate', styles.bankText)}>
            {card.issuingBank}
          </p>
          <h3
            className={cn(
              'font-bold tracking-tight text-white truncate mt-0.5',
              size === 'lg' ? 'text-base sm:text-lg' : 'text-sm xsm:text-base'
            )}
          >
            {card.cardNickname}
          </h3>
        </div>

        <div className="flex items-center gap-2 shrink-0 pt-0.5">
          <Wifi className="h-4 w-4 rotate-90 text-white/65" aria-hidden="true" />
        </div>
      </div>

      {/* Middle Section: EMV Chip + Technical Embossed Card Number */}
      <div className="relative z-10 space-y-2.5 my-auto py-1">
        <div className="flex items-center justify-between gap-3">
          <EmvChip subtle={variantKey === 'graphite'} />
          <span className="text-[10px] uppercase tracking-[0.16em] text-white/45 font-mono">
            Closes {card.billingCycleClosingDay}th
          </span>
        </div>

        <p
          className={cn(
            'card-number-embossed text-white/95 whitespace-nowrap tracking-[0.09em] xsm:tracking-[0.13em]',
            size === 'lg'
              ? 'text-[14px] xsm:text-[18px] sm:text-[20px]'
              : 'text-[13px] xsm:text-[16px] sm:text-[18px]'
          )}
          aria-label={`Card ending in ${last4}`}
        >
          •••• &nbsp;•••• &nbsp;•••• &nbsp;{last4}
        </p>
      </div>

      {/* Bottom Section: Cardholder Name & Network Brand Mark */}
      <div className="relative z-10 flex items-end justify-between gap-3 pt-1">
        <div className="min-w-0 flex-1">
          <span className="text-[8px] uppercase tracking-[0.2em] text-white/45 block leading-none mb-1">
            Card Holder
          </span>
          <p className="text-[11px] xsm:text-xs uppercase tracking-[0.14em] font-medium text-white/85 truncate">
            {holderDisplay}
          </p>
        </div>

        <div className="shrink-0">
          <NetworkBrandMark network={card.network} />
        </div>
      </div>
    </div>
  );
}
