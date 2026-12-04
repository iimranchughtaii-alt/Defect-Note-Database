import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Link2,
  Lock,
  LogIn,
  LogOut,
  Monitor,
  Pencil,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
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

type SettingsSectionTab = 'cloud' | 'lines' | 'department' | 'pin' | 'passwords' | 'system';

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
    lineEnabled?: boolean
  ) => Promise<string | null>;
  onToggleSectionAccount: (accountId: string, active: boolean) => Promise<void>;
  onUpdateSectionAccountsLineEnabled: (
    accountIds: string[],
    lineEnabled: boolean
  ) => Promise<void>;
  onDeleteSectionAccount: (accountId: string) => Promise<void>;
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
  onUpdateSectionAccountsLineEnabled,
  onDeleteSectionAccount,
  onCloudSignOut,
  onConnectWorkspace,
  onUseOwnWorkspace,
  onUpdateWorkspaceMembers,
}) => {
  const [settingsTab, setSettingsTab] = useState<SettingsSectionTab>('cloud');
  const [sectionDraft, setSectionDraft] = useState(activeSection);

  // Cloud Sync & Multi-Section Auth UI state
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [newSecName, setNewSecName] = useState('');
  const [newSecUsername, setNewSecUsername] = useState('');
  const [newSecPassword, setNewSecPassword] = useState('');
  const [newSecLineEnabled, setNewSecLineEnabled] = useState(true);
  const [showNewSecPass, setShowNewSecPass] = useState(false);
  const [sectionCreateError, setSectionCreateError] = useState<string | null>(null);
  const [showAdvancedCloud, setShowAdvancedCloud] = useState(false);

  const [targetWorkspaceInput, setTargetWorkspaceInput] = useState('');
  const [newMemberUidInput, setNewMemberUidInput] = useState('');
  const [cloudActionError, setCloudActionError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'ws' | 'uid' | null>(null);

  useEffect(() => {
    setSectionDraft(activeSection);
  }, [activeSection]);

  // Line Settings state
  const isSectionUser = userWorkspaceLink?.role === 'section';
  const [lineSettingsSectionFilter, setLineSettingsSectionFilter] = useState<string>(() =>
    userWorkspaceLink?.role === 'section' && activeSection.trim() ? activeSection.trim() : 'ALL'
  );
  const [newLineName, setNewLineName] = useState('');
  const [newLineSectionNames, setNewLineSectionNames] = useState<string[]>(() =>
    userWorkspaceLink?.role === 'section' && activeSection.trim() ? [activeSection.trim()] : []
  );
  const [customLineSectionInput, setCustomLineSectionInput] = useState('');
  const [lineFormError, setLineFormError] = useState<string | null>(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editingLineName, setEditingLineName] = useState('');
  const [editingLineSectionNames, setEditingLineSectionNames] = useState<string[]>([]);
  const [editingLineCustomSection, setEditingLineCustomSection] = useState('');

  // Master Settings Tab Lock Gate state
  const [settingsUnlockInput, setSettingsUnlockInput] = useState('');
  const [settingsUnlockError, setSettingsUnlockError] = useState<string | null>(null);
  const [showSettingsUnlockPass, setShowSettingsUnlockPass] = useState(false);

  // Unified Security Password change state (applies to Settings Tab & Validation Tab)
  const [currentMasterPass, setCurrentMasterPass] = useState('');
  const [newMasterPass, setNewMasterPass] = useState('');
  const [confirmMasterPass, setConfirmMasterPass] = useState('');
  const [showMasterPassFields, setShowMasterPassFields] = useState(false);
  const [masterPassError, setMasterPassError] = useState<string | null>(null);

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

  const unifiedPassword = security.settingsPassword;
  const settingsAccessOpen = !security.settingsLockEnabled || isSettingsUnlocked;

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

  const effectiveLineSettingsSection =
    isSectionUser && activeSection.trim() ? activeSection.trim() : lineSettingsSectionFilter;

  const filteredLines = useMemo(() => {
    if (effectiveLineSettingsSection === 'ALL') return lines;
    if (effectiveLineSettingsSection === '__SHARED__') {
      return lines.filter((l) => normalizeSectionNames(l.sectionNames).length === 0);
    }
    return lines.filter((l) => matchesSectionScope(l.sectionNames, effectiveLineSettingsSection));
  }, [lines, effectiveLineSettingsSection]);

  const sharedLinesCount = useMemo(
    () => lines.filter((l) => normalizeSectionNames(l.sectionNames).length === 0).length,
    [lines]
  );

  const selectedScopeAccounts = useMemo(() => {
    if (
      effectiveLineSettingsSection === 'ALL' ||
      effectiveLineSettingsSection === '__SHARED__'
    ) {
      return [];
    }
    const target = effectiveLineSettingsSection.toLowerCase();
    return sectionAccounts.filter((a) => a.sectionName.trim().toLowerCase() === target);
  }, [sectionAccounts, effectiveLineSettingsSection]);

  const isSelectedScopeLineEnabled = useMemo(() => {
    if (selectedScopeAccounts.length > 0) {
      return selectedScopeAccounts[0].lineEnabled ?? security.lineEnabled;
    }
    return security.lineEnabled;
  }, [selectedScopeAccounts, security.lineEnabled]);

  const isOwnerAccount =
    Boolean(cloudUser && cloudWorkspace && cloudWorkspace.ownerId === cloudUser.uid);

  const handleSelectLineSectionScope = (scope: string) => {
    setLineSettingsSectionFilter(scope);
    if (scope === 'ALL' || scope === '__SHARED__') {
      setNewLineSectionNames([]);
    } else {
      setNewLineSectionNames([scope]);
    }
  };

  const handleUnlockSettingsTab = (e: React.FormEvent) => {
    e.preventDefault();
    if (settingsUnlockInput !== unifiedPassword) {
      setSettingsUnlockError('Incorrect Settings password.');
      return;
    }
    setSettingsUnlockError(null);
    setSettingsUnlockInput('');
    setSectionDraft(activeSection);
    onUnlockSettings();
    onNotify?.('Settings Unlocked', 'Line, Department, PIN & Password controls are open.', 'success');
  };

  const handleAddLine = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLineName.trim();
    if (!trimmed) {
      setLineFormError('Enter a Line name (e.g. AC Line, DC Line).');
      return;
    }
    const cleanSections = normalizeSectionNames(newLineSectionNames);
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
      setLineFormError(`Line "${trimmed}" already exists in ${scopeLabel}.`);
      return;
    }
    setLineFormError(null);
    onSaveLine({
      id: `line-${Date.now().toString().slice(-6)}`,
      name: trimmed,
      active: true,
      sectionNames: cleanSections,
      updatedAt: new Date().toISOString(),
    });
    setNewLineName('');
    onNotify?.(
      'Line Added',
      cleanSections.length > 0
        ? `"${trimmed}" added for ${cleanSections.join(', ')}.`
        : `"${trimmed}" added for All Sections.`,
      'success'
    );
  };

  const handleSaveEditedLine = (line: ProductionLineSpec) => {
    const trimmed = editingLineName.trim();
    if (!trimmed) {
      setLineFormError('Line name cannot be empty.');
      return;
    }
    const cleanSections = normalizeSectionNames(editingLineSectionNames);
    const duplicate = lines.find(
      (l) =>
        l.id !== line.id &&
        l.name.toLowerCase() === trimmed.toLowerCase() &&
        sectionsOverlap(l.sectionNames, cleanSections)
    );
    if (duplicate) {
      const scopeLabel =
        normalizeSectionNames(duplicate.sectionNames).length > 0
          ? normalizeSectionNames(duplicate.sectionNames).join(', ')
          : 'All Sections';
      setLineFormError(`Line "${trimmed}" already exists in ${scopeLabel}.`);
      return;
    }
    setLineFormError(null);
    onSaveLine(
      {
        ...line,
        name: trimmed,
        sectionNames: cleanSections,
        updatedAt: new Date().toISOString(),
      },
      line.name
    );
    setEditingLineId(null);
    setEditingLineName('');
    setEditingLineSectionNames([]);
    onNotify?.('Line Updated', `Updated to "${trimmed}".`, 'success');
  };

  const handleSaveSection = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = sectionDraft.trim();
    onChangeActiveSection(trimmed);
    onNotify?.(
      trimmed ? 'Department Name Updated' : 'Department Name Cleared',
      trimmed
        ? `Excel Entry Sheet will use "${trimmed}" under Department Name.`
        : 'Department Name cleared.',
      'success'
    );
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
      onNotify?.(
        'Settings Tab Lock Enabled',
        'Password is required to open Settings.',
        'success'
      );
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
      onNotify?.('Settings Tab Lock Disabled', 'Settings tab opens without a password.', 'success');
    } else if (toggleVerifyMode === 'pin') {
      if (toggleSecretInput.trim() !== security.editDeletePin) {
        setToggleSecretError('Incorrect 4-digit PIN.');
        return;
      }
      onUpdateSecurity({ ...security, pinEnabled: false });
      setToggleVerifyMode(null);
      onNotify?.('PIN Security Disabled', 'Edit & Delete will still ask for confirmation.', 'success');
    } else if (toggleVerifyMode === 'validation') {
      if (toggleSecretInput !== unifiedPassword) {
        setToggleSecretError('Incorrect Security password.');
        return;
      }
      onUpdateSecurity({ ...security, validationLockEnabled: false });
      setToggleVerifyMode(null);
      onNotify?.('Validation Lock Disabled', 'Models & Parts tab is now unlocked.', 'success');
    }
  };

  if (!settingsAccessOpen) {
    return (
      <div className="mx-auto max-w-md py-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-start gap-3 border-b border-slate-200 pb-4">
            <Lock className="mt-0.5 h-6 w-6 shrink-0 text-[#E9222A]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Settings Tab Locked
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Enter your Settings Password to manage Lines, Section Name, 4-Digit PIN, and
                Locks.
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
              <span>Unlock Settings &amp; Security</span>
            </button>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* TOP BAR & LOCK ACTION */}
      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Settings &amp; Security Controls
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Configure Lines (AC / DC / Custom), Department Name, 4-Digit PIN, and Tab Locks.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {security.settingsLockEnabled && isSettingsUnlocked && (
            <button
              type="button"
              onClick={onLockSettings}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5 text-slate-700" />
              <span>Lock Tab</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleSettingsLockClick}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer ${
              security.settingsLockEnabled
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{security.settingsLockEnabled ? 'Tab Lock On' : 'Tab Lock Off'}</span>
          </button>
        </div>
      </section>

      {/* 4-CELL SETTINGS SUMMARY STRIP */}
      <section className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Line Field</div>
          <div
            className={`mt-1.5 font-mono text-base font-semibold tabular-nums ${
              security.lineEnabled ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            {security.lineEnabled
              ? `Enabled (${lines.filter((l) => l.active).length})`
              : 'Disabled'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {security.lineEnabled ? 'Visible & validated on Entry' : 'Hidden on Defect tab'}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Section / Department</div>
          <div className="mt-1.5 truncate text-base font-semibold text-slate-900">
            {activeSection.trim() || 'Not Configured'}
          </div>
          <div className="mt-1 text-xs text-slate-500">Direct access inside Settings</div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Settings Tab Lock</div>
          <div
            className={`mt-1.5 font-mono text-base font-semibold ${
              security.settingsLockEnabled ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {security.settingsLockEnabled ? 'Protected' : 'Unlocked'}
          </div>
          <div className="mt-1 text-xs text-slate-500">Auto-locks when leaving tab</div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Edit &amp; Delete PIN</div>
          <div
            className={`mt-1.5 font-mono text-base font-semibold ${
              security.pinEnabled ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            {security.pinEnabled ? '4-Digit Active' : 'Off'}
          </div>
          <div className="mt-1 text-xs text-slate-500">Required before Edit / Delete</div>
        </div>
      </section>

      {/* CLEANLY ORDERED SETTINGS & SECURITY SUB-TABS */}
      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1.5 sm:grid-cols-3 lg:grid-cols-6">
        {(
          [
            { id: 'cloud', label: 'Cloud Sync', icon: Cloud },
            { id: 'lines', label: 'Line Settings', icon: SlidersHorizontal },
            { id: 'department', label: 'Section Name', icon: Tag },
            { id: 'pin', label: '4-Digit PIN', icon: KeyRound },
            { id: 'passwords', label: 'Password & Locks', icon: Lock },
            { id: 'system', label: 'App Info', icon: Info },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = settingsTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSettingsTab(tab.id)}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-700' : 'text-slate-500'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 0: OFFICE PC CLOUD SYNC & MULTI-SECTION LOGINS */}
      {settingsTab === 'cloud' && (
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-start gap-3">
              <Cloud className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Multi-Section Cloud Login &amp; Office Sync
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Sign in with Section Username &amp; Password (no Google account required on floor
                  devices). Every entry auto-saves to Main Office PC.
                </p>
              </div>
            </div>

            {cloudUser && (
              <button
                type="button"
                disabled={cloudConnecting}
                onClick={() => void onCloudSignOut()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>

          {!cloudUser ? (
            <div className="mx-auto max-w-lg space-y-4">
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
                <div className="font-semibold">Sign In Only</div>
                <p className="mt-0.5 text-[11px] text-blue-800">
                  Section User IDs are created by the Main Office Admin. Enter your assigned Section Username &amp; Password below, or sign in with Admin Google Account.
                </p>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setAuthError(null);
                  if (!loginUsername.trim()) {
                    setAuthError('Enter a Username or Email.');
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
                className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5"
              >
                {authError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1.5">
                    <div>{authError}</div>
                    {authError.toLowerCase().includes('firebase console') && (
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
                  <label
                    htmlFor="settings-auth-username"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Section or Office Username
                  </label>
                  <input
                    id="settings-auth-username"
                    type="text"
                    autoComplete="username"
                    value={loginUsername}
                    onChange={(e) => {
                      setAuthError(null);
                      setLoginUsername(e.target.value);
                    }}
                    placeholder="e.g. winding, assembly, office"
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="settings-auth-password"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowLoginPass((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      {showLoginPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      <span>{showLoginPass ? 'Hide' : 'Show'}</span>
                    </button>
                  </div>
                  <input
                    id="settings-auth-password"
                    type={showLoginPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => {
                      setAuthError(null);
                      setLoginPassword(e.target.value);
                    }}
                    placeholder="Minimum 6 characters"
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={cloudConnecting}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <LogIn className="h-4 w-4" />
                  <span>{cloudConnecting ? 'Connecting...' : 'Sign In to Cloud Database'}</span>
                </button>
              </form>

              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-[11px] font-medium text-slate-400">OR</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <button
                type="button"
                disabled={cloudConnecting}
                onClick={() => void onCloudSignIn()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Monitor className="h-4 w-4 text-blue-700" />
                <span>Continue with Google Account</span>
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Signed-in Identity Summary */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-emerald-900">
                      Signed-In Cloud User
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      {userWorkspaceLink?.role === 'section'
                        ? `Section: ${userWorkspaceLink.sectionName}`
                        : cloudWorkspace?.ownerId === cloudUser.uid
                          ? 'Main Office Admin'
                          : 'Team Member'}
                    </span>
                  </div>
                  <div className="font-mono text-sm font-bold text-slate-900">
                    {formatUsernameDisplay(
                      userWorkspaceLink?.username ||
                        cloudUser.email ||
                        cloudUser.displayName ||
                        'qc-user'
                    )}
                  </div>
                  <div className="text-[11px] text-emerald-900/90">
                    {userWorkspaceLink?.role === 'section'
                      ? `All entries automatically save under "${userWorkspaceLink.sectionName}" to Main Office PC.`
                      : 'All sections sync live to this Main Office Database.'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Active Cloud Workspace ID
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAdvancedCloud((prev) => !prev)}
                      className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      {showAdvancedCloud ? 'Hide Advanced' : 'Advanced Linking'}
                    </button>
                  </div>
                  <div className="break-all font-mono text-xs font-semibold text-slate-900">
                    {cloudWorkspace?.workspaceId || cloudUser.uid}
                  </div>
                  <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => {
                        const id = cloudWorkspace?.workspaceId || cloudUser.uid;
                        void navigator.clipboard?.writeText(id);
                        setCopiedField('ws');
                        window.setTimeout(() => setCopiedField(null), 1800);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                    >
                      {copiedField === 'ws' ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-700" />
                          <span>Copied Workspace ID</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy Workspace ID</span>
                        </>
                      )}
                    </button>

                    {cloudWorkspace &&
                      cloudWorkspace.ownerId !== cloudUser.uid &&
                      userWorkspaceLink?.role !== 'section' && (
                        <button
                          type="button"
                          onClick={() => void onUseOwnWorkspace()}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <span>Switch to My Own Workspace</span>
                        </button>
                      )}
                  </div>
                </div>
              </div>

              {/* OWNER-ONLY: MULTI-SECTION USERNAME & PASSWORD MANAGER */}
              {cloudWorkspace && cloudWorkspace.ownerId === cloudUser.uid && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
                    <div className="flex items-start gap-2.5">
                      <Users className="mt-0.5 h-5 w-5 text-blue-700 shrink-0" />
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900">
                          Multi-Section Logins (Username &amp; Password)
                        </h4>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Create a Username &amp; Password for each section (Winding, Assembly,
                          Conveyor, etc.). Operators sign in without any Google account and sync
                          straight to this Office PC.
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs font-semibold text-slate-600">
                      {sectionAccounts.length} accounts · {cloudWorkspace.memberUids.length}/20 slots
                    </span>
                  </div>

                  {sectionCreateError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1.5">
                      <div>{sectionCreateError}</div>
                      {sectionCreateError.toLowerCase().includes('firebase console') && (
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

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSectionCreateError(null);
                      const cleanSec = newSecName.trim();
                      const cleanUser = newSecUsername.trim();
                      if (!cleanSec) {
                        setSectionCreateError('Enter Section / Department Name (e.g. Winding).');
                        return;
                      }
                      if (cleanUser.length < 2) {
                        setSectionCreateError('Enter Login Username (at least 2 characters).');
                        return;
                      }
                      if (newSecPassword.length < 6) {
                        setSectionCreateError('Password must be at least 6 characters.');
                        return;
                      }
                      if (cloudWorkspace.memberUids.length >= 20) {
                        setSectionCreateError('Maximum 20 section devices reached in this workspace.');
                        return;
                      }
                      const err = await onCreateSectionAccount(
                        cleanUser,
                        newSecPassword,
                        cleanSec,
                        newSecLineEnabled
                      );
                      if (err) {
                        setSectionCreateError(err);
                      } else {
                        setNewSecName('');
                        setNewSecUsername('');
                        setNewSecPassword('');
                        setNewSecLineEnabled(true);
                      }
                    }}
                    className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
                  >
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        User Section Name
                      </label>
                      <input
                        type="text"
                        list="cloud-section-suggestions"
                        value={newSecName}
                        onChange={(e) => {
                          setSectionCreateError(null);
                          setNewSecName(e.target.value);
                        }}
                        placeholder="e.g. Winding, TQC"
                        className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                      <datalist id="cloud-section-suggestions">
                        {loginSectionNames.map((secName) => (
                          <option key={secName} value={secName} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Login Username
                      </label>
                      <input
                        type="text"
                        value={newSecUsername}
                        onChange={(e) => {
                          setSectionCreateError(null);
                          setNewSecUsername(e.target.value);
                        }}
                        placeholder="e.g. winding"
                        className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Password (6+ chars)
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowNewSecPass((prev) => !prev)}
                          className="text-[10px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          {showNewSecPass ? 'Hide' : 'Show'}
                        </button>
                      </div>
                      <input
                        type={showNewSecPass ? 'text' : 'password'}
                        value={newSecPassword}
                        onChange={(e) => {
                          setSectionCreateError(null);
                          setNewSecPassword(e.target.value);
                        }}
                        placeholder="Min 6 chars"
                        className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Line Field Option
                      </label>
                      <div className="mt-1 grid min-h-[42px] grid-cols-2 gap-1 rounded-lg border border-slate-300 bg-white p-1">
                        <button
                          type="button"
                          onClick={() => setNewSecLineEnabled(true)}
                          className={`rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                            newSecLineEnabled
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Enabled
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewSecLineEnabled(false)}
                          className={`rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                            !newSecLineEnabled
                              ? 'bg-red-700 text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Disabled
                        </button>
                      </div>
                    </div>

                    <div className="flex items-end sm:col-span-2 lg:col-span-1">
                      <button
                        type="submit"
                        disabled={cloudConnecting}
                        className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <UserPlus className="h-4 w-4 shrink-0" />
                        <span>Create Login</span>
                      </button>
                    </div>
                  </form>

                  <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                    {sectionAccounts.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        No section logins created yet. Add your first Section Username &amp; Password
                        above.
                      </div>
                    ) : (
                      sectionAccounts.map((acc) => {
                        const accLineOn = acc.lineEnabled ?? security.lineEnabled;
                        const matchingModelsCount = models.filter((m) =>
                          matchesSectionScope(m.sectionNames, acc.sectionName)
                        ).length;
                        const matchingPartsCount = parts.filter((p) =>
                          matchesSectionScope(p.sectionNames, acc.sectionName)
                        ).length;
                        const matchingLinesCount = lines.filter((l) =>
                          matchesSectionScope(l.sectionNames, acc.sectionName)
                        ).length;
                        const matchingRespCount = sections.filter((s) =>
                          matchesSectionScope(s.sectionNames, acc.sectionName)
                        ).length;

                        return (
                          <div
                            key={acc.id}
                            className="flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-slate-900">
                                  {acc.sectionName}
                                </span>
                                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                                  @{acc.username}
                                </span>
                                <span
                                  className={`text-[11px] font-semibold ${
                                    acc.active ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  {acc.active ? 'Active' : 'Disabled'}
                                </span>
                                <span
                                  className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                                    accLineOn
                                      ? 'border-blue-200 bg-blue-50 text-blue-800'
                                      : 'border-slate-200 bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  Line: {accLineOn ? 'On' : 'Off'}
                                </span>
                              </div>
                              <div className="mt-1 font-mono text-[11px] text-slate-500">
                                Models: {matchingModelsCount} · Parts: {matchingPartsCount} · Lines:{' '}
                                {matchingLinesCount} · Responsible: {matchingRespCount}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={cloudConnecting}
                                onClick={() =>
                                  void onUpdateSectionAccountsLineEnabled([acc.id], !accLineOn)
                                }
                                className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                                  accLineOn
                                    ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                                    : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                              >
                                {accLineOn ? 'Disable Line' : 'Enable Line'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleSelectLineSectionScope(acc.sectionName);
                                  setSettingsTab('lines');
                                }}
                                className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                              >
                                Configure Lines
                              </button>
                              <button
                                type="button"
                                disabled={cloudConnecting}
                                onClick={() => void onToggleSectionAccount(acc.id, !acc.active)}
                                className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                                  acc.active
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                              >
                                {acc.active ? 'Disable' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                disabled={cloudConnecting}
                                onClick={() => void onDeleteSectionAccount(acc.id)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Remove</span>
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* ADVANCED WORKSPACE ID / UID LINKING (FOR GOOGLE OR MANUAL DEVICES) */}
              {showAdvancedCloud && (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-mono text-slate-600">
                      Device UID: {cloudUser.uid}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(cloudUser.uid);
                        setCopiedField('uid');
                        window.setTimeout(() => setCopiedField(null), 1800);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                    >
                      {copiedField === 'uid' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedField === 'uid' ? 'Copied' : 'Copy UID'}</span>
                    </button>
                  </div>

                  {cloudActionError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
                      {cloudActionError}
                    </div>
                  )}

                  {userWorkspaceLink?.role !== 'section' && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setCloudActionError(null);
                        const cleaned = targetWorkspaceInput.trim();
                        if (!cleaned) {
                          setCloudActionError('Paste the Main Office PC Workspace ID first.');
                          return;
                        }
                        const ok = await onConnectWorkspace(cleaned);
                        if (ok) {
                          setTargetWorkspaceInput('');
                        } else {
                          setCloudActionError(
                            'Access denied or Workspace ID not found. Make sure your Device UID is authorized first.'
                          );
                        }
                      }}
                      className="space-y-2"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                        <Link2 className="h-4 w-4 text-blue-700 shrink-0" />
                        <span>Connect via Office PC Workspace ID</span>
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          value={targetWorkspaceInput}
                          onChange={(e) => {
                            setCloudActionError(null);
                            setTargetWorkspaceInput(e.target.value);
                          }}
                          placeholder="Paste Office PC Workspace ID..."
                          className="min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={cloudConnecting}
                          className="min-h-[42px] shrink-0 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          Connect
                        </button>
                      </div>
                    </form>
                  )}

                  {cloudWorkspace && cloudWorkspace.ownerId === cloudUser.uid && (
                    <div className="space-y-2 border-t border-slate-200 pt-3">
                      <div className="text-xs font-semibold text-slate-800">
                        Authorized Device UIDs ({cloudWorkspace.memberUids.length}/20)
                      </div>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setCloudActionError(null);
                          const uid = newMemberUidInput.trim();
                          if (!uid) {
                            setCloudActionError('Enter a Device User UID to authorize.');
                            return;
                          }
                          if (cloudWorkspace.memberUids.includes(uid)) {
                            setCloudActionError('This Device UID is already authorized.');
                            return;
                          }
                          if (cloudWorkspace.memberUids.length >= 20) {
                            setCloudActionError('Maximum 20 devices per workspace.');
                            return;
                          }
                          const ok = await onUpdateWorkspaceMembers([
                            ...cloudWorkspace.memberUids,
                            uid,
                          ]);
                          if (ok) {
                            setNewMemberUidInput('');
                          }
                        }}
                        className="flex flex-col gap-2 sm:flex-row"
                      >
                        <input
                          type="text"
                          value={newMemberUidInput}
                          onChange={(e) => {
                            setCloudActionError(null);
                            setNewMemberUidInput(e.target.value);
                          }}
                          placeholder="Paste floor device UID..."
                          className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add UID</span>
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB 1: LINE SETTINGS (PER-SECTION ENABLE/DISABLE + SECTION-SCOPED LINES) */}
      {settingsTab === 'lines' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-start gap-3">
              <SlidersHorizontal className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Line Validation List &amp; Per-Section Line Toggle
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Enable or Disable the Line field per Login Section, or assign Lines separately per
                  section.
                </p>
              </div>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-slate-600">
              {filteredLines.filter((l) => l.active).length} active · {filteredLines.length} shown
            </span>
          </div>

          {/* LOGIN SECTION SELECTOR BAR */}
          {!isSectionUser && (
            <div className="mt-4 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
              <span className="mr-1 text-xs font-semibold text-slate-500">User Section:</span>
              <button
                type="button"
                onClick={() => handleSelectLineSectionScope('ALL')}
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  effectiveLineSettingsSection === 'ALL'
                    ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>Main Control / All ({lines.length})</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectLineSectionScope('__SHARED__')}
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  effectiveLineSettingsSection === '__SHARED__'
                    ? 'border-slate-800 bg-slate-800 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>Shared ({sharedLinesCount})</span>
              </button>

              {loginSectionNames.map((secName) => {
                const count = lines.filter((l) =>
                  matchesSectionScope(l.sectionNames, secName)
                ).length;
                const matchingAcc = sectionAccounts.find(
                  (a) => a.sectionName.trim().toLowerCase() === secName.toLowerCase()
                );
                const accLineOn = matchingAcc
                  ? matchingAcc.lineEnabled ?? security.lineEnabled
                  : null;
                const isSelected =
                  effectiveLineSettingsSection.toLowerCase() === secName.toLowerCase();
                return (
                  <button
                    key={secName}
                    type="button"
                    onClick={() => handleSelectLineSectionScope(secName)}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/40'
                    }`}
                  >
                    <span>{secName}</span>
                    <span className="font-mono opacity-80">({count})</span>
                    {accLineOn !== null && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-mono ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : accLineOn
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {accLineOn ? 'ON' : 'OFF'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* ENABLE / DISABLE LINE ON DEFECT TAB (PER-SECTION OR GLOBAL) */}
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                {selectedScopeAccounts.length > 0
                  ? `Line Option for "${effectiveLineSettingsSection}" (${selectedScopeAccounts
                      .map((a) => `@${a.username}`)
                      .join(', ')})`
                  : 'Line Option on Defect Tab (Workspace Default)'}
              </div>
              <div className="mt-0.5 text-xs text-slate-600">
                {selectedScopeAccounts.length > 0
                  ? isSelectedScopeLineEnabled
                    ? `Enabled for ${effectiveLineSettingsSection}: Line field is visible and validated on their mobile/PC.`
                    : `Disabled for ${effectiveLineSettingsSection}: Line field is hidden and bypassed for this login section.`
                  : security.lineEnabled
                    ? 'Enabled: Line field is shown on Defect tab and validated before saving.'
                    : 'Disabled: Line field is hidden on Defect tab and validation passes without Line.'}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-white p-1 shrink-0">
              <button
                type="button"
                disabled={cloudConnecting || (selectedScopeAccounts.length > 0 && !isOwnerAccount)}
                onClick={() => {
                  if (selectedScopeAccounts.length > 0) {
                    if (!isSelectedScopeLineEnabled) {
                      void onUpdateSectionAccountsLineEnabled(
                        selectedScopeAccounts.map((a) => a.id),
                        true
                      );
                    }
                  } else if (!security.lineEnabled) {
                    onUpdateSecurity({ ...security, lineEnabled: true });
                    onNotify?.(
                      'Line Enabled',
                      'Line field is now visible and validated on the Defect tab.',
                      'success'
                    );
                  }
                }}
                className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer ${
                  (selectedScopeAccounts.length > 0
                    ? isSelectedScopeLineEnabled
                    : security.lineEnabled)
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Enable
              </button>
              <button
                type="button"
                disabled={cloudConnecting || (selectedScopeAccounts.length > 0 && !isOwnerAccount)}
                onClick={() => {
                  if (selectedScopeAccounts.length > 0) {
                    if (isSelectedScopeLineEnabled) {
                      void onUpdateSectionAccountsLineEnabled(
                        selectedScopeAccounts.map((a) => a.id),
                        false
                      );
                    }
                  } else if (security.lineEnabled) {
                    onUpdateSecurity({ ...security, lineEnabled: false });
                    onNotify?.(
                      'Line Disabled',
                      'Line field hidden on Defect tab and validation rule bypassed.',
                      'success'
                    );
                  }
                }}
                className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer ${
                  !(selectedScopeAccounts.length > 0
                    ? isSelectedScopeLineEnabled
                    : security.lineEnabled)
                    ? 'bg-red-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Disable
              </button>
            </div>
          </div>

          {/* ADD LINE FORM WITH SECTION ASSIGNMENT */}
          <form
            onSubmit={handleAddLine}
            className="mt-5 space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4"
          >
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <input
                type="text"
                value={newLineName}
                onChange={(e) => {
                  setLineFormError(null);
                  setNewLineName(e.target.value);
                }}
                placeholder="Enter Line name (e.g. AC Line, DC Line, Winding Line 1...)"
                className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Line</span>
              </button>
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-700">
                  Assign Line to Login Section(s):
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setNewLineSectionNames([])}
                    className={`min-h-[30px] rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      normalizeSectionNames(newLineSectionNames).length === 0
                        ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    All Sections (Shared)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (normalizeSectionNames(newLineSectionNames).length === 0) {
                        const fallback =
                          effectiveLineSettingsSection !== 'ALL' &&
                          effectiveLineSettingsSection !== '__SHARED__'
                            ? effectiveLineSettingsSection
                            : loginSectionNames[0] || activeSection.trim() || 'TQC';
                        setNewLineSectionNames([fallback]);
                      }
                    }}
                    className={`min-h-[30px] rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      normalizeSectionNames(newLineSectionNames).length > 0
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Specific Section(s)
                  </button>
                </div>
              </div>

              {(() => {
                const selectedSet = new Set(
                  normalizeSectionNames(newLineSectionNames).map((s) => s.toLowerCase())
                );
                const chipList = Array.from(
                  new Set([...loginSectionNames, ...normalizeSectionNames(newLineSectionNames)])
                );
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {chipList.map((sec) => {
                      const active = selectedSet.has(sec.toLowerCase());
                      return (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => {
                            const cur = normalizeSectionNames(newLineSectionNames);
                            const next = active
                              ? cur.filter((x) => x.toLowerCase() !== sec.toLowerCase())
                              : [...cur, sec];
                            setNewLineSectionNames(next);
                          }}
                          className={`min-h-[30px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-blue-700 bg-blue-50 text-blue-900'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {active ? '✓ ' : ''}
                          {sec}
                        </button>
                      );
                    })}

                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={customLineSectionInput}
                        onChange={(e) => setCustomLineSectionInput(e.target.value)}
                        placeholder="Other section..."
                        className="min-h-[30px] w-32 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const clean = customLineSectionInput.trim();
                          if (!clean) return;
                          setNewLineSectionNames(
                            normalizeSectionNames([...newLineSectionNames, clean])
                          );
                          setCustomLineSectionInput('');
                        }}
                        className="min-h-[30px] rounded-lg border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </form>

          {lineFormError && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
              {lineFormError}
            </div>
          )}

          <div className="mt-5 divide-y divide-slate-200 rounded-xl border border-slate-200">
            {filteredLines.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {lines.length === 0
                  ? 'No Lines added yet. Add AC Line, DC Line, or any custom Line above.'
                  : `No Lines found for ${
                      effectiveLineSettingsSection === '__SHARED__'
                        ? 'Shared (All Sections)'
                        : effectiveLineSettingsSection
                    }. Add one above.`}
              </div>
            ) : (
              filteredLines.map((line) => {
                const isEditing = editingLineId === line.id;
                const lineSecs = normalizeSectionNames(line.sectionNames);
                return (
                  <div
                    key={line.id}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    {isEditing ? (
                      <div className="flex-1 space-y-2.5">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            autoFocus
                            value={editingLineName}
                            onChange={(e) => {
                              setLineFormError(null);
                              setEditingLineName(e.target.value);
                            }}
                            className="min-h-[40px] flex-1 rounded-lg border border-blue-500 bg-white px-3 py-1.5 text-sm text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditedLine(line)}
                            className="min-h-[40px] rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingLineId(null);
                              setEditingLineName('');
                              setEditingLineSectionNames([]);
                              setEditingLineCustomSection('');
                              setLineFormError(null);
                            }}
                            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                            aria-label="Cancel edit"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
                          <button
                            type="button"
                            onClick={() => setEditingLineSectionNames([])}
                            className={`min-h-[28px] rounded-md border px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                              normalizeSectionNames(editingLineSectionNames).length === 0
                                ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            All Sections (Shared)
                          </button>
                          {Array.from(
                            new Set([
                              ...loginSectionNames,
                              ...normalizeSectionNames(editingLineSectionNames),
                            ])
                          ).map((sec) => {
                            const active = normalizeSectionNames(editingLineSectionNames).some(
                              (s) => s.toLowerCase() === sec.toLowerCase()
                            );
                            return (
                              <button
                                key={sec}
                                type="button"
                                onClick={() => {
                                  const cur = normalizeSectionNames(editingLineSectionNames);
                                  const next = active
                                    ? cur.filter((x) => x.toLowerCase() !== sec.toLowerCase())
                                    : [...cur, sec];
                                  setEditingLineSectionNames(next);
                                }}
                                className={`min-h-[28px] rounded-md border px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                                  active
                                    ? 'border-blue-700 bg-blue-50 text-blue-900'
                                    : 'border-slate-200 bg-white text-slate-600'
                                }`}
                              >
                                {active ? '✓ ' : ''}
                                {sec}
                              </button>
                            );
                          })}
                          <input
                            type="text"
                            value={editingLineCustomSection}
                            onChange={(e) => setEditingLineCustomSection(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const clean = editingLineCustomSection.trim();
                                if (!clean) return;
                                setEditingLineSectionNames(
                                  normalizeSectionNames([...editingLineSectionNames, clean])
                                );
                                setEditingLineCustomSection('');
                              }
                            }}
                            placeholder="Add section..."
                            className="min-h-[28px] w-28 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px]"
                          />
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">{line.name}</span>
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                lineSecs.length > 0
                                  ? 'border border-blue-200 bg-blue-50 text-blue-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {lineSecs.length > 0 ? lineSecs.join(', ') : 'All Sections'}
                            </span>
                          </div>
                          <div
                            className={`mt-0.5 text-xs font-medium ${
                              line.active ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {line.active ? 'Active · Selectable on Entry' : 'Inactive · Blocked'}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onSaveLine({
                                ...line,
                                active: !line.active,
                                updatedAt: new Date().toISOString(),
                              });
                              onNotify?.(
                                line.active ? 'Line Deactivated' : 'Line Activated',
                                `"${line.name}" is now ${line.active ? 'inactive' : 'active'}.`,
                                'success'
                              );
                            }}
                            className={`min-h-[36px] rounded-lg border px-3 py-1 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                              line.active
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {line.active ? 'Active' : 'Inactive'}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingLineId(line.id);
                              setEditingLineName(line.name);
                              setEditingLineSectionNames(normalizeSectionNames(line.sectionNames));
                              setEditingLineCustomSection('');
                              setLineFormError(null);
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              onDeleteLine(line.id);
                              onNotify?.('Line Deleted', `"${line.name}" removed from Settings.`, 'success');
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-100 whitespace-nowrap cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* TAB 2: SECTION NAME / DEPARTMENT (NO INNER PASSWORD REQUIRED) */}
      {settingsTab === 'department' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-start gap-3 border-b border-slate-200 pb-4">
            <Tag className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Section / Department Name
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Applied automatically to every entry in Excel&apos;s Department Name column and
                export filenames (separate from Defect Responsible Section).
              </p>
            </div>
          </div>

          {isSectionUser ? (
            <div className="mx-auto mt-5 max-w-xl rounded-xl border border-blue-200 bg-blue-50/70 p-5 text-xs text-blue-950 space-y-1.5">
              <div className="font-semibold text-sm">
                Assigned Section: {activeSection || userWorkspaceLink?.sectionName}
              </div>
              <p className="text-blue-900/90">
                Your login account is locked to this Department Name by Main Office Admin. All
                entries and summaries on this device automatically use this section.
              </p>
            </div>
          ) : (
            <form
              onSubmit={handleSaveSection}
              className="mx-auto mt-5 max-w-xl space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5"
            >
              <div>
                <label
                  htmlFor="settings-active-section"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Active Department / Section Name
                </label>
                <input
                  id="settings-active-section"
                  type="text"
                  list="settings-section-suggestions"
                  value={sectionDraft}
                  onChange={(e) => setSectionDraft(e.target.value)}
                  placeholder="e.g. Ceiling Conveyor, Winding, Assembly..."
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <datalist id="settings-section-suggestions">
                  {loginSectionNames.map((secName) => (
                    <option key={secName} value={secName} />
                  ))}
                </datalist>
              </div>

              <button
                type="submit"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Save Section Name</span>
              </button>
            </form>
          )}
        </section>
      )}

      {/* TAB 2: 4-DIGIT EDIT / DELETE PIN */}
      {settingsTab === 'pin' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-start gap-2.5">
              <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Edit &amp; Delete 4-Digit PIN
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Requires 4-digit PIN confirmation before Edit, Delete, or Delete Old.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleTogglePinClick}
              className={`min-h-[38px] shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                security.pinEnabled
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {security.pinEnabled ? 'PIN Active' : 'PIN Off'}
            </button>
          </div>

          <form onSubmit={handleUpdatePin} className="mx-auto mt-5 max-w-lg space-y-4">
            {pinError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {pinError}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="current-pin"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Current 4-Digit PIN
                </label>
                <button
                  type="button"
                  onClick={() => setShowPins((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  {showPins ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>{showPins ? 'Hide' : 'Show'}</span>
                </button>
              </div>
              <input
                id="current-pin"
                type={showPins ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={4}
                pattern="\d{4}"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tracking-widest text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="new-pin"
                  className="block text-xs font-semibold text-slate-700"
                >
                  New 4-Digit PIN
                </label>
                <input
                  id="new-pin"
                  type={showPins ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={4}
                  pattern="\d{4}"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4 digits"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tracking-widest text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="confirm-pin"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Confirm New PIN
                </label>
                <input
                  id="confirm-pin"
                  type={showPins ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={4}
                  pattern="\d{4}"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4 digits"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tracking-widest text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <KeyRound className="h-4 w-4" />
              <span>Update 4-Digit PIN</span>
            </button>
          </form>
        </section>
      )}

      {/* TAB 3: ONE UNIFIED SECURITY PASSWORD + PROTECTED AREA LOCKS */}
      {settingsTab === 'passwords' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Unified Security Password Form */}
          <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-start gap-2.5 border-b border-slate-200 pb-4">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Unified Security Password
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  One single password for the Main Settings Tab and Validation Tab.
                </p>
              </div>
            </div>

            <form
              onSubmit={handleUpdateUnifiedPassword}
              className="mt-5 flex flex-1 flex-col justify-between space-y-4"
            >
              <div className="space-y-4">
                {masterPassError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                    {masterPassError}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="current-master-pass"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Current Security Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowMasterPassFields((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      {showMasterPassFields ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      <span>{showMasterPassFields ? 'Hide' : 'Show'}</span>
                    </button>
                  </div>
                  <input
                    id="current-master-pass"
                    type={showMasterPassFields ? 'text' : 'password'}
                    value={currentMasterPass}
                    onChange={(e) => setCurrentMasterPass(e.target.value)}
                    placeholder="Enter current password"
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="new-master-pass"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      New Password
                    </label>
                    <input
                      id="new-master-pass"
                      type={showMasterPassFields ? 'text' : 'password'}
                      value={newMasterPass}
                      onChange={(e) => setNewMasterPass(e.target.value)}
                      placeholder="Min 4 characters"
                      className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="confirm-master-pass"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Confirm Password
                    </label>
                    <input
                      id="confirm-master-pass"
                      type={showMasterPassFields ? 'text' : 'password'}
                      value={confirmMasterPass}
                      onChange={(e) => setConfirmMasterPass(e.target.value)}
                      placeholder="Repeat password"
                      className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                <Lock className="h-4 w-4" />
                <span>Update Unified Password</span>
              </button>
            </form>
          </section>

          {/* Protected Areas Switchboard */}
          <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div>
              <div className="flex items-start gap-2.5 border-b border-slate-200 pb-4">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Protected Tabs Lock Control
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Turn protection On or Off for Settings and Validation. Section Name inside
                    Settings opens without an extra lock.
                  </p>
                </div>
              </div>

              <div className="divide-y divide-slate-200">
                <div className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">Main Settings Tab</div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      Locks the entire Settings tab (Lines, Section Name, PIN, Passwords)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleSettingsLockClick}
                    className={`min-h-[38px] shrink-0 rounded-lg border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      security.settingsLockEnabled
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {security.settingsLockEnabled ? 'Locked (On)' : 'Open (Off)'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">Validation Tab</div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      Locks Models, Parts &amp; Responsible Sections catalog
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleValidationLockClick}
                    className={`min-h-[38px] shrink-0 rounded-lg border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      security.validationLockEnabled
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {security.validationLockEnabled ? 'Locked (On)' : 'Open (Off)'}
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-2 border-t border-slate-200 pt-3 text-xs text-slate-500">
              Edit &amp; Delete actions on Defect Notes use the separate 4-Digit PIN tab.
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: APP & VERSION INFO */}
      {settingsTab === 'system' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Application &amp; Version</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Defect Note Database v2.0.0 · Royal Fan Industry · Cloud Database &amp; Android APK
              </p>
            </div>
            <span className="font-mono text-sm font-semibold text-slate-900">v2.0.0</span>
          </div>

          <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <dt className="text-xs font-medium text-slate-500">Developer</dt>
              <dd className="mt-1 font-semibold text-slate-900">Imran Chughtai</dd>
              <dd className="mt-0.5 font-mono text-xs text-slate-600">
                iimranchughtaii@gmail.com
              </dd>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <dt className="text-xs font-medium text-slate-500">Excel Export Format</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                Entry Sheet + Pivot + Model &amp; Part
              </dd>
              <dd className="mt-0.5 text-xs text-slate-600">
                Times New Roman 11pt · Steel Blue Table Styling
              </dd>
            </div>
          </dl>
        </section>
      )}

      {/* VERIFY SECRET BEFORE DISABLING SECURITY */}
      {toggleVerifyMode && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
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
    </div>
  );
};
