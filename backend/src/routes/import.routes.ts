import { Router } from 'express';
import { requirePermission as can } from '../middlewares/authorize';
import { spreadsheetUpload } from '../middlewares/upload';
import { importController as imports } from '../controllers/import.controller';

/** Module-specific import permissions (main.import, sales.import, ...) are enforced in the service. */
export const importRoutes = Router();

importRoutes.use(can('imports.view', 'main.import', 'customers.import', 'sales.import', 'issues.import'));
importRoutes.get('/', imports.list);
importRoutes.get('/modules/:module', imports.fields);
importRoutes.get('/templates/:module', imports.template);
importRoutes.post('/:module/upload', spreadsheetUpload, imports.upload);
importRoutes.get('/:id', imports.get);
importRoutes.delete('/:id', imports.cancel);
importRoutes.post('/:id/preview', imports.preview);
importRoutes.post('/:id/commit', imports.commit);
importRoutes.get('/:id/rows', imports.rows);
importRoutes.get('/:id/rows/export', imports.exportRows);
