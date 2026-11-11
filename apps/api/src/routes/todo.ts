import { Router } from 'express';
import {
  listTodoLists,
  createTodoList,
  getTodoListDetails,
  updateTodoList,
  deleteTodoList,
  listTodoTasks,
  createTodoTask,
  updateTodoTask,
  deleteTodoTask,
  toggleTodoTaskCompletion,
  reorderTodoTasks,
  getMyDayTasks,
  getUpcomingTasks,
  getCompletedTasks,
  getTodoSummary,
} from '../controllers/todo';
import { authenticate } from '../middleware/auth';
import { asyncHandler } from '../middleware/async-handler';

export const todoRouter = Router();

todoRouter.use(authenticate);

// Aggregated & View endpoints (must precede parameterized routes)
todoRouter.get('/summary', asyncHandler(getTodoSummary));
todoRouter.get('/my-day', asyncHandler(getMyDayTasks));
todoRouter.get('/upcoming', asyncHandler(getUpcomingTasks));
todoRouter.get('/completed', asyncHandler(getCompletedTasks));

// Lists endpoints
todoRouter.get('/lists', asyncHandler(listTodoLists));
todoRouter.post('/lists', asyncHandler(createTodoList));
todoRouter.get('/lists/:id', asyncHandler(getTodoListDetails));
todoRouter.patch('/lists/:id', asyncHandler(updateTodoList));
todoRouter.delete('/lists/:id', asyncHandler(deleteTodoList));

// Tasks endpoints
todoRouter.get('/tasks', asyncHandler(listTodoTasks));
todoRouter.post('/tasks', asyncHandler(createTodoTask));
todoRouter.patch('/tasks/reorder', asyncHandler(reorderTodoTasks));
todoRouter.patch('/tasks/:id', asyncHandler(updateTodoTask));
todoRouter.delete('/tasks/:id', asyncHandler(deleteTodoTask));
todoRouter.patch('/tasks/:id/toggle', asyncHandler(toggleTodoTaskCompletion));
