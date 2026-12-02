import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { User } from '../models/User';
import { testEmailOtpStore } from '../services/email';
import { PROFILE_IMAGE_BUCKET_NAME } from '../services/profile-image';

describe('Phase 2: Profile Management, GridFS Image Storage & Password Security', () => {
  let mongoServer: MongoMemoryServer;
  let userACookie: string;
  let userAId: string;
  let userBCookie: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    // Register User A
    const resA = await request(app).post('/api/v1/auth/register').send({
      email: 'profile.a@finora.test',
      password: 'Password123!',
      fullName: 'Alice Tester',
      currency: 'INR',
      requireVerification: false,
    });
    expect(resA.status).toBe(201);
    userACookie = Array.isArray(resA.headers['set-cookie'])
      ? resA.headers['set-cookie'][0]
      : resA.headers['set-cookie'];
    userAId = resA.body.data.user.id;

    // Register User B (isolation check)
    const resB = await request(app).post('/api/v1/auth/register').send({
      email: 'profile.b@finora.test',
      password: 'Password123!',
      fullName: 'Bob Tester',
      currency: 'INR',
      requireVerification: false,
    });
    expect(resB.status).toBe(201);
    userBCookie = Array.isArray(resB.headers['set-cookie'])
      ? resB.headers['set-cookie'][0]
      : resB.headers['set-cookie'];
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  it('1. Retrieves authenticated profile cleanly without leaking sensitive fields', async () => {
    const res = await request(app).get('/api/v1/auth/me').set('Cookie', userACookie);
    expect(res.status).toBe(200);
    const u = res.body.data.user;
    expect(u.email).toBe('profile.a@finora.test');
    expect(u.fullName).toBe('Alice Tester');
    expect(u.hasProfileImage).toBe(false);
    expect(u.profileImageUrl).toBeNull();
    expect(u.password).toBeUndefined();
    expect(u.tokenVersion).toBeUndefined();
    expect(u.profileImageId).toBeUndefined();
  });

  it('2. Updates fullName and phoneNumber while blocking protected privilege fields', async () => {
    const res = await request(app)
      .patch('/api/v1/auth/me')
      .set('Cookie', userACookie)
      .send({
        fullName: '  Alice Updated  ',
        phoneNumber: ' +91 9876543210 ',
        role: 'admin',
        isEmailVerified: false,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.user.fullName).toBe('Alice Updated');
    expect(res.body.data.user.phoneNumber).toBe('+91 9876543210');
    expect(res.body.data.user.role).toBe('user');
    expect(res.body.data.user.isEmailVerified).toBe(true);
  });

  it('3. Email change requires OTP verification and preserves old email until verified', async () => {
    const reqRes = await request(app)
      .post('/api/v1/auth/me/request-email-change')
      .set('Cookie', userACookie)
      .send({ newEmail: 'alice.new@finora.test' });

    expect(reqRes.status).toBe(200);
    expect(reqRes.body.data.pendingEmail).toBe('alice.new@finora.test');

    // Original email must still remain intact before verification
    const beforeVerify = await User.findById(userAId);
    expect(beforeVerify?.email).toBe('profile.a@finora.test');

    // Wrong OTP fails
    const badRes = await request(app)
      .post('/api/v1/auth/me/verify-email-change')
      .set('Cookie', userACookie)
      .send({ otp: '000000' });
    expect(badRes.status).toBe(400);

    // Valid OTP succeeds
    const otp = testEmailOtpStore.get('alice.new@finora.test');
    expect(otp).toBeDefined();
    const okRes = await request(app)
      .post('/api/v1/auth/me/verify-email-change')
      .set('Cookie', userACookie)
      .send({ otp });

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.user.email).toBe('alice.new@finora.test');
    expect(okRes.body.data.user.pendingEmail).toBeNull();
  });

  it('4. Rejects files over 3 MB and invalid/spoofed non-image files', async () => {
    // Oversized buffer > 3 MB
    const bigBuf = Buffer.alloc(3 * 1024 * 1024 + 512, 0xff);
    const bigRes = await request(app)
      .post('/api/v1/auth/profile-image')
      .set('Cookie', userACookie)
      .attach('image', bigBuf, { filename: 'huge.png', contentType: 'image/png' });
    expect(bigRes.status).toBe(400);
    expect(bigRes.body.error.code).toBe('FILE_TOO_LARGE');

    // Spoofed text claiming image/jpeg
    const fakeImg = Buffer.from('This is not a real image payload', 'utf8');
    const fakeRes = await request(app)
      .post('/api/v1/auth/profile-image')
      .set('Cookie', userACookie)
      .attach('image', fakeImg, { filename: 'spoof.jpg', contentType: 'image/jpeg' });
    expect(fakeRes.status).toBe(400);

    // SVG file rejected
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const svgRes = await request(app)
      .post('/api/v1/auth/profile-image')
      .set('Cookie', userACookie)
      .attach('image', svgBuf, { filename: 'avatar.svg', contentType: 'image/svg+xml' });
    expect(svgRes.status).toBe(400);
  });

  it('5. Uploads, streams, replaces (with orphan cleanup), and removes profile image in GridFS', async () => {
    const validPng = await sharp({
      create: { width: 800, height: 600, channels: 4, background: { r: 120, g: 40, b: 200, alpha: 1 } },
    })
      .png()
      .toBuffer();

    // Upload #1
    const upload1 = await request(app)
      .post('/api/v1/auth/profile-image')
      .set('Cookie', userACookie)
      .attach('image', validPng, { filename: 'photo1.png', contentType: 'image/png' });

    expect(upload1.status).toBe(200);
    expect(upload1.body.data.user.hasProfileImage).toBe(true);
    expect(upload1.body.data.user.profileImageUrl).toMatch(/^\/api\/v1\/auth\/profile-image\?v=\d+$/);

    const filesColl = mongoose.connection.db!.collection(`${PROFILE_IMAGE_BUCKET_NAME}.files`);
    expect(await filesColl.countDocuments({ 'metadata.userId': userAId })).toBe(1);

    // Retrieve image authenticated as User A
    const fetchImg = await request(app).get('/api/v1/auth/profile-image').set('Cookie', userACookie);
    expect(fetchImg.status).toBe(200);
    expect(fetchImg.headers['content-type']).toBe('image/webp');

    // User B does not get User A's image (User B has none -> 404)
    const fetchUserB = await request(app).get('/api/v1/auth/profile-image').set('Cookie', userBCookie);
    expect(fetchUserB.status).toBe(404);

    // Unauthenticated retrieval rejected
    const unauthImg = await request(app).get('/api/v1/auth/profile-image');
    expect(unauthImg.status).toBe(401);

    // Replace with valid JPEG
    const validJpg = await sharp({
      create: { width: 400, height: 400, channels: 3, background: { r: 20, g: 180, b: 120 } },
    })
      .jpeg()
      .toBuffer();

    const upload2 = await request(app)
      .post('/api/v1/auth/profile-image')
      .set('Cookie', userACookie)
      .attach('image', validJpg, { filename: 'photo2.jpg', contentType: 'image/jpeg' });
    expect(upload2.status).toBe(200);

    // Old GridFS file must have been cleaned up -> still exactly 1 file for User A
    expect(await filesColl.countDocuments({ 'metadata.userId': userAId })).toBe(1);

    // Delete profile image -> restores default avatar & removes GridFS file
    const delRes = await request(app).delete('/api/v1/auth/profile-image').set('Cookie', userACookie);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.user.hasProfileImage).toBe(false);
    expect(delRes.body.data.user.profileImageUrl).toBeNull();
    expect(await filesColl.countDocuments({ 'metadata.userId': userAId })).toBe(0);
  });

  it('6. Changes password securely, keeps active session alive via fresh token, and rejects wrong current password', async () => {
    const wrongRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', userACookie)
      .send({
        currentPassword: 'WrongPassword123!',
        newPassword: 'NewPassword456!',
      });
    expect(wrongRes.status).toBe(400);

    const okRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', userACookie)
      .send({
        currentPassword: 'Password123!',
        newPassword: 'NewPassword456!',
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.token).toBeDefined();

    // Update cookie with newly issued cookie/token
    const newCookie = Array.isArray(okRes.headers['set-cookie'])
      ? okRes.headers['set-cookie'][0]
      : okRes.headers['set-cookie'];

    // Verify new password works for login and old password fails
    const oldLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'alice.new@finora.test',
      password: 'Password123!',
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'alice.new@finora.test',
      password: 'NewPassword456!',
    });
    expect(newLogin.status).toBe(200);

    // Verify new session cookie from change-password remains authenticated
    const meRes = await request(app).get('/api/v1/auth/me').set('Cookie', newCookie);
    expect(meRes.status).toBe(200);
  });
});
