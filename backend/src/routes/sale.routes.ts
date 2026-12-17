import { Router } from 'express';
import { requirePermission as can } from '../middlewares/authorize';
import { saleController as sales } from '../controllers/sale.controller';

export const saleRoutes = Router();

saleRoutes.get('/', can('sales.view'), sales.list);
saleRoutes.get('/summary', can('sales.view'), sales.summary);
saleRoutes.post('/export', can('sales.export'), sales.export);
saleRoutes.post('/bulk-delete', can('sales.delete'), sales.bulkDelete);
saleRoutes.post('/', can('sales.create'), sales.create);
saleRoutes.get('/:id', can('sales.view'), sales.get);
saleRoutes.patch('/:id', can('sales.update'), sales.update);
saleRoutes.delete('/:id', can('sales.delete'), sales.remove);
