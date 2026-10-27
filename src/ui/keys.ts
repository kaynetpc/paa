export type ListKey = {
  index: number;
  query: string;
  close: boolean;
  choose: boolean;
};

export function listKey(
  key: string,
  index: number,
  labels: string[],
  query: string,
): ListKey {
  const count = labels.length;
  const stay = { index, query, close: false, choose: false };
  if (count === 0) {
    return key === "Escape" ? { ...stay, close: true, query: "" } : stay;
  }
  if (key === "ArrowDown") {
    return { ...stay, index: Math.min(count - 1, index + 1), query: "" };
  }
  if (key === "ArrowUp") {
    return { ...stay, index: Math.max(0, index - 1), query: "" };
  }
  if (key === "Home") {
    return { ...stay, index: 0, query: "" };
  }
  if (key === "End") {
    return { ...stay, index: count - 1, query: "" };
  }
  if (key === "Enter" || key === " ") {
    return { index: Math.max(0, index), query: "", close: true, choose: true };
  }
  if (key === "Escape") {
    return { ...stay, query: "", close: true };
  }
  if (key.length === 1 && key.trim() !== "") {
    const nextQuery = `${query}${key}`.toLowerCase();
    const found = labels.findIndex((label) => label.toLowerCase().startsWith(nextQuery));
    if (found >= 0) {
      return { index: found, query: nextQuery, close: false, choose: false };
    }
    const single = labels.findIndex((label) => label.toLowerCase().startsWith(key.toLowerCase()));
    return {
      index: single >= 0 ? single : index,
      query: key.toLowerCase(),
      close: false,
      choose: false,
    };
  }
  return stay;
}
