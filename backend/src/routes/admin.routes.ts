import { Router } from 'express';
import { requirePermission as can } from '../middlewares/authorize';
import {
  auditController as audit,
  metaController as meta,
  roleController as roles,
  settingsController as settings,
  userController as users,
} from '../controllers/admin.controller';

export const userRoutes = Router();
userRoutes.get('/', can('users.manage'), users.list);
userRoutes.get('/assignable', can('issues.view', 'users.manage'), users.assignable);
userRoutes.post('/', can('users.manage'), users.create);
userRoutes.patch('/:id', can('users.manage'), users.update);
userRoutes.post('/:id/reset-password', can('users.manage'), users.resetPassword);

export const roleRoutes = Router();
roleRoutes.get('/', can('roles.manage', 'users.manage'), roles.list);
roleRoutes.get('/permissions', can('roles.manage', 'users.manage'), roles.permissions);
roleRoutes.post('/', can('roles.manage'), roles.create);
roleRoutes.patch('/:id', can('roles.manage'), roles.update);
roleRoutes.delete('/:id', can('roles.manage'), roles.remove);

export const auditRoutes = Router();
auditRoutes.get('/', can('audit.view'), audit.list);
auditRoutes.get('/filters', can('audit.view'), meta.auditFilters);

export const settingsRoutes = Router();
settingsRoutes.get('/', settings.get);
settingsRoutes.patch('/', can('settings.manage'), settings.update);
settingsRoutes.get('/delivery-lens', can('settings.manage'), settings.deliveryLens);
settingsRoutes.patch('/delivery-lens', can('settings.manage'), settings.updateDeliveryLens);
settingsRoutes.post('/delivery-lens/test', can('settings.manage'), settings.testDeliveryLens);
settingsRoutes.get('/whatsapp', can('settings.manage'), settings.whatsapp);
settingsRoutes.patch('/whatsapp', can('settings.manage'), settings.updateWhatsapp);
settingsRoutes.post('/whatsapp/test', can('settings.manage'), settings.testWhatsapp);

export const metaRoutes = Router();
metaRoutes.get('/filter-options', can('main.view', 'customers.view', 'sales.view', 'issues.view'), meta.filterOptions);
metaRoutes.get('/geo', meta.geo);
