// Applied filters of the Tasks list, one array of chosen values per group.
export const emptyTaskFilters = () => ({ quick: [], schedule: [], status: [], category: [], tags: [] });

export const countTaskFilters = (filters) => Object.values(filters).reduce((total, values) => total + values.length, 0);
