import { PaginationMeta } from '@jee/shared-types';

export function parsePagination(query: Record<string, unknown>): {
  page: number;
  limit: number;
  from: number;
  to: number;
} {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(300, Math.max(1, Number(query.limit) || 20));
  const from = (page - 1) * limit;
  const to = from + limit - 1;
  return { page, limit, from, to };
}

export function buildPaginationMeta(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
