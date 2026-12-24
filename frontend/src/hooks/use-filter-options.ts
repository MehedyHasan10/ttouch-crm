import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { metaService } from '@/services/modules';
import { DISTRICTS, DIVISIONS } from '@/lib/bd-geo';

const toOptions = (values: string[]) => values.map((v) => ({ label: v, value: v }));

/** District / division / Risk Check options: values in the database merged with the Bangladesh reference list. */
export function useFilterOptions() {
  const { data } = useQuery({
    queryKey: ['filter-options'],
    queryFn: () => metaService.filterOptions().then((r) => r.data),
    staleTime: 5 * 60_000,
    meta: { silent: true },
  });
  return React.useMemo(() => {
    const districts = [...new Set([...(data?.districts ?? []), ...DISTRICTS])].sort((a, b) => a.localeCompare(b));
    const divisions = [...new Set([...(data?.divisions ?? []), ...DIVISIONS])].sort((a, b) => a.localeCompare(b));
    return {
      districts: toOptions(districts),
      divisions: toOptions(divisions),
      riskChecks: toOptions(data?.riskChecks ?? []),
      agents: toOptions(data?.agents ?? []),
      districtNames: districts,
      divisionNames: divisions,
      riskCheckNames: data?.riskChecks ?? [],
      agentNames: data?.agents ?? [],
    };
  }, [data]);
}
