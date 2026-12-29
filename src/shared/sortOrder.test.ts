import { DEFAULT_SORT_ORDER, sortByRecency } from "./sortOrder";

describe("sortByRecency", () => {
  const items = [{ id: 2 }, { id: 3 }, { id: 1 }];

  it("ordena por id sem alterar a lista original", () => {
    expect(sortByRecency(items, DEFAULT_SORT_ORDER).map((i) => i.id)).toEqual([3, 2, 1]);
    expect(sortByRecency(items, "oldest").map((i) => i.id)).toEqual([1, 2, 3]);
    expect(items.map((i) => i.id)).toEqual([2, 3, 1]);
  });
});
