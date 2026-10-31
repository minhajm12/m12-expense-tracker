import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import { cleanupOrphanedEmiTransactions } from '../services/emi-schedule';

// Load root .env
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
if (!process.env.MONGODB_URI) {
  dotenv.config({ path: 'F:/Website/Expense Tracker/.env' });
}

async function run() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('❌ [Migration] Missing MONGODB_URI environment variable');
    process.exit(1);
  }

  console.log('🔌 [Migration] Connecting to MongoDB...');
  await mongoose.connect(uri, {
    dbName: process.env.MONGODB_DB_NAME || 'finora',
  });
  console.log('✅ [Migration] Connected successfully.');

  console.log('🔍 [Migration] Scanning for orphaned EMI transactions...');
  const result = await cleanupOrphanedEmiTransactions();

  console.log('====================================================');
  console.log('📊 ORPHANED EMI RECONCILIATION REPORT');
  console.log('====================================================');
  console.log(`• Total candidate transactions checked: ${result.totalChecked}`);
  console.log(`• Orphaned transactions identified:    ${result.orphansFound}`);
  console.log(`• Orphaned transactions deleted:       ${result.orphansDeleted}`);
  console.log(`• Completed EMI transactions preserved:${result.completedPreservedCount}`);
  console.log(`• Ambiguous transactions skipped:      ${result.ambiguousSkippedCount}`);
  if (result.deletedTransactionIds.length > 0) {
    console.log(`• Deleted Transaction IDs: ${result.deletedTransactionIds.join(', ')}`);
  }
  if (result.affectedAccountIds.length > 0) {
    console.log(`• Recomputed Account Balances for IDs: ${result.affectedAccountIds.join(', ')}`);
  }
  console.log('====================================================');
  console.log('✅ [Migration] Cleanup process finished.');

  await mongoose.disconnect();
  process.exit(0);
}

run().catch((err) => {
  console.error('❌ [Migration] Error during orphaned EMI cleanup:', err);
  process.exit(1);
});
