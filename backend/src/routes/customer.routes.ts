import { Router } from 'express';
import { requirePermission as can } from '../middlewares/authorize';
import { customerController as customers } from '../controllers/customer.controller';

export const customerRoutes = Router();

const pickers = ['customers.view', 'sales.create', 'issues.create', 'main.create'];

customerRoutes.get('/', can('customers.view'), customers.list);
customerRoutes.get('/search', can(...pickers), customers.search);
customerRoutes.get('/lookup', can(...pickers), customers.lookup);
customerRoutes.get('/duplicates', can('customers.merge'), customers.duplicates);
customerRoutes.post('/duplicates/check', can('customers.create', 'main.create', 'sales.create'), customers.checkDuplicates);
customerRoutes.post('/export', can('customers.export'), customers.export);
customerRoutes.post('/bulk-delete', can('customers.delete'), customers.bulkDelete);
customerRoutes.post('/merge/preview', can('customers.merge'), customers.mergePreview);
customerRoutes.post('/merge', can('customers.merge'), customers.merge);
customerRoutes.get('/merges', can('customers.merge', 'audit.view'), customers.merges);
customerRoutes.get('/mvp', can('customers.view'), customers.mvp);
customerRoutes.post('/', can('customers.create'), customers.create);
customerRoutes.get('/:id', can('customers.view'), customers.get);
customerRoutes.get('/:id/sales', can('customers.view'), customers.sales);
customerRoutes.get('/:id/issues', can('customers.view'), customers.issues);
customerRoutes.get('/:id/addresses', can('customers.view'), customers.addresses);
customerRoutes.get('/:id/activity', can('customers.view'), customers.activity);
customerRoutes.get('/:id/export', can('customers.export'), customers.exportHistory);
customerRoutes.get('/:id/risk-check', can('customers.view'), customers.riskChecks);
customerRoutes.post('/:id/risk-check', can('customers.update'), customers.runRiskCheck);
customerRoutes.get('/:id/whatsapp', can('customers.view'), customers.whatsapp);
customerRoutes.post('/:id/whatsapp', can('customers.update'), customers.sendWhatsapp);
customerRoutes.patch('/:id', can('customers.update'), customers.update);
customerRoutes.delete('/:id', can('customers.delete'), customers.remove);
