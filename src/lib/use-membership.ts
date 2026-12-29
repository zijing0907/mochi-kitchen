import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { inTime } from "./load";
import { getMembershipRules } from "./membership.functions";
export function useMembershipRules() {
  const load = useServerFn(getMembershipRules);
  return useQuery({
    queryKey: ["membership-rules"],
    queryFn: () => inTime(load()),
    staleTime: 60000,
  });
}
