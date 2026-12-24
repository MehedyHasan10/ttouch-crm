'use client';

import * as React from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { ExternalLink, Loader2, MessageCircle, Send } from 'lucide-react';
import { customerService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Hint } from '@/components/ui/tooltip';
import { FormField } from '@/components/shared/form-field';

export interface WhatsAppCustomer {
  id: string;
  customerId: string;
  name: string;
  phone: string;
}

const MAX_BODY = 4096;
const whatsappKey = (customerId: string) => ['customer-whatsapp', customerId] as const;

/** True when WhatsApp is switched on in Settings and the user may message customers. */
export function useWhatsAppEnabled() {
  const { user, can } = useAuth();
  return Boolean(user?.whatsappEnabled) && can('customers.update');
}

/**
 * Send dialog. Templates arrive already rendered with this customer's values, so the
 * agent sees the exact text before anything is sent and can still edit it.
 */
function WhatsAppDialog({ customer, open, onOpenChange }: { customer: WhatsAppCustomer; open: boolean; onOpenChange: (v: boolean) => void }) {
  const query = useQuery({
    queryKey: whatsappKey(customer.id),
    queryFn: () => customerService.whatsapp(customer.id).then((r) => r.data),
    enabled: open,
    staleTime: 60_000,
  });
  const data = query.data;

  const [templateId, setTemplateId] = React.useState<string>('');
  const [body, setBody] = React.useState('');
  const [edited, setEdited] = React.useState(false);

  // Load the default template once the customer's rendered templates arrive.
  React.useEffect(() => {
    if (!data || edited) return;
    const chosen = data.templates.find((t) => t.id === templateId) ?? data.templates.find((t) => t.isDefault) ?? data.templates[0];
    if (chosen) {
      setTemplateId(chosen.id);
      setBody(chosen.body);
    }
  }, [data, templateId, edited]);

  // Reset between customers so one customer's edit never leaks into the next.
  React.useEffect(() => {
    if (!open) {
      setTemplateId('');
      setBody('');
      setEdited(false);
    }
  }, [open]);

  const pickTemplate = (id: string) => {
    const chosen = data?.templates.find((t) => t.id === id);
    setTemplateId(id);
    if (chosen) setBody(chosen.body);
    setEdited(false);
  };

  const send = useMutation({
    mutationFn: () => customerService.sendWhatsapp(customer.id, { templateId: templateId || undefined, body }),
    onSuccess: (res) => {
      const result = res.data;
      if (result.provider === 'link' && result.link) {
        // Click-to-chat: the browser opens WhatsApp with the message pre-filled; the agent presses send there.
        const win = window.open(result.link, '_blank', 'noopener,noreferrer');
        if (!win) {
          toast.error('Your browser blocked the WhatsApp window. Allow pop-ups for this site and try again.');
          return;
        }
        toast.success(`WhatsApp opened for ${customer.customerId}`);
      } else {
        toast.success(res.message ?? `Message sent to ${customer.customerId}`);
      }
      onOpenChange(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const unreachable = data && !data.to;
  const blocked = !data?.ready || Boolean(unreachable) || !body.trim() || body.length > MAX_BODY;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="size-4 text-[#25D366]" /> WhatsApp {customer.name || customer.customerId}
          </DialogTitle>
          <DialogDescription>
            {data?.to ? (
              <>
                To <span className="font-mono">+{data.to}</span> ·{' '}
                {data.provider === 'link' ? 'opens in WhatsApp for you to send' : 'sent by the server through the WhatsApp Cloud API'}
              </>
            ) : (
              'Choose a template, check the message, then send.'
            )}
          </DialogDescription>
        </DialogHeader>

        {query.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : query.isError ? (
          <p className="text-destructive text-sm">{errorMessage(query.error)}</p>
        ) : data ? (
          <div className="space-y-4">
            {!data.ready && (
              <p className="bg-muted/40 rounded-md border p-3 text-sm">
                WhatsApp is not ready yet. An administrator can turn it on in <span className="font-medium">Settings → WhatsApp</span>.
              </p>
            )}
            {unreachable && (
              <p className="text-destructive bg-destructive/5 border-destructive/20 rounded-md border p-3 text-sm">
                {customer.customerId} has no valid Bangladeshi mobile number, so WhatsApp cannot reach them.
              </p>
            )}

            {data.templates.length > 0 && (
              <FormField label="Template" htmlFor="wa-template">
                <Select value={templateId} onValueChange={pickTemplate}>
                  <SelectTrigger id="wa-template" className="w-full">
                    <SelectValue placeholder="Choose a template" />
                  </SelectTrigger>
                  <SelectContent>
                    {data.templates.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                        {t.isDefault ? ' · default' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            )}

            <FormField
              label="Message"
              htmlFor="wa-body"
              required
              hint={
                <span className="flex justify-between gap-2">
                  <span>{edited ? 'Edited — the template is not changed.' : 'Placeholders are already filled in for this customer.'}</span>
                  <span className={cn('tabular', body.length > MAX_BODY && 'text-destructive font-medium')}>
                    {body.length.toLocaleString()}/{MAX_BODY.toLocaleString()}
                  </span>
                </span>
              }
            >
              <Textarea
                id="wa-body"
                rows={9}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  setEdited(true);
                }}
                className="text-sm"
                placeholder="Type the message to send…"
              />
            </FormField>
          </div>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={() => send.mutate()} disabled={blocked || send.isPending}>
            {send.isPending ? <Loader2 className="animate-spin" /> : data?.provider === 'cloud' ? <Send /> : <ExternalLink />}
            {data?.provider === 'cloud' ? 'Send message' : 'Open in WhatsApp'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The WhatsApp cell/button used in the MVP and Customer lists and on the customer profile.
 * `variant="button"` renders a labelled button for the profile header.
 */
export function WhatsAppSend({ customer, variant = 'icon', className }: { customer: WhatsAppCustomer; variant?: 'icon' | 'button'; className?: string }) {
  const [open, setOpen] = React.useState(false);
  const enabled = useWhatsAppEnabled();
  if (!enabled) return null;

  const trigger =
    variant === 'button' ? (
      <Button type="button" variant="outline" className={className} onClick={() => setOpen(true)}>
        <MessageCircle className="text-[#25D366]" /> WhatsApp
      </Button>
    ) : (
      <Hint label={`Send a WhatsApp message to ${customer.name || customer.customerId}`}>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className={cn('text-[#25D366] hover:bg-[#25D366]/10 hover:text-[#1da851]', className)}
          aria-label={`Send a WhatsApp message to ${customer.name || customer.customerId}`}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
        >
          <MessageCircle />
        </Button>
      </Hint>
    );

  return (
    // Stops a click in the cell from triggering the table row's double-click navigation.
    <span className="inline-flex" onDoubleClick={(e) => e.stopPropagation()}>
      {trigger}
      {open && <WhatsAppDialog customer={customer} open={open} onOpenChange={setOpen} />}
    </span>
  );
}
