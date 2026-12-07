# Royal Fan QC — Upgrade Notes

## Included in this upgrade

- Expanded QC dashboard with a disposition mix (Rejected vs Rework) and a top responsible-sections view.
- Kept the existing 7-day trend, model ranking, recent defect entries, summary builder, validation catalog, Firebase workspace sync, and existing data structures.
- Improved keyboard focus visibility, touch feedback, text rendering, reduced-motion handling, and safe-area support for mobile devices.
- Updated app title and mobile browser theme to Royal Fan QC.
- Removed client-side automatic creation of a privileged Admin account from a built-in fallback credential. Admin accounts must be provisioned deliberately in Firebase Authentication.
- Hid section-account passwords in the visible account list and made the password-change form ask the administrator to enter the current password instead of pre-filling it from the account record.

## Data compatibility

This update does not intentionally rename or delete Firestore collections, document fields, local-storage keys, or existing defect records. Existing workspace data and defect note formats remain in place.

## Important security follow-up

The current application still contains a legacy design in which section-account passwords are stored in Firestore for account-management workflows. The password is no longer displayed in the account list, but this legacy field has **not** been removed from the database or from all account-management logic because doing so safely requires migrating account deletion/password management to a trusted server-side Firebase Admin SDK function. Do not treat the client app alone as a complete security boundary. Plan a separate migration before using this system for highly sensitive credentials.

## Deployment checklist

1. Keep a backup/export of the existing Firestore workspace before deploying.
2. Deploy the updated web build to the same Firebase project and hosting origin.
3. Confirm the existing Admin account is already provisioned in Firebase Authentication. New installations must create the Admin account explicitly in Firebase Authentication; the app no longer auto-creates it.
4. Test sign-in for Admin and one existing Section User.
5. Create a test defect note and confirm it appears on a second signed-in device.
6. Test Summary export, approval requests, and catalog validation.
7. Build the Android package from the updated web assets using the existing Capacitor setup.

## Verification status

Source-level changes were applied. A production build/type-check could not be completed in this environment because package installation did not finish; run `npm install` followed by `npm run lint` and `npm run build` in the project environment before deployment.
