# Security Specification — Defect Note Database

## 1. Data Invariants
1. **Master Gate Ownership**: Every subcollection document (`models`, `parts`, `sections`, `lines`, `notes`, `snapshots`) resides under `/workspaces/{workspaceId}` and is accessible only to verified authenticated users whose UID matches `ownerId` or is explicitly listed in the workspace `memberUids` (bounded `<= 20`).
2. **Relational Consistency**: Every `DefectNote` created under `/workspaces/{workspaceId}/notes/{noteId}` must reference an existing `workspace`, `modelId`, and `partId` within the same workspace.
3. **Server Timestamp Integrity**: `createdAt` and `updatedAt` are strictly validated against `request.time`; `createdAt`, `createdBy`, `ownerId`, and `workspaceOwnerId` are immutable after creation.
4. **Strict Payload Keys & Bounds**: Every document enforces `keys().hasAll(...)` + `keys().hasOnly(...)`, regex-guarded document IDs (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and bounded string/array lengths.
5. **Query Security**: All `allow list` rules evaluate `resource.data` directly against `request.auth.uid` without `get()` or `exists()` lookups, and all write/read paths require `email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Unauthenticated Write**: Creating a `DefectNote` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Creating or reading a workspace with `email_verified: false` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: Creating a `DefectNote` where `createdBy` is set to another user's UID -> `PERMISSION_DENIED`.
4. **Shadow / Ghost Field Injection**: Creating a `DefectNote` with an extra key `"isApproved": true` -> `PERMISSION_DENIED`.
5. **ID Poisoning Attack**: Writing a document with a 300-character ID or invalid characters (`../hack`) -> `PERMISSION_DENIED`.
6. **Client Timestamp Forgery**: Creating a `DefectNote` with a backdated `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
7. **Orphaned DefectNote**: Creating a `DefectNote` referencing a non-existent `modelId` or `partId` -> `PERMISSION_DENIED`.
8. **Immutable Field Tampering**: Updating a `DefectNote` and attempting to change `createdBy`, `workspaceOwnerId`, or `createdAt` -> `PERMISSION_DENIED`.
9. **Unauthorized Update Field**: Updating a `Workspace` to change `ownerId` -> `PERMISSION_DENIED`.
10. **Invalid Enum / Negative Qty**: Creating a `DefectNote` with `disposition: "Scrapped"` or `affectedQty: -5` -> `PERMISSION_DENIED`.
11. **Unbounded Array / Resource Exhaustion**: Writing a `Workspace` with 25 `memberUids` or a 5,000-character `dispositionReason` -> `PERMISSION_DENIED`.
12. **Cross-Workspace Read / Blanket List**: Querying `/notes` for a workspace where the caller's UID is neither `workspaceOwnerId` nor in `memberUids` -> `PERMISSION_DENIED`.
