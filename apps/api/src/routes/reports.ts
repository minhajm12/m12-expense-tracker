import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import {
  getReports,
  exportTransactionsCsv,
  getMonthlyIncomeReport,
  getMonthlyExpensesReport,
  getIncomeCategories,
  updateIncomeCategories,
  getExpenseCategories,
  updateExpenseCategories,
  getIncomeTrends,
  getExpenseTrends,
  getCategoryTrends,
} from '../controllers/reports';

export const reportsRouter = Router();

reportsRouter.use(authenticate);

reportsRouter.get('/', getReports);
reportsRouter.get('/export-csv', exportTransactionsCsv);
reportsRouter.get('/income-summary', getMonthlyIncomeReport);
reportsRouter.get('/monthly-income', getMonthlyIncomeReport);
reportsRouter.get('/expenses-summary', getMonthlyExpensesReport);
reportsRouter.get('/monthly-expenses', getMonthlyExpensesReport);
reportsRouter.get('/income-categories', getIncomeCategories);
reportsRouter.put('/income-categories', updateIncomeCategories);
reportsRouter.patch('/income-categories', updateIncomeCategories);
reportsRouter.get('/expense-categories', getExpenseCategories);
reportsRouter.put('/expense-categories', updateExpenseCategories);
reportsRouter.patch('/expense-categories', updateExpenseCategories);
reportsRouter.get('/income-trends', getIncomeTrends);
reportsRouter.get('/expense-trends', getExpenseTrends);
reportsRouter.get('/category-trends', getCategoryTrends);
