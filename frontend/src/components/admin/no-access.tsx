'use client';

import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/shared/page-header';

/** Shown in place of a page's content when the user's role lacks the required permission. */
export function NoAccess({ title, permission }: { title: string; permission?: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Card className="mx-auto w-full max-w-lg">
        <CardContent className="flex flex-col items-center gap-3 py-6 text-center">
          <span className="bg-muted text-muted-foreground flex size-12 items-center justify-center rounded-full">
            <ShieldAlert className="size-6" />
          </span>
          <div className="space-y-1">
            <h2 className="font-semibold">You don&apos;t have access to this page</h2>
            <p className="text-muted-foreground text-sm">
              Your role does not include the permission needed{permission ? <> (<span className="font-mono text-xs">{permission}</span>)</> : null}. Ask an administrator if you
              need access.
            </p>
          </div>
          <Button variant="outline" asChild>
            <Link href="/dashboard">Back to dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </>
  );
}
