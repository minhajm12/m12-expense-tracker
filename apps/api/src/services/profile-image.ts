import mongoose from 'mongoose';
import multer from 'multer';
import sharp from 'sharp';
import { Readable } from 'stream';
import { AppError } from '../utils/api-response';

export const MAX_PROFILE_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB strict limit
export const PROFILE_IMAGE_BUCKET_NAME = 'profile_images';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
]);

/**
 * Inspects file magic bytes to verify genuine image content regardless of extension or browser MIME header.
 */
export function detectImageMagicFormat(buffer: Buffer): 'jpeg' | 'png' | 'webp' | 'avif' | null {
  if (!buffer || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  // AVIF: "....ftypavif" or "....ftypavis"
  const ftyp = buffer.subarray(4, 12).toString('ascii');
  if (ftyp === 'ftypavif' || ftyp === 'ftypavis') {
    return 'avif';
  }

  return null;
}

/**
 * Multer middleware configured for in-memory bounded upload (max 3 MB).
 */
export const profileImageUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PROFILE_IMAGE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
      cb(
        new AppError(
          'Unsupported file type. Only JPEG, PNG, WebP, and AVIF images are allowed.',
          400,
          'INVALID_IMAGE_TYPE'
        )
      );
      return;
    }
    cb(null, true);
  },
}).single('image');

/**
 * Returns the MongoDB GridFSBucket instance backed by active Mongoose connection.
 */
export function getProfileImagesBucket(): mongoose.mongo.GridFSBucket {
  const db = mongoose.connection.db;
  if (!db) {
    throw new AppError('Database connection unavailable', 503, 'DATABASE_UNAVAILABLE');
  }
  return new mongoose.mongo.GridFSBucket(db, {
    bucketName: PROFILE_IMAGE_BUCKET_NAME,
  });
}

/**
 * Validates actual image content via magic bytes + sharp decoding,
 * crops/resizes to 512x512 square WebP, and removes EXIF/metadata.
 */
export async function validateAndProcessProfileImage(buffer: Buffer): Promise<{
  data: Buffer;
  contentType: string;
}> {
  if (!buffer || buffer.length === 0) {
    throw new AppError('No image file uploaded.', 400, 'MISSING_FILE');
  }

  if (buffer.length > MAX_PROFILE_IMAGE_BYTES) {
    throw new AppError('Profile image must be 3 MB or smaller.', 400, 'FILE_TOO_LARGE');
  }

  const magicFormat = detectImageMagicFormat(buffer);
  if (!magicFormat) {
    throw new AppError(
      'Invalid image content. Please upload a genuine JPEG, PNG, WebP, or AVIF image.',
      400,
      'INVALID_IMAGE_CONTENT'
    );
  }

  try {
    const processedBuffer = await sharp(buffer, { limitInputPixels: 25_000_000 })
      .rotate() // Respect EXIF orientation before stripping EXIF
      .resize(512, 512, {
        fit: 'cover',
        position: 'centre',
      })
      .webp({ quality: 85 })
      .toBuffer();

    return {
      data: processedBuffer,
      contentType: 'image/webp',
    };
  } catch {
    throw new AppError(
      'Unable to process image. The file may be corrupted or not a valid image.',
      400,
      'IMAGE_PROCESSING_FAILED'
    );
  }
}

/**
 * Uploads processed profile image bytes to MongoDB Atlas GridFS.
 */
export async function saveProfileImageToGridFS(
  userId: string,
  buffer: Buffer,
  contentType: string
): Promise<mongoose.Types.ObjectId> {
  const bucket = getProfileImagesBucket();
  const filename = `avatar_${userId}_${Date.now()}.webp`;

  return new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(filename, {
      metadata: {
        userId,
        contentType,
        uploadedAt: new Date(),
      },
    });

    Readable.from(buffer)
      .pipe(uploadStream)
      .on('error', (err) => reject(err))
      .on('finish', () => {
        resolve(uploadStream.id as mongoose.Types.ObjectId);
      });
  });
}

/**
 * Reads a profile image binary stream and metadata from GridFS.
 */
export async function getProfileImageFromGridFS(fileId: mongoose.Types.ObjectId): Promise<{
  stream: mongoose.mongo.GridFSBucketReadStream;
  contentType: string;
  length: number;
} | null> {
  const bucket = getProfileImagesBucket();
  const files = await bucket.find({ _id: fileId }).limit(1).toArray();
  if (!files || files.length === 0) {
    return null;
  }

  const fileDoc = files[0];
  const contentType =
    (fileDoc.metadata?.contentType as string | undefined) || 'image/webp';
  const stream = bucket.openDownloadStream(fileId);

  return {
    stream,
    contentType,
    length: fileDoc.length,
  };
}

/**
 * Safely removes a profile image from MongoDB GridFS if it exists.
 */
export async function deleteProfileImageFromGridFS(fileId: mongoose.Types.ObjectId | string): Promise<void> {
  try {
    const bucket = getProfileImagesBucket();
    const oid = typeof fileId === 'string' ? new mongoose.Types.ObjectId(fileId) : fileId;
    await bucket.delete(oid);
  } catch (err: any) {
    // Ignore FileNotFound errors during cleanup
    if (err?.message && !err.message.includes('File not found') && !err.message.includes('FileNotFound')) {
      console.warn('[ProfileImage] Cleanup warning:', err.message);
    }
  }
}
