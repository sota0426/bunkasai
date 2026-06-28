import { useEffect, useRef, useCallback, useState } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  getPendingTransactions,
  markTransactionSynced,
  clearSyncedTransactions,
  saveLastSyncTime,
  getLastSyncTime,
  clearAllPendingTransactions,
} from '../lib/storage';
import { useAuth } from '../contexts/AuthContext';
import { useSubscription } from '../contexts/SubscriptionContext';
import { isNetworkAvailable } from '../lib/network';
import { syncPendingTransaction } from '../lib/transactionSync';

const SYNC_INTERVAL = 60 * 60 * 1000; // 1 hour in milliseconds
// 未同期データがある場合のリトライ間隔（短め）
const RETRY_INTERVAL = 60 * 1000; // 60 seconds

/** 同期ダイアログの表示種別 */
export type SyncDialogType =
  | 'confirm_sync'       // 「同期しますか？」
  | 'sync_error_clear';  // 「エラー発生。ローカルデータを削除しますか？」

export interface SyncDialogState {
  visible: boolean;
  type: SyncDialogType;
  /** エラー時: 対象 branch_id (ローカル削除に使う) */
  branchId?: string;
  /** エラー詳細メッセージ */
  errorMessage?: string;
  /** 未同期件数 */
  pendingCount?: number;
}

export const useSync = () => {
  const { authState } = useAuth();
  const { canSync } = useSubscription();
  const syncInProgress = useRef(false);
  const syncTimerRef = useRef<NodeJS.Timeout | null>(null);
  const retryTimerRef = useRef<NodeJS.Timeout | null>(null);
  // 前回のオンライン状態を記録（復帰検知用）
  const wasOfflineRef = useRef(false);
  // 起動時の確認ダイアログを一度だけ表示するフラグ
  const startupConfirmShownRef = useRef(false);

  const [syncDialog, setSyncDialog] = useState<SyncDialogState>({
    visible: false,
    type: 'confirm_sync',
  });

  const canUseSyncFlow =
    authState.status === 'login_code' ||
    (authState.status === 'authenticated' && canSync);

  const closeSyncDialog = useCallback(() => {
    setSyncDialog((prev) => ({ ...prev, visible: false }));
  }, []);

  const syncPendingTransactions = useCallback(async (): Promise<'ok' | 'error' | 'none'> => {
    if (!isSupabaseConfigured() || !canUseSyncFlow || syncInProgress.current) {
      return 'none';
    }
    if (!isNetworkAvailable()) {
      return 'none';
    }

    syncInProgress.current = true;
    let hasError = false;
    let errorBranchId: string | undefined;
    let errorMessage: string | undefined;

    try {
      const pendingTransactions = await getPendingTransactions();
      const unsynced = pendingTransactions.filter((t) => !t.synced);

      if (unsynced.length === 0) {
        console.log('No pending transactions to sync');
        await saveLastSyncTime();
        return 'none';
      }

      console.log(`Syncing ${unsynced.length} pending transactions...`);

      for (const transaction of unsynced) {
        try {
          await syncPendingTransaction(transaction);

          // Mark as synced
          await markTransactionSynced(transaction.id);
          console.log(`Transaction ${transaction.transaction_code} synced successfully`);
        } catch (err) {
          console.error('Error syncing individual transaction:', err);
          hasError = true;
          errorBranchId = transaction.branch_id;
          if (typeof err === 'object' && err && 'code' in err && err.code === '23503') {
            errorMessage = `branch_id が存在しません (${transaction.branch_id.slice(0, 8)}...)。\nDBリセット後にローカルの古いデータが残っている可能性があります。`;
          } else if (typeof err === 'object' && err && 'message' in err && typeof err.message === 'string') {
            errorMessage = err.message;
          }
        }
      }

      // Clean up synced transactions from local storage
      await clearSyncedTransactions();
      await saveLastSyncTime();

      if (hasError && errorBranchId) {
        // エラーが発生した場合、エラーダイアログを表示
        setSyncDialog({
          visible: true,
          type: 'sync_error_clear',
          branchId: errorBranchId,
          errorMessage: errorMessage ?? '同期中にエラーが発生しました',
        });
        return 'error';
      }

      console.log('Sync completed');
      return 'ok';
    } catch (error) {
      console.error('Sync error:', error);
      return 'error';
    } finally {
      syncInProgress.current = false;
    }
  }, [canUseSyncFlow]);

  /**
   * 未同期件数を確認し、1件以上あれば「同期しますか？」ダイアログを表示。
   * ダイアログの確認後に呼ばれる onConfirm で実際に同期する。
   */
  const promptSyncIfNeeded = useCallback(async () => {
    if (!isSupabaseConfigured() || !canUseSyncFlow) return;

    const pending = await getPendingTransactions();
    const unsynced = pending.filter((t) => !t.synced);
    if (unsynced.length === 0) return;

    setSyncDialog({
      visible: true,
      type: 'confirm_sync',
      pendingCount: unsynced.length,
    });
  }, [canUseSyncFlow]);

  const checkAndSync = useCallback(async () => {
    if (!isSupabaseConfigured() || !canUseSyncFlow) return;

    // 未同期データがあれば間隔に関わらず即時同期
    const pending = await getPendingTransactions();
    const hasUnsynced = pending.some((t) => !t.synced);
    if (hasUnsynced) {
      await syncPendingTransactions();
      return;
    }

    // 未同期なし: 最終同期から1時間以上経過していれば同期
    const lastSync = await getLastSyncTime();
    if (!lastSync) {
      await syncPendingTransactions();
      return;
    }
    const lastSyncTime = new Date(lastSync).getTime();
    if (Date.now() - lastSyncTime >= SYNC_INTERVAL) {
      await syncPendingTransactions();
    }
  }, [canUseSyncFlow, syncPendingTransactions]);

  // 未同期データが残っている間、短い間隔でリトライタイマーを張る
  const scheduleRetryIfNeeded = useCallback(async () => {
    if (!canUseSyncFlow) return;
    if (retryTimerRef.current) return; // すでにスケジュール済み
    const pending = await getPendingTransactions();
    const hasUnsynced = pending.some((t) => !t.synced);
    if (!hasUnsynced) return;
    retryTimerRef.current = setInterval(async () => {
      const stillPending = await getPendingTransactions();
      const stillUnsynced = stillPending.some((t) => !t.synced);
      if (!stillUnsynced) {
        // 全件同期済みになったらリトライタイマーを解除
        if (retryTimerRef.current) {
          clearInterval(retryTimerRef.current);
          retryTimerRef.current = null;
        }
        return;
      }
      await syncPendingTransactions();
    }, RETRY_INTERVAL);
  }, [canUseSyncFlow, syncPendingTransactions]);

  // Set up periodic sync
  useEffect(() => {
    // 起動時: 未同期データがあれば「同期しますか？」を1回だけ表示
    if (!startupConfirmShownRef.current) {
      startupConfirmShownRef.current = true;
      void promptSyncIfNeeded();
    }

    // 定期同期（1時間ごと、フォールバック用）
    syncTimerRef.current = setInterval(() => {
      void checkAndSync().then(() => scheduleRetryIfNeeded());
    }, SYNC_INTERVAL);

    // アプリフォアグラウンド復帰時に同期確認
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        void promptSyncIfNeeded();
      }
    };
    const subscription = AppState.addEventListener('change', handleAppStateChange);

    // Web: オンライン復帰イベントで確認ダイアログ
    const handleOnline = () => {
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        void promptSyncIfNeeded();
      }
    };
    const handleOffline = () => {
      wasOfflineRef.current = true;
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      if (syncTimerRef.current) clearInterval(syncTimerRef.current);
      if (retryTimerRef.current) clearInterval(retryTimerRef.current);
      subscription.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
    };
  }, [checkAndSync, scheduleRetryIfNeeded, promptSyncIfNeeded]);

  /** 「同期しますか？」→「はい」を押したとき */
  const handleConfirmSync = useCallback(async () => {
    closeSyncDialog();
    await syncPendingTransactions();
    await scheduleRetryIfNeeded();
  }, [closeSyncDialog, syncPendingTransactions, scheduleRetryIfNeeded]);

  /** 「ローカルデータを削除しますか？」→「はい」を押したとき */
  const handleConfirmClearLocal = useCallback(async (branchId: string) => {
    closeSyncDialog();
    await clearAllPendingTransactions(branchId);
    console.log('Local pending transactions cleared for branch:', branchId);
  }, [closeSyncDialog]);

  return {
    syncNow: syncPendingTransactions,
    checkAndSync,
    scheduleRetryIfNeeded,
    promptSyncIfNeeded,
    // ダイアログ制御
    syncDialog,
    closeSyncDialog,
    handleConfirmSync,
    handleConfirmClearLocal,
  };
};
