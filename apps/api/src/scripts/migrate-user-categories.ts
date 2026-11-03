import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Category, ensureUserCategories, SYSTEM_PROTECTED_CATEGORIES } from '../models/Category.js';
import { Transaction } from '../models/Transaction.js';

// Load root .env
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
if (!process.env.MONGODB_URI) {
  dotenv.config({ path: 'F:/Website/Expense Tracker/.env' });
}

async function migrate() {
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

  const users = await User.find({});
  console.log(`👤 [Migration] Found ${users.length} users to migrate.`);

  let totalCategoriesCreated = 0;
  let totalTransactionsLinked = 0;

  for (const user of users) {
    const userId = user._id;
    console.log(`\n➡️ Processing user: ${user.fullName} (${user.email}) - ${userId}`);

    // Ensure default categories are seeded for this user
    const countBefore = await Category.countDocuments({ userId });
    await ensureUserCategories(userId);
    const countAfter = await Category.countDocuments({ userId });
    const newlyCreated = countAfter - countBefore;
    totalCategoriesCreated += newlyCreated;
    console.log(`   Categories: ${countAfter} total (${newlyCreated} newly seeded)`);

    // Ensure protected status is set on system categories
    await Category.updateMany(
      {
        userId,
        name: { $in: ['Refunds received', 'EMI', 'Chits'] },
      },
      { $set: { isProtected: true, isEnabled: true } }
    );

    // Fetch all categories for this user
    const userCategories = await Category.find({ userId });
    const categoryMap = new Map<string, typeof userCategories[0]>();
    for (const cat of userCategories) {
      categoryMap.set(`${cat.type}:${cat.name.trim().toLowerCase()}`, cat);
      // Also map by name only for fallback
      if (!categoryMap.has(cat.name.trim().toLowerCase())) {
        categoryMap.set(cat.name.trim().toLowerCase(), cat);
      }
    }

    // Link transactions to category IDs
    const txs = await Transaction.find({ userId, categoryId: { $in: [null, undefined] } });
    let userLinked = 0;

    for (const tx of txs) {
      if (!tx.category || tx.category === 'Uncategorized') continue;
      const keyWithType = `${tx.type}:${tx.category.trim().toLowerCase()}`;
      const keyOnly = tx.category.trim().toLowerCase();

      let matchedCat = categoryMap.get(keyWithType) || categoryMap.get(keyOnly);

      if (!matchedCat) {
        // Create custom category for this unmatched transaction category
        const catType = tx.type === 'income' ? 'income' : 'expense';
        matchedCat = await Category.create({
          userId,
          name: tx.category.trim(),
          type: catType,
          icon: 'Folder',
          color: '#10b981',
          isCustom: true,
          isEnabled: true,
          isProtected: SYSTEM_PROTECTED_CATEGORIES.has(keyOnly),
        });
        categoryMap.set(keyWithType, matchedCat);
        categoryMap.set(keyOnly, matchedCat);
        totalCategoriesCreated++;
        console.log(`   Created custom category: "${tx.category}" (${catType})`);
      }

      tx.categoryId = matchedCat._id;
      await tx.save();
      userLinked++;
    }

    totalTransactionsLinked += userLinked;
    console.log(`   Linked ${userLinked} transactions to category IDs.`);
  }

  console.log('\n====================================================');
  console.log('📊 CATEGORY MIGRATION SUMMARY');
  console.log('====================================================');
  console.log(`• Users processed:              ${users.length}`);
  console.log(`• User categories created:      ${totalCategoriesCreated}`);
  console.log(`• Transactions linked to IDs:   ${totalTransactionsLinked}`);
  console.log('====================================================\n');

  await mongoose.disconnect();
}

migrate().catch((err) => {
  console.error('❌ [Migration] Error during migration:', err);
  process.exit(1);
});
