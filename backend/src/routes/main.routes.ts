import { Router } from 'express';
import { requirePermission as can } from '../middlewares/authorize';
import { mainController as main } from '../controllers/main.controller';

export const mainRoutes = Router();

mainRoutes.get('/', can('main.view'), main.list);
mainRoutes.post('/export', can('main.export'), main.export);
mainRoutes.post('/bulk-delete', can('main.delete'), main.bulkDelete);
mainRoutes.post('/', can('main.create'), main.create);
mainRoutes.get('/:id', can('main.view'), main.get);
mainRoutes.patch('/:id', can('main.update'), main.update);
mainRoutes.delete('/:id', can('main.delete'), main.remove);
