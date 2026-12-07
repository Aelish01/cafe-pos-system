function getPagination(req) {
  const hasPage = req.query.page !== undefined;
  const hasLimit = req.query.limit !== undefined;
  if (!hasPage && !hasLimit) return { pagination: null };

  const page = hasPage ? Number(req.query.page) : 1;
  const limit = hasLimit ? Number(req.query.limit) : 10;
  if (!Number.isSafeInteger(page) || page < 1) {
    return { error: 'page must be a positive integer' };
  }
  if (![10, 25, 50].includes(limit)) {
    return { error: 'limit must be 10, 25, or 50' };
  }
  return { pagination: { page, limit, skip: (page - 1) * limit } };
}

function paginated(items, total, pagination) {
  return {
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.ceil(total / pagination.limit)
  };
}

module.exports = { getPagination, paginated };
