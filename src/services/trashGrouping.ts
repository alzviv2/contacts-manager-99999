import type { TrashContact } from '../types/contact';

export interface TrashDisplayGroup {
  kind: 'single' | 'bulk';
  groupId: string;
  batchId?: string;
  title: string;
  items: TrashContact[];
  count: number;
  deletedBy: string;
  deletedByName: string;
  deletedAt: number;
}

/**
 * Strictly groups Trash contacts by explicit operation identifier (`batchId`)
 * and individual record identifier (`id`), never by contact names or timestamps.
 *
 * - Records deleted together via bulk delete share one `batchId` and render
 *   as a single expandable group labeled "حذف جماعي".
 * - Records deleted individually have no `batchId` and render standalone by name.
 */
export function groupTrashContactsForDisplay(
  items: TrashContact[]
): TrashDisplayGroup[] {
  const byBatchId = new Map<string, TrashContact[]>();
  const singles: TrashContact[] = [];

  for (const item of items) {
    const batchId = typeof item.batchId === 'string' ? item.batchId.trim() : '';
    if (batchId) {
      const bucket = byBatchId.get(batchId) || [];
      bucket.push(item);
      byBatchId.set(batchId, bucket);
    } else {
      singles.push(item);
    }
  }

  const groups: TrashDisplayGroup[] = [];

  for (const [batchId, list] of byBatchId.entries()) {
    const sortedItems = [...list].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    const latestDeletedAt = sortedItems.reduce((max, x) => Math.max(max, x.deletedAt || 0), 0);
    groups.push({
      kind: 'bulk',
      groupId: batchId,
      batchId,
      title: 'حذف جماعي',
      items: sortedItems,
      count: sortedItems.length,
      deletedBy: sortedItems[0]?.deletedBy || '',
      deletedByName: sortedItems[0]?.deletedByName || '',
      deletedAt: latestDeletedAt,
    });
  }

  for (const item of singles) {
    groups.push({
      kind: 'single',
      groupId: item.id,
      title: item.name,
      items: [item],
      count: 1,
      deletedBy: item.deletedBy,
      deletedByName: item.deletedByName,
      deletedAt: item.deletedAt || 0,
    });
  }

  groups.sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  return groups;
}
