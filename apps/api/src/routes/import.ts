import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { asyncHandler } from '../middleware/async-handler';
import {
  analyzeImportSession,
  commitImport,
  deleteImportBatch,
  getImportBatch,
  listImportBatches,
  parseSpreadsheet,
  previewDeleteImportBatch,
  recheckDuplicates,
  spreadsheetUploadMiddleware,
} from '../controllers/import';

export const importRouter = Router();

importRouter.use(authenticate);

importRouter.post('/parse', spreadsheetUploadMiddleware, asyncHandler(parseSpreadsheet));
importRouter.post('/analyze', asyncHandler(analyzeImportSession));
importRouter.post('/check-duplicates', asyncHandler(recheckDuplicates));
importRouter.post('/commit', asyncHandler(commitImport));
importRouter.get('/batches', asyncHandler(listImportBatches));
importRouter.get('/batches/:batchId', asyncHandler(getImportBatch));
importRouter.get('/batches/:batchId/deletion-preview', asyncHandler(previewDeleteImportBatch));
importRouter.delete('/batches/:batchId', asyncHandler(deleteImportBatch));
