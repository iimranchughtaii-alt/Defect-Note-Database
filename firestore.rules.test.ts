/**
 * Dirty Dozen Security Rule Verification Cases for Defect Note Database
 * Each case maps an adversarial payload to the Firestore security rule invariant that rejects it.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  targetPath: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  payload: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedBy: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Write',
    targetPath: '/workspaces/owner1/notes/n1',
    operation: 'create',
    payload: { auth: null, id: 'n1', affectedQty: 1 },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isSignedIn() requires request.auth != null',
  },
  {
    id: 2,
    name: 'Unverified Email Spoof',
    targetPath: '/workspaces/owner1',
    operation: 'create',
    payload: { auth: { uid: 'owner1', email_verified: false }, ownerId: 'owner1' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isSignedIn() requires request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Identity Spoofing on Create',
    targetPath: '/workspaces/owner1/notes/n2',
    operation: 'create',
    payload: { authUid: 'attacker1', createdBy: 'owner1' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdBy == request.auth.uid',
  },
  {
    id: 4,
    name: 'Shadow / Ghost Field Injection',
    targetPath: '/workspaces/owner1/notes/n3',
    operation: 'create',
    payload: { id: 'n3', isApproved: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidDefectNote() keys().hasOnly([...])',
  },
  {
    id: 5,
    name: 'ID Poisoning Attack',
    targetPath: '/workspaces/owner1/notes/invalid..id',
    operation: 'create',
    payload: { id: 'invalid..id' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidId(noteId) regex ^[a-zA-Z0-9_\\-]+$',
  },
  {
    id: 6,
    name: 'Client Timestamp Forgery',
    targetPath: '/workspaces/owner1/notes/n4',
    operation: 'create',
    payload: { createdAt: '2020-01-01T00:00:00.000Z' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 7,
    name: 'Orphaned DefectNote',
    targetPath: '/workspaces/owner1/notes/n5',
    operation: 'create',
    payload: { modelId: 'nonexistent-model', partId: 'nonexistent-part' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'exists(/workspaces/.../models/...) && exists(/workspaces/.../parts/...)',
  },
  {
    id: 8,
    name: 'Floor User Direct Note or Catalog Modification',
    targetPath: '/workspaces/owner1/notes/n6',
    operation: 'update',
    payload: { authUid: 'sectionUser1', dispositionReason: 'Modified without approval' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isWorkspaceOwner(workspaceId) restricts direct note/model/part/section/line updates & deletes to Admin',
  },
  {
    id: 9,
    name: 'Self-Approved ChangeRequest or Owner Takeover',
    targetPath: '/workspaces/owner1/changeRequests/req1',
    operation: 'create',
    payload: { authUid: 'sectionUser1', status: 'approved' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: "incoming().status == 'pending' on create and isWorkspaceOwner(workspaceId) on approval update",
  },
  {
    id: 10,
    name: 'Invalid Disposition & Negative Qty',
    targetPath: '/workspaces/owner1/notes/n7',
    operation: 'create',
    payload: { disposition: 'Scrapped', affectedQty: -5 },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: "data.disposition in ['Rejected', 'Rework'] && data.affectedQty >= 1",
  },
  {
    id: 11,
    name: 'Unbounded Array / Resource Exhaustion',
    targetPath: '/workspaces/owner1',
    operation: 'update',
    payload: { memberUidsCount: 25 },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidMemberList() limits memberUids.size() <= 20',
  },
  {
    id: 12,
    name: 'Section User Listing Section Account Credentials',
    targetPath: '/workspaces/owner1/sectionAccounts',
    operation: 'list',
    payload: { callerUid: 'sectionUser1', workspaceOwnerId: 'owner1' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'allow list checks existing().workspaceOwnerId == request.auth.uid on sectionAccounts',
  },
];
