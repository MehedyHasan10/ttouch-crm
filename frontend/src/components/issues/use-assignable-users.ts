import { useQuery } from '@tanstack/react-query';
import { userService } from '@/services/modules';

type Assignee = { id: string; name: string };
const NONE: Assignee[] = [];

/** Active users that issues can be assigned to (stable empty list while loading). */
export function useAssignableUsers(enabled = true): Assignee[] {
  const { data } = useQuery({
    queryKey: ['assignable-users'],
    queryFn: () => userService.assignable().then((r) => r.data),
    enabled,
    staleTime: 5 * 60_000,
    meta: { silent: true },
  });
  return data ?? NONE;
}
