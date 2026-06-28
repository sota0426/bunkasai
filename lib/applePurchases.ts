import { Platform } from 'react-native';
import Purchases, { CustomerInfo, LOG_LEVEL, PurchasesPackage } from 'react-native-purchases';

export type ApplePaidPlan = 'store' | 'org_standard' | 'org_premium';

const APPLE_API_KEY = process.env.EXPO_PUBLIC_RC_APPLE_API_KEY ?? '';

const PACKAGE_ID_BY_PLAN: Record<ApplePaidPlan, string> = {
  store: process.env.EXPO_PUBLIC_RC_PACKAGE_STORE ?? 'store',
  org_standard: process.env.EXPO_PUBLIC_RC_PACKAGE_ORG_STANDARD ?? 'org_standard',
  org_premium: process.env.EXPO_PUBLIC_RC_PACKAGE_ORG_PREMIUM ?? 'org_premium',
};

let configuredUserId: string | null = null;
let purchasesConfigured = false;

export const canUseApplePurchases = (): boolean =>
  Platform.OS === 'ios' && APPLE_API_KEY.trim().length > 0;

const findPackageForPlan = (packages: PurchasesPackage[], plan: ApplePaidPlan): PurchasesPackage | null => {
  const expectedPackageId = PACKAGE_ID_BY_PLAN[plan];

  return (
    packages.find((pkg) => pkg.identifier === expectedPackageId) ??
    packages.find((pkg) => pkg.product.identifier === expectedPackageId) ??
    packages.find((pkg) => pkg.identifier === plan) ??
    packages.find((pkg) => pkg.product.identifier === plan) ??
    null
  );
};

export const ensureApplePurchasesConfigured = async (appUserId: string): Promise<void> => {
  if (!canUseApplePurchases()) {
    throw new Error('Apple in-app purchases are not configured.');
  }

  if (!purchasesConfigured) {
    Purchases.configure({
      apiKey: APPLE_API_KEY,
      appUserID: appUserId,
    });
    await Purchases.setLogLevel(LOG_LEVEL.INFO);
    purchasesConfigured = true;
    configuredUserId = appUserId;
    return;
  }

  if (configuredUserId !== appUserId) {
    await Purchases.logIn(appUserId);
    configuredUserId = appUserId;
  }
};

export const purchaseApplePlan = async (
  appUserId: string,
  plan: ApplePaidPlan,
): Promise<CustomerInfo> => {
  await ensureApplePurchasesConfigured(appUserId);

  const offerings = await Purchases.getOfferings();
  const allPackages = Object.values(offerings.all).flatMap((offering) => offering.availablePackages);
  const targetPackage = findPackageForPlan(allPackages, plan);

  if (!targetPackage) {
    throw new Error(`RevenueCat package not found for plan: ${plan}`);
  }

  const result = await Purchases.purchasePackage(targetPackage);
  return result.customerInfo;
};

export const restoreApplePurchases = async (appUserId: string): Promise<CustomerInfo> => {
  await ensureApplePurchasesConfigured(appUserId);
  return Purchases.restorePurchases();
};

export const openAppleSubscriptionManagement = async (appUserId: string): Promise<string | null> => {
  await ensureApplePurchasesConfigured(appUserId);
  const customerInfo = await Purchases.getCustomerInfo();
  return customerInfo.managementURL;
};

export const isApplePurchaseCancelled = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'userCancelled' in error &&
  error.userCancelled === true;
