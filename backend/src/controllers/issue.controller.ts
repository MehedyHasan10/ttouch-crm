import type { Request, Response } from 'express';
import { idList, idParam } from '../validators/fields';
import { issueCreateSchema, issueUpdateSchema } from '../validators/record.validator';
import { exportBody, issueListQuery } from '../validators/list.validator';
import * as issues from '../services/issue.service';
import { exportModule } from '../services/export.service';

const id = (req: Request) => idParam.parse(req.params).id;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const issueController = {
  list: async (req: Request, res: Response) => res.json(await issues.listIssues(issueListQuery.parse(req.query), req.user!.id)),
  summary: async (req: Request, res: Response) => res.json({ data: await issues.issuesSummary(issueListQuery.parse(req.query), req.user!.id) }),
  get: async (req: Request, res: Response) => res.json({ data: await issues.getIssue(id(req)) }),
  create: async (req: Request, res: Response) => {
    const data = await issues.createIssue(issueCreateSchema.parse(req.body), req.actor!);
    res.status(201).json({ data, message: `Issue ${data.issueId} created` });
  },
  update: async (req: Request, res: Response) => {
    const data = await issues.updateIssue(id(req), issueUpdateSchema.parse(req.body), req.actor!);
    res.json({ data, message: `Issue ${data.issueId} updated` });
  },
  remove: async (req: Request, res: Response) => {
    await issues.deleteIssues([id(req)], req.actor!);
    res.json({ message: 'Issue deleted' });
  },
  bulkDelete: async (req: Request, res: Response) => {
    const n = await issues.deleteIssues(idList.parse(req.body).ids, req.actor!);
    res.json({ message: `${plural(n, 'issue')} deleted`, count: n });
  },
  export: async (req: Request, res: Response) => exportModule(res, 'issues', exportBody.parse(req.body), req.actor!, req.user!.id),
};
