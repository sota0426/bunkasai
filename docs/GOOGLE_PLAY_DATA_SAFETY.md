# Google Play Data Safety Draft

## Summary

This draft is based on the current codebase and backend usage.

- Tracking: `No`
- Data encrypted in transit: `Yes`
- Data deletion request support: `Manual support response`

## Collected Data

### Personal info

1. Email address
- Collected: `Yes`
- Shared: `No`
- Required: `Optional`
- Purpose:
  - Account management
  - App functionality

2. Name
- Collected: `Yes`
- Shared: `No`
- Required: `Optional`
- Purpose:
  - Account management
  - App functionality

3. User IDs
- Collected: `Yes`
- Shared: `No`
- Required: `Yes`
- Purpose:
  - Account management
  - App functionality

### App activity / user-provided business data

4. App interactions / in-app content
Examples:
- 店舗情報
- メニュー情報
- 売上履歴
- 支出データ
- 注文データ
- 共有ログイン用情報

- Collected: `Yes`
- Shared: `No`
- Required: `No`
- Purpose:
  - App functionality

### Optional profile data

5. Profile photo
- Collected: `Yes` when provided by Google sign-in
- Shared: `No`
- Required: `Optional`
- Purpose:
  - Account management
  - App functionality

## Not Declared As Collected

The current implementation does not appear to collect these as app data:

- Precise location
- Approximate location
- Contacts
- Messages
- Photos from device library
- Videos from device library
- Audio files
- Health and fitness
- Financial information such as bank account or card number
- Web browsing history
- Search history
- Advertising ID
- Diagnostics / analytics SDK event data

## Third Parties

### Supabase

Used for:

- Authentication
- User profile storage
- Subscription state
- Cloud sync for store operations

### Google

Used for:

- Optional Google sign-in

### Stripe

Used for:

- Checkout session creation for paid plans

Notes:

- Card or PayPay payment details are not entered into the app UI itself.
- Purchase flows are redirected to Stripe Checkout in the browser.

## Console Answering Notes

If Google Play Console asks whether data is shared, the conservative draft for this app is:

- `No` for advertising or analytics sharing
- `No` for selling user data
- `No` for cross-app tracking

If Google asks whether data collection is optional:

- Login-related personal info is optional because guest/demo usage exists.
- Cloud-sync business data is optional because guest mode can be used locally.

## Review Risk Notes

The current Android manifest contains these permissions:

- `android.permission.INTERNET`
- `android.permission.READ_EXTERNAL_STORAGE`
- `android.permission.WRITE_EXTERNAL_STORAGE`
- `android.permission.VIBRATE`
- `android.permission.SYSTEM_ALERT_WINDOW`

These do not automatically change the Data safety form, but they may invite review questions. The storage permissions should be re-checked before production if they are no longer needed.
