import { app } from "./app";
import { env } from "./config/env";
import { connectDatabase, disconnectDatabase } from "./config/database";
import { seedDefaultCategories } from "./models/Category";
import { initializeLegacyRefundClassifications } from "./services/refund";
import { backfillAllHistoricalEmiExpenses } from "./services/emi-schedule";
import { runGlobalNotificationScheduler } from "./services/notification-scheduler";

const startServer = async () => {
  console.log(
    `🚀 [Server] Initializing M12 Expense Tracker API in ${env.NODE_ENV} mode...`,
  );

  // Attempt database connection
  await connectDatabase();

  // Ensure all default categories (including EMI) are seeded
  await seedDefaultCategories().catch((err) => {
    console.error("⚠️ [Database] Failed to verify default categories:", err);
  });

  // Ensure legacy refund transactions have explicit classification defaults
  await initializeLegacyRefundClassifications().catch((err) => {
    console.error("⚠️ [Database] Failed to verify refund classifications:", err);
  });

  // Ensure historical EMI installments have past-recorded expense transactions
  await backfillAllHistoricalEmiExpenses().catch((err) => {
    console.error("⚠️ [Database] Failed to backfill historical EMI transactions:", err);
  });

  const server = app.listen(env.PORT, () => {
    console.log(
      `🌐 [Server] M12 Expense Tracker API is running on http://localhost:${env.PORT}`,
    );
    console.log(
      `🩺 [Server] Health check available at http://localhost:${env.PORT}/api/health`,
    );
  });

  // Periodic background scheduler for due/overdue notifications (15m interval, skipped in test mode)
  let notificationTimer: NodeJS.Timeout | null = null;
  let initialBootTimer: NodeJS.Timeout | null = null;
  if (env.NODE_ENV !== "test") {
    initialBootTimer = setTimeout(() => {
      runGlobalNotificationScheduler().catch((err) => {
        console.error("⚠️ [NotificationScheduler] Initial sync error:", err);
      });
    }, 10000);

    notificationTimer = setInterval(() => {
      runGlobalNotificationScheduler().catch((err) => {
        console.error("⚠️ [NotificationScheduler] Periodic sync error:", err);
      });
    }, 15 * 60 * 1000);
  }

  const shutdown = async (signal: string) => {
    console.log(
      `\n🛑 [Server] Received ${signal}. Starting graceful shutdown...`,
    );
    if (initialBootTimer) clearTimeout(initialBootTimer);
    if (notificationTimer) clearInterval(notificationTimer);
    server.close(async () => {
      console.log("🚪 [Server] HTTP server closed");
      await disconnectDatabase();
      console.log("🏁 [Server] Graceful shutdown completed. Exiting.");
      process.exit(0);
    });

    // Force close after 10 seconds if hanging
    setTimeout(() => {
      console.error("⚠️  [Server] Forced shutdown after timeout");
      process.exit(1);
    }, 10000);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
};

startServer().catch((err) => {
  console.error("🔥 [Server] Fatal server startup failure:", err);
  process.exit(1);
});
