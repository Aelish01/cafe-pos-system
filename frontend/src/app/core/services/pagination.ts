export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  totalAmount?: number;
  paymentCounts?: { cash: number; online: number };
}

export interface PaginationParams {
  page: number;
  limit: number;
}
