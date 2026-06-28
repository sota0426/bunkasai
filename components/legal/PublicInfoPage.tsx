import { Linking, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

type PublicInfoPageProps = {
  kind: 'privacy' | 'delete-account';
  onBack?: () => void;
};

const SUPPORT_URL = 'https://festival-pos-app.vercel.app';

const openSupportUrl = async () => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.location.href = SUPPORT_URL;
    return;
  }
  await Linking.openURL(SUPPORT_URL);
};

export const PublicInfoPage = ({ kind, onBack }: PublicInfoPageProps) => {
  const isPrivacy = kind === 'privacy';

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <ScrollView contentContainerClassName="px-6 py-6">
        {onBack ? (
          <TouchableOpacity onPress={onBack} className="mb-6 self-start">
            <Text className="text-base font-medium text-blue-600">&larr; 戻る</Text>
          </TouchableOpacity>
        ) : null}

        <View className="rounded-3xl bg-white p-6">
          <Text className="text-3xl font-bold text-slate-900">
            {isPrivacy ? 'プライバシーポリシー' : 'アカウント削除'}
          </Text>
          <Text className="mt-2 text-sm leading-6 text-slate-500">
            文化祭レジ
          </Text>

          {isPrivacy ? (
            <View className="mt-6 gap-5">
              <View>
                <Text className="text-base font-bold text-slate-900">1. 取得する情報</Text>
                <Text className="mt-2 text-sm leading-6 text-slate-600">
                  ログイン時にはメールアドレス、Google または Apple アカウント情報、プロフィール情報を取得する場合があります。利用データとして、店舗設定、商品、売上、支出、注文情報などを保存します。
                </Text>
              </View>
              <View>
                <Text className="text-base font-bold text-slate-900">2. 利用目的</Text>
                <Text className="mt-2 text-sm leading-6 text-slate-600">
                  認証、データ同期、店舗運用機能の提供、障害対応、サービス改善のために利用します。
                </Text>
              </View>
              <View>
                <Text className="text-base font-bold text-slate-900">3. 保存先</Text>
                <Text className="mt-2 text-sm leading-6 text-slate-600">
                  未ログイン時の一部データは端末内に保存されます。ログイン時の認証情報および同期対象データは Supabase、Google、Apple、Stripe などの外部サービスを通じて処理される場合があります。
                </Text>
              </View>
              <View>
                <Text className="text-base font-bold text-slate-900">4. 保持と削除</Text>
                <Text className="mt-2 text-sm leading-6 text-slate-600">
                  アカウント削除はアプリ内のアカウント画面から実行できます。クラウド上の同期データは、利用停止や削除依頼に応じて削除されるほか、最終更新から 1 年を目安に順次整理される場合があります。
                </Text>
              </View>
            </View>
          ) : (
            <View className="mt-6 gap-5">
              <View>
                <Text className="text-base font-bold text-slate-900">アプリ内から削除できます</Text>
                <Text className="mt-2 text-sm leading-6 text-slate-600">
                  ログイン後、アカウント画面の「アカウント削除」から削除手続きを開始できます。
                </Text>
              </View>
              <View>
                <Text className="text-base font-bold text-slate-900">削除されるデータ</Text>
                <Text className="mt-2 text-sm leading-6 text-slate-600">
                  プロフィール情報、サブスクリプション情報、店舗運営に関連する同期データ、ログイン用アカウント情報が削除対象です。端末内ローカルデータは、アプリ削除または端末側操作で消去してください。
                </Text>
              </View>
              <View>
                <Text className="text-base font-bold text-slate-900">ログインできない場合</Text>
                <Text className="mt-2 text-sm leading-6 text-slate-600">
                  ログインできない場合は、ストア掲載情報の連絡先から削除依頼を行ってください。
                </Text>
              </View>
            </View>
          )}

          <TouchableOpacity
            onPress={openSupportUrl}
            activeOpacity={0.85}
            className="mt-8 rounded-2xl bg-slate-900 px-4 py-3"
          >
            <Text className="text-center text-sm font-bold text-white">公式サイトを開く</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};
