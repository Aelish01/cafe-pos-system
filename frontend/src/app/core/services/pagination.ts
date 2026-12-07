export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  totalAmount?: number;
}

export interface PaginationParams {
  page: number;
  limit: number;
}
