import { Router } from 'express';
import { requirePermission as can } from '../middlewares/authorize';
import { issueController as issues } from '../controllers/issue.controller';

export const issueRoutes = Router();

issueRoutes.get('/', can('issues.view'), issues.list);
issueRoutes.get('/summary', can('issues.view'), issues.summary);
issueRoutes.post('/export', can('issues.export'), issues.export);
issueRoutes.post('/bulk-delete', can('issues.delete'), issues.bulkDelete);
issueRoutes.post('/', can('issues.create'), issues.create);
issueRoutes.get('/:id', can('issues.view'), issues.get);
issueRoutes.patch('/:id', can('issues.update'), issues.update);
issueRoutes.delete('/:id', can('issues.delete'), issues.remove);
