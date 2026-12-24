import type { Request, Response } from 'express';
import { idParam } from '../validators/fields';
import {
  deliveryLensTestSchema,
  deliveryLensUpdateSchema,
  resetPasswordSchema,
  roleSchema,
  settingsUpdateSchema,
  userCreateSchema,
  userUpdateSchema,
} from '../validators/admin.validator';
import { whatsappTestSchema, whatsappUpdateSchema } from '../validators/whatsapp.validator';
import * as users from '../services/user.service';
import * as settings from '../services/settings.service';
import * as deliveryLens from '../services/delivery-lens.service';
import * as whatsapp from '../services/whatsapp.service';
import { auditFilterOptions, listAuditLogs } from '../services/audit.service';
import { auditListQuery } from '../validators/list.validator';
import { customerFilterOptions } from '../services/customer.service';
import { BD_DIVISIONS } from '../utils/bd-geo';

const id = (req: Request) => idParam.parse(req.params).id;

export const userController = {
  list: async (_req: Request, res: Response) => res.json({ data: await users.listUsers() }),
  assignable: async (_req: Request, res: Response) => res.json({ data: await users.listAssignableUsers() }),
  create: async (req: Request, res: Response) => {
    const data = await users.createUser(userCreateSchema.parse(req.body), req.actor!);
    res.status(201).json({ data, message: `User ${data.email} created` });
  },
  update: async (req: Request, res: Response) => {
    const data = await users.updateUser(id(req), userUpdateSchema.parse(req.body), req.actor!);
    res.json({ data, message: `User ${data.email} updated` });
  },
  resetPassword: async (req: Request, res: Response) => {
    await users.resetUserPassword(id(req), resetPasswordSchema.parse(req.body).password, req.actor!);
    res.json({ message: 'Password reset. The user has been signed out of all devices.' });
  },
};

export const roleController = {
  list: async (_req: Request, res: Response) => res.json({ data: await users.listRoles() }),
  permissions: async (_req: Request, res: Response) => res.json({ data: users.permissionCatalog() }),
  create: async (req: Request, res: Response) => {
    const data = await users.createRole(roleSchema.parse(req.body), req.actor!);
    res.status(201).json({ data, message: `Role ${data.name} created` });
  },
  update: async (req: Request, res: Response) => {
    const data = await users.updateRole(id(req), roleSchema.parse(req.body), req.actor!);
    res.json({ data, message: `Role ${data.name} updated` });
  },
  remove: async (req: Request, res: Response) => {
    await users.deleteRole(id(req), req.actor!);
    res.json({ message: 'Role deleted' });
  },
};

export const settingsController = {
  get: async (_req: Request, res: Response) => res.json({ data: await settings.getSettingsView() }),
  update: async (req: Request, res: Response) =>
    res.json({ data: await settings.updateSettings(settingsUpdateSchema.parse(req.body), req.actor!), message: 'Settings saved' }),
  deliveryLens: async (_req: Request, res: Response) => res.json({ data: await deliveryLens.getDeliveryLensView() }),
  updateDeliveryLens: async (req: Request, res: Response) =>
    res.json({
      data: await deliveryLens.updateDeliveryLensSettings(deliveryLensUpdateSchema.parse(req.body), req.actor!),
      message: 'Delivery Lens connection saved',
    }),
  testDeliveryLens: async (req: Request, res: Response) => {
    const result = await deliveryLens.testDeliveryLens(deliveryLensTestSchema.parse(req.body).phone, req.actor!);
    res.json({ data: result, message: `Connected — ${result.total} parcels found, risk ${result.risk || 'not reported'}` });
  },
  whatsapp: async (_req: Request, res: Response) => res.json({ data: await whatsapp.getWhatsAppView() }),
  updateWhatsapp: async (req: Request, res: Response) =>
    res.json({ data: await whatsapp.updateWhatsAppSettings(whatsappUpdateSchema.parse(req.body), req.actor!), message: 'WhatsApp settings saved' }),
  testWhatsapp: async (req: Request, res: Response) => {
    const result = await whatsapp.testWhatsApp(whatsappTestSchema.parse(req.body), req.actor!);
    res.json({
      data: result,
      message: result.provider === 'link' ? `Click-to-chat link built for +${result.to}` : `Test message sent to +${result.to}`,
    });
  },
};

export const metaController = {
  filterOptions: async (_req: Request, res: Response) => res.json({ data: await customerFilterOptions() }),
  geo: async (_req: Request, res: Response) => res.json({ data: BD_DIVISIONS }),
  auditFilters: async (_req: Request, res: Response) => res.json({ data: await auditFilterOptions() }),
};

export const auditController = {
  list: async (req: Request, res: Response) => res.json(await listAuditLogs(auditListQuery.parse(req.query))),
};
