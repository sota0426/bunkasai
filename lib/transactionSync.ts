import type { PendingTransaction } from '../types/database';
import { supabase } from './supabase';

export const buildTransactionItemId = (transactionId: string, itemIndex: number): string =>
  `${transactionId}-item-${String(itemIndex + 1).padStart(3, '0')}`;

const buildTransactionItems = async (transaction: PendingTransaction) => {
  const menuIds = transaction.items
    .map((item) => item.menu_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  const existingMenuIds = new Set<string>();

  if (menuIds.length > 0) {
    const { data: existingMenus, error } = await supabase.from('menus').select('id').in('id', menuIds);
    if (error) throw error;
    existingMenus?.forEach((menu) => existingMenuIds.add(menu.id));
  }

  return transaction.items.map((item, index) => ({
    id: buildTransactionItemId(transaction.id, index),
    transaction_id: transaction.id,
    menu_id: item.menu_id && existingMenuIds.has(item.menu_id) ? item.menu_id : null,
    menu_name: item.menu_name,
    quantity: item.quantity,
    unit_price: item.unit_price,
    subtotal: item.subtotal,
  }));
};

const applyRemoteStockAdjustments = async (transaction: PendingTransaction) => {
  const quantityByMenuId = new Map<string, number>();

  transaction.items.forEach((item) => {
    if (!item.menu_id) return;
    quantityByMenuId.set(item.menu_id, (quantityByMenuId.get(item.menu_id) ?? 0) + item.quantity);
  });

  const menuIds = Array.from(quantityByMenuId.keys());
  if (menuIds.length === 0) return;

  const { data: remoteMenus, error } = await supabase
    .from('menus')
    .select('id, stock_quantity, stock_management')
    .in('id', menuIds);
  if (error) throw error;

  const managedMenus = (remoteMenus ?? []).filter((menu) => menu.stock_management);
  const updateResults = await Promise.all(
    managedMenus.map((menu) =>
      supabase
        .from('menus')
        .update({
          stock_quantity: Math.max(0, menu.stock_quantity - (quantityByMenuId.get(menu.id) ?? 0)),
          updated_at: transaction.created_at,
        })
        .eq('id', menu.id)
    )
  );

  const failedUpdate = updateResults.find((result) => result.error);
  if (failedUpdate?.error) throw failedUpdate.error;
};

export const syncPendingTransaction = async (transaction: PendingTransaction): Promise<void> => {
  const { data: existingTransaction, error: existingTransactionError } = await supabase
    .from('transactions')
    .select('id')
    .eq('id', transaction.id)
    .maybeSingle();

  if (existingTransactionError) throw existingTransactionError;

  if (!existingTransaction) {
    const { error: transactionError } = await supabase.from('transactions').insert({
      id: transaction.id,
      branch_id: transaction.branch_id,
      transaction_code: transaction.transaction_code,
      total_amount: transaction.total_amount,
      payment_method: transaction.payment_method,
      status: 'completed',
      fulfillment_status: 'pending',
      created_at: transaction.created_at,
      cancelled_at: null,
      served_at: null,
    });

    if (transactionError) throw transactionError;
  }

  const transactionItems = await buildTransactionItems(transaction);
  if (transactionItems.length > 0) {
    const { error: itemsError } = await supabase
      .from('transaction_items')
      .upsert(transactionItems, { onConflict: 'id' });
    if (itemsError) throw itemsError;
  }

  if (!existingTransaction) {
    await applyRemoteStockAdjustments(transaction);
  }
};
