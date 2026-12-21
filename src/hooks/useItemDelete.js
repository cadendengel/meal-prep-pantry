import { useRef, useState } from 'react';
import { useToast } from '../components/Toast.jsx';
import { getMeals, deletePantryIngredient } from '../utils/api.js';
import { itemUses, itemDeleteMessage } from '../utils/itemUses.js';

/**
 * Delete an item after a confirmation that names the meals using it.
 *
 * requestDelete(item) loads the user's meals first. When that fails, an
 * error toast says nothing was deleted and no dialog opens. Spread
 * dialogProps onto a ConfirmDialog.
 *
 * The Delete button stays enabled while meals load (a ref ignores repeat
 * clicks), so it keeps focus and the dialog can return focus to it.
 *
 * @param {object} options
 * @param {(item: object) => void} options.onDeleted - Called after the item is deleted
 * @returns {{ requestDelete: (item: object) => Promise<void>, dialogProps: object }}
 */
export function useItemDelete({ onDeleted }) {
  const toast = useToast();
  const checking = useRef(false);
  const [pending, setPending] = useState(null);

  const requestDelete = async (item) => {
    if (checking.current || !item) return;
    checking.current = true;
    try {
      const meals = await getMeals();
      setPending({ item, message: itemDeleteMessage(item.name, itemUses(meals, item.id)) });
    } catch {
      toast.error(`Could not check which meals use "${item.name}". Nothing was deleted.`);
    } finally {
      checking.current = false;
    }
  };

  const onConfirm = async () => {
    const { item } = pending;
    setPending(null);
    try {
      await deletePantryIngredient(item.id);
      toast.success(`Removed ${item.name}.`);
      onDeleted(item);
    } catch (error) {
      toast.error(error.message || 'Could not delete the item.');
    }
  };

  return {
    requestDelete,
    dialogProps: {
      open: pending !== null,
      title: 'Delete item',
      message: pending?.message ?? '',
      confirmLabel: 'Delete',
      onConfirm,
      onCancel: () => setPending(null),
    },
  };
}
