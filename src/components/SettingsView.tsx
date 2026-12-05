import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderPlus,
  Info,
  KeyRound,
  Layers,
  Link2,
  Lock,
  LogIn,
  LogOut,
  Monitor,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
  SecuritySettings,
} from '../types/qc';
import type {
  CloudWorkspaceDoc,
  SectionAccountSpec,
  UserWorkspaceLink,
} from '../services/qcCloudSync';
import { FIREBASE_AUTH_CONSOLE_URL, formatUsernameDisplay } from '../firebase';
import {
  matchesSectionScope,
  normalizeSectionNames,
  sectionsOverlap,
} from '../utils/validation';

type SecurityModalTab = 'cloud' | 'sharedLines' | 'pin' | 'passwords' | 'system';

export interface CloudUserInfo {
  uid: string;
  email: string | null;
  displayName: string | null;
}

interface SettingsViewProps {
  security: SecuritySettings;
  activeSection: string;
  sections: ResponsibleSectionSpec[];
  lines: ProductionLineSpec[];
  models?: ProductModel[];
  parts?: PartSpec[];
  isSettingsUnlocked: boolean;
  onUnlockSettings: () => void;
  onLockSettings: () => void;
  onChangeActiveSection: (name: string) => void;
  onSaveLine: (line: ProductionLineSpec, previousName?: string) => void;
  onDeleteLine: (id: string) => void;
  onUpdateSecurity: (next: SecuritySettings) => void;
  onNotify?: (title: string, message?: string, type?: 'success' | 'error') => void;
  cloudUser: CloudUserInfo | null;
  cloudWorkspace: CloudWorkspaceDoc | null;
  userWorkspaceLink: UserWorkspaceLink | null;
  sectionAccounts: SectionAccountSpec[];
  cloudConnecting: boolean;
  onCloudSignIn: () => Promise<void>;
  onUsernameSignIn: (username: string, password: string) => Promise<string | null>;
  onCreateSectionAccount: (
    username: string,
    password: string,
    sectionName: string,
    inspectorName: string,
    lineEnabled?: boolean
  ) => Promise<string | null>;
  onToggleSectionAccount: (accountId: string, active: boolean) => Promise<void>;
  onUpdateSectionAccount?: (
    accountId: string,
    updates: { sectionName?: string; inspectorName?: string }
  ) => Promise<string | null>;
  onChangeSectionAccountPassword?: (
    accountId: string,
    currentPassword: string,
    newPassword: string
  ) => Promise<string | null>;
  onChangeSuperAdminPassword?: (
    currentPassword: string,
    newPassword: string
  ) => Promise<string | null>;
  onRenameSection?: (oldName: string, newName: string) => Promise<string | null>;
  onDeleteSection?: (sectionName: string) => Promise<string | null>;
  onUpdateSectionAccountsLineEnabled: (
    accountIds: string[],
    lineEnabled: boolean
  ) => Promise<void>;
  onDeleteSectionAccount: (accountId: string) => Promise<void>;
  onDeleteAllSectionAccounts?: () => Promise<void> | void;
  onCloudSignOut: () => Promise<void>;
  onConnectWorkspace: (targetWorkspaceId: string) => Promise<boolean>;
  onUseOwnWorkspace: () => Promise<void>;
  onUpdateWorkspaceMembers: (memberUids: string[]) => Promise<boolean>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  security,
  activeSection,
  sections,
  lines,
  models = [],
  parts = [],
  isSettingsUnlocked,
  onUnlockSettings,
  onLockSettings,
  onChangeActiveSection,
  onSaveLine,
  onDeleteLine,
  onUpdateSecurity,
  onNotify,
  cloudUser,
  cloudWorkspace,
  userWorkspaceLink,
  sectionAccounts,
  cloudConnecting,
  onCloudSignIn,
  onUsernameSignIn,
  onCreateSectionAccount,
  onToggleSectionAccount,
  onUpdateSectionAccount,
  onChangeSectionAccountPassword,
  onChangeSuperAdminPassword,
  onRenameSection,
  onDeleteSection,
  onUpdateSectionAccountsLineEnabled,
  onDeleteSectionAccount,
  onDeleteAllSectionAccounts,
  onCloudSignOut,
  onConnectWorkspace,
  onUseOwnWorkspace,
  onUpdateWorkspaceMembers,
}) => {
  const isSectionUser = userWorkspaceLink?.role === 'section';

  // Section Directory / Modals state
  const [sectionSearch, setSectionSearch] = useState('');
  const [selectedSectionModal, setSelectedSectionModal] = useState<string | null>(null);
  const [showCreateSectionModal, setShowCreateSectionModal] = useState(false);
  const [editingSectionTarget, setEditingSectionTarget] = useState<string | null>(null);
  const [editSectionDraft, setEditSectionDraft] = useState('');
  const [editSectionError, setEditSectionError] = useState<string | null>(null);
  const [deletingSectionTarget, setDeletingSectionTarget] = useState<string | null>(null);
  const [deleteSectionPin, setDeleteSectionPin] = useState('');
  const [deleteSectionError, setDeleteSectionError] = useState<string | null>(null);
  const [showDeleteAllUsersModal, setShowDeleteAllUsersModal] = useState(false);
  const [deleteAllUsersPin, setDeleteAllUsersPin] = useState('');
  const [deleteAllUsersError, setDeleteAllUsersError] = useState<string | null>(null);

  // Create Section Modal state
  const [createSecName, setCreateSecName] = useState('');
  const [createSecInspector, setCreateSecInspector] = useState('');
  const [createSecUsername, setCreateSecUsername] = useState('');
  const [createSecPassword, setCreateSecPassword] = useState('');
  const [createSecLineEnabled, setCreateSecLineEnabled] = useState(true);
  const [showCreateSecPass, setShowCreateSecPass] = useState(false);
  const [createSecError, setCreateSecError] = useState<string | null>(null);

  // Add User inside Selected Section Window state
  const [addUserInspector, setAddUserInspector] = useState('');
  const [addUserUsername, setAddUserUsername] = useState('');
  const [addUserPassword, setAddUserPassword] = useState('');
  const [showAddUserPass, setShowAddUserPass] = useState(false);
  const [addUserError, setAddUserError] = useState<string | null>(null);

  // Inline Edit User Inspector inside Selected Section Window
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editingAccountInspector, setEditingAccountInspector] = useState('');

  // Inline Change Floor User Password inside Selected Section Window
  const [passwordAccountId, setPasswordAccountId] = useState<string | null>(null);
  const [floorCurrentPass, setFloorCurrentPass] = useState('');
  const [floorNewPass, setFloorNewPass] = useState('');
  const [floorConfirmPass, setFloorConfirmPass] = useState('');
  const [showFloorPassFields, setShowFloorPassFields] = useState(false);
  const [floorPassError, setFloorPassError] = useState<string | null>(null);

  // Lines state inside Selected Section Window & Shared Lines
  const [sectionNewLineName, setSectionNewLineName] = useState('');
  const [sectionLineError, setSectionLineError] = useState<string | null>(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editingLineName, setEditingLineName] = useState('');

  // Security & Cloud Window state
  const [showSecurityCloudModal, setShowSecurityCloudModal] = useState(false);
  const [securityModalTab, setSecurityModalTab] = useState<SecurityModalTab>('cloud');

  // Cloud Auth state inside Security & Cloud Modal
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showAdvancedCloud, setShowAdvancedCloud] = useState(false);
  const [targetWorkspaceInput, setTargetWorkspaceInput] = useState('');
  const [newMemberUidInput, setNewMemberUidInput] = useState('');
  const [cloudActionError, setCloudActionError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'ws' | 'uid' | null>(null);

  // Shared Lines state inside Security & Cloud Modal
  const [sharedNewLineName, setSharedNewLineName] = useState('');
  const [sharedLineError, setSharedLineError] = useState<string | null>(null);

  // Master Settings Tab Lock Gate state
  const [settingsUnlockInput, setSettingsUnlockInput] = useState('');
  const [settingsUnlockError, setSettingsUnlockError] = useState<string | null>(null);
  const [showSettingsUnlockPass, setShowSettingsUnlockPass] = useState(false);

  // Unified Security Password change state
  const [currentMasterPass, setCurrentMasterPass] = useState('');
  const [newMasterPass, setNewMasterPass] = useState('');
  const [confirmMasterPass, setConfirmMasterPass] = useState('');
  const [showMasterPassFields, setShowMasterPassFields] = useState(false);
  const [masterPassError, setMasterPassError] = useState<string | null>(null);

  // Super Admin Login Password change state
  const [superAdminCurrentPass, setSuperAdminCurrentPass] = useState('');
  const [superAdminNewPass, setSuperAdminNewPass] = useState('');
  const [superAdminConfirmPass, setSuperAdminConfirmPass] = useState('');
  const [showSuperAdminPassFields, setShowSuperAdminPassFields] = useState(false);
  const [superAdminPassError, setSuperAdminPassError] = useState<string | null>(null);

  // Edit / Delete 4-digit PIN state
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPins, setShowPins] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  // Quick toggle guard when disabling any security lock
  const [toggleVerifyMode, setToggleVerifyMode] = useState<
    'settings' | 'pin' | 'validation' | null
  >(null);
  const [toggleSecretInput, setToggleSecretInput] = useState('');
  const [toggleSecretError, setToggleSecretError] = useState<string | null>(null);

  // Floor user search inside Cloud Setting
  const [floorModelSearch, setFloorModelSearch] = useState('');

  useEffect(() => {
    if (isSectionUser) {
      setSelectedSectionModal(null);
      setShowCreateSectionModal(false);
      setEditingSectionTarget(null);
      setDeletingSectionTarget(null);
      setShowSecurityCloudModal(false);
    }
  }, [isSectionUser]);

  const unifiedPassword = security.settingsPassword;
  const settingsAccessOpen = isSectionUser || !security.settingsLockEnabled || isSettingsUnlocked;
  const isOwnerAccount = Boolean(
    cloudUser && cloudWorkspace && cloudWorkspace.ownerId === cloudUser.uid
  );

  const loginSectionNames = useMemo(() => {
    const map = new Map<string, string>();
    const add = (raw?: string) => {
      const clean = (raw ?? '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    };
    for (const acc of sectionAccounts) add(acc.sectionName);
    add(activeSection);
    for (const ln of lines) {
      for (const s of ln.sectionNames ?? []) add(s);
    }
    for (const m of models) {
      for (const s of m.sectionNames ?? []) add(s);
    }
    for (const p of parts) {
      for (const s of p.sectionNames ?? []) add(s);
    }
    for (const sec of sections) {
      for (const s of sec.sectionNames ?? []) add(s);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [sectionAccounts, activeSection, lines, models, parts, sections]);

  const filteredSectionsList = useMemo(() => {
    const q = sectionSearch.trim().toLowerCase();
    if (!q) return loginSectionNames;
    return loginSectionNames.filter((s) => s.toLowerCase().includes(q));
  }, [loginSectionNames, sectionSearch]);

  const sharedLines = useMemo(
    () => lines.filter((l) => normalizeSectionNames(l.sectionNames).length === 0),
    [lines]
  );

  // Selected Section Modal computed values
  const modalSectionAccounts = useMemo(() => {
    if (!selectedSectionModal) return [];
    const target = selectedSectionModal.trim().toLowerCase();
    return sectionAccounts.filter((a) => a.sectionName.trim().toLowerCase() === target);
  }, [selectedSectionModal, sectionAccounts]);

  const modalSectionLineEnabled = useMemo(() => {
    if (modalSectionAccounts.length > 0) {
      return modalSectionAccounts[0].lineEnabled ?? security.lineEnabled;
    }
    return security.lineEnabled;
  }, [modalSectionAccounts, security.lineEnabled]);

  const modalSectionLines = useMemo(() => {
    if (!selectedSectionModal) return [];
    return lines.filter((l) => matchesSectionScope(l.sectionNames, selectedSectionModal));
  }, [lines, selectedSectionModal]);

  // Floor User Cloud Setting computed values
  const floorSectionName =
    activeSection.trim() || userWorkspaceLink?.sectionName?.trim() || '';

  const floorScopedModels = useMemo(() => {
    const base = floorSectionName
      ? models.filter((m) => matchesSectionScope(m.sectionNames, floorSectionName))
      : models;
    const q = floorModelSearch.trim().toLowerCase();
    const filtered = q ? base.filter((m) => m.name.toLowerCase().includes(q)) : base;
    return [...filtered].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'Active' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [models, floorSectionName, floorModelSearch]);

  const floorScopedParts = useMemo(() => {
    const base = floorSectionName
      ? parts.filter((p) => matchesSectionScope(p.sectionNames, floorSectionName))
      : parts;
    return base.filter((p) => p.active);
  }, [parts, floorSectionName]);

  const openSectionWindow = (sectionName: string) => {
    setSelectedSectionModal(sectionName);
    setAddUserInspector('');
    setAddUserUsername('');
    setAddUserPassword('');
    setAddUserError(null);
    setSectionNewLineName('');
    setSectionLineError(null);
    setEditingLineId(null);
    setEditingLineName('');
    setEditingAccountId(null);
    setEditingAccountInspector('');
    setPasswordAccountId(null);
    setFloorCurrentPass('');
    setFloorNewPass('');
    setFloorConfirmPass('');
    setFloorPassError(null);
  };

  const openEditSectionWindow = (sectionName: string) => {
    setEditingSectionTarget(sectionName);
    setEditSectionDraft(sectionName);
    setEditSectionError(null);
  };

  const openDeleteSectionWindow = (sectionName: string) => {
    setDeletingSectionTarget(sectionName);
    setDeleteSectionPin('');
    setDeleteSectionError(null);
  };

  const handleUnlockSettingsTab = (e: React.FormEvent) => {
    e.preventDefault();
    if (settingsUnlockInput !== unifiedPassword) {
      setSettingsUnlockError('Incorrect Settings password.');
      return;
    }
    setSettingsUnlockError(null);
    setSettingsUnlockInput('');
    onUnlockSettings();
    onNotify?.('Settings Unlocked', 'Section controls are open.', 'success');
  };

  const handleAddLineForScope = (
    e: React.FormEvent,
    lineName: string,
    targetSections: string[],
    onReset: () => void,
    onError: (msg: string | null) => void
  ) => {
    e.preventDefault();
    if (isSectionUser) return;
    const trimmed = lineName.trim();
    if (!trimmed) {
      onError('Enter a Line name (e.g. AC Line, DC Line).');
      return;
    }
    const cleanSections = normalizeSectionNames(targetSections);
    const duplicate = lines.find(
      (l) =>
        l.name.toLowerCase() === trimmed.toLowerCase() &&
        sectionsOverlap(l.sectionNames, cleanSections)
    );
    if (duplicate) {
      const scopeLabel =
        normalizeSectionNames(duplicate.sectionNames).length > 0
          ? normalizeSectionNames(duplicate.sectionNames).join(', ')
          : 'All Sections';
      onError(`Line "${trimmed}" already exists in ${scopeLabel}.`);
      return;
    }
    onError(null);
    onSaveLine({
      id: `line-${Date.now().toString().slice(-6)}`,
      name: trimmed,
      active: true,
      sectionNames: cleanSections,
      updatedAt: new Date().toISOString(),
    });
    onReset();
    onNotify?.(
      'Line Added',
      cleanSections.length > 0
        ? `"${trimmed}" added for ${cleanSections.join(', ')}.`
        : `"${trimmed}" added for All Sections.`,
      'success'
    );
  };

  const handleSaveEditedLineName = (line: ProductionLineSpec) => {
    if (isSectionUser) return;
    const trimmed = editingLineName.trim();
    if (!trimmed) {
      setSectionLineError('Line name cannot be empty.');
      setSharedLineError('Line name cannot be empty.');
      return;
    }
    const cleanSections = normalizeSectionNames(line.sectionNames);
    const duplicate = lines.find(
      (l) =>
        l.id !== line.id &&
        l.name.toLowerCase() === trimmed.toLowerCase() &&
        sectionsOverlap(l.sectionNames, cleanSections)
    );
    if (duplicate) {
      const msg = `Line "${trimmed}" already exists in this scope.`;
      setSectionLineError(msg);
      setSharedLineError(msg);
      return;
    }
    setSectionLineError(null);
    setSharedLineError(null);
    onSaveLine(
      {
        ...line,
        name: trimmed,
        updatedAt: new Date().toISOString(),
      },
      line.name
    );
    setEditingLineId(null);
    setEditingLineName('');
    onNotify?.('Line Updated', `Updated to "${trimmed}".`, 'success');
  };

  const handleUpdateUnifiedPassword = (e: React.FormEvent) => {
    e.preventDefault();
    setMasterPassError(null);
    if (currentMasterPass !== unifiedPassword) {
      setMasterPassError('Current Security password is incorrect.');
      return;
    }
    if (newMasterPass.trim().length < 4) {
      setMasterPassError('New password must be at least 4 characters.');
      return;
    }
    if (newMasterPass !== confirmMasterPass) {
      setMasterPassError('New password and Confirm password do not match.');
      return;
    }
    const updated = newMasterPass.trim();
    onUpdateSecurity({
      ...security,
      settingsPassword: updated,
      validationPassword: updated,
      sectionPassword: updated,
    });
    setCurrentMasterPass('');
    setNewMasterPass('');
    setConfirmMasterPass('');
    onNotify?.(
      'Unified Security Password Updated',
      'Same password updated for Settings Tab and Validation Tab.',
      'success'
    );
  };

  const handleUpdatePin = (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (currentPin.trim() !== security.editDeletePin) {
      setPinError('Current 4-digit PIN is incorrect.');
      return;
    }
    if (!/^\d{4}$/.test(newPin)) {
      setPinError('New PIN must be exactly 4 numeric digits (0-9).');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('New PIN and Confirm PIN do not match.');
      return;
    }
    onUpdateSecurity({
      ...security,
      editDeletePin: newPin,
      pinEnabled: true,
    });
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    onNotify?.('Edit & Delete PIN Updated', '4-digit PIN saved successfully.', 'success');
  };

  const handleToggleSettingsLockClick = () => {
    if (!security.settingsLockEnabled) {
      onUpdateSecurity({ ...security, settingsLockEnabled: true });
      onLockSettings();
      onNotify?.('Settings Tab Lock Enabled', 'Password is required to open Settings.', 'success');
      return;
    }
    setToggleSecretInput('');
    setToggleSecretError(null);
    setToggleVerifyMode('settings');
  };

  const handleTogglePinClick = () => {
    if (!security.pinEnabled) {
      onUpdateSecurity({ ...security, pinEnabled: true });
      onNotify?.('PIN Security Enabled', '4-digit PIN is required for Edit & Delete.', 'success');
      return;
    }
    setToggleSecretInput('');
    setToggleSecretError(null);
    setToggleVerifyMode('pin');
  };

  const handleToggleValidationLockClick = () => {
    if (!security.validationLockEnabled) {
      onUpdateSecurity({ ...security, validationLockEnabled: true });
      onNotify?.(
        'Validation Lock Enabled',
        'Password is required to open Models & Parts.',
        'success'
      );
      return;
    }
    setToggleSecretInput('');
    setToggleSecretError(null);
    setToggleVerifyMode('validation');
  };

  const handleConfirmDisableToggle = (e: React.FormEvent) => {
    e.preventDefault();
    if (toggleVerifyMode === 'settings') {
      if (toggleSecretInput !== unifiedPassword) {
        setToggleSecretError('Incorrect Security password.');
        return;
      }
      onUpdateSecurity({ ...security, settingsLockEnabled: false });
      setToggleVerifyMode(null);
      onNotify?.('Settings Tab Lock Disabled', 'Settings opens directly.', 'success');
      return;
    }
    if (toggleVerifyMode === 'pin') {
      if (toggleSecretInput.trim() !== security.editDeletePin) {
        setToggleSecretError('Incorrect 4-digit PIN.');
        return;
      }
      onUpdateSecurity({ ...security, pinEnabled: false });
      setToggleVerifyMode(null);
      onNotify?.('PIN Disabled', 'Edit & Delete will prompt without PIN.', 'success');
      return;
    }
    if (toggleVerifyMode === 'validation') {
      if (toggleSecretInput !== unifiedPassword) {
        setToggleSecretError('Incorrect Security password.');
        return;
      }
      onUpdateSecurity({ ...security, validationLockEnabled: false });
      setToggleVerifyMode(null);
      onNotify?.('Validation Lock Disabled', 'Models & Parts opens directly.', 'success');
    }
  };

  // LOCK GATE FOR ADMIN
  if (!isSectionUser && !settingsAccessOpen) {
    return (
      <div className="mx-auto max-w-md py-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-start gap-3 border-b border-slate-200 pb-4">
            <Lock className="mt-0.5 h-6 w-6 shrink-0 text-[#E9222A]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Settings Tab Locked</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Enter your Security Password to manage Sections, Users, and Settings.
              </p>
            </div>
          </div>

          <form onSubmit={handleUnlockSettingsTab} className="mt-5 space-y-4">
            {settingsUnlockError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
                {settingsUnlockError}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="unlock-settings-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Security Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowSettingsUnlockPass((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  {showSettingsUnlockPass ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  <span>{showSettingsUnlockPass ? 'Hide' : 'Show'}</span>
                </button>
              </div>
              <input
                id="unlock-settings-password"
                type={showSettingsUnlockPass ? 'text' : 'password'}
                autoFocus
                value={settingsUnlockInput}
                onChange={(e) => {
                  setSettingsUnlockError(null);
                  setSettingsUnlockInput(e.target.value);
                }}
                placeholder="Enter security password"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
            >
              <Unlock className="h-4 w-4" />
              <span>Unlock Settings</span>
            </button>
          </form>
        </section>
      </div>
    );
  }

  // FLOOR USER CLOUD SETTING VIEW (LOGIN / LOG OUT + VALIDATION MODEL NAMES ONLY)
  if (isSectionUser) {
    const displayUsername = formatUsernameDisplay(
      userWorkspaceLink?.username || cloudUser?.email || cloudUser?.displayName || 'floor-user'
    );
    const displayInspector = userWorkspaceLink?.inspectorName?.trim() || displayUsername;

    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-start gap-3">
              <Cloud className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Cloud Setting — Login &amp; Account
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Live sync with Main Office PC. Log out to switch User ID or sign in again.
                </p>
              </div>
            </div>

            {cloudUser && (
              <button
                type="button"
                disabled={cloudConnecting}
                onClick={() => void onCloudSignOut()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>Log Out</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="text-[11px] font-semibold text-emerald-800">Cloud Status</div>
              <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-emerald-950">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>{cloudConnecting ? 'Syncing...' : 'Logged In & Synced'}</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-[11px] font-semibold text-slate-500">Section Name</div>
              <div className="mt-1 truncate text-sm font-bold text-slate-900">
                {floorSectionName || 'Assigned Section'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-[11px] font-semibold text-slate-500">Inspector Name</div>
              <div className="mt-1 truncate text-sm font-bold text-slate-900">
                {displayInspector}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-[11px] font-semibold text-slate-500">User ID</div>
              <div className="mt-1 truncate font-mono text-sm font-bold text-blue-800">
                @{displayUsername}
              </div>
            </div>
          </div>

          {cloudWorkspace && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              <span className="truncate font-mono">
                Office Workspace: <strong className="text-slate-900">{cloudWorkspace.workspaceId}</strong>
              </span>
              <span className="font-medium text-slate-500">
                Line Field: {security.lineEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Validation Model Names ({floorScopedModels.length})
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Models allowed for <strong>{floorSectionName || 'your section'}</strong> (View Only · Managed by Admin).
                </p>
              </div>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={floorModelSearch}
                onChange={(e) => setFloorModelSearch(e.target.value)}
                placeholder="Search model name..."
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {floorScopedModels.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              {floorModelSearch.trim()
                ? `No validation models match "${floorModelSearch.trim()}".`
                : 'No validation models assigned to this section yet.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {floorScopedModels.map((model) => {
                const linkedParts = floorScopedParts.filter((p) =>
                  p.compatibleModelIds.includes(model.id)
                );
                const modelSecs = normalizeSectionNames(model.sectionNames);
                return (
                  <div
                    key={model.id}
                    className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{model.name}</span>
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            model.status === 'Active'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {model.status === 'Active' ? 'Active' : 'Discontinued'}
                        </span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {modelSecs.length > 0 ? modelSecs.join(', ') : 'All Sections'}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {linkedParts.length > 0 ? (
                          <span>
                            Parts:{' '}
                            <strong className="font-medium text-slate-700">
                              {linkedParts.map((p) => p.name).join(', ')}
                            </strong>
                          </span>
                        ) : (
                          <span>No active parts linked</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  // ADMIN CLEAN SECTION-CENTRIC SETTINGS VIEW
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* CLEAN ACTION BAR: CREATE SECTION + SECURITY/CLOUD + LOCK */}
      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Sections &amp; Settings</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Create Section, Edit Section, or select any Section to open its settings window.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setCreateSecName('');
              setCreateSecInspector('');
              setCreateSecUsername('');
              setCreateSecPassword('');
              setCreateSecLineEnabled(true);
              setCreateSecError(null);
              setShowCreateSectionModal(true);
            }}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Create Section</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSecurityModalTab('cloud');
              setShowSecurityCloudModal(true);
            }}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <ShieldCheck className="h-4 w-4 text-blue-700" />
            <span>Security &amp; Cloud</span>
          </button>

          {security.settingsLockEnabled && isSettingsUnlocked && (
            <button
              type="button"
              onClick={onLockSettings}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
              aria-label="Lock Settings Tab"
            >
              <Lock className="h-4 w-4 text-slate-600" />
              <span className="hidden sm:inline">Lock</span>
            </button>
          )}
        </div>
      </section>

      {/* COMPACT SIGN-IN PROMPT IF NOT SIGNED IN TO CLOUD */}
      {!cloudUser && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Sign in as <strong>Super Admin</strong> or <strong>Google</strong> to create and manage
              cloud Section User IDs.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSecurityModalTab('cloud');
              setShowSecurityCloudModal(true);
            }}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Sign In</span>
          </button>
        </section>
      )}

      {/* SELECT SECTION LIST */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-blue-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Select Section ({loginSectionNames.length})
            </h3>
            {activeSection.trim() && (
              <span className="rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                Active: {activeSection.trim()}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cloudUser && sectionAccounts.filter(a => a.id !== cloudUser.uid).length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setDeleteAllUsersPin('');
                  setDeleteAllUsersError(null);
                  setShowDeleteAllUsersModal(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete All Users (Exclude Super User)</span>
              </button>
            )}
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="active-section-selector"
                className="text-[11px] font-semibold text-slate-600 whitespace-nowrap"
              >
                Active Section:
              </label>
              <select
                id="active-section-selector"
                value={activeSection}
                onChange={(e) => {
                  const chosen = e.target.value;
                  onChangeActiveSection(chosen);
                  onNotify?.(
                    chosen ? 'Active Section Set' : 'All Sections Active',
                    chosen
                      ? `Main office entry is now set to "${chosen}".`
                      : 'Main office entry is now unrestricted across all sections.',
                    'success'
                  );
                }}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none cursor-pointer"
              >
                <option value="">All Sections</option>
                {loginSectionNames.map((secName) => (
                  <option key={secName} value={secName}>
                    {secName}
                  </option>
                ))}
              </select>
            </div>

            {loginSectionNames.length > 3 && (
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={sectionSearch}
                  onChange={(e) => setSectionSearch(e.target.value)}
                  placeholder="Search section..."
                  className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}
          </div>
        </div>

        {filteredSectionsList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700">
              {sectionSearch.trim()
                ? `No sections match "${sectionSearch.trim()}".`
                : 'No sections created yet.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setCreateSecName('');
                setCreateSecInspector('');
                setCreateSecUsername('');
                setCreateSecPassword('');
                setCreateSecLineEnabled(true);
                setCreateSecError(null);
                setShowCreateSectionModal(true);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
            >
              <FolderPlus className="h-4 w-4" />
              <span>Create First Section</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
            {filteredSectionsList.map((secName) => {
              const secAccounts = sectionAccounts.filter(
                (a) => a.sectionName.trim().toLowerCase() === secName.toLowerCase()
              );
              const secLinesCount = lines.filter((l) =>
                matchesSectionScope(l.sectionNames, secName)
              ).length;
              const secLineOn =
                secAccounts.length > 0
                  ? secAccounts[0].lineEnabled ?? security.lineEnabled
                  : security.lineEnabled;
              const isMainActive =
                activeSection.trim().toLowerCase() === secName.toLowerCase();

              return (
                <div
                  key={secName}
                  onClick={() => openSectionWindow(secName)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openSectionWindow(secName);
                    }
                  }}
                  className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-blue-50/40 sm:flex-row sm:items-center sm:justify-between cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{secName}</span>
                      {isMainActive && (
                        <span className="rounded bg-blue-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                          Active Main Entry
                        </span>
                      )}
                      <span
                        className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                          secLineOn
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        Line: {secLineOn ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      {secAccounts.length} {secAccounts.length === 1 ? 'User ID' : 'User IDs'} ·{' '}
                      {secLinesCount} {secLinesCount === 1 ? 'Line' : 'Lines'}
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isMainActive) {
                          onChangeActiveSection('');
                          onNotify?.(
                            'All Sections Active',
                            'Main office entry is now unrestricted across all sections.',
                            'success'
                          );
                        } else {
                          onChangeActiveSection(secName);
                          onNotify?.(
                            'Active Section Set',
                            `"${secName}" is now the Active Section.`,
                            'success'
                          );
                        }
                      }}
                      className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        isMainActive
                          ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{isMainActive ? 'Active' : 'Set Active'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditSectionWindow(secName)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openDeleteSectionWindow(secName)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openSectionWindow(secName)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#0b1f3b] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                    >
                      <span>Open</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* =================================================================== */}
      {/* NEW WINDOW 1: CREATE SECTION MODAL                                  */}
      {/* =================================================================== */}
      {showCreateSectionModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-section-modal-title"
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3.5">
              <div className="flex items-center gap-2.5">
                <FolderPlus className="h-5 w-5 text-blue-700 shrink-0" />
                <div>
                  <h3
                    id="create-section-modal-title"
                    className="text-base font-bold text-slate-900"
                  >
                    Create Section
                  </h3>
                  <p className="text-xs text-slate-500">
                    Add a Section Name with Inspector Name, User ID &amp; Password.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateSectionModal(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!isOwnerAccount ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 space-y-1">
                  <div className="font-semibold">Admin Cloud Sign-In Required</div>
                  <p>
                    Sign in with Super Admin (<strong>adminqc</strong>) or Main Office Google
                    account to create a Section and Floor User ID.
                  </p>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateSectionModal(false)}
                    className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateSectionModal(false);
                      setSecurityModalTab('cloud');
                      setShowSecurityCloudModal(true);
                    }}
                    className="min-h-[42px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    Open Sign In
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setCreateSecError(null);
                  const cleanSec = createSecName.trim();
                  const cleanInsp = createSecInspector.trim();
                  const cleanUser = createSecUsername.trim();
                  if (!cleanSec) {
                    setCreateSecError('Enter Section Name (e.g. Ornament, Winding).');
                    return;
                  }
                  if (cleanInsp.length < 2) {
                    setCreateSecError('Enter Inspector Name (at least 2 characters).');
                    return;
                  }
                  if (cleanUser.length < 2) {
                    setCreateSecError('Enter User ID (at least 2 characters).');
                    return;
                  }
                  if (createSecPassword.length < 6) {
                    setCreateSecError('Password must be at least 6 characters.');
                    return;
                  }
                  if (cloudWorkspace && cloudWorkspace.memberUids.length >= 20) {
                    setCreateSecError('Maximum 20 floor user logins reached in this workspace.');
                    return;
                  }
                  const err = await onCreateSectionAccount(
                    cleanUser,
                    createSecPassword,
                    cleanSec,
                    cleanInsp,
                    createSecLineEnabled
                  );
                  if (err) {
                    setCreateSecError(err);
                  } else {
                    setShowCreateSectionModal(false);
                    openSectionWindow(cleanSec);
                  }
                }}
                className="mt-4 space-y-3.5"
              >
                {createSecError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1">
                    <div>{createSecError}</div>
                    {createSecError.toLowerCase().includes('firebase console') && (
                      <a
                        href={FIREBASE_AUTH_CONSOLE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-red-900 underline"
                      >
                        <span>Open Firebase Authentication Providers</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Section Name *
                  </label>
                  <input
                    type="text"
                    autoFocus
                    value={createSecName}
                    onChange={(e) => {
                      setCreateSecError(null);
                      setCreateSecName(e.target.value);
                    }}
                    placeholder="e.g. Ornament, Winding, TQC"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Inspector Name *
                  </label>
                  <input
                    type="text"
                    value={createSecInspector}
                    onChange={(e) => {
                      setCreateSecError(null);
                      setCreateSecInspector(e.target.value);
                    }}
                    placeholder="e.g. Ali Raza"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      User ID *
                    </label>
                    <input
                      type="text"
                      value={createSecUsername}
                      onChange={(e) => {
                        setCreateSecError(null);
                        setCreateSecUsername(e.target.value);
                      }}
                      placeholder="e.g. ornament1"
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-700">
                        Password (6+ chars) *
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowCreateSecPass((v) => !v)}
                        className="text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        {showCreateSecPass ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <input
                      type={showCreateSecPass ? 'text' : 'password'}
                      value={createSecPassword}
                      onChange={(e) => {
                        setCreateSecError(null);
                        setCreateSecPassword(e.target.value);
                      }}
                      placeholder="Min 6 chars"
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Line Field Option
                  </label>
                  <div className="mt-1 grid min-h-[42px] grid-cols-2 gap-1 rounded-lg border border-slate-300 bg-slate-50 p-1">
                    <button
                      type="button"
                      onClick={() => setCreateSecLineEnabled(true)}
                      className={`rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        createSecLineEnabled
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Line Enabled
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateSecLineEnabled(false)}
                      className={`rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        !createSecLineEnabled
                          ? 'bg-red-700 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Line Disabled
                    </button>
                  </div>
                </div>

                <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowCreateSectionModal(false)}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={cloudConnecting}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-blue-700 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{cloudConnecting ? 'Creating...' : 'Create Section'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* NEW WINDOW 2: EDIT SECTION NAME MODAL                               */}
      {/* =================================================================== */}
      {editingSectionTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/55 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-section-modal-title"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setEditSectionError(null);
              const cleanNew = editSectionDraft.trim();
              if (!cleanNew) {
                setEditSectionError('Enter a Section Name.');
                return;
              }
              if (onRenameSection) {
                const err = await onRenameSection(editingSectionTarget, cleanNew);
                if (err) {
                  setEditSectionError(err);
                  return;
                }
              }
              if (
                selectedSectionModal &&
                selectedSectionModal.toLowerCase() === editingSectionTarget.toLowerCase()
              ) {
                setSelectedSectionModal(cleanNew);
              }
              setEditingSectionTarget(null);
            }}
            className="w-full max-w-md rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3
                  id="edit-section-modal-title"
                  className="text-base font-bold text-slate-900"
                >
                  Edit Section
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Rename <strong>{editingSectionTarget}</strong> across logins, lines, and entries.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSectionTarget(null)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editSectionError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {editSectionError}
              </div>
            )}

            <div className="mt-4">
              <label className="block text-xs font-semibold text-slate-700">
                Section Name *
              </label>
              <input
                type="text"
                autoFocus
                value={editSectionDraft}
                onChange={(e) => {
                  setEditSectionError(null);
                  setEditSectionDraft(e.target.value);
                }}
                placeholder="Enter Section Name"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={cloudConnecting}
                onClick={() => {
                  const target = editingSectionTarget;
                  setEditingSectionTarget(null);
                  openDeleteSectionWindow(target);
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Section</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSectionTarget(null)}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={cloudConnecting}
                  className="min-h-[42px] rounded-lg bg-blue-700 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  {cloudConnecting ? 'Saving...' : 'Save Section'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* DELETE SECTION CONFIRMATION MODAL                                   */}
      {/* =================================================================== */}
      {deletingSectionTarget && (
        <div
          className="fixed inset-0 z-[65] flex items-end justify-center bg-slate-900/55 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-section-modal-title"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setDeleteSectionError(null);
              if (security.pinEnabled && deleteSectionPin.trim() !== security.editDeletePin) {
                setDeleteSectionError('Incorrect 4-digit security PIN.');
                return;
              }
              if (onDeleteSection) {
                const err = await onDeleteSection(deletingSectionTarget);
                if (err) {
                  setDeleteSectionError(err);
                  return;
                }
              }
              if (
                selectedSectionModal &&
                selectedSectionModal.toLowerCase() === deletingSectionTarget.toLowerCase()
              ) {
                setSelectedSectionModal(null);
              }
              setDeleteSectionPin('');
              setDeletingSectionTarget(null);
            }}
            className="w-full max-w-md rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3
                  id="delete-section-modal-title"
                  className="text-base font-bold text-slate-900"
                >
                  Delete Section?
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Remove <strong>{deletingSectionTarget}</strong> and its Floor User logins &amp;
                  section lines.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeleteSectionPin('');
                  setDeletingSectionTarget(null);
                }}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {deleteSectionError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {deleteSectionError}
              </div>
            )}

            <div className="mt-4 rounded-xl border border-red-200 bg-red-50/70 p-3.5 text-xs text-red-900 space-y-1">
              <div>
                Floor User IDs in this section:{' '}
                <strong>
                  {
                    sectionAccounts.filter(
                      (a) =>
                        a.sectionName.trim().toLowerCase() ===
                        deletingSectionTarget.trim().toLowerCase()
                    ).length
                  }
                </strong>
              </div>
              <div>
                Existing Defect Note entries will remain safe in Summary &amp; Excel history.
              </div>
            </div>

            {security.pinEnabled && (
              <div className="mt-4">
                <label
                  htmlFor="delete-section-pin-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Enter 4-Digit Security PIN *
                </label>
                <input
                  id="delete-section-pin-input"
                  type="password"
                  autoFocus
                  inputMode="numeric"
                  maxLength={4}
                  pattern="\d{4}"
                  value={deleteSectionPin}
                  onChange={(e) => {
                    setDeleteSectionError(null);
                    setDeleteSectionPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  placeholder="••••"
                  className="mt-1.5 min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center font-mono text-lg tracking-[0.5em] text-slate-900 focus:border-red-600 focus:outline-none"
                />
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => {
                  setDeleteSectionPin('');
                  setDeletingSectionTarget(null);
                }}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={cloudConnecting}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-red-700 px-5 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>{cloudConnecting ? 'Deleting...' : 'Confirm Delete'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* NEW WINDOW 3: SELECTED SECTION SETTINGS ONLY                        */}
      {/* =================================================================== */}
      {selectedSectionModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="section-settings-modal-title"
        >
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white sm:rounded-xl">
            {/* Modal Top Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-4 sm:px-6">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3
                    id="section-settings-modal-title"
                    className="text-base font-bold text-slate-900"
                  >
                    {selectedSectionModal} — Section Settings
                  </h3>
                  {activeSection.trim().toLowerCase() ===
                    selectedSectionModal.trim().toLowerCase() && (
                    <span className="rounded bg-blue-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                      Active Main Entry
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Manage users, passwords, and lines only for {selectedSectionModal}.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeSection.trim().toLowerCase() !==
                  selectedSectionModal.trim().toLowerCase() && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeActiveSection(selectedSectionModal);
                      onNotify?.(
                        'Active Section Set',
                        `Main office entries will default to "${selectedSectionModal}".`,
                        'success'
                      );
                    }}
                    className="min-h-[36px] rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                  >
                    Set Active Entry
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => openEditSectionWindow(selectedSectionModal)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit Section</span>
                </button>

                <button
                  type="button"
                  onClick={() => openDeleteSectionWindow(selectedSectionModal)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Section</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedSectionModal(null)}
                  className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Modal Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {/* 1. LINE SETTING FOR THIS SECTION */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <SlidersHorizontal className="h-4 w-4 text-blue-700" />
                      <span>Line Settings ({selectedSectionModal})</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {modalSectionLineEnabled
                        ? `Line field is enabled for ${selectedSectionModal} entries.`
                        : `Line field is hidden for ${selectedSectionModal} entries.`}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-white p-1 shrink-0">
                    <button
                      type="button"
                      disabled={
                        cloudConnecting || (modalSectionAccounts.length > 0 && !isOwnerAccount)
                      }
                      onClick={() => {
                        if (modalSectionAccounts.length > 0) {
                          if (!modalSectionLineEnabled) {
                            void onUpdateSectionAccountsLineEnabled(
                              modalSectionAccounts.map((a) => a.id),
                              true
                            );
                          }
                        } else if (!security.lineEnabled) {
                          onUpdateSecurity({ ...security, lineEnabled: true });
                          onNotify?.('Line Enabled', 'Line field enabled.', 'success');
                        }
                      }}
                      className={`min-h-[36px] rounded-md px-3 py-1 text-xs font-semibold cursor-pointer ${
                        modalSectionLineEnabled
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Enable
                    </button>
                    <button
                      type="button"
                      disabled={
                        cloudConnecting || (modalSectionAccounts.length > 0 && !isOwnerAccount)
                      }
                      onClick={() => {
                        if (modalSectionAccounts.length > 0) {
                          if (modalSectionLineEnabled) {
                            void onUpdateSectionAccountsLineEnabled(
                              modalSectionAccounts.map((a) => a.id),
                              false
                            );
                          }
                        } else if (security.lineEnabled) {
                          onUpdateSecurity({ ...security, lineEnabled: false });
                          onNotify?.('Line Disabled', 'Line field disabled.', 'success');
                        }
                      }}
                      className={`min-h-[36px] rounded-md px-3 py-1 text-xs font-semibold cursor-pointer ${
                        !modalSectionLineEnabled
                          ? 'bg-red-700 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Disable
                    </button>
                  </div>
                </div>

                {/* Add Line to This Section */}
                <form
                  onSubmit={(e) =>
                    handleAddLineForScope(
                      e,
                      sectionNewLineName,
                      [selectedSectionModal],
                      () => setSectionNewLineName(''),
                      setSectionLineError
                    )
                  }
                  className="flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="text"
                    value={sectionNewLineName}
                    onChange={(e) => {
                      setSectionLineError(null);
                      setSectionNewLineName(e.target.value);
                    }}
                    placeholder={`Add Line for ${selectedSectionModal} (e.g. Line 1)...`}
                    className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Line</span>
                  </button>
                </form>

                {sectionLineError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                    {sectionLineError}
                  </div>
                )}

                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                  {modalSectionLines.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">
                      No lines assigned to {selectedSectionModal}.
                    </div>
                  ) : (
                    modalSectionLines.map((line) => {
                      const isEditing = editingLineId === line.id;
                      const isShared = normalizeSectionNames(line.sectionNames).length === 0;
                      return (
                        <div
                          key={line.id}
                          className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          {isEditing ? (
                            <div className="flex flex-1 items-center gap-2">
                              <input
                                type="text"
                                autoFocus
                                value={editingLineName}
                                onChange={(e) => setEditingLineName(e.target.value)}
                                className="min-h-[38px] flex-1 rounded-lg border border-blue-500 px-2.5 py-1 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveEditedLineName(line)}
                                className="min-h-[38px] rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingLineId(null);
                                  setEditingLineName('');
                                }}
                                className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-semibold text-slate-900">
                                  {line.name}
                                </span>
                                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                                  {isShared ? 'Shared (All)' : selectedSectionModal}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSaveLine({
                                      ...line,
                                      active: !line.active,
                                      updatedAt: new Date().toISOString(),
                                    })
                                  }
                                  className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                    line.active
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                      : 'border-slate-300 bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {line.active ? 'Active' : 'Inactive'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingLineId(line.id);
                                    setEditingLineName(line.name);
                                  }}
                                  className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteLine(line.id)}
                                  className="min-h-[32px] rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                                >
                                  Delete
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* 2. FLOOR USER LOGINS FOR THIS SECTION */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Users className="h-4 w-4 text-blue-700" />
                    <span>
                      {selectedSectionModal} Floor Users ({modalSectionAccounts.length})
                    </span>
                  </div>
                </div>

                {isOwnerAccount && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setAddUserError(null);
                      const cleanInsp = addUserInspector.trim();
                      const cleanUser = addUserUsername.trim();
                      if (cleanInsp.length < 2) {
                        setAddUserError('Enter Inspector Name (at least 2 chars).');
                        return;
                      }
                      if (cleanUser.length < 2) {
                        setAddUserError('Enter User ID (at least 2 chars).');
                        return;
                      }
                      if (addUserPassword.length < 6) {
                        setAddUserError('Password must be at least 6 characters.');
                        return;
                      }
                      if (cloudWorkspace && cloudWorkspace.memberUids.length >= 20) {
                        setAddUserError('Maximum 20 floor users reached.');
                        return;
                      }
                      const err = await onCreateSectionAccount(
                        cleanUser,
                        addUserPassword,
                        selectedSectionModal,
                        cleanInsp,
                        modalSectionLineEnabled
                      );
                      if (err) {
                        setAddUserError(err);
                      } else {
                        setAddUserInspector('');
                        setAddUserUsername('');
                        setAddUserPassword('');
                      }
                    }}
                    className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 sm:grid-cols-4"
                  >
                    <input
                      type="text"
                      value={addUserInspector}
                      onChange={(e) => {
                        setAddUserError(null);
                        setAddUserInspector(e.target.value);
                      }}
                      placeholder="Inspector Name *"
                      className="min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={addUserUsername}
                      onChange={(e) => {
                        setAddUserError(null);
                        setAddUserUsername(e.target.value);
                      }}
                      placeholder="User ID *"
                      className="min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <div className="relative">
                      <input
                        type={showAddUserPass ? 'text' : 'password'}
                        value={addUserPassword}
                        onChange={(e) => {
                          setAddUserError(null);
                          setAddUserPassword(e.target.value);
                        }}
                        placeholder="Password (6+)*"
                        className="min-h-[40px] w-full rounded-lg border border-slate-300 pl-3 pr-12 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAddUserPass((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-500 cursor-pointer"
                      >
                        {showAddUserPass ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={cloudConnecting}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Add User ID</span>
                    </button>
                  </form>
                )}

                {addUserError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                    {addUserError}
                  </div>
                )}

                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                  {modalSectionAccounts.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">
                      No User IDs created yet for {selectedSectionModal}.
                    </div>
                  ) : (
                    modalSectionAccounts.map((acc) => {
                      const isEditingAcc = editingAccountId === acc.id;
                      const isChangingPass = passwordAccountId === acc.id;
                      return (
                        <div
                          key={acc.id}
                          className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          {isEditingAcc ? (
                            <div className="flex flex-1 flex-wrap items-center gap-2">
                              <input
                                type="text"
                                autoFocus
                                value={editingAccountInspector}
                                onChange={(e) => setEditingAccountInspector(e.target.value)}
                                placeholder="Inspector Name"
                                className="min-h-[36px] flex-1 rounded-lg border border-blue-500 px-2.5 py-1 text-xs"
                              />
                              <button
                                type="button"
                                disabled={cloudConnecting}
                                onClick={async () => {
                                  const cleanInsp = editingAccountInspector.trim();
                                  if (cleanInsp.length < 2) return;
                                  if (onUpdateSectionAccount) {
                                    await onUpdateSectionAccount(acc.id, {
                                      inspectorName: cleanInsp,
                                    });
                                  }
                                  setEditingAccountId(null);
                                }}
                                className="min-h-[36px] rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingAccountId(null)}
                                className="min-h-[36px] rounded-lg border border-slate-300 px-2.5 text-xs cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : isChangingPass ? (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                setFloorPassError(null);
                                if (!floorCurrentPass.trim()) {
                                  setFloorPassError('Enter current password for this User ID.');
                                  return;
                                }
                                if (floorNewPass.length < 6) {
                                  setFloorPassError('New password must be at least 6 characters.');
                                  return;
                                }
                                if (floorNewPass !== floorConfirmPass) {
                                  setFloorPassError('New password and Confirm password do not match.');
                                  return;
                                }
                                if (onChangeSectionAccountPassword) {
                                  const err = await onChangeSectionAccountPassword(
                                    acc.id,
                                    floorCurrentPass,
                                    floorNewPass
                                  );
                                  if (err) {
                                    setFloorPassError(err);
                                    return;
                                  }
                                }
                                setPasswordAccountId(null);
                                setFloorCurrentPass('');
                                setFloorNewPass('');
                                setFloorConfirmPass('');
                              }}
                              className="w-full space-y-2.5 rounded-lg border border-blue-200 bg-blue-50/40 p-3"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-900">
                                  Change Password —{' '}
                                  <span className="font-mono text-blue-800">@{acc.username}</span>{' '}
                                  ({acc.inspectorName || acc.username})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setShowFloorPassFields((v) => !v)}
                                  className="text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                                >
                                  {showFloorPassFields ? 'Hide' : 'Show'}
                                </button>
                              </div>

                              {floorPassError && (
                                <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">
                                  {floorPassError}
                                </div>
                              )}

                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                <input
                                  type={showFloorPassFields ? 'text' : 'password'}
                                  value={floorCurrentPass}
                                  onChange={(e) => {
                                    setFloorPassError(null);
                                    setFloorCurrentPass(e.target.value);
                                  }}
                                  placeholder="Current password"
                                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs"
                                />
                                <input
                                  type={showFloorPassFields ? 'text' : 'password'}
                                  value={floorNewPass}
                                  onChange={(e) => {
                                    setFloorPassError(null);
                                    setFloorNewPass(e.target.value);
                                  }}
                                  placeholder="New password (6+)"
                                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs"
                                />
                                <input
                                  type={showFloorPassFields ? 'text' : 'password'}
                                  value={floorConfirmPass}
                                  onChange={(e) => {
                                    setFloorPassError(null);
                                    setFloorConfirmPass(e.target.value);
                                  }}
                                  placeholder="Confirm new password"
                                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs"
                                />
                              </div>

                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPasswordAccountId(null);
                                    setFloorPassError(null);
                                  }}
                                  className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={cloudConnecting}
                                  className="min-h-[34px] rounded-lg bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                                >
                                  {cloudConnecting ? 'Saving...' : 'Save Password'}
                                </button>
                              </div>
                            </form>
                          ) : (
                            <>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-900">
                                  {acc.inspectorName || acc.username}
                                </span>
                                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                                  ID: @{acc.username}
                                </span>
                                <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-xs font-semibold text-amber-900">
                                  Pass: {acc.accessPassword || 'Not stored'}
                                </span>
                                <span
                                  className={`text-[11px] font-semibold ${
                                    acc.active ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  {acc.active ? 'Active' : 'Disabled'}
                                </span>
                              </div>

                              {isOwnerAccount && (
                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPasswordAccountId(null);
                                      setEditingAccountId(acc.id);
                                      setEditingAccountInspector(
                                        acc.inspectorName || acc.username
                                      );
                                    }}
                                    className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                  >
                                    Edit Inspector
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingAccountId(null);
                                      setPasswordAccountId(acc.id);
                                      setFloorCurrentPass(acc.accessPassword || '');
                                      setFloorNewPass('');
                                      setFloorConfirmPass('');
                                      setFloorPassError(null);
                                    }}
                                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                                  >
                                    <KeyRound className="h-3 w-3" />
                                    <span>Password</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={cloudConnecting}
                                    onClick={() =>
                                      void onToggleSectionAccount(acc.id, !acc.active)
                                    }
                                    className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                      acc.active
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                        : 'border-slate-300 bg-slate-100 text-slate-700'
                                    }`}
                                  >
                                    {acc.active ? 'Disable' : 'Enable'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={cloudConnecting}
                                    onClick={() => void onDeleteSectionAccount(acc.id)}
                                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    <span>Remove</span>
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 sm:px-6 text-xs text-slate-500">
              <span>
                Models:{' '}
                <strong className="font-mono text-slate-800">
                  {models.filter((m) => matchesSectionScope(m.sectionNames, selectedSectionModal)).length}
                </strong>{' '}
                · Parts:{' '}
                <strong className="font-mono text-slate-800">
                  {parts.filter((p) => matchesSectionScope(p.sectionNames, selectedSectionModal)).length}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setSelectedSectionModal(null)}
                className="min-h-[38px] rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* NEW WINDOW 4: SECURITY, CLOUD, SHARED LINES & APP INFO MODAL        */}
      {/* =================================================================== */}
      {showSecurityCloudModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="security-cloud-modal-title"
        >
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white sm:rounded-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
              <div>
                <h3
                  id="security-cloud-modal-title"
                  className="text-base font-bold text-slate-900"
                >
                  Security &amp; Cloud Controls
                </h3>
                <p className="text-xs text-slate-500">
                  Cloud Sign In/Out, Shared Lines, 4-Digit PIN, and Tab Locks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSecurityCloudModal(false)}
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50 px-5 py-2 sm:px-6">
              {(
                [
                  { id: 'cloud', label: 'Cloud Account', icon: Cloud },
                  { id: 'sharedLines', label: 'Shared Lines', icon: SlidersHorizontal },
                  { id: 'pin', label: '4-Digit PIN', icon: KeyRound },
                  { id: 'passwords', label: 'Passwords & Locks', icon: Lock },
                  { id: 'system', label: 'App Info', icon: Info },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = securityModalTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSecurityModalTab(tab.id)}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      active
                        ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 text-blue-700" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
              {/* SUBTAB: CLOUD ACCOUNT */}
              {securityModalTab === 'cloud' && (
                <>
                  {!cloudUser ? (
                    <div className="mx-auto max-w-md space-y-4">
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setAuthError(null);
                          if (!loginUsername.trim()) {
                            setAuthError('Enter Username or Email.');
                            return;
                          }
                          if (loginPassword.length < 6) {
                            setAuthError('Password must be at least 6 characters.');
                            return;
                          }
                          const err = await onUsernameSignIn(loginUsername, loginPassword);
                          if (err) {
                            setAuthError(err);
                          } else {
                            setLoginUsername('');
                            setLoginPassword('');
                          }
                        }}
                        className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                      >
                        {authError && (
                          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1">
                            <div>{authError}</div>
                            {authError.toLowerCase().includes('firebase console') && (
                              <a
                                href={FIREBASE_AUTH_CONSOLE_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold underline"
                              >
                                <span>Open Firebase Auth</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        )}
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Super Admin Username / User ID
                          </label>
                          <input
                            type="text"
                            value={loginUsername}
                            onChange={(e) => {
                              setAuthError(null);
                              setLoginUsername(e.target.value);
                            }}
                            placeholder="e.g. adminqc"
                            className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between">
                            <label className="block text-xs font-semibold text-slate-700">
                              Password
                            </label>
                            <button
                              type="button"
                              onClick={() => setShowLoginPass((v) => !v)}
                              className="text-[11px] font-medium text-slate-500 cursor-pointer"
                            >
                              {showLoginPass ? 'Hide' : 'Show'}
                            </button>
                          </div>
                          <input
                            type={showLoginPass ? 'text' : 'password'}
                            value={loginPassword}
                            onChange={(e) => {
                              setAuthError(null);
                              setLoginPassword(e.target.value);
                            }}
                            placeholder="Enter password"
                            className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={cloudConnecting}
                          className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                        >
                          <LogIn className="h-4 w-4" />
                          <span>{cloudConnecting ? 'Connecting...' : 'Sign In'}</span>
                        </button>
                      </form>

                      <button
                        type="button"
                        disabled={cloudConnecting}
                        onClick={() => void onCloudSignIn()}
                        className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                      >
                        <Monitor className="h-4 w-4 text-blue-700" />
                        <span>Continue with Google Account</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                        <div>
                          <div className="text-xs font-semibold text-emerald-900">
                            {isOwnerAccount ? 'Main Office Admin' : 'Team Member'}
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                            {formatUsernameDisplay(
                              userWorkspaceLink?.username ||
                                cloudUser.email ||
                                cloudUser.displayName ||
                                'admin'
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSecurityModalTab('passwords')}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50 cursor-pointer"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Change Super Admin Password</span>
                          </button>
                          <button
                            type="button"
                            disabled={cloudConnecting}
                            onClick={() => void onCloudSignOut()}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            <span>Sign Out</span>
                          </button>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-700">Workspace ID</span>
                          <button
                            type="button"
                            onClick={() => setShowAdvancedCloud((v) => !v)}
                            className="font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            {showAdvancedCloud ? 'Hide Linking' : 'Advanced Linking'}
                          </button>
                        </div>
                        <div className="break-all font-mono text-slate-900">
                          {cloudWorkspace?.workspaceId || cloudUser.uid}
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              const id = cloudWorkspace?.workspaceId || cloudUser.uid;
                              void navigator.clipboard?.writeText(id);
                              setCopiedField('ws');
                              window.setTimeout(() => setCopiedField(null), 1600);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 cursor-pointer"
                          >
                            {copiedField === 'ws' ? (
                              <Check className="h-3 w-3 text-emerald-700" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedField === 'ws' ? 'Copied' : 'Copy Workspace ID'}</span>
                          </button>
                          {cloudWorkspace && cloudWorkspace.ownerId !== cloudUser.uid && (
                            <button
                              type="button"
                              onClick={() => void onUseOwnWorkspace()}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              Switch to Own Workspace
                            </button>
                          )}
                        </div>
                      </div>

                      {showAdvancedCloud && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-slate-600">
                              Device UID: {cloudUser.uid}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(cloudUser.uid);
                                setCopiedField('uid');
                                window.setTimeout(() => setCopiedField(null), 1600);
                              }}
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold cursor-pointer"
                            >
                              {copiedField === 'uid' ? 'Copied' : 'Copy UID'}
                            </button>
                          </div>

                          {cloudActionError && (
                            <div className="rounded bg-red-50 p-2 text-red-800">
                              {cloudActionError}
                            </div>
                          )}

                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              setCloudActionError(null);
                              const cleaned = targetWorkspaceInput.trim();
                              if (!cleaned) return;
                              const ok = await onConnectWorkspace(cleaned);
                              if (ok) setTargetWorkspaceInput('');
                              else setCloudActionError('Workspace not found or UID not authorized.');
                            }}
                            className="flex gap-2"
                          >
                            <input
                              type="text"
                              value={targetWorkspaceInput}
                              onChange={(e) => setTargetWorkspaceInput(e.target.value)}
                              placeholder="Link Workspace ID..."
                              className="min-h-[38px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs"
                            />
                            <button
                              type="submit"
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white cursor-pointer"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              <span>Link</span>
                            </button>
                          </form>

                          {isOwnerAccount && cloudWorkspace && (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                setCloudActionError(null);
                                const uid = newMemberUidInput.trim();
                                if (!uid || cloudWorkspace.memberUids.includes(uid)) return;
                                const ok = await onUpdateWorkspaceMembers([
                                  ...cloudWorkspace.memberUids,
                                  uid,
                                ]);
                                if (ok) setNewMemberUidInput('');
                              }}
                              className="flex gap-2 border-t border-slate-200 pt-3"
                            >
                              <input
                                type="text"
                                value={newMemberUidInput}
                                onChange={(e) => setNewMemberUidInput(e.target.value)}
                                placeholder="Authorize Device UID..."
                                className="min-h-[38px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs"
                              />
                              <button
                                type="submit"
                                className="min-h-[38px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white cursor-pointer"
                              >
                                Add UID
                              </button>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* SUBTAB: SHARED LINES (ALL SECTIONS) */}
              {securityModalTab === 'sharedLines' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        Workspace Default Line Field
                      </div>
                      <div className="text-xs text-slate-500">
                        Global default when a section has no specific override.
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-white p-1">
                      <button
                        type="button"
                        onClick={() => onUpdateSecurity({ ...security, lineEnabled: true })}
                        className={`min-h-[34px] rounded-md px-3 text-xs font-semibold cursor-pointer ${
                          security.lineEnabled ? 'bg-emerald-600 text-white' : 'text-slate-600'
                        }`}
                      >
                        Enable
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSecurity({ ...security, lineEnabled: false })}
                        className={`min-h-[34px] rounded-md px-3 text-xs font-semibold cursor-pointer ${
                          !security.lineEnabled ? 'bg-red-700 text-white' : 'text-slate-600'
                        }`}
                      >
                        Disable
                      </button>
                    </div>
                  </div>

                  <form
                    onSubmit={(e) =>
                      handleAddLineForScope(
                        e,
                        sharedNewLineName,
                        [],
                        () => setSharedNewLineName(''),
                        setSharedLineError
                      )
                    }
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={sharedNewLineName}
                      onChange={(e) => {
                        setSharedLineError(null);
                        setSharedNewLineName(e.target.value);
                      }}
                      placeholder="Add shared Line (e.g. AC Line, DC Line)..."
                      className="min-h-[42px] flex-1 rounded-lg border border-slate-300 px-3 text-xs"
                    />
                    <button
                      type="submit"
                      className="min-h-[42px] rounded-lg bg-blue-700 px-4 text-xs font-semibold text-white cursor-pointer"
                    >
                      Add Shared Line
                    </button>
                  </form>

                  {sharedLineError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                      {sharedLineError}
                    </div>
                  )}

                  <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                    {sharedLines.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        No shared lines configured.
                      </div>
                    ) : (
                      sharedLines.map((line) => (
                        <div
                          key={line.id}
                          className="flex items-center justify-between gap-3 px-4 py-3"
                        >
                          <span className="text-xs font-semibold text-slate-900">{line.name}</span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onSaveLine({
                                  ...line,
                                  active: !line.active,
                                  updatedAt: new Date().toISOString(),
                                })
                              }
                              className={`min-h-[32px] rounded-lg border px-2.5 text-[11px] font-semibold cursor-pointer ${
                                line.active
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                  : 'border-slate-300 bg-slate-100 text-slate-600'
                              }`}
                            >
                              {line.active ? 'Active' : 'Inactive'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteLine(line.id)}
                              className="min-h-[32px] rounded-lg border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-700 cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* SUBTAB: 4-DIGIT PIN */}
              {securityModalTab === 'pin' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        Edit &amp; Delete 4-Digit PIN
                      </div>
                      <div className="text-xs text-slate-500">
                        Requires PIN before Admin Edit, Delete, Section Delete, or Delete Old.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleTogglePinClick}
                      className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                        security.pinEnabled
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {security.pinEnabled ? 'PIN Active' : 'PIN Off'}
                    </button>
                  </div>

                  <form onSubmit={handleUpdatePin} className="space-y-3">
                    {pinError && (
                      <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                        {pinError}
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700">Current PIN</label>
                      <button
                        type="button"
                        onClick={() => setShowPins((v) => !v)}
                        className="text-[11px] font-medium text-slate-600 cursor-pointer"
                      >
                        {showPins ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <input
                      type={showPins ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={4}
                      value={currentPin}
                      onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type={showPins ? 'text' : 'password'}
                        inputMode="numeric"
                        maxLength={4}
                        value={newPin}
                        onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="New 4-digit PIN"
                        className="min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
                      />
                      <input
                        type={showPins ? 'text' : 'password'}
                        inputMode="numeric"
                        maxLength={4}
                        value={confirmPin}
                        onChange={(e) =>
                          setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                        }
                        placeholder="Confirm PIN"
                        className="min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[42px] w-full rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white cursor-pointer"
                    >
                      Update 4-Digit PIN
                    </button>
                  </form>
                </div>
              )}

              {/* SUBTAB: PASSWORDS & TAB LOCKS */}
              {securityModalTab === 'passwords' && (
                <div className="space-y-5">
                  <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                    <div className="flex items-center justify-between gap-3 p-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">Settings Tab Lock</div>
                        <div className="text-xs text-slate-500">
                          Locks Settings tab with Security Password
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleToggleSettingsLockClick}
                        className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                          security.settingsLockEnabled
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-300 bg-slate-100 text-slate-700'
                        }`}
                      >
                        {security.settingsLockEnabled ? 'Locked (On)' : 'Open (Off)'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-3 p-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">Validation Tab Lock</div>
                        <div className="text-xs text-slate-500">
                          Locks Models &amp; Parts catalog
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleToggleValidationLockClick}
                        className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                          security.validationLockEnabled
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-300 bg-slate-100 text-slate-700'
                        }`}
                      >
                        {security.validationLockEnabled ? 'Locked (On)' : 'Open (Off)'}
                      </button>
                    </div>
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSuperAdminPassError(null);
                      if (!superAdminCurrentPass.trim()) {
                        setSuperAdminPassError('Enter current Super Admin password.');
                        return;
                      }
                      if (superAdminNewPass.length < 6) {
                        setSuperAdminPassError('New password must be at least 6 characters.');
                        return;
                      }
                      if (superAdminNewPass !== superAdminConfirmPass) {
                        setSuperAdminPassError('New password and Confirm password do not match.');
                        return;
                      }
                      if (onChangeSuperAdminPassword) {
                        const err = await onChangeSuperAdminPassword(
                          superAdminCurrentPass,
                          superAdminNewPass
                        );
                        if (err) {
                          setSuperAdminPassError(err);
                          return;
                        }
                      }
                      setSuperAdminCurrentPass('');
                      setSuperAdminNewPass('');
                      setSuperAdminConfirmPass('');
                    }}
                    className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-slate-900">
                          Change Super Admin Login Password (
                          <span className="font-mono text-blue-800">@adminqc</span>)
                        </span>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Updates the cloud login password for the Super Admin account.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSuperAdminPassFields((v) => !v)}
                        className="text-[11px] font-medium text-slate-600 cursor-pointer shrink-0"
                      >
                        {showSuperAdminPassFields ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    {superAdminPassError && (
                      <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                        {superAdminPassError}
                      </div>
                    )}
                    <input
                      type={showSuperAdminPassFields ? 'text' : 'password'}
                      value={superAdminCurrentPass}
                      onChange={(e) => {
                        setSuperAdminPassError(null);
                        setSuperAdminCurrentPass(e.target.value);
                      }}
                      placeholder="Current Super Admin password"
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        type={showSuperAdminPassFields ? 'text' : 'password'}
                        value={superAdminNewPass}
                        onChange={(e) => {
                          setSuperAdminPassError(null);
                          setSuperAdminNewPass(e.target.value);
                        }}
                        placeholder="New password (6+)"
                        className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
                      />
                      <input
                        type={showSuperAdminPassFields ? 'text' : 'password'}
                        value={superAdminConfirmPass}
                        onChange={(e) => {
                          setSuperAdminPassError(null);
                          setSuperAdminConfirmPass(e.target.value);
                        }}
                        placeholder="Confirm password"
                        className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={cloudConnecting}
                      className="min-h-[40px] w-full rounded-lg bg-[#0b1f3b] px-4 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-50 cursor-pointer"
                    >
                      {cloudConnecting ? 'Updating...' : 'Update Super Admin Password'}
                    </button>
                  </form>

                  <form
                    onSubmit={handleUpdateUnifiedPassword}
                    className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900">
                        Update Unified Security Password
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowMasterPassFields((v) => !v)}
                        className="text-[11px] font-medium text-slate-600 cursor-pointer"
                      >
                        {showMasterPassFields ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    {masterPassError && (
                      <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                        {masterPassError}
                      </div>
                    )}
                    <input
                      type={showMasterPassFields ? 'text' : 'password'}
                      value={currentMasterPass}
                      onChange={(e) => setCurrentMasterPass(e.target.value)}
                      placeholder="Current password"
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        type={showMasterPassFields ? 'text' : 'password'}
                        value={newMasterPass}
                        onChange={(e) => setNewMasterPass(e.target.value)}
                        placeholder="New password (4+)"
                        className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
                      />
                      <input
                        type={showMasterPassFields ? 'text' : 'password'}
                        value={confirmMasterPass}
                        onChange={(e) => setConfirmMasterPass(e.target.value)}
                        placeholder="Confirm password"
                        className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[40px] w-full rounded-lg bg-blue-700 px-4 text-xs font-semibold text-white cursor-pointer"
                    >
                      Update Password
                    </button>
                  </form>
                </div>
              )}

              {/* SUBTAB: APP INFO */}
              {securityModalTab === 'system' && (
                <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                    <dt className="text-xs font-medium text-slate-500">Application</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      Defect Note Database v2.0.0
                    </dd>
                    <dd className="mt-0.5 text-xs text-slate-600">
                      Royal Fan Industry · Imran Chughtai
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                    <dt className="text-xs font-medium text-slate-500">Excel Export Format</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      Entry Sheet + Pivot + Model &amp; Part
                    </dd>
                    <dd className="mt-0.5 text-xs text-slate-600">
                      Entered By &amp; Revision By Inspector Tracking
                    </dd>
                  </div>
                </dl>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VERIFY SECRET BEFORE DISABLING SECURITY */}
      {toggleVerifyMode && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/55 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmDisableToggle}
            className="w-full max-w-sm rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6"
          >
            <h3 className="text-base font-semibold text-slate-900">
              {toggleVerifyMode === 'settings'
                ? 'Disable Settings Tab Lock?'
                : toggleVerifyMode === 'pin'
                  ? 'Disable 4-Digit PIN Security?'
                  : 'Disable Validation Tab Lock?'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {toggleVerifyMode === 'pin'
                ? 'Enter your current 4-digit PIN to disable PIN checks.'
                : 'Enter your Unified Security Password to disable this lock.'}
            </p>

            {toggleSecretError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                {toggleSecretError}
              </div>
            )}

            <input
              type="password"
              autoFocus
              inputMode={toggleVerifyMode === 'pin' ? 'numeric' : 'text'}
              maxLength={toggleVerifyMode === 'pin' ? 4 : 64}
              value={toggleSecretInput}
              onChange={(e) => {
                setToggleSecretError(null);
                setToggleSecretInput(
                  toggleVerifyMode === 'pin'
                    ? e.target.value.replace(/\D/g, '').slice(0, 4)
                    : e.target.value
                );
              }}
              placeholder={toggleVerifyMode === 'pin' ? '4-digit PIN' : 'Unified security password'}
              className="mt-4 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:outline-none"
            />

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setToggleVerifyMode(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer"
              >
                Confirm Disable
              </button>
            </div>
          </form>
        </div>
      )}

      {showDeleteAllUsersModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-red-700">Delete All Subordinate Users</h3>
              <button
                type="button"
                onClick={() => setShowDeleteAllUsersModal(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 space-y-2">
              <p>
                Are you sure you want to delete <strong>all subordinate user accounts</strong> from Firebase Auth &amp; Cloud database?
              </p>
              <p className="font-semibold">
                Your Super User (Main Office Admin) account will remain safe and unaffected.
              </p>
            </div>

            {deleteAllUsersError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {deleteAllUsersError}
              </div>
            )}

            {security.pinEnabled && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  4-Digit Security PIN *
                </label>
                <input
                  type="password"
                  maxLength={4}
                  value={deleteAllUsersPin}
                  onChange={(e) => {
                    setDeleteAllUsersPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                    setDeleteAllUsersError(null);
                  }}
                  placeholder="••••"
                  className="mt-1 min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center font-mono text-lg tracking-[0.5em] text-slate-900"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowDeleteAllUsersModal(false)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={cloudConnecting}
                onClick={async () => {
                  if (security.pinEnabled && deleteAllUsersPin.trim() !== security.editDeletePin) {
                    setDeleteAllUsersError('Incorrect 4-digit PIN.');
                    return;
                  }
                  if (onDeleteAllSectionAccounts) {
                    await onDeleteAllSectionAccounts();
                  }
                  setShowDeleteAllUsersModal(false);
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-red-700 px-5 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>{cloudConnecting ? 'Deleting...' : 'Confirm Delete All Users'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
