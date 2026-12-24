import { Router } from 'express';
import { requirePermission as can } from '../middlewares/authorize';
import { dashboardController as dashboard, reportController as reports } from '../controllers/report.controller';

export const dashboardRoutes = Router();
dashboardRoutes.get('/', can('dashboard.view'), dashboard.summary);
dashboardRoutes.get('/geo', can('dashboard.view'), dashboard.geo);

export const reportRoutes = Router();
reportRoutes.get('/:type', can('reports.view'), reports.get);
reportRoutes.get('/:type/export', can('reports.export'), reports.export);
