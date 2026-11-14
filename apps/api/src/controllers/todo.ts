import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { TodoList } from '../models/TodoList';
import { TodoTask } from '../models/TodoTask';
import { TodoTaskCompletion } from '../models/TodoTaskCompletion';
import {
  createTodoListSchema,
  updateTodoListSchema,
  createTodoTaskSchema,
  updateTodoTaskSchema,
  toggleTodoTaskSchema,
  reorderTodoTasksSchema,
} from '@finora/shared';
import {
  APP_TIMEZONE,
  formatDateToInput,
  getLocalDateParts,
  parseDateInput,
} from '@finora/shared';

/**
 * Returns the current date formatted as 'YYYY-MM-DD' in Asia/Kolkata
 */
function getTodayDateStr(timeZone: string = APP_TIMEZONE): string {
  return formatDateToInput(new Date(), timeZone);
}

/**
 * Returns the integer day of week (0=Sun, 1=Mon, ..., 6=Sat) in Asia/Kolkata
 */
function getDayOfWeek(date: Date = new Date(), timeZone: string = APP_TIMEZONE): number {
  const parts = getLocalDateParts(date, timeZone);
  // Construct date at UTC noon with year, month-1, day to avoid timezone shifts
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0));
  return d.getUTCDay();
}

// ==========================================
// LISTS CONTROLLERS
// ==========================================

export async function listTodoLists(req: Request, res: Response) {
  const userId = req.user!.id;
  const todayStr = getTodayDateStr();

  const [lists, tasks, todayCompletions] = await Promise.all([
    TodoList.find({ userId }).sort({ position: 1, createdAt: 1 }).lean(),
    TodoTask.find({ userId, isActive: true }).select('listId taskType isCompleted recurrence recurrenceDays').lean(),
    TodoTaskCompletion.find({ userId, scheduledDate: todayStr }).select('taskId').lean(),
  ]);

  const completionTaskIdSet = new Set(todayCompletions.map((c) => c.taskId.toString()));

  // Aggregate stats per list
  const listStatsMap = new Map<string, { total: number; completed: number }>();
  for (const list of lists) {
    listStatsMap.set(list._id.toString(), { total: 0, completed: 0 });
  }

  for (const task of tasks) {
    const listId = task.listId.toString();
    const stats = listStatsMap.get(listId);
    if (!stats) continue;

    stats.total += 1;
    if (task.taskType === 'one_time') {
      if (task.isCompleted) {
        stats.completed += 1;
      }
    } else {
      // Recurring task: completed if in today's completions
      if (completionTaskIdSet.has(task._id.toString())) {
        stats.completed += 1;
      }
    }
  }

  const result = lists.map((list) => {
    const stats = listStatsMap.get(list._id.toString()) || { total: 0, completed: 0 };
    const pending = Math.max(0, stats.total - stats.completed);
    const completionPercentage = stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0;

    return {
      id: list._id.toString(),
      userId: list.userId.toString(),
      name: list.name,
      description: list.description || '',
      icon: list.icon || 'list',
      color: list.color || 'zinc',
      listType: list.listType,
      position: list.position,
      totalTaskCount: stats.total,
      completedTaskCount: stats.completed,
      pendingTaskCount: pending,
      completionPercentage,
      createdAt: list.createdAt.toISOString(),
      updatedAt: list.updatedAt.toISOString(),
    };
  });

  return res.status(200).json({
    success: true,
    data: result,
  });
}

export async function createTodoList(req: Request, res: Response) {
  const userId = req.user!.id;
  const parsed = createTodoListSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.errors[0]?.message || 'Invalid input' },
    });
  }

  const { name, description, icon, color, listType } = parsed.data;

  // Case-insensitive duplicate check for same user
  const existing = await TodoList.findOne({
    userId,
    name: { $regex: new RegExp(`^${name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
  });

  if (existing) {
    return res.status(400).json({
      success: false,
      error: { code: 'DUPLICATE_NAME', message: 'A list with this name already exists' },
    });
  }

  const lastList = await TodoList.findOne({ userId }).sort({ position: -1 }).select('position');
  const position = lastList ? lastList.position + 1 : 0;

  const newList = await TodoList.create({
    userId,
    name: name.trim(),
    description: description?.trim() || '',
    icon: icon || 'list',
    color: color || 'zinc',
    listType: listType || 'standard',
    position,
  });

  return res.status(201).json({
    success: true,
    data: {
      id: newList._id.toString(),
      userId: newList.userId.toString(),
      name: newList.name,
      description: newList.description,
      icon: newList.icon,
      color: newList.color,
      listType: newList.listType,
      position: newList.position,
      totalTaskCount: 0,
      completedTaskCount: 0,
      pendingTaskCount: 0,
      completionPercentage: 0,
      createdAt: newList.createdAt.toISOString(),
      updatedAt: newList.updatedAt.toISOString(),
    },
  });
}

export async function getTodoListDetails(req: Request, res: Response) {
  const userId = req.user!.id;
  const { id } = req.params;
  const todayStr = getTodayDateStr();

  const list = await TodoList.findOne({ _id: id, userId }).lean();
  if (!list) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'List not found' },
    });
  }

  const [tasks, todayCompletions] = await Promise.all([
    TodoTask.find({ listId: id, userId, isActive: true }).sort({ position: 1, createdAt: 1 }).lean(),
    TodoTaskCompletion.find({ userId, scheduledDate: todayStr }).select('taskId').lean(),
  ]);

  const completionTaskIdSet = new Set(todayCompletions.map((c) => c.taskId.toString()));

  let completedCount = 0;
  const enrichedTasks = tasks.map((task) => {
    let isTaskCompleted = false;
    if (task.taskType === 'one_time') {
      isTaskCompleted = task.isCompleted;
    } else {
      isTaskCompleted = completionTaskIdSet.has(task._id.toString());
    }

    if (isTaskCompleted) completedCount += 1;

    return {
      id: task._id.toString(),
      userId: task.userId.toString(),
      listId: task.listId.toString(),
      listName: list.name,
      listIcon: list.icon,
      listColor: list.color,
      listType: list.listType,
      title: task.title,
      description: task.description || '',
      priority: task.priority,
      dueDate: task.dueDate ? task.dueDate.toISOString() : null,
      taskType: task.taskType,
      recurrence: task.recurrence,
      recurrenceDays: task.recurrenceDays || [],
      isActive: task.isActive,
      isCompleted: isTaskCompleted,
      completedAt: task.completedAt ? task.completedAt.toISOString() : null,
      scheduledDate: todayStr,
      position: task.position,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    };
  });

  const total = tasks.length;
  const pending = Math.max(0, total - completedCount);
  const completionPercentage = total > 0 ? Math.round((completedCount / total) * 100) : 0;

  return res.status(200).json({
    success: true,
    data: {
      list: {
        id: list._id.toString(),
        userId: list.userId.toString(),
        name: list.name,
        description: list.description || '',
        icon: list.icon || 'list',
        color: list.color || 'zinc',
        listType: list.listType,
        position: list.position,
        totalTaskCount: total,
        completedTaskCount: completedCount,
        pendingTaskCount: pending,
        completionPercentage,
        createdAt: list.createdAt.toISOString(),
        updatedAt: list.updatedAt.toISOString(),
      },
      tasks: enrichedTasks,
    },
  });
}

export async function updateTodoList(req: Request, res: Response) {
  const userId = req.user!.id;
  const { id } = req.params;

  const parsed = updateTodoListSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.errors[0]?.message || 'Invalid input' },
    });
  }

  const existing = await TodoList.findOne({ _id: id, userId });
  if (!existing) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'List not found' },
    });
  }

  if (parsed.data.name && parsed.data.name.trim() !== existing.name) {
    const duplicate = await TodoList.findOne({
      userId,
      _id: { $ne: id },
      name: { $regex: new RegExp(`^${parsed.data.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
    });

    if (duplicate) {
      return res.status(400).json({
        success: false,
        error: { code: 'DUPLICATE_NAME', message: 'A list with this name already exists' },
      });
    }
    existing.name = parsed.data.name.trim();
  }

  if (parsed.data.description !== undefined) existing.description = parsed.data.description?.trim() || '';
  if (parsed.data.icon !== undefined) existing.icon = parsed.data.icon || 'list';
  if (parsed.data.color !== undefined) existing.color = parsed.data.color || 'zinc';
  if (parsed.data.listType !== undefined) existing.listType = parsed.data.listType;
  if (parsed.data.position !== undefined) existing.position = parsed.data.position;

  await existing.save();

  return res.status(200).json({
    success: true,
    data: {
      id: existing._id.toString(),
      userId: existing.userId.toString(),
      name: existing.name,
      description: existing.description,
      icon: existing.icon,
      color: existing.color,
      listType: existing.listType,
      position: existing.position,
      createdAt: existing.createdAt.toISOString(),
      updatedAt: existing.updatedAt.toISOString(),
    },
  });
}

export async function deleteTodoList(req: Request, res: Response) {
  const userId = req.user!.id;
  const { id } = req.params;

  const list = await TodoList.findOne({ _id: id, userId });
  if (!list) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'List not found' },
    });
  }

  // Find all tasks belonging to this list
  const tasks = await TodoTask.find({ listId: id, userId }).select('_id');
  const taskIds = tasks.map((t) => t._id);

  // Safely delete completions, tasks, and list without leaving orphans
  await Promise.all([
    TodoTaskCompletion.deleteMany({ taskId: { $in: taskIds } }),
    TodoTask.deleteMany({ listId: id, userId }),
    TodoList.deleteOne({ _id: id, userId }),
  ]);

  return res.status(200).json({
    success: true,
    message: 'List and associated tasks deleted successfully',
  });
}

// ==========================================
// TASKS CONTROLLERS
// ==========================================

export async function listTodoTasks(req: Request, res: Response) {
  const userId = req.user!.id;
  const { listId } = req.query;
  const todayStr = getTodayDateStr();

  const filter: any = { userId, isActive: true };
  if (listId && typeof listId === 'string') {
    filter.listId = listId;
  }

  const [tasks, lists, todayCompletions] = await Promise.all([
    TodoTask.find(filter).sort({ position: 1, createdAt: 1 }).lean(),
    TodoList.find({ userId }).select('_id name icon color listType').lean(),
    TodoTaskCompletion.find({ userId, scheduledDate: todayStr }).select('taskId').lean(),
  ]);

  const listMap = new Map(lists.map((l) => [l._id.toString(), l]));
  const completionTaskIdSet = new Set(todayCompletions.map((c) => c.taskId.toString()));

  const result = tasks.map((task) => {
    const list = listMap.get(task.listId.toString());
    let isTaskCompleted = false;
    if (task.taskType === 'one_time') {
      isTaskCompleted = task.isCompleted;
    } else {
      isTaskCompleted = completionTaskIdSet.has(task._id.toString());
    }

    return {
      id: task._id.toString(),
      userId: task.userId.toString(),
      listId: task.listId.toString(),
      listName: list?.name || '',
      listIcon: list?.icon || 'list',
      listColor: list?.color || 'zinc',
      listType: list?.listType || 'standard',
      title: task.title,
      description: task.description || '',
      priority: task.priority,
      dueDate: task.dueDate ? task.dueDate.toISOString() : null,
      taskType: task.taskType,
      recurrence: task.recurrence,
      recurrenceDays: task.recurrenceDays || [],
      isActive: task.isActive,
      isCompleted: isTaskCompleted,
      completedAt: task.completedAt ? task.completedAt.toISOString() : null,
      scheduledDate: todayStr,
      position: task.position,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    };
  });

  return res.status(200).json({
    success: true,
    data: result,
  });
}

export async function createTodoTask(req: Request, res: Response) {
  const userId = req.user!.id;
  const parsed = createTodoTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.errors[0]?.message || 'Invalid input' },
    });
  }

  const { listId, title, description, priority, dueDate, taskType, recurrence, recurrenceDays } = parsed.data;

  // Validate list exists and belongs to user
  const list = await TodoList.findOne({ _id: listId, userId });
  if (!list) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Target list not found' },
    });
  }

  const lastTask = await TodoTask.findOne({ listId, userId }).sort({ position: -1 }).select('position');
  const position = lastTask ? lastTask.position + 1 : 0;

  const actualRecurrence = recurrence || 'none';
  const actualTaskType = actualRecurrence !== 'none' ? 'recurring' : (taskType || 'one_time');
  const parsedDueDate = dueDate ? parseDateInput(dueDate) : null;

  const newTask = await TodoTask.create({
    userId,
    listId,
    title: title.trim(),
    description: description?.trim() || '',
    priority: priority || 'none',
    dueDate: parsedDueDate,
    taskType: actualTaskType,
    recurrence: actualRecurrence,
    recurrenceDays: actualRecurrence === 'weekly' ? recurrenceDays || [] : [],
    position,
  });

  return res.status(201).json({
    success: true,
    data: {
      id: newTask._id.toString(),
      userId: newTask.userId.toString(),
      listId: newTask.listId.toString(),
      listName: list.name,
      listIcon: list.icon,
      listColor: list.color,
      listType: list.listType,
      title: newTask.title,
      description: newTask.description,
      priority: newTask.priority,
      dueDate: newTask.dueDate ? newTask.dueDate.toISOString() : null,
      taskType: newTask.taskType,
      recurrence: newTask.recurrence,
      recurrenceDays: newTask.recurrenceDays,
      isActive: newTask.isActive,
      isCompleted: false,
      completedAt: null,
      scheduledDate: getTodayDateStr(),
      position: newTask.position,
      createdAt: newTask.createdAt.toISOString(),
      updatedAt: newTask.updatedAt.toISOString(),
    },
  });
}

export async function updateTodoTask(req: Request, res: Response) {
  const userId = req.user!.id;
  const { id } = req.params;

  const parsed = updateTodoTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.errors[0]?.message || 'Invalid input' },
    });
  }

  const task = await TodoTask.findOne({ _id: id, userId });
  if (!task) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Task not found' },
    });
  }

  if (parsed.data.listId && parsed.data.listId !== task.listId.toString()) {
    const list = await TodoList.findOne({ _id: parsed.data.listId, userId });
    if (!list) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Destination list not found' },
      });
    }
    task.listId = list._id;
  }

  if (parsed.data.title !== undefined) task.title = parsed.data.title.trim();
  if (parsed.data.description !== undefined) task.description = parsed.data.description?.trim() || '';
  if (parsed.data.priority !== undefined) task.priority = parsed.data.priority;
  if (parsed.data.dueDate !== undefined) {
    task.dueDate = parsed.data.dueDate ? parseDateInput(parsed.data.dueDate) : null;
  }
  if (parsed.data.recurrence !== undefined) {
    task.recurrence = parsed.data.recurrence;
    task.taskType = parsed.data.recurrence !== 'none' ? 'recurring' : 'one_time';
  }
  if (parsed.data.recurrenceDays !== undefined) {
    task.recurrenceDays = parsed.data.recurrenceDays;
  }
  if (parsed.data.isActive !== undefined) task.isActive = parsed.data.isActive;
  if (parsed.data.isCompleted !== undefined && task.taskType === 'one_time') {
    task.isCompleted = parsed.data.isCompleted;
    task.completedAt = parsed.data.isCompleted ? new Date() : null;
  }
  if (parsed.data.position !== undefined) task.position = parsed.data.position;

  await task.save();

  const list = await TodoList.findById(task.listId).lean();

  return res.status(200).json({
    success: true,
    data: {
      id: task._id.toString(),
      userId: task.userId.toString(),
      listId: task.listId.toString(),
      listName: list?.name || '',
      listIcon: list?.icon || 'list',
      listColor: list?.color || 'zinc',
      listType: list?.listType || 'standard',
      title: task.title,
      description: task.description,
      priority: task.priority,
      dueDate: task.dueDate ? task.dueDate.toISOString() : null,
      taskType: task.taskType,
      recurrence: task.recurrence,
      recurrenceDays: task.recurrenceDays,
      isActive: task.isActive,
      isCompleted: task.isCompleted,
      completedAt: task.completedAt ? task.completedAt.toISOString() : null,
      position: task.position,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    },
  });
}

export async function deleteTodoTask(req: Request, res: Response) {
  const userId = req.user!.id;
  const { id } = req.params;

  const task = await TodoTask.findOne({ _id: id, userId });
  if (!task) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Task not found' },
    });
  }

  // Cascade delete completion records
  await Promise.all([
    TodoTaskCompletion.deleteMany({ taskId: id, userId }),
    TodoTask.deleteOne({ _id: id, userId }),
  ]);

  return res.status(200).json({
    success: true,
    message: 'Task deleted successfully',
  });
}

export async function toggleTodoTaskCompletion(req: Request, res: Response) {
  const userId = req.user!.id;
  const { id } = req.params;

  const parsed = toggleTodoTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.errors[0]?.message || 'Invalid input' },
    });
  }

  const task = await TodoTask.findOne({ _id: id, userId });
  if (!task) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Task not found' },
    });
  }

  const targetDateStr = parsed.data?.scheduledDate || getTodayDateStr();

  if (task.taskType === 'one_time') {
    const nextCompleted =
      typeof parsed.data?.completed === 'boolean' ? parsed.data.completed : !task.isCompleted;

    task.isCompleted = nextCompleted;
    task.completedAt = nextCompleted ? new Date() : null;
    await task.save();

    if (nextCompleted) {
      await TodoTaskCompletion.findOneAndUpdate(
        { taskId: task._id, scheduledDate: targetDateStr },
        {
          userId,
          taskId: task._id,
          scheduledDate: targetDateStr,
          completedAt: new Date(),
        },
        { upsert: true }
      );
    } else {
      await TodoTaskCompletion.deleteOne({ taskId: task._id, scheduledDate: targetDateStr });
    }

    return res.status(200).json({
      success: true,
      data: {
        id: task._id.toString(),
        isCompleted: nextCompleted,
        completedAt: task.completedAt ? task.completedAt.toISOString() : null,
        scheduledDate: targetDateStr,
      },
    });
  } else {
    // Recurring Task: completion state is derived from TodoTaskCompletion for the scheduledDate
    const existingCompletion = await TodoTaskCompletion.findOne({
      taskId: task._id,
      scheduledDate: targetDateStr,
    });

    const nextCompleted =
      typeof parsed.data?.completed === 'boolean' ? parsed.data.completed : !existingCompletion;

    if (nextCompleted) {
      await TodoTaskCompletion.findOneAndUpdate(
        { taskId: task._id, scheduledDate: targetDateStr },
        {
          userId,
          taskId: task._id,
          scheduledDate: targetDateStr,
          completedAt: new Date(),
        },
        { upsert: true }
      );
    } else {
      await TodoTaskCompletion.deleteOne({ taskId: task._id, scheduledDate: targetDateStr });
    }

    return res.status(200).json({
      success: true,
      data: {
        id: task._id.toString(),
        isCompleted: nextCompleted,
        completedAt: nextCompleted ? new Date().toISOString() : null,
        scheduledDate: targetDateStr,
      },
    });
  }
}

export async function reorderTodoTasks(req: Request, res: Response) {
  const userId = req.user!.id;
  const parsed = reorderTodoTasksSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: parsed.error.errors[0]?.message || 'Invalid input' },
    });
  }

  const { orderedTaskIds } = parsed.data;

  const updateOps = orderedTaskIds.map((taskId, index) =>
    TodoTask.updateOne({ _id: taskId, userId }, { $set: { position: index } })
  );

  await Promise.all(updateOps);

  return res.status(200).json({
    success: true,
    message: 'Tasks reordered successfully',
  });
}

// ==========================================
// VIEWS CONTROLLERS (My Day, Upcoming, Completed, Summary)
// ==========================================

export async function getMyDayTasks(req: Request, res: Response) {
  const userId = req.user!.id;
  const todayStr = getTodayDateStr();
  const dayOfWeek = getDayOfWeek();

  const [lists, tasks, todayCompletions] = await Promise.all([
    TodoList.find({ userId }).select('_id name icon color listType').lean(),
    TodoTask.find({ userId, isActive: true }).sort({ position: 1, createdAt: 1 }).lean(),
    TodoTaskCompletion.find({ userId, scheduledDate: todayStr }).select('taskId').lean(),
  ]);

  const listMap = new Map(lists.map((l) => [l._id.toString(), l]));
  const todayCompletedSet = new Set(todayCompletions.map((c) => c.taskId.toString()));

  const overdue: any[] = [];
  const today: any[] = [];
  const completedToday: any[] = [];

  for (const task of tasks) {
    const list = listMap.get(task.listId.toString());
    const isCompletedForToday =
      task.taskType === 'one_time' ? task.isCompleted : todayCompletedSet.has(task._id.toString());

    const taskDto = {
      id: task._id.toString(),
      userId: task.userId.toString(),
      listId: task.listId.toString(),
      listName: list?.name || '',
      listIcon: list?.icon || 'list',
      listColor: list?.color || 'zinc',
      listType: list?.listType || 'standard',
      title: task.title,
      description: task.description || '',
      priority: task.priority,
      dueDate: task.dueDate ? task.dueDate.toISOString() : null,
      taskType: task.taskType,
      recurrence: task.recurrence,
      recurrenceDays: task.recurrenceDays || [],
      isActive: task.isActive,
      isCompleted: isCompletedForToday,
      completedAt: task.completedAt ? task.completedAt.toISOString() : null,
      scheduledDate: todayStr,
      position: task.position,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    };

    if (isCompletedForToday) {
      completedToday.push(taskDto);
      continue;
    }

    // Pending tasks
    if (task.taskType === 'one_time') {
      if (task.dueDate) {
        const dueDateStr = formatDateToInput(task.dueDate);
        if (dueDateStr < todayStr) {
          overdue.push(taskDto);
        } else if (dueDateStr === todayStr) {
          today.push(taskDto);
        }
      }
    } else {
      // Recurring tasks
      if (task.recurrence === 'daily') {
        today.push(taskDto);
      } else if (task.recurrence === 'weekly') {
        if (task.recurrenceDays && task.recurrenceDays.includes(dayOfWeek)) {
          today.push(taskDto);
        }
      }
    }
  }

  return res.status(200).json({
    success: true,
    data: {
      date: todayStr,
      overdue,
      today,
      completedToday,
    },
  });
}

export async function getUpcomingTasks(req: Request, res: Response) {
  const userId = req.user!.id;
  const todayStr = getTodayDateStr();

  const [lists, tasks] = await Promise.all([
    TodoList.find({ userId }).select('_id name icon color listType').lean(),
    TodoTask.find({ userId, isActive: true }).sort({ position: 1, createdAt: 1 }).lean(),
  ]);

  const listMap = new Map(lists.map((l) => [l._id.toString(), l]));

  // Build upcoming schedule across next 14 days
  const upcomingMap = new Map<string, any[]>();
  const parts = getLocalDateParts(new Date(), APP_TIMEZONE);

  for (let offset = 1; offset <= 14; offset++) {
    const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offset, 12, 0, 0));
    const dateStr = formatDateToInput(d, APP_TIMEZONE);
    upcomingMap.set(dateStr, []);
  }

  for (const task of tasks) {
    const list = listMap.get(task.listId.toString());

    if (task.taskType === 'one_time') {
      if (task.dueDate && !task.isCompleted) {
        const dueStr = formatDateToInput(task.dueDate, APP_TIMEZONE);
        if (upcomingMap.has(dueStr)) {
          upcomingMap.get(dueStr)!.push({
            id: task._id.toString(),
            userId: task.userId.toString(),
            listId: task.listId.toString(),
            listName: list?.name || '',
            listIcon: list?.icon || 'list',
            listColor: list?.color || 'zinc',
            listType: list?.listType || 'standard',
            title: task.title,
            description: task.description || '',
            priority: task.priority,
            dueDate: task.dueDate.toISOString(),
            taskType: task.taskType,
            recurrence: task.recurrence,
            recurrenceDays: task.recurrenceDays || [],
            isActive: task.isActive,
            isCompleted: false,
            scheduledDate: dueStr,
            position: task.position,
            createdAt: task.createdAt.toISOString(),
            updatedAt: task.updatedAt.toISOString(),
          });
        }
      }
    } else {
      // Recurring tasks
      for (let offset = 1; offset <= 14; offset++) {
        const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offset, 12, 0, 0));
        const dateStr = formatDateToInput(d, APP_TIMEZONE);
        const dayOfWeek = d.getUTCDay();

        let isDue = false;
        if (task.recurrence === 'daily') isDue = true;
        if (task.recurrence === 'weekly' && task.recurrenceDays?.includes(dayOfWeek)) isDue = true;

        if (isDue && upcomingMap.has(dateStr)) {
          upcomingMap.get(dateStr)!.push({
            id: task._id.toString(),
            userId: task.userId.toString(),
            listId: task.listId.toString(),
            listName: list?.name || '',
            listIcon: list?.icon || 'list',
            listColor: list?.color || 'zinc',
            listType: list?.listType || 'standard',
            title: task.title,
            description: task.description || '',
            priority: task.priority,
            dueDate: null,
            taskType: task.taskType,
            recurrence: task.recurrence,
            recurrenceDays: task.recurrenceDays || [],
            isActive: task.isActive,
            isCompleted: false,
            scheduledDate: dateStr,
            position: task.position,
            createdAt: task.createdAt.toISOString(),
            updatedAt: task.updatedAt.toISOString(),
          });
        }
      }
    }
  }

  const upcomingGroups = Array.from(upcomingMap.entries())
    .filter(([_, list]) => list.length > 0)
    .map(([date, items]) => ({ date, tasks: items }));

  return res.status(200).json({
    success: true,
    data: {
      upcomingGroups,
    },
  });
}

export async function getCompletedTasks(req: Request, res: Response) {
  const userId = req.user!.id;
  const filter = (req.query.filter as string) || 'all'; // all, today, 7days, 30days
  const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
  const skip = (page - 1) * limit;

  const todayStr = getTodayDateStr();
  const query: any = { userId };

  if (filter === 'today') {
    query.scheduledDate = todayStr;
  } else if (filter === '7days') {
    const parts = getLocalDateParts(new Date(), APP_TIMEZONE);
    const start7 = new Date(Date.UTC(parts.year, parts.month - 1, parts.day - 7, 12, 0, 0));
    query.scheduledDate = { $gte: formatDateToInput(start7, APP_TIMEZONE) };
  } else if (filter === '30days') {
    const parts = getLocalDateParts(new Date(), APP_TIMEZONE);
    const start30 = new Date(Date.UTC(parts.year, parts.month - 1, parts.day - 30, 12, 0, 0));
    query.scheduledDate = { $gte: formatDateToInput(start30, APP_TIMEZONE) };
  }

  const [total, completions] = await Promise.all([
    TodoTaskCompletion.countDocuments(query),
    TodoTaskCompletion.find(query).sort({ completedAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const taskIds = completions.map((c) => c.taskId);
  const tasks = await TodoTask.find({ _id: { $in: taskIds } }).lean();
  const taskMap = new Map(tasks.map((t) => [t._id.toString(), t]));

  const listIds = tasks.map((t) => t.listId);
  const lists = await TodoList.find({ _id: { $in: listIds } }).lean();
  const listMap = new Map(lists.map((l) => [l._id.toString(), l]));

  const result = completions.map((c) => {
    const task = taskMap.get(c.taskId.toString());
    const list = task ? listMap.get(task.listId.toString()) : null;

    return {
      id: c._id.toString(),
      taskId: c.taskId.toString(),
      title: task?.title || 'Deleted Task',
      description: task?.description || '',
      taskType: task?.taskType || 'one_time',
      recurrence: task?.recurrence || 'none',
      listId: list?._id.toString() || '',
      listName: list?.name || 'Unknown List',
      listIcon: list?.icon || 'list',
      listColor: list?.color || 'zinc',
      scheduledDate: c.scheduledDate,
      completedAt: c.completedAt.toISOString(),
    };
  });

  return res.status(200).json({
    success: true,
    data: result,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
      hasMore: skip + completions.length < total,
    },
  });
}

export async function getTodoSummary(req: Request, res: Response) {
  const userId = req.user!.id;
  const todayStr = getTodayDateStr();
  const dayOfWeek = getDayOfWeek();

  const [listsCount, tasks, todayCompletions] = await Promise.all([
    TodoList.countDocuments({ userId }),
    TodoTask.find({ userId, isActive: true }).sort({ position: 1 }).lean(),
    TodoTaskCompletion.find({ userId, scheduledDate: todayStr }).select('taskId').lean(),
  ]);

  const todayCompletedSet = new Set(todayCompletions.map((c) => c.taskId.toString()));

  let pendingTodayCount = 0;
  let completedTodayCount = 0;
  let overdueCount = 0;
  const previewTodayTasks: any[] = [];

  for (const task of tasks) {
    const isCompletedForToday =
      task.taskType === 'one_time' ? task.isCompleted : todayCompletedSet.has(task._id.toString());

    if (isCompletedForToday) {
      completedTodayCount += 1;
      continue;
    }

    let isRelevantToday = false;
    if (task.taskType === 'one_time') {
      if (task.dueDate) {
        const dueDateStr = formatDateToInput(task.dueDate);
        if (dueDateStr < todayStr) {
          overdueCount += 1;
        } else if (dueDateStr === todayStr) {
          isRelevantToday = true;
          pendingTodayCount += 1;
        }
      }
    } else {
      if (task.recurrence === 'daily') {
        isRelevantToday = true;
        pendingTodayCount += 1;
      } else if (task.recurrence === 'weekly' && task.recurrenceDays?.includes(dayOfWeek)) {
        isRelevantToday = true;
        pendingTodayCount += 1;
      }
    }

    if (isRelevantToday && previewTodayTasks.length < 5) {
      previewTodayTasks.push({
        id: task._id.toString(),
        title: task.title,
        priority: task.priority,
        dueDate: task.dueDate ? task.dueDate.toISOString() : null,
        taskType: task.taskType,
        recurrence: task.recurrence,
        isCompleted: false,
      });
    }
  }

  return res.status(200).json({
    success: true,
    data: {
      pendingTodayCount,
      completedTodayCount,
      overdueCount,
      totalListsCount: listsCount,
      previewTodayTasks,
    },
  });
}

// ==========================================
// GROCERY LIST CONTROLLERS
// ==========================================

async function getOrCreateUserGroceryList(userId: string) {
  let list = await TodoList.findOne({
    userId,
    name: 'Grocery List',
  });
  if (!list) {
    list = await TodoList.create({
      userId,
      name: 'Grocery List',
      description: 'Manage your grocery shopping items',
      icon: 'shopping-basket',
      color: 'emerald',
      listType: 'checklist',
      position: 0,
    });
  }
  return list;
}

export async function getGroceryList(req: Request, res: Response) {
  const userId = req.user!.id;
  const groceryList = await getOrCreateUserGroceryList(userId);

  const tasks = await TodoTask.find({
    userId,
    listId: groceryList._id,
    isActive: true,
  })
    .sort({ isCompleted: 1, createdAt: -1 })
    .lean();

  const items = tasks.map((task) => ({
    id: task._id.toString(),
    name: task.title,
    quantity: task.description ? task.description : undefined,
    isPurchased: Boolean(task.isCompleted),
    purchasedAt: task.completedAt ? task.completedAt.toISOString() : null,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  }));

  const totalCount = items.length;
  const purchasedCount = items.filter((i) => i.isPurchased).length;
  const pendingCount = totalCount - purchasedCount;

  return res.status(200).json({
    success: true,
    data: {
      list: {
        id: groceryList._id.toString(),
        name: groceryList.name,
        listType: groceryList.listType,
        totalCount,
        pendingCount,
        purchasedCount,
      },
      items,
      totalCount,
      pendingCount,
      purchasedCount,
    },
  });
}

export async function addGroceryItem(req: Request, res: Response) {
  const userId = req.user!.id;
  const { name, quantity } = req.body;

  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Item name is required' },
    });
  }

  const groceryList = await getOrCreateUserGroceryList(userId);

  const task = await TodoTask.create({
    userId,
    listId: groceryList._id,
    title: name.trim(),
    description: quantity && typeof quantity === 'string' ? quantity.trim() : '',
    priority: 'none',
    taskType: 'one_time',
    recurrence: 'none',
    recurrenceDays: [],
    isActive: true,
    isCompleted: false,
    position: 0,
  });

  return res.status(201).json({
    success: true,
    data: {
      id: task._id.toString(),
      name: task.title,
      quantity: task.description ? task.description : undefined,
      isPurchased: false,
      purchasedAt: null,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    },
  });
}

export async function toggleGroceryItem(req: Request, res: Response) {
  const userId = req.user!.id;
  const { id } = req.params;
  const { isPurchased } = req.body;

  const task = await TodoTask.findOne({ _id: id, userId });
  if (!task) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Grocery item not found' },
    });
  }

  const nextPurchased = typeof isPurchased === 'boolean' ? isPurchased : !task.isCompleted;
  task.isCompleted = nextPurchased;
  task.completedAt = nextPurchased ? new Date() : null;
  await task.save();

  return res.status(200).json({
    success: true,
    data: {
      id: task._id.toString(),
      name: task.title,
      quantity: task.description ? task.description : undefined,
      isPurchased: task.isCompleted,
      purchasedAt: task.completedAt ? task.completedAt.toISOString() : null,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    },
  });
}

export async function deleteGroceryItem(req: Request, res: Response) {
  const userId = req.user!.id;
  const { id } = req.params;

  const task = await TodoTask.findOneAndDelete({ _id: id, userId });
  if (!task) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Grocery item not found' },
    });
  }

  return res.status(200).json({
    success: true,
    message: 'Grocery item removed successfully',
  });
}

export async function clearGroceryList(req: Request, res: Response) {
  const userId = req.user!.id;
  const groceryList = await TodoList.findOne({ userId, name: 'Grocery List' });

  if (groceryList) {
    await TodoTask.deleteMany({ userId, listId: groceryList._id });
  }

  return res.status(200).json({
    success: true,
    message: 'Grocery list cleared successfully',
  });
}

