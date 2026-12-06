import { apiClient } from './client';
import {
  CreateInvestmentHoldingDTO,
  CreateInvestmentTransactionDTO,
  CreateInvestmentValuationDTO,
  InvestmentHolding,
  InvestmentSummary,
  UpdateInvestmentHoldingDTO,
} from '@/src/types/investment';

export const investmentsService = {
  async getInvestments(includeArchived: boolean = false): Promise<InvestmentHolding[]> {
    const res = await apiClient<{ data: InvestmentHolding[] }>(
      `/investments?includeArchived=${includeArchived}`,
    );
    return res.data;
  },

  async getSummary(): Promise<InvestmentSummary> {
    const res = await apiClient<{ data: InvestmentSummary }>('/investments/summary');
    return res.data;
  },

  async getInvestmentById(id: string): Promise<InvestmentHolding> {
    const res = await apiClient<{ data: InvestmentHolding }>(`/investments/${id}`);
    return res.data;
  },

  async createInvestment(dto: CreateInvestmentHoldingDTO): Promise<InvestmentHolding> {
    const res = await apiClient<{ data: InvestmentHolding }>('/investments', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
    return res.data;
  },

  async updateInvestment(
    id: string,
    dto: UpdateInvestmentHoldingDTO,
  ): Promise<InvestmentHolding> {
    const res = await apiClient<{ data: InvestmentHolding }>(`/investments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    });
    return res.data;
  },

  async deleteInvestment(id: string): Promise<{ success: boolean }> {
    return apiClient<{ success: boolean }>(`/investments/${id}`, { method: 'DELETE' });
  },

  async addTransaction(
    id: string,
    dto: CreateInvestmentTransactionDTO,
  ): Promise<InvestmentHolding> {
    const res = await apiClient<{ data: InvestmentHolding }>(
      `/investments/${id}/transactions`,
      { method: 'POST', body: JSON.stringify(dto) },
    );
    return res.data;
  },

  async addValuation(
    id: string,
    dto: CreateInvestmentValuationDTO,
  ): Promise<InvestmentHolding> {
    const res = await apiClient<{ data: InvestmentHolding }>(
      `/investments/${id}/valuations`,
      { method: 'POST', body: JSON.stringify(dto) },
    );
    return res.data;
  },
};
