# Royal Fan QC — Defect Note Database

React + TypeScript + Vite quality-control application for Royal Fan Industry. The project includes Firebase Authentication/Firestore cloud workspaces, defect entry, summary reporting, model/part validation, PWA support, and Capacitor Android configuration.

## Run locally

```bash
npm install
npm run dev
```

## Verify before deployment

```bash
npm run lint
npm run build
```

See [UPGRADE_NOTES.md](./UPGRADE_NOTES.md) for the current upgrade scope, compatibility notes, security follow-up, and deployment checklist.

**Important:** Keep Firebase credentials and private environment values out of source control. Admin accounts must be provisioned explicitly in Firebase Authentication.
