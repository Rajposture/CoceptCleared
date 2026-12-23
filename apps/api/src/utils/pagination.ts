import { PaginationMeta } from '@jee/shared-types';

export function parsePagination(query: Record<string, unknown>): {
  page: number;
  limit: number;
  from: number;
  to: number;
} {
  const rawPage = Math.floor(Number(query.page));
  const rawLimit = Math.floor(Number(query.limit));
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(300, rawLimit) : 20;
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
