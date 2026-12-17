import multer from 'multer';
import { env } from '../config/env';
import { badRequest } from '../utils/http-error';

const ALLOWED = /\.(xlsx|csv)$/i;

export const spreadsheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.IMPORT_MAX_FILE_MB * 1024 * 1024, files: 1, fields: 10 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED.test(file.originalname)) return cb(badRequest('Only Excel (.xlsx) and CSV (.csv) files are supported'));
    cb(null, true);
  },
}).single('file');
