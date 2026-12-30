export type Release = {
  index: string;
  active: boolean;
  published: boolean;
  documents: number;
  expected_documents?: number | null;
  activated_at?: string | null;
};
export type ReleaseSet = {
  algorithm: string;
  publication?: { status: string; desired?: string };
  alias: string;
  rollback_target: string | null;
  active_indexes: string[];
  indexes: string[];
  releases: Release[];
};

export function integrity(row: Release) {
  if (row.documents === 0) return "空索引";
  if (row.expected_documents != null && row.expected_documents !== row.documents)
    return `文档数异常，预期 ${row.expected_documents.toLocaleString()}`;
  if (row.published && !row.expected_documents) return "缺少发布校验记录";
  return "";
}

export function channelStatus(data: ReleaseSet) {
  if (data.publication?.status === "PENDING") return "切换待确认";
  if (data.publication?.status === "DRIFT") return "别名与发布记录不一致";
  if (!data.active_indexes.length) return data.indexes.length ? "未激活" : "未构建";
  if (data.active_indexes.length > 1) return "别名指向多个索引";
  const current = data.releases.find((r) => r.active);
  if (!current) return "别名指向列表外索引";
  return integrity(current) || "在线";
}
