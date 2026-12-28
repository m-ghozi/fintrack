export interface CategoryHierarchyNode {
  id: string;
  parentId: string | null;
}

/**
 * Roll up direct spending per category to the category itself and every
 * ancestor category.
 *
 * Each category's direct total is added exactly once along its ancestor chain,
 * so a parent category budget includes spending from all descendants without
 * double-counting a transaction when budgets exist at multiple levels.
 */
export function rollUpCategorySpending(
  directSpentByCategory: ReadonlyMap<string, number>,
  categories: readonly CategoryHierarchyNode[],
): Map<string, number> {
  const parentById = new Map<string, string | null>();
  for (const category of categories) {
    parentById.set(category.id, category.parentId);
  }

  const totals = new Map<string, number>();
  for (const [categoryId, amount] of directSpentByCategory) {
    let currentId: string | null | undefined = categoryId;
    const visited = new Set<string>();

    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);
      totals.set(currentId, (totals.get(currentId) ?? 0) + amount);
      currentId = parentById.get(currentId) ?? null;
    }
  }

  return totals;
}
