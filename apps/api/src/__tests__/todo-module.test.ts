import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { app } from '../app';
import { TodoList } from '../models/TodoList';
import { TodoTask } from '../models/TodoTask';
import { TodoTaskCompletion } from '../models/TodoTaskCompletion';
import { BankAccount } from '../models/BankAccount';
import { Transaction } from '../models/Transaction';
import { AccountType, APP_TIMEZONE, formatDateToInput, getLocalDateParts } from '@finora/shared';

describe('To-Do Module Suite', () => {
  let mongoServer: MongoMemoryServer;
  let user1Cookie: string;
  let user1Id: string;
  let user2Cookie: string;
  let user2Id: string;
  let testBankAccountId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await connectDatabase(uri);

    // Register User 1
    const reg1 = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'todouser1@example.com',
        password: 'Password123!',
        fullName: 'Todo User One',
      });
    expect(reg1.status).toBe(201);
    const cookies1 = reg1.headers['set-cookie'];
    user1Cookie = Array.isArray(cookies1) ? cookies1[0] : cookies1;
    user1Id = reg1.body.data.user.id;

    // Register User 2
    const reg2 = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'todouser2@example.com',
        password: 'Password123!',
        fullName: 'Todo User Two',
      });
    expect(reg2.status).toBe(201);
    const cookies2 = reg2.headers['set-cookie'];
    user2Cookie = Array.isArray(cookies2) ? cookies2[0] : cookies2;
    user2Id = reg2.body.data.user.id;

    // Create a bank account for User 1 to test financial regression
    const accRes = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', user1Cookie)
      .send({
        accountName: 'Todo Primary Savings',
        bankName: 'HDFC Bank',
        accountType: AccountType.SAVINGS,
        openingBalance: 100000,
        openingBalanceDate: new Date().toISOString(),
      });
    expect(accRes.status).toBe(201);
    testBankAccountId = accRes.body.data.id;
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  // ----------------------------------------------------
  // LIST CRUD & VALIDATION
  // ----------------------------------------------------
  let workListId: string;
  let groceryListId: string;

  it('1. Successfully creates standard lists and reusable checklist lists', async () => {
    const res1 = await request(app)
      .post('/api/v1/todo/lists')
      .set('Cookie', user1Cookie)
      .send({
        name: 'Work',
        description: 'Professional and office tasks',
        icon: 'briefcase',
        color: 'blue',
        listType: 'standard',
      });

    expect(res1.status).toBe(201);
    expect(res1.body.success).toBe(true);
    expect(res1.body.data.name).toBe('Work');
    expect(res1.body.data.listType).toBe('standard');
    workListId = res1.body.data.id;

    const res2 = await request(app)
      .post('/api/v1/todo/lists')
      .set('Cookie', user1Cookie)
      .send({
        name: 'Grocery',
        description: 'Weekly supermarket shopping list',
        icon: 'shopping-cart',
        color: 'emerald',
        listType: 'checklist',
      });

    expect(res2.status).toBe(201);
    expect(res2.body.data.name).toBe('Grocery');
    expect(res2.body.data.listType).toBe('checklist');
    groceryListId = res2.body.data.id;
  });

  it('2. Enforces case-insensitive duplicate list names per user', async () => {
    const res = await request(app)
      .post('/api/v1/todo/lists')
      .set('Cookie', user1Cookie)
      .send({
        name: '  work  ',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('DUPLICATE_NAME');
  });

  it('3. Updates a list and retrieves list details', async () => {
    const updateRes = await request(app)
      .patch(`/api/v1/todo/lists/${workListId}`)
      .set('Cookie', user1Cookie)
      .send({
        name: 'Work & Projects',
        description: 'Updated office tasks description',
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.name).toBe('Work & Projects');

    const detailRes = await request(app)
      .get(`/api/v1/todo/lists/${workListId}`)
      .set('Cookie', user1Cookie);

    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.list.name).toBe('Work & Projects');
    expect(detailRes.body.data.list.totalTaskCount).toBe(0);
  });

  // ----------------------------------------------------
  // TASK CRUD & ONE-TIME TASKS
  // ----------------------------------------------------
  let task1Id: string;
  let task2Id: string;

  it('4. Creates tasks via inline/dialog inputs and updates task properties', async () => {
    const todayStr = formatDateToInput(new Date(), APP_TIMEZONE);

    const res1 = await request(app)
      .post('/api/v1/todo/tasks')
      .set('Cookie', user1Cookie)
      .send({
        listId: workListId,
        title: 'Submit Q3 Tax Audit Report',
        description: 'Prepare balance sheet and audit papers',
        priority: 'high',
        dueDate: todayStr,
        taskType: 'one_time',
      });

    expect(res1.status).toBe(201);
    expect(res1.body.data.title).toBe('Submit Q3 Tax Audit Report');
    expect(res1.body.data.priority).toBe('high');
    task1Id = res1.body.data.id;

    const res2 = await request(app)
      .post('/api/v1/todo/tasks')
      .set('Cookie', user1Cookie)
      .send({
        listId: workListId,
        title: 'Review Client Contract',
        priority: 'medium',
        taskType: 'one_time',
      });

    expect(res2.status).toBe(201);
    task2Id = res2.body.data.id;

    // Check list stats updated
    const listsRes = await request(app)
      .get('/api/v1/todo/lists')
      .set('Cookie', user1Cookie);

    const workList = listsRes.body.data.find((l: any) => l.id === workListId);
    expect(workList.totalTaskCount).toBe(2);
    expect(workList.completedTaskCount).toBe(0);
    expect(workList.pendingTaskCount).toBe(2);
  });

  it('5. Toggles one-time task completion and records completion history', async () => {
    const todayStr = formatDateToInput(new Date(), APP_TIMEZONE);

    // Toggle task 1 -> completed
    const toggleRes = await request(app)
      .patch(`/api/v1/todo/tasks/${task1Id}/toggle`)
      .set('Cookie', user1Cookie)
      .send({ completed: true });

    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.data.isCompleted).toBe(true);

    // Verify completion record in DB
    const completionInDb = await TodoTaskCompletion.findOne({
      taskId: task1Id,
      scheduledDate: todayStr,
    });
    expect(completionInDb).not.toBeNull();

    // Verify stats updated
    const detailRes = await request(app)
      .get(`/api/v1/todo/lists/${workListId}`)
      .set('Cookie', user1Cookie);

    expect(detailRes.body.data.list.completedTaskCount).toBe(1);
    expect(detailRes.body.data.list.completionPercentage).toBe(50);

    // Uncomplete task 1
    const uncompleteRes = await request(app)
      .patch(`/api/v1/todo/tasks/${task1Id}/toggle`)
      .set('Cookie', user1Cookie)
      .send({ completed: false });

    expect(uncompleteRes.status).toBe(200);
    expect(uncompleteRes.body.data.isCompleted).toBe(false);

    const completionDeleted = await TodoTaskCompletion.findOne({
      taskId: task1Id,
      scheduledDate: todayStr,
    });
    expect(completionDeleted).toBeNull();
  });

  // ----------------------------------------------------
  // DAILY RECURRING TASKS
  // ----------------------------------------------------
  let dailyTaskId: string;

  it('6. Daily recurring tasks: preserves history, pending on next calendar day, no duplicate completions', async () => {
    const res = await request(app)
      .post('/api/v1/todo/tasks')
      .set('Cookie', user1Cookie)
      .send({
        listId: workListId,
        title: 'Morning 30-min Fitness',
        recurrence: 'daily',
        priority: 'high',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.taskType).toBe('recurring');
    expect(res.body.data.recurrence).toBe('daily');
    dailyTaskId = res.body.data.id;

    // Simulate completion on today: "2026-11-04"
    const todayStr = '2026-11-04';
    const completeToday = await request(app)
      .patch(`/api/v1/todo/tasks/${dailyTaskId}/toggle`)
      .set('Cookie', user1Cookie)
      .send({ completed: true, scheduledDate: todayStr });

    expect(completeToday.status).toBe(200);
    expect(completeToday.body.data.isCompleted).toBe(true);

    // Repeat completion call on same day -> must not create duplicate DB records
    const repeatComplete = await request(app)
      .patch(`/api/v1/todo/tasks/${dailyTaskId}/toggle`)
      .set('Cookie', user1Cookie)
      .send({ completed: true, scheduledDate: todayStr });

    expect(repeatComplete.status).toBe(200);
    const countCompletions = await TodoTaskCompletion.countDocuments({
      taskId: dailyTaskId,
      scheduledDate: todayStr,
    });
    expect(countCompletions).toBe(1);

    // Verify that for tomorrow "2026-11-05", task has NO completion record and is pending
    const tomorrowCompletion = await TodoTaskCompletion.findOne({
      taskId: dailyTaskId,
      scheduledDate: '2026-11-05',
    });
    expect(tomorrowCompletion).toBeNull();

    // Verify task is NOT permanently completed
    const taskDoc = await TodoTask.findById(dailyTaskId);
    expect(taskDoc?.isActive).toBe(true);
  });

  // ----------------------------------------------------
  // REUSABLE CHECKLIST (e.g. Grocery)
  // ----------------------------------------------------
  let groceryItem1Id: string;
  let groceryItem2Id: string;

  it('7. Reusable checklist: items can be checked and unchecked repeatedly without disappearing or auto-reset', async () => {
    const item1 = await request(app)
      .post('/api/v1/todo/tasks')
      .set('Cookie', user1Cookie)
      .send({
        listId: groceryListId,
        title: 'Fresh Milk 1L',
      });
    groceryItem1Id = item1.body.data.id;

    const item2 = await request(app)
      .post('/api/v1/todo/tasks')
      .set('Cookie', user1Cookie)
      .send({
        listId: groceryListId,
        title: 'Whole Wheat Bread',
      });
    groceryItem2Id = item2.body.data.id;

    // Check item 1
    const check1 = await request(app)
      .patch(`/api/v1/todo/tasks/${groceryItem1Id}/toggle`)
      .set('Cookie', user1Cookie)
      .send({ completed: true });
    expect(check1.body.data.isCompleted).toBe(true);

    // Verify Grocery list has 1 completed, 1 pending
    const listRes = await request(app)
      .get(`/api/v1/todo/lists/${groceryListId}`)
      .set('Cookie', user1Cookie);
    expect(listRes.body.data.list.completedTaskCount).toBe(1);
    expect(listRes.body.data.list.pendingTaskCount).toBe(1);

    // Next shopping trip: uncheck item 1 to reuse it
    const uncheck1 = await request(app)
      .patch(`/api/v1/todo/tasks/${groceryItem1Id}/toggle`)
      .set('Cookie', user1Cookie)
      .send({ completed: false });
    expect(uncheck1.body.data.isCompleted).toBe(false);

    // Both items remain in list as reusable items
    const recheckList = await request(app)
      .get(`/api/v1/todo/lists/${groceryListId}`)
      .set('Cookie', user1Cookie);
    expect(recheckList.body.data.tasks.length).toBe(2);
  });

  // ----------------------------------------------------
  // MY DAY, UPCOMING & COMPLETED VIEWS
  // ----------------------------------------------------
  it('8. My Day, Upcoming, and Completed views correctly aggregate tasks', async () => {
    // 1. My Day
    const myDayRes = await request(app)
      .get('/api/v1/todo/my-day')
      .set('Cookie', user1Cookie);

    expect(myDayRes.status).toBe(200);
    expect(myDayRes.body.success).toBe(true);
    expect(Array.isArray(myDayRes.body.data.today)).toBe(true);
    expect(Array.isArray(myDayRes.body.data.overdue)).toBe(true);
    expect(Array.isArray(myDayRes.body.data.completedToday)).toBe(true);

    // 2. Upcoming
    const upcomingRes = await request(app)
      .get('/api/v1/todo/upcoming')
      .set('Cookie', user1Cookie);

    expect(upcomingRes.status).toBe(200);
    expect(upcomingRes.body.success).toBe(true);
    expect(Array.isArray(upcomingRes.body.data.upcomingGroups)).toBe(true);

    // 3. Completed
    const completedRes = await request(app)
      .get('/api/v1/todo/completed?filter=all&page=1&limit=10')
      .set('Cookie', user1Cookie);

    expect(completedRes.status).toBe(200);
    expect(completedRes.body.success).toBe(true);
    expect(Array.isArray(completedRes.body.data)).toBe(true);
    expect(completedRes.body.pagination).toBeDefined();

    // 4. Summary
    const summaryRes = await request(app)
      .get('/api/v1/todo/summary')
      .set('Cookie', user1Cookie);

    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.totalListsCount).toBeGreaterThanOrEqual(2);
  });

  // ----------------------------------------------------
  // MULTI-USER ISOLATION & SECURITY
  // ----------------------------------------------------
  it('9. Enforces strict multi-user isolation across lists, tasks, and completions', async () => {
    // User 2 attempts to read User 1's list
    const crossGet = await request(app)
      .get(`/api/v1/todo/lists/${workListId}`)
      .set('Cookie', user2Cookie);
    expect(crossGet.status).toBe(404);

    // User 2 attempts to update User 1's task
    const crossUpdate = await request(app)
      .patch(`/api/v1/todo/tasks/${task1Id}`)
      .set('Cookie', user2Cookie)
      .send({ title: 'Hacked Title' });
    expect(crossUpdate.status).toBe(404);

    // User 2 attempts to delete User 1's list
    const crossDelete = await request(app)
      .delete(`/api/v1/todo/lists/${workListId}`)
      .set('Cookie', user2Cookie);
    expect(crossDelete.status).toBe(404);

    // User 2 lists should be empty
    const user2Lists = await request(app)
      .get('/api/v1/todo/lists')
      .set('Cookie', user2Cookie);
    expect(user2Lists.body.data.length).toBe(0);
  });

  // ----------------------------------------------------
  // CASCADE DELETION (NO ORPHANED RECORDS)
  // ----------------------------------------------------
  it('10. Deleting a list safely cascade-deletes all associated tasks and completion history', async () => {
    // Delete the work list
    const delRes = await request(app)
      .delete(`/api/v1/todo/lists/${workListId}`)
      .set('Cookie', user1Cookie);

    expect(delRes.status).toBe(200);

    // Verify list deleted
    const listCheck = await TodoList.findById(workListId);
    expect(listCheck).toBeNull();

    // Verify tasks deleted
    const tasksCheck = await TodoTask.find({ listId: workListId });
    expect(tasksCheck.length).toBe(0);

    // Verify completion history for those tasks deleted
    const compCheck = await TodoTaskCompletion.find({ taskId: task1Id });
    expect(compCheck.length).toBe(0);
  });

  // ----------------------------------------------------
  // FINANCIAL REGRESSION TESTS
  // ----------------------------------------------------
  it('11. To-Do actions NEVER touch bank balances, create transactions, or affect accounting', async () => {
    const initialBank = await BankAccount.findById(testBankAccountId);
    expect(initialBank?.currentBalance).toBe(100000);

    const initialTxCount = await Transaction.countDocuments({ userId: user1Id });

    // Perform multiple To-Do operations
    const listRes = await request(app)
      .post('/api/v1/todo/lists')
      .set('Cookie', user1Cookie)
      .send({ name: 'Financial Safety Test List' });

    const newListId = listRes.body.data.id;

    const taskRes = await request(app)
      .post('/api/v1/todo/tasks')
      .set('Cookie', user1Cookie)
      .send({ listId: newListId, title: 'Check bank accounts', priority: 'high' });

    const newTaskId = taskRes.body.data.id;

    await request(app)
      .patch(`/api/v1/todo/tasks/${newTaskId}/toggle`)
      .set('Cookie', user1Cookie)
      .send({ completed: true });

    await request(app)
      .delete(`/api/v1/todo/lists/${newListId}`)
      .set('Cookie', user1Cookie);

    // Verify financial data is 100% untouched
    const finalBank = await BankAccount.findById(testBankAccountId);
    expect(finalBank?.currentBalance).toBe(100000);

    const finalTxCount = await Transaction.countDocuments({ userId: user1Id });
    expect(finalTxCount).toBe(initialTxCount);
  });
});
