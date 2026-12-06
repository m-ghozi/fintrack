import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { investmentsService } from '@/src/lib/api/investments';
import {
  CreateInvestmentHoldingDTO,
  CreateInvestmentTransactionDTO,
  CreateInvestmentValuationDTO,
  UpdateInvestmentHoldingDTO,
} from '@/src/types/investment';
import { ACCOUNTS_KEY } from './useAccounts';
import { DASHBOARD_KEY } from './useDashboard';
import { REPORTS_KEY } from './useReports';
import { TRANSACTIONS_KEY } from './useTransactions';

export const INVESTMENTS_KEY = ['investments'];
export const INVESTMENT_SUMMARY_KEY = ['investments', 'summary'];

function invalidateInvestmentData(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: INVESTMENTS_KEY });
  queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY });
  queryClient.invalidateQueries({ queryKey: DASHBOARD_KEY });
  queryClient.invalidateQueries({ queryKey: REPORTS_KEY });
  queryClient.invalidateQueries({ queryKey: TRANSACTIONS_KEY });
}

export function useInvestments(includeArchived: boolean = false) {
  return useQuery({
    queryKey: [...INVESTMENTS_KEY, { includeArchived }],
    queryFn: () => investmentsService.getInvestments(includeArchived),
  });
}

export function useInvestmentSummary() {
  return useQuery({
    queryKey: INVESTMENT_SUMMARY_KEY,
    queryFn: () => investmentsService.getSummary(),
  });
}

export function useCreateInvestment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateInvestmentHoldingDTO) => investmentsService.createInvestment(dto),
    onSuccess: () => invalidateInvestmentData(queryClient),
  });
}

export function useUpdateInvestment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateInvestmentHoldingDTO }) =>
      investmentsService.updateInvestment(id, dto),
    onSuccess: () => invalidateInvestmentData(queryClient),
  });
}

export function useDeleteInvestment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => investmentsService.deleteInvestment(id),
    onSuccess: () => invalidateInvestmentData(queryClient),
  });
}

export function useAddInvestmentTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: CreateInvestmentTransactionDTO }) =>
      investmentsService.addTransaction(id, dto),
    onSuccess: () => invalidateInvestmentData(queryClient),
  });
}

export function useAddInvestmentValuation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: CreateInvestmentValuationDTO }) =>
      investmentsService.addValuation(id, dto),
    onSuccess: () => invalidateInvestmentData(queryClient),
  });
}
